// •  src/services/backupService.ts 
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { DB, runSerialized } from "../infra/db";
import { getBusinessDisplayName } from "./businessMode";

// ── Single-flight mutex ───────────────────────────────────────
// Guarantees manual, auto, and cloud backups can never overlap each other.
// Module-level promise chain (same pattern as runInTx's _txQueue).
let _backupChain: Promise<unknown> = Promise.resolve();
export function runSingleFlight<T>(fn: () => Promise<T>): Promise<T> {
  const next = _backupChain.then(fn, fn);
  _backupChain = next.catch(() => {});
  return next;
}



function timestamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  const sec = String(d.getSeconds()).padStart(2, "0");
  return `${y}${m}${day}_${h}${min}${sec}`;
}

export async function createBackup(db: DB, opts?: { prefix?: string; avoidUri?: string }) {
  return runSingleFlight(async () => {
    try {
      // Get business name and sanitize for filename
      const businessName = await getBusinessDisplayName(db);
      const sanitized = businessName
        .replace(/[^a-zA-Z0-9\s-]/g, "") // Remove special chars
        .replace(/\s+/g, "_") // Replace spaces with underscore
        .slice(0, 30); // Limit length
      
      const basePrefix = opts?.prefix ? `${opts.prefix}_${sanitized}` : sanitized;
      let fileName = `${basePrefix}_backup_${timestamp()}.db`;
      const docDir = (FileSystem as any).documentDirectory;
      let fileUri = docDir + fileName;
      if (opts?.avoidUri && fileUri === opts.avoidUri) {
        fileName = `${basePrefix}_backup_${timestamp()}_${Date.now() % 1000}.db`;
        fileUri = docDir + fileName;
      }

      await FileSystem.deleteAsync(fileUri, { idempotent: true });

      // Use atomic VACUUM INTO serialized off active SAVEPOINTs so it cannot collide with runInTx
      const sqlPath = fileUri.replace(/^file:\/\//, '');
      await runSerialized(async () => {
        await db.execAsync(`VACUUM INTO '${sqlPath}';`);
        // Record backup date
        await db.runAsync(
          "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          ["last_backup_date", new Date().toISOString().slice(0, 10)]
        );
      });

      return fileUri;
    } catch (e: any) {
      console.error("[backupService] createBackup failed:", e);
      throw new Error(`Backup failed: ${e?.message ?? String(e)}`);
    }
  });
}
export async function listBackups(): Promise<string[]> {
  const dir = (FileSystem as any).documentDirectory as string | null;
  if (!dir) return [];

  const files = await FileSystem.readDirectoryAsync(dir);

  const backups = files
    .filter((f) => {
      // Match new format: BusinessName_backup_YYYYMMDD_HHMM.json / .db
      // OR old format: sari_backup_YYYYMMDD_HHMM.json
      return (
        (f.includes("_backup_") && (f.endsWith(".json") || f.endsWith(".db"))) ||
        (f.startsWith("sari_backup_") && f.endsWith(".json"))
      );
    })
    .sort()
    .reverse()
    .map((f) => dir + f);

  return backups;
}


// ── Change backup folder ──────────────────────────────────────
export async function changeBackupFolder(db: DB): Promise<string> {
  const SAF = (FileSystem as any).StorageAccessFramework;
  
  if (!SAF || typeof SAF.requestDirectoryPermissionsAsync !== "function") {
    throw new Error("Storage Access Framework not available.");
  }
  
  const permissions = await SAF.requestDirectoryPermissionsAsync();
  
  if (!permissions.granted) {
    throw new Error("Storage permission denied.");
  }
  
  // Save new directory
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["backup_directory_uri", permissions.directoryUri]
  );
  
  // Extract folder name for display
  const folderName = decodeURIComponent(permissions.directoryUri)
    .split("/")
    .filter(p => p.length > 0)
    .pop() || "Selected folder";
  
  return folderName;
}