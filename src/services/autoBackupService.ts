// src/services/autoBackupService.ts
import * as FileSystem from "expo-file-system/legacy";
import { DB, runSerialized } from "../infra/db";
import { getBusinessDisplayName } from "./businessMode";
import { runSingleFlight } from "./backupService";



function timestamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${y}${m}${day}_${h}${min}`;
}

// ── Create automatic backup ───────────────────────────────────
export async function createAutoBackup(db: DB): Promise<string> {
  // Single-flight: auto backups queue behind manual/cloud backups instead of
  // overlapping them (shared mutex with backupService).
  return runSingleFlight(async () => {
  let tmpUri: string | null = null;
  try {
    // Check available storage space (rough estimate)
    const dir = (FileSystem as any).documentDirectory as string | null;
    if (dir) {
      try {
        const info = await FileSystem.getInfoAsync(dir);
        // If we can't get free space info, proceed anyway
        // (getInfoAsync doesn't return free space on all platforms)
      } catch {
        // Ignore storage check errors, proceed with backup
      }
    }

    const businessName = await getBusinessDisplayName(db);
    const sanitized = businessName
      .replace(/[^a-zA-Z0-9\s-]/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 30);

    // Prefix with "auto_" to distinguish from manual backups
    const fileName = `auto_${sanitized}_backup_${timestamp()}.db`;

    const fileUri = (FileSystem as any).documentDirectory + fileName;
    const dbPath = (FileSystem as any).documentDirectory + "SQLite/pos.db";
    tmpUri = fileUri + ".tmp";

    // FIX (H2): VACUUM INTO fails if the target exists — clear any leftover
    // .tmp from a previously crashed auto-backup before snapshotting.
    await FileSystem.deleteAsync(tmpUri, { idempotent: true });

    // Create atomic snapshot directly to temp file using VACUUM INTO serialized off active SAVEPOINTs
    const tmpSqlPath = tmpUri.replace(/^file:\/\//, '');
    await runSerialized(() => db.execAsync(`VACUUM INTO '${tmpSqlPath}';`));

    // Remove any same-minute collision before atomic move to final location
    await FileSystem.deleteAsync(fileUri, { idempotent: true });
    await FileSystem.moveAsync({
      from: tmpUri,
      to: fileUri,
    });

    // Record last auto backup date
    await runSerialized(() =>
      db.runAsync(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ["last_auto_backup_date", new Date().toISOString()]
      )
    );

    return fileUri;
  } catch (e: any) {
    if (tmpUri) {
      await FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => {});
    }
    console.error("[autoBackupService] createAutoBackup failed:", e);

    // Check if it's a storage-related error
    const errMsg = e?.message ?? String(e);
    if (errMsg.includes("ENOSPC") || errMsg.includes("No space") || errMsg.includes("storage")) {
      throw new Error("Not enough storage space. Free up space and try again.");
    }

    throw new Error(`Auto backup failed: ${errMsg}`);
  }
  });
}

// ── List all auto backups ─────────────────────────────────────
export async function listAutoBackups(): Promise<Array<{
  uri: string;
  fileName: string;
  date: Date;
  size: number;
}>> {
  try {
    const dir = (FileSystem as any).documentDirectory as string | null;
    if (!dir) return [];

    const files = await FileSystem.readDirectoryAsync(dir);

    const autoBackups = files
      .filter((f) => f.startsWith("auto_") && f.includes("_backup_") && (f.endsWith(".json") || f.endsWith(".db")))
      .map((f) => {
        const uri = dir + f;
        // Extract timestamp from filename: auto_Name_backup_YYYYMMDD_HHMM[SS].json / .db
        const match = f.match(/_(\d{8})_(\d{4})(\d{2})?\.(json|db)$/);
        let date = new Date();
        if (match) {
          const dateStr = match[1]; // YYYYMMDD
          const timeStr = match[2]; // HHMM
          const sec = match[3] ? parseInt(match[3]) : 0;
          const year = parseInt(dateStr.slice(0, 4));
          const month = parseInt(dateStr.slice(4, 6)) - 1;
          const day = parseInt(dateStr.slice(6, 8));
          const hour = parseInt(timeStr.slice(0, 2));
          const min = parseInt(timeStr.slice(2, 4));
          date = new Date(year, month, day, hour, min, sec);
        }
        return { uri, fileName: f, date, size: 0 };
      })
      .sort((a, b) => b.date.getTime() - a.date.getTime()); // Newest first

    // Get file sizes (with error handling for each file)
    for (const backup of autoBackups) {
      try {
        const info = await FileSystem.getInfoAsync(backup.uri);
        if (info.exists && "size" in info) {
          backup.size = (info as any).size;
        }
      } catch {
        // File might have been deleted, skip it
        console.warn("[autoBackupService] Failed to get file info for:", backup.fileName);
        backup.size = 0;
      }
    }

    return autoBackups;
  } catch (e: any) {
    console.error("[autoBackupService] listAutoBackups failed:", e);
    return [];
  }
}

// ── Cleanup old backups (keep last 7) ────────────────────────
export async function cleanupOldBackups(): Promise<number> {
  try {
    const dir = (FileSystem as any).documentDirectory as string | null;
    if (dir) {
      try {
        const files = await FileSystem.readDirectoryAsync(dir);
        for (const f of files) {
          if (f.startsWith("auto_") && f.includes("_backup_") && f.endsWith(".db.tmp")) {
            await FileSystem.deleteAsync(dir + f, { idempotent: true }).catch(() => {});
          }
        }
      } catch {}
    }

    const backups = await listAutoBackups();

    if (backups.length <= 7) {
      return 0; // Nothing to delete
    }

    // Delete backups beyond the 7 most recent
    const toDelete = backups.slice(7);
    let deletedCount = 0;

    for (const backup of toDelete) {
      try {
        await FileSystem.deleteAsync(backup.uri, { idempotent: true });
        deletedCount++;
      } catch (e) {
        console.warn("[autoBackupService] Failed to delete old backup:", backup.fileName, e);
      }
    }

    return deletedCount;
  } catch (e: any) {
    console.error("[autoBackupService] cleanupOldBackups failed:", e);
    return 0;
  }
}

// ── Get last auto backup date ─────────────────────────────────
export async function getLastAutoBackupDate(db: DB): Promise<string | null> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='last_auto_backup_date'"
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

// ── Check if auto backup is enabled ───────────────────────────
export async function isAutoBackupEnabled(db: DB): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='auto_backup_enabled'"
    );
    return row?.value === "1";
  } catch {
    return false;
  }
}

// ── Enable/disable auto backup ────────────────────────────────
export async function setAutoBackupEnabled(db: DB, enabled: boolean): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["auto_backup_enabled", enabled ? "1" : "0"]
  );
}

// ── Check if backup is needed (>24 hours since last) ─────────
export async function isBackupNeeded(db: DB): Promise<boolean> {
  try {
    const enabled = await isAutoBackupEnabled(db);
    if (!enabled) return false;

    const lastBackup = await getLastAutoBackupDate(db);
    if (!lastBackup) return true; // Never backed up

    const lastDate = new Date(lastBackup);
    const now = new Date();
    const hoursSince = (now.getTime() - lastDate.getTime()) / (1000 * 60 * 60);

    return isNaN(hoursSince) || hoursSince >= 24;
  } catch {
    return false;
  }
}
