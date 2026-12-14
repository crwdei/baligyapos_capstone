// •  src/services/restoreService.ts 
import * as FileSystem from "expo-file-system/legacy";
import * as SQLite from "expo-sqlite";
import { DB, resetDbConnection, runSerialized, runWithDbClosed } from "../infra/db";
import { clearPreloadedCaches } from "./appPreloadService";
import { createBackup, runSingleFlight } from "./backupService";
import { resetDashboardCache } from "./dashboardService";

// tables that are safe to overwrite
const RESTORE_TABLES = [
  "products",
  "customers",
  "transactions",
  "transaction_items",
  "inventory_movements",
  "utang_payments",
  "daily_closings",
  "inventory_snapshots",
  "expenses",
  "purchases",
  "shrinkage_logs",
];

// Whitelist of allowed columns per table (SQL injection prevention)
// NOTE: idempotency keys MUST stay in these sets. transactions.client_sale_id is
// UNIQUE and is the only thing preventing a retried checkout from double-posting;
// without it a restored device silently duplicates sales, utang payments and
// expenses. Do not "tidy" these lists by dropping unfamiliar columns.
const TABLE_SCHEMA: Record<string, Set<string>> = {
  products: new Set(["id", "name", "barcode", "category", "pricing_mode", "unit", "selling_price_cents", "cost_price_cents", "wholesale_price_cents", "wholesale_min_qty", "reorder_level", "track_stock", "current_stock", "is_active", "is_on_sale", "sale_price_cents", "created_at", "updated_at"]),
  customers: new Set(["id", "name", "phone", "balance_cents", "created_at"]),
  transactions: new Set(["id", "receipt_no", "datetime", "sale_date", "subtotal_cents", "discount_total_cents", "total_cents", "payment_type", "cash_received_cents", "change_cents", "cashless_ref", "customer_id", "customer_name", "utang_paid_cents", "utang_paid_at", "status", "vat_exempt_cents", "vat_amount_cents", "sc_pwd_id", "sc_pwd_name", "vat_status", "created_at", "updated_at", "client_sale_id"]),
  transaction_items: new Set(["id", "transaction_id", "product_id", "product_name_snapshot", "qty", "unit", "unit_price_cents", "line_total_cents", "created_at", "refunded_qty"]),
  inventory_movements: new Set(["id", "product_id", "type", "qty_delta", "ref_transaction_id", "note", "datetime", "created_at"]),
  utang_payments: new Set(["id", "customer_id", "transaction_id", "amount_cents", "payment_type", "cashless_ref", "datetime", "note", "created_at", "client_id"]),
  daily_closings: new Set(["id", "closing_date", "total_sales_cents", "total_cash_cents", "total_cashless_cents", "total_utang_cents", "total_discount_cents", "transaction_count", "void_count", "expected_cash_cents", "actual_cash_cents", "difference_cents", "opening_float_cents", "utang_payments_cents", "utang_payments_cashless_cents", "total_expenses_cents", "total_shrinkage_cents", "old_agt_cents", "new_agt_cents", "total_vat_exempt_cents", "z_counter", "drawer_expenses_cents", "gross_sales_cents", "closed_by", "closed_at"]),
  inventory_snapshots: new Set(["id", "product_id", "stock_at_snapshot", "snapshot_date"]),
  expenses: new Set(["id", "amount_cents", "category", "description", "expense_date", "closing_id", "created_at", "updated_at", "from_drawer", "client_id"]),
  purchases: new Set(["id", "product_id", "product_name", "qty", "unit", "updated_at", "cost_per_unit_cents", "total_cost_cents", "other_costs_cents", "grand_total_cents", "supplier", "purchase_date", "notes", "created_at"]),
  shrinkage_logs: new Set(["id", "product_id", "qty", "reason", "cost_per_unit_cents", "total_loss_cents", "datetime", "note", "created_at"]),
};

// keys we NEVER overwrite (preserve license / activation)
const PROTECTED_META_KEYS = new Set([
  "is_activated",
  "activation_hash",
  "license_activated_at",
  "license_expiry_date",
  "license_last_renewed_at",
  "last_app_open_date",
  "device_id",
  "license_token",
  "license_device_id",
  "license_extension_history",
  "license_extension_history_hmac",
  "store_id",
  "cloud_token",
  "supabase_url",
  "supabase_anon_key",
  "cloud_owner_email",
  "accumulated_grand_total_cents",
  "global_receipt_counter",
  "last_receipt_date",
  "z_reading_counter",
  // FIX (H3): auth state must never be downgraded or paired with mismatched salt by restoring an old backup
  "owner_pin_hash",
  "owner_pin_salt",
  "owner_pin_kdf_params",
  "owner_pin_must_change",
  "owner_pin_failed_attempts",
  "owner_pin_locked_until",
  "owner_pin_lock_started_at",
]);

