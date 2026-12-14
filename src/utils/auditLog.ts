import * as FileSystem from "expo-file-system/legacy";
import { getDb, DB, runInTx, runSerialized } from "../infra/db";

const SPOOL_FILE = "audit_spool.ndjson";
const CORRUPT_SPOOL_FILE = "audit_spool.corrupt.ndjson";
const MAX_SPOOL_BYTES = 5 * 1024 * 1024;

let _spoolChain: Promise<unknown> = Promise.resolve();
function withSpoolLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = _spoolChain.then(fn, fn);
  _spoolChain = next.catch(() => {});
  return next;
}

function spoolPath(): string {
  return `${FileSystem.documentDirectory}${SPOOL_FILE}`;
}

function corruptSpoolPath(): string {
  return `${FileSystem.documentDirectory}${CORRUPT_SPOOL_FILE}`;
}

type AuditRow = {
  event_type: string;
  actor: string;
  details: string;
  created_at: string;
};

async function writeSpoolAtomic(path: string, content: string): Promise<void> {
  const tmpPath = `${path}.tmp`;
  await FileSystem.writeAsStringAsync(tmpPath, content, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  await FileSystem.deleteAsync(path, { idempotent: true });
  await FileSystem.moveAsync({ from: tmpPath, to: path });
}

async function quarantineCorruptLines(lines: string[]): Promise<void> {
  if (lines.length === 0) return;
  try {
    const path = corruptSpoolPath();
    const info = await FileSystem.getInfoAsync(path);
    let existing = "";
    if (info.exists && !info.isDirectory) {
      if (typeof info.size === "number" && info.size > MAX_SPOOL_BYTES) return;
      existing = await FileSystem.readAsStringAsync(path, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    }
    await writeSpoolAtomic(path, existing + lines.join("\n") + "\n");
  } catch (e) {
    console.warn("[audit] Failed to quarantine corrupt spool lines:", e);
  }
}

async function spoolRow(row: AuditRow): Promise<void> {
  return withSpoolLock(async () => {
    try {
      const path = spoolPath();
      const info = await FileSystem.getInfoAsync(path);
      let existing = "";
      if (info.exists && !info.isDirectory) {
        if (typeof info.size === "number" && info.size > MAX_SPOOL_BYTES) {
          console.warn("[audit] spool over 5MB — dropping audit event", row.event_type);
          return;
        }
        existing = await FileSystem.readAsStringAsync(path, {
          encoding: FileSystem.EncodingType.UTF8,
        });
      }
      await writeSpoolAtomic(path, existing + JSON.stringify(row) + "\n");
    } catch (e) {
      console.warn("[audit] CRITICAL: audit write failed AND spool append failed:", e);
    }
  });
}

/**
 * Replay spooled events into audit_logs atomically inside runInTx.
 */
export async function flushAuditSpool(dbConn?: DB): Promise<number> {
  return withSpoolLock(async () => {
    try {
      const db = dbConn ?? (await getDb());
      const path = spoolPath();
      const info = await FileSystem.getInfoAsync(path);
      if (!info.exists) return 0;

      const raw = await FileSystem.readAsStringAsync(path, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const lines = raw.split("\n").filter((l) => l.trim().length > 0);
      if (lines.length === 0) {
        await FileSystem.deleteAsync(path, { idempotent: true });
        return 0;
      }

      const validRows: AuditRow[] = [];
      const corruptLines: string[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (
            parsed &&
            typeof parsed.event_type === "string" &&
            parsed.event_type.trim().length > 0 &&
            typeof parsed.created_at === "string" &&
            parsed.created_at.trim().length > 0
          ) {
            validRows.push({
              event_type: parsed.event_type,
              actor: typeof parsed.actor === "string" && parsed.actor.length > 0 ? parsed.actor : "SYSTEM",
              details: typeof parsed.details === "string" ? parsed.details : String(parsed.details ?? ""),
              created_at: parsed.created_at,
            });
          } else {
            corruptLines.push(line);
          }
        } catch {
          corruptLines.push(line);
        }
      }

      if (corruptLines.length > 0) {
        await quarantineCorruptLines(corruptLines);
        console.warn(`[audit] quarantined ${corruptLines.length} corrupt spool line(s)`);
      }

      if (validRows.length === 0) {
        await FileSystem.deleteAsync(path, { idempotent: true });
        return 0;
      }

      await runInTx(db, async () => {
        for (const row of validRows) {
          await db.runAsync(
            "INSERT INTO audit_logs (event_type, actor, details, created_at) VALUES (?, ?, ?, ?)",
            [row.event_type, row.actor, row.details, row.created_at]
          );
        }
      });

      await FileSystem.deleteAsync(path, { idempotent: true });
      console.log(`[audit] spool flushed: ${validRows.length} rows recovered`);
      return validRows.length;
    } catch (e) {
      console.warn("[audit] spool flush failed (will retry next launch):", e);
      return 0;
    }
  });
}

/**
 * How many audit events are still waiting to be written. For a settings badge.
 */
export async function countPendingAuditEvents(): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(spoolPath());
    if (!info.exists) return 0;
    const raw = await FileSystem.readAsStringAsync(spoolPath(), {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return raw.split("\n").filter((l) => l.trim().length > 0).length;
  } catch {
    return 0;
  }
}

// Centralized immutable audit logger — BIR compliance
export async function logAuditEvent(
  event_type: string,
  details?: string,
  actor: string = "SYSTEM",
  dbConn?: DB
): Promise<void> {
  const row: AuditRow = {
    event_type,
    actor,
    details: details ?? "",
    created_at: new Date().toISOString(),
  };
  try {
    if (dbConn) {
      await dbConn.runAsync(
        "INSERT INTO audit_logs (event_type, actor, details, created_at) VALUES (?, ?, ?, ?)",
        [row.event_type, row.actor, row.details, row.created_at]
      );
    } else {
      await runSerialized(async () => {
        const db = await getDb();
        await db.runAsync(
          "INSERT INTO audit_logs (event_type, actor, details, created_at) VALUES (?, ?, ?, ?)",
          [row.event_type, row.actor, row.details, row.created_at]
        );
      });
    }
  } catch (e) {
    console.warn("[audit] failed to write audit log; spooled for replay:", e);
    await spoolRow(row);
  }
}