async function metaGetAll(db: DB): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM app_meta"
  );
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

async function metaSet(db: DB, key: string, value: string) {
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [key, value]
  );
}

// FIX (M3): derive the true backup date from the filename timestamp
// (…_backup_YYYYMMDD_HHMM.db) instead of file modificationTime, which is
// "now" for freshly downloaded cloud files and misleading in previews.
function backupDateFromFileName(fileUri: string): string | null {
  const name = fileUri.split("/").pop() ?? "";
  const m = name.match(/_(\d{8})_(\d{4})(\d{2})?\.(json|db)$/i);
  if (!m) return null;
  const d = m[1];
  const t = m[2];
  const sec = m[3] ? parseInt(m[3], 10) : 0;
  const dt = new Date(
    parseInt(d.slice(0, 4)),
    parseInt(d.slice(4, 6)) - 1,
    parseInt(d.slice(6, 8)),
    parseInt(t.slice(0, 2)),
    parseInt(t.slice(2, 4)),
    sec
  );
  return isNaN(dt.getTime()) ? null : dt.toISOString();
}

// ── Preview backup contents ───────────────────────────────────
export async function previewBackup(fileUri: string): Promise<{
  date: string;
  productCount: number;
  transactionCount: number;
  customerCount: number;
  lastTransaction: string | null;
  totalSalesCents: number;
}> {
  try {
    if (fileUri.endsWith(".db")) {
      const tempPath = (FileSystem as any).documentDirectory + "SQLite/temp_preview.db";
      // Ensure temp_preview doesn't exist already
      await FileSystem.deleteAsync(tempPath, { idempotent: true });
      await FileSystem.deleteAsync(tempPath + "-wal", { idempotent: true });
      await FileSystem.deleteAsync(tempPath + "-shm", { idempotent: true });
      await FileSystem.deleteAsync(tempPath + "-journal", { idempotent: true });

      // Copy db to SQLite folder
      await FileSystem.copyAsync({
        from: fileUri,
        to: tempPath
      });

      const tempDb = await SQLite.openDatabaseAsync("temp_preview.db");
      try {
        const prodRes = await tempDb.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM products");
        const txRes = await tempDb.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM transactions");
        const custRes = await tempDb.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM customers");

        const salesRes = await tempDb.getFirstAsync<{ total: number }>(
          "SELECT SUM(total_cents) as total FROM transactions WHERE status != 'VOIDED'"
        );
        const lastTxRes = await tempDb.getFirstAsync<{ datetime: string }>(
          "SELECT datetime FROM transactions ORDER BY datetime DESC LIMIT 1"
        );

        const fileInfo = await FileSystem.getInfoAsync(fileUri);
        // FIX (M3): prefer the timestamp embedded in the filename
        const date = backupDateFromFileName(fileUri)
          ?? (fileInfo.exists && 'modificationTime' in fileInfo && fileInfo.modificationTime
            ? new Date(fileInfo.modificationTime * 1000).toISOString()
            : new Date().toISOString());

        return {
          date,
          productCount: prodRes?.count ?? 0,
          transactionCount: txRes?.count ?? 0,
          customerCount: custRes?.count ?? 0,
          lastTransaction: lastTxRes?.datetime ?? null,
          totalSalesCents: salesRes?.total ?? 0,
        };
      } finally {
        await tempDb.closeAsync();
        await FileSystem.deleteAsync(tempPath, { idempotent: true });
        await FileSystem.deleteAsync(tempPath + "-wal", { idempotent: true });
        await FileSystem.deleteAsync(tempPath + "-shm", { idempotent: true });
        await FileSystem.deleteAsync(tempPath + "-journal", { idempotent: true });
      }
    }

    const text = await FileSystem.readAsStringAsync(fileUri);

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (parseError) {
      throw new Error("Backup file is corrupted or invalid JSON");
    }

    if (!parsed?.data || typeof parsed?.data !== "object") {
      throw new Error("Invalid backup file format (missing data)");
    }

    const data = parsed.data as Record<string, any[]>;

    const products = data["products"] ?? [];
    const transactions = data["transactions"] ?? [];
    const customers = data["customers"] ?? [];

    // Find last transaction
    let lastTransaction: string | null = null;
    if (transactions.length > 0) {
      const sorted = [...transactions].sort((a, b) => {
        const aDate = new Date(a.datetime ?? a.created_at ?? 0);
        const bDate = new Date(b.datetime ?? b.created_at ?? 0);
        return bDate.getTime() - aDate.getTime();
      });
      lastTransaction = sorted[0]?.datetime ?? sorted[0]?.created_at ?? null;
    }

    // Calculate total sales
    const totalSalesCents = transactions.reduce((sum, t) => {
      return sum + (t.total_cents ?? 0);
    }, 0);

    return {
      date: parsed.created_at ?? "Unknown",
      productCount: products.length,
      transactionCount: transactions.length,
      customerCount: customers.length,
      lastTransaction,
      totalSalesCents,
    };
  } catch (e: any) {
    console.error("[restoreService] previewBackup failed:", e);
    throw new Error(`Failed to preview backup: ${e?.message ?? String(e)}`);
  }
}

// ── Safe restore (creates backup first) ───────────────────────
export async function safeRestore(db: DB, backupUri: string): Promise<{
  currentBackupUri: string;
  backupDate: string;
  daysOld: number;
}> {
  try {
    // 1. Create backup of current state FIRST (never colliding with backupUri)
    const currentBackupUri = await createBackup(db, {
      prefix: "pre_restore",
      avoidUri: backupUri,
    });
    if (currentBackupUri === backupUri) {
      throw new Error("Safety backup path collided with restore target.");
    }

    // 2. Extract date from backup being restored
    let backupDate: string;
    if (backupUri.endsWith(".db")) {
      backupDate = backupDateFromFileName(backupUri) ?? "";
      if (!backupDate) {
        const fileInfo = await FileSystem.getInfoAsync(backupUri);
        backupDate = fileInfo.exists && 'modificationTime' in fileInfo && fileInfo.modificationTime
          ? new Date(fileInfo.modificationTime * 1000).toISOString()
          : new Date().toISOString();
      }
    } else {
      const text = await FileSystem.readAsStringAsync(backupUri);
      const parsed = JSON.parse(text);
      backupDate = parsed.created_at ?? new Date().toISOString();
    }

    // 3. Calculate days old
    const backupTime = new Date(backupDate).getTime();
    const nowTime = Date.now();
    const daysOld = Math.floor((nowTime - backupTime) / (1000 * 60 * 60 * 24));

    // 4. Perform restore
    await restoreFromBackupUri(db, backupUri);

    return {
      currentBackupUri,
      backupDate,
      daysOld,
    };
  } catch (e: any) {
    console.error("[restoreService] safeRestore failed:", e);
    throw e;
  }
}

// ── Basic restore (no safety backup) ──────────────────────────
export async function restoreFromBackupUri(db: DB, fileUri: string) {
  return runSingleFlight(async () => {
    if (fileUri.endsWith(".db")) {
      const existingMeta = await metaGetAll(db);

      const sqliteDir = (FileSystem as any).documentDirectory + "SQLite/";
      const dbPath = sqliteDir + "pos.db";
      const stagingName = "pos.db.staging";
      const stagingPath = sqliteDir + stagingName;

      const safeMove = async (from: string, to: string) => {
        const info = await FileSystem.getInfoAsync(from);
        if (info.exists) {
          await FileSystem.deleteAsync(to, { idempotent: true });
          await FileSystem.moveAsync({ from, to });
        }
      };

      const safeDelete = async (path: string) => {
        await FileSystem.deleteAsync(path, { idempotent: true });
      };

      const cleanupStaging = async () => {
        await safeDelete(stagingPath);
        await safeDelete(stagingPath + "-wal");
        await safeDelete(stagingPath + "-shm");
        await safeDelete(stagingPath + "-journal");
      };

      // Stage, validate, and apply protected/monotonic metadata BEFORE closing live DB.
      await cleanupStaging();
      try {
        await FileSystem.copyAsync({
          from: fileUri,
          to: stagingPath,
        });

        const stagingDb = await SQLite.openDatabaseAsync(stagingName);
        let stagingFailed = false;
        try {
          const qc = await stagingDb.getFirstAsync<any>("PRAGMA quick_check;");
          const integrityOk = !!qc && Object.values(qc)[0] === "ok";
          if (!integrityOk) {
            throw new Error(
              "Backup file failed integrity check (corrupt or not a valid database)."
            );
          }

          const requiredTables = ["app_meta", "products", "transactions", "customers"];
          const tables = await stagingDb.getAllAsync<{ name: string }>(
            "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_meta','products','transactions','customers')"
          );
          const found = new Set(tables.map((t) => t.name));
          const missing = requiredTables.filter((t) => !found.has(t));
          if (missing.length > 0) {
            throw new Error(
              `Backup file is missing required POS tables: ${missing.join(", ")}`
            );
          }

          const MONOTONIC_KEYS = [
            "accumulated_grand_total_cents",
            "global_receipt_counter",
            "z_reading_counter",
          ];
          const monotonicSet = new Set(MONOTONIC_KEYS);
          const backupOriginals: Record<string, number> = {};
          for (const mk of MONOTONIC_KEYS) {
            const row = await stagingDb.getFirstAsync<{ value: string }>(
              "SELECT value FROM app_meta WHERE key = ?",
              [mk]
            );
            const parsedVal = Number(row?.value ?? "0");
            backupOriginals[mk] = Number.isFinite(parsedVal) ? parsedVal : 0;
          }

          // Strip legacy plaintext PIN in restored DBs
          await stagingDb.runAsync("DELETE FROM app_meta WHERE key='owner_pin'");

          // Preserve live protected keys; remove stale protected auth/lock keys missing on live DB
          for (const k of PROTECTED_META_KEYS) {
            const keep = existingMeta[k];
            if (keep != null) {
              await metaSet(stagingDb, k, keep);
            } else if (!monotonicSet.has(k)) {
              await stagingDb.runAsync("DELETE FROM app_meta WHERE key = ?", [k]);
            }
          }

          for (const k of Object.keys(existingMeta)) {
            if (k.startsWith("license_token_used_")) {
              const keep = existingMeta[k];
              if (keep != null) {
                await metaSet(stagingDb, k, keep);
              }
            }
          }

          for (const mk of MONOTONIC_KEYS) {
            const parsedCurr = Number(existingMeta[mk] ?? "0");
            const currentVal = Number.isFinite(parsedCurr) ? parsedCurr : 0;
            const backupVal = backupOriginals[mk] ?? 0;
            const maxVal = Math.max(currentVal, backupVal);
            await metaSet(stagingDb, mk, String(maxVal));
          }

          await stagingDb
            .runAsync("DELETE FROM app_meta WHERE key='restore_in_progress'")
            .catch(() => {});

          await stagingDb.execAsync("PRAGMA journal_mode = DELETE;");
          const ckpt = await stagingDb.getFirstAsync<{ busy: number }>("PRAGMA wal_checkpoint(TRUNCATE);");
          if (ckpt && typeof ckpt.busy === "number" && ckpt.busy !== 0) {
            throw new Error("Staging WAL checkpoint remained busy.");
          }
        } catch (err) {
          stagingFailed = true;
          throw err;
        } finally {
          if (stagingFailed) {
            await stagingDb.closeAsync().catch(() => {});
          } else {
            await stagingDb.closeAsync();
          }
        }

        await safeDelete(stagingPath + "-wal");
        await safeDelete(stagingPath + "-shm");
        await safeDelete(stagingPath + "-journal");
      } catch (stagingErr: any) {
        await cleanupStaging();
        throw new Error(
          stagingErr?.message?.startsWith("Backup file")
            ? stagingErr.message
            : `Invalid or corrupt backup database: ${stagingErr?.message ?? String(stagingErr)}`
        );
      }

      // Serialize DB close + swap behind active runInTx and block getDb() until swap/rollback finishes
      await runWithDbClosed(async () => {
        await metaSet(db, "restore_in_progress", String(Date.now()));
        const liveCkpt = await db.getFirstAsync<{ busy: number }>("PRAGMA wal_checkpoint(TRUNCATE);");
        if (liveCkpt && typeof liveCkpt.busy === "number" && liveCkpt.busy !== 0) {
          throw new Error("Live database WAL checkpoint remained busy; restore aborted.");
        }
        await db.closeAsync();
        resetDbConnection();

        try {
          await safeMove(dbPath, dbPath + ".tmp");
          await safeMove(dbPath + "-wal", dbPath + "-wal.tmp");
          await safeMove(dbPath + "-shm", dbPath + "-shm.tmp");
          await safeMove(dbPath + "-journal", dbPath + "-journal.tmp");

          await safeMove(stagingPath, dbPath);

          await safeDelete(dbPath + ".tmp");
          await safeDelete(dbPath + "-wal.tmp");
          await safeDelete(dbPath + "-shm.tmp");
          await safeDelete(dbPath + "-journal.tmp");
        } catch (e) {
          await safeDelete(dbPath);
          await safeDelete(dbPath + "-wal");
          await safeDelete(dbPath + "-shm");
          await safeDelete(dbPath + "-journal");

          await safeMove(dbPath + ".tmp", dbPath);
          await safeMove(dbPath + "-wal.tmp", dbPath + "-wal");
          await safeMove(dbPath + "-shm.tmp", dbPath + "-shm");
          await safeMove(dbPath + "-journal.tmp", dbPath + "-journal");

          await cleanupStaging();
          resetDbConnection();
          throw e;
        }
      });

      clearPreloadedCaches();
      resetDashboardCache();
      return;
    }

    let text: string;
    try {
      text = await FileSystem.readAsStringAsync(fileUri);
    } catch (readError: any) {
      throw new Error(`Cannot read backup file: ${readError?.message ?? "File not found"}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (parseError) {
      throw new Error("Backup file is corrupted or invalid JSON. Cannot restore.");
    }

    if (!parsed?.version || parsed.version !== 1) {
      throw new Error("Backup version not supported");
    }

    if (!parsed?.data || typeof parsed?.data !== "object") {
      throw new Error("Invalid backup file format. Cannot restore.");
    }

    const data = parsed.data as Record<string, any[]>;

    if (!Array.isArray(data.products) || !Array.isArray(data.transactions) || !Array.isArray(data.customers)) {
      throw new Error("Invalid backup file: missing required tables (products, transactions, or customers). Cannot restore.");
    }

    for (const [key, val] of Object.entries(data)) {
      if (!Array.isArray(val)) {
        throw new Error(`Invalid backup data format: table '${key}' is not an array.`);
      }
    }

    // Preserve current protected meta values and live db_version
    const existingMeta = await metaGetAll(db);

    await runSerialized(async () => {
      await db.execAsync("PRAGMA foreign_keys = OFF;");
      const sp = `sp_restore_${Date.now()}`;
      try {
        await db.execAsync(`SAVEPOINT ${sp};`);
        try {
          // 1) Clear tables (child -> parent)
          await db.execAsync("DELETE FROM transaction_items;");
          await db.execAsync("DELETE FROM inventory_movements;");
          await db.execAsync("DELETE FROM utang_payments;");
          await db.execAsync("DELETE FROM transactions;");
          await db.execAsync("DELETE FROM inventory_snapshots;");
          await db.execAsync("DELETE FROM expenses;");
          await db.execAsync("DELETE FROM purchases;");
          await db.execAsync("DELETE FROM shrinkage_logs;");
          await db.execAsync("DELETE FROM daily_closings;");
          await db.execAsync("DELETE FROM customers;");
          await db.execAsync("DELETE FROM products;");

          // 2) Insert tables (parent -> child)
          for (const table of RESTORE_TABLES) {
            if (!TABLE_SCHEMA[table]) {
              console.warn(`[restoreService] Skipping unknown table: ${table}`);
              continue;
            }

            const rows = data[table] ?? [];
            for (const row of rows) {
              const allKeys = Object.keys(row ?? {});
              const allowedColumns = TABLE_SCHEMA[table];
              const keys = allKeys.filter((k) => allowedColumns.has(k));
              if (keys.length === 0) continue;

              const filteredKeys = allKeys.filter((k) => !allowedColumns.has(k));
              if (filteredKeys.length > 0) {
                console.warn(`[restoreService] Filtered disallowed columns from ${table}: ${filteredKeys.join(", ")}`);
              }

              const placeholders = keys.map(() => "?").join(",");
              const sql = `INSERT INTO ${table} (${keys.join(",")}) VALUES (${placeholders})`;
              const values = keys.map((k) => row[k]);
              await db.runAsync(sql, values);
            }
          }

          // Backfill v26 closing fields when restoring pre-v26 JSON snapshots
          await db.execAsync(`
            UPDATE daily_closings
            SET gross_sales_cents = COALESCE(
              (SELECT SUM(t.subtotal_cents) FROM transactions t WHERE t.sale_date = daily_closings.closing_date AND t.status = 'COMPLETED'),
              total_sales_cents + total_discount_cents
            )
            WHERE gross_sales_cents = 0;
            UPDATE daily_closings
            SET drawer_expenses_cents = COALESCE(
              (SELECT SUM(e.amount_cents) FROM expenses e WHERE e.closing_id = daily_closings.id AND e.from_drawer = 1),
              0
            )
            WHERE drawer_expenses_cents = 0;
          `);
          const unnumbered = await db.getAllAsync<{ id: number }>(
            "SELECT id FROM daily_closings WHERE z_counter = 0 ORDER BY closing_date ASC, id ASC"
          );
          if (unnumbered.length > 0) {
            const maxRow = await db.getFirstAsync<{ m: number }>(
              "SELECT COALESCE(MAX(z_counter), 0) AS m FROM daily_closings"
            );
            let nextZ = maxRow?.m ?? 0;
            for (const uc of unnumbered) {
              nextZ += 1;
              await db.runAsync("UPDATE daily_closings SET z_counter = ? WHERE id = ?", [nextZ, uc.id]);
            }
          }

          // 3) Restore app_meta (preserve protected keys, preserve live db_version, strip legacy owner_pin)
          await db.execAsync("DELETE FROM app_meta;");
          const metaRows = data["app_meta"] ?? [];
          for (const r of metaRows) {
            if (!r?.key || r.key === "owner_pin") continue;

            if (r.key === "db_version") {
              if (existingMeta["db_version"] != null) {
                await metaSet(db, "db_version", existingMeta["db_version"]);
              }
              continue;
            }

            if (PROTECTED_META_KEYS.has(r.key) || r.key.startsWith("license_token_used_")) {
              const keep = existingMeta[r.key];
              if (keep != null) await metaSet(db, r.key, keep);
              continue;
            }

            await metaSet(db, r.key, String(r.value ?? ""));
          }

          if (existingMeta["db_version"] != null) {
            await metaSet(db, "db_version", existingMeta["db_version"]);
          }

          for (const k of Object.keys(existingMeta)) {
            if (PROTECTED_META_KEYS.has(k) || k.startsWith("license_token_used_")) {
              const keep = existingMeta[k];
              if (keep != null) await metaSet(db, k, keep);
            }
          }

          // BIR compliance: AGT, receipt counter, and Z-counter must NEVER go backwards or become NaN.
          const MONOTONIC_KEYS = [
            "accumulated_grand_total_cents",
            "global_receipt_counter",
            "z_reading_counter",
          ];
          for (const mk of MONOTONIC_KEYS) {
            const backupRow = metaRows.find((r: any) => r?.key === mk);
            const rawBackupVal = Number(backupRow?.value ?? "0");
            const backupVal = Number.isFinite(rawBackupVal) ? rawBackupVal : 0;
            const rawCurrVal = Number(existingMeta[mk] ?? "0");
            const currentVal = Number.isFinite(rawCurrVal) ? rawCurrVal : 0;
            const maxVal = Math.max(backupVal, currentVal);
            await metaSet(db, mk, String(maxVal));
          }

          await db.execAsync(`RELEASE SAVEPOINT ${sp};`);
        } catch (txErr) {
          await db.execAsync(`ROLLBACK TO SAVEPOINT ${sp};`).catch(() => {});
          await db.execAsync(`RELEASE SAVEPOINT ${sp};`).catch(() => {});
          throw txErr;
        }
      } finally {
        await db.execAsync("PRAGMA foreign_keys = ON;").catch(() => {});
      }
    });

    clearPreloadedCaches();
    resetDashboardCache();

    // Post-commit integrity check (outside finally so rollback errors are never masked)
    const problems = await db.getAllAsync<any>("PRAGMA foreign_key_check;");
    if (problems.length > 0) {
      throw new Error(
        "Your data WAS restored, but some records have broken links " +
        "(foreign key check failed): " + JSON.stringify(problems[0]) +
        ". Please verify products, sales, and customers."
      );
    }
  });
}