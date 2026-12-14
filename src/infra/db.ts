import * as FileSystem from "expo-file-system/legacy";
import * as SQLite from "expo-sqlite";
import { SCHEMA_V1 } from "./schema_v1";

export type DB = SQLite.SQLiteDatabase;

let _db: DB | null = null;
let _migrated = false;
let _initPromise: Promise<DB> | null = null;
let _dbBarrierPromise: Promise<void> | null = null;

export async function getDb(): Promise<DB> {
  while (_dbBarrierPromise) {
    await _dbBarrierPromise;
  }

  // If already initialized, return immediately
  if (_db && _migrated) {
    return _db;
  }

  // If initialization is in progress, wait for it
  if (_initPromise) {
    return _initPromise;
  }

  // Start initialization
  const initPromise = (async () => {
    try {
      if (!_db) {
        // ── CRASH RECOVERY SCAN ──
        // Only roll back to the .tmp snapshot when the live DB is missing, 0-byte/table-less, or corrupt.
        const dir = (FileSystem as any).documentDirectory + "SQLite/";
        const dbPath = dir + "pos.db";
        const tmpInfo = await FileSystem.getInfoAsync(dbPath + ".tmp");
        if (tmpInfo.exists) {
          let liveOk = false;
          const liveInfo = await FileSystem.getInfoAsync(dbPath);
          const hasNonZeroSize = liveInfo.exists && (!("size" in liveInfo) || (liveInfo.size ?? 0) > 0);
          if (hasNonZeroSize) {
            try {
              const probe = await SQLite.openDatabaseAsync("pos.db");
              try {
                const qc = await probe.getFirstAsync<any>("PRAGMA quick_check;");
                const quickOk = !!qc && Object.values(qc)[0] === "ok";
                if (quickOk) {
                  const tblRows = await probe.getAllAsync<{ name: string }>(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_meta','products','transactions','customers')"
                  );
                  liveOk = tblRows.length === 4;
                }
              } finally {
                await probe.closeAsync();
              }
            } catch {
              liveOk = false;
            }
          }

          if (!liveOk) {
            console.warn("[getDb] Live DB missing/corrupt. Rolling back to .tmp snapshot from interrupted restore...");
            await FileSystem.deleteAsync(dbPath, { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-wal", { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-shm", { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-journal", { idempotent: true });

            const safeRestore = async (ext: string) => {
              const tmp = dbPath + ext + ".tmp";
              const info = await FileSystem.getInfoAsync(tmp);
              if (info.exists) {
                await FileSystem.deleteAsync(dbPath + ext, { idempotent: true });
                await FileSystem.moveAsync({ from: tmp, to: dbPath + ext });
              }
            };

            await safeRestore("");
            await safeRestore("-wal");
            await safeRestore("-shm");
            await safeRestore("-journal");
          } else {
            console.warn("[getDb] Live DB is healthy; discarding dangling .tmp files from completed restore.");
            await FileSystem.deleteAsync(dbPath + ".tmp", { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-wal.tmp", { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-shm.tmp", { idempotent: true });
            await FileSystem.deleteAsync(dbPath + "-journal.tmp", { idempotent: true });
          }
        }

        _db = await SQLite.openDatabaseAsync("pos.db");

        await _db.execAsync(`
          PRAGMA journal_mode = WAL;
          PRAGMA synchronous = NORMAL;
          PRAGMA foreign_keys = ON;
        `);
      }

      if (!_migrated) {
        await migrate(_db);
        _migrated = true;
      }

      return _db;
    } catch (e) {
      // Clean up on error
      try {
        await _db?.closeAsync();
      } catch {}
      _db = null;
      _migrated = false;
      throw e;
    }
  })();

  _initPromise = initPromise;

  try {
    return await initPromise;
  } finally {
    if (_initPromise === initPromise) {
      _initPromise = null;
    }
  }
}

async function ensureSchemaIntegrity(db: DB) {
  // Ensure audit_logs exists (v24)
  await db.execAsync(
    "CREATE TABLE IF NOT EXISTS audit_logs (\n" +
      "  id INTEGER PRIMARY KEY AUTOINCREMENT,\n" +
      "  event_type TEXT NOT NULL,\n" +
      "  actor TEXT,\n" +
      "  details TEXT,\n" +
      "  created_at TEXT NOT NULL\n" +
      ");\n" +
      "CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON audit_logs(event_type);\n" +
      "CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);"
  );

  // Ensure critical columns and unique indexes exist (v23, v25)
  const txCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(transactions)");
  if (txCols.length > 0) {
    if (!txCols.some((c) => c.name === "client_sale_id")) {
      await db.execAsync("ALTER TABLE transactions ADD COLUMN client_sale_id TEXT;");
    }
    await db.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_client_sale_id ON transactions(client_sale_id);");
    if (!txCols.some((c) => c.name === "vat_status")) {
      await db.execAsync("ALTER TABLE transactions ADD COLUMN vat_status TEXT;");
    }
  }

  const upCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(utang_payments)");
  if (upCols.length > 0) {
    if (!upCols.some((c) => c.name === "client_id")) {
      await db.execAsync("ALTER TABLE utang_payments ADD COLUMN client_id TEXT;");
    }
    await db.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_utang_payments_client_id ON utang_payments(client_id);");
  }

  const expCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
  if (expCols.length > 0) {
    if (!expCols.some((c) => c.name === "client_id")) {
      await db.execAsync("ALTER TABLE expenses ADD COLUMN client_id TEXT;");
    }
    if (!expCols.some((c) => c.name === "updated_at")) {
      await db.execAsync("ALTER TABLE expenses ADD COLUMN updated_at TEXT;");
    }
    await db.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_client_id ON expenses(client_id);");
  }

  // Ensure v26 columns exist
  const dcCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(daily_closings)");
  if (dcCols.length > 0) {
    if (!dcCols.some((c) => c.name === "z_counter")) {
      await db.execAsync("ALTER TABLE daily_closings ADD COLUMN z_counter INTEGER NOT NULL DEFAULT 0;");
    }
    if (!dcCols.some((c) => c.name === "drawer_expenses_cents")) {
      await db.execAsync("ALTER TABLE daily_closings ADD COLUMN drawer_expenses_cents INTEGER NOT NULL DEFAULT 0;");
    }
    if (!dcCols.some((c) => c.name === "gross_sales_cents")) {
      await db.execAsync("ALTER TABLE daily_closings ADD COLUMN gross_sales_cents INTEGER NOT NULL DEFAULT 0;");
    }
  }
}

export async function migrate(db: DB) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const currentVersion = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='db_version'"
  );

  const v = parseInt(currentVersion?.value ?? "0", 10);
  if (v === 26) {
    await ensureSchemaIntegrity(db);
    return;
  }
  if (v >= 9) {
    if (v < 10) await migrateV10(db);
    if (v < 11) await migrateV11(db);
    if (v < 12) await migrateV12(db);
    if (v < 13) await migrateV13(db);
    if (v < 14) await migrateV14(db);
    if (v < 15) await migrateV15(db);
    if (v < 16) await migrateV16(db);
    if (v < 17) await migrateV17(db);
    if (v < 18) await migrateV18(db);
    if (v < 19) await migrateV19(db);
    if (v < 20) await migrateV20(db);
    if (v < 21) await migrateV21(db);
    if (v < 22) await migrateV22(db);
    if (v < 23) await migrateV23(db);
    if (v < 24) await migrateV24(db);
    if (v < 25) await migrateV25(db);
    if (v < 26) await migrateV26(db);
    await ensureSchemaIntegrity(db);
    return;
  }
  // ── Fresh install or pre-v9: run full migration chain ────────
  await db.execAsync(SCHEMA_V1);

  // add opening_float_cents if missing
  const closingCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(daily_closings)"
  );
  const hasOpeningFloat = closingCols.some(
    (c) => c.name === "opening_float_cents"
  );
  if (!hasOpeningFloat) {
    await db.execAsync(
      "ALTER TABLE daily_closings ADD COLUMN opening_float_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  // transactions: add missing columns
  const txCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(transactions)"
  );

  const hasCustomerName = txCols.some((c) => c.name === "customer_name");
  if (!hasCustomerName) {
    await db.execAsync("ALTER TABLE transactions ADD COLUMN customer_name TEXT;");
}

  const hasSaleDate = txCols.some((c) => c.name === "sale_date");
  if (!hasSaleDate) {
    await db.execAsync("ALTER TABLE transactions ADD COLUMN sale_date TEXT;");
}

  const hasUtangPaidCents = txCols.some((c) => c.name === "utang_paid_cents");
  if (!hasUtangPaidCents) {
    await db.execAsync(
      "ALTER TABLE transactions ADD COLUMN utang_paid_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  const hasUtangPaidAt = txCols.some((c) => c.name === "utang_paid_at");
  if (!hasUtangPaidAt) {
    await db.execAsync("ALTER TABLE transactions ADD COLUMN utang_paid_at TEXT;");
}

  await db.execAsync(`
    UPDATE transactions
    SET sale_date = SUBSTR(datetime, 1, 10)
    WHERE (sale_date IS NULL OR sale_date = '') AND datetime IS NOT NULL;
  `);

  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_transactions_sale_date ON transactions(sale_date);`
  );

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      balance_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS utang_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      transaction_id INTEGER,
      amount_cents INTEGER NOT NULL,
      datetime TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (transaction_id) REFERENCES transactions(id)
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS inventory_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      stock_at_snapshot REAL NOT NULL,
      snapshot_date TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  const custCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(customers)"
  );
  const hasBal = custCols.some((c) => c.name === "balance_cents");
  if (!hasBal) {
    await db.execAsync(
      "ALTER TABLE customers ADD COLUMN balance_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  const payCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(utang_payments)"
  );
  const hasTxId = payCols.some((c) => c.name === "transaction_id");
  if (!hasTxId) {
    await db.execAsync("ALTER TABLE utang_payments ADD COLUMN transaction_id INTEGER;");
}

  const hasPayType = payCols.some((c) => c.name === "payment_type");
  if (!hasPayType) {
    await db.execAsync("ALTER TABLE utang_payments ADD COLUMN payment_type TEXT NOT NULL DEFAULT 'CASH';");
}

  const hasCashlessRef = payCols.some((c) => c.name === "cashless_ref");
  if (!hasCashlessRef) {
    await db.execAsync("ALTER TABLE utang_payments ADD COLUMN cashless_ref TEXT;");
}

  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);`
  );
  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_utang_payments_customer ON utang_payments(customer_id);`
  );
  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_utang_payments_tx ON utang_payments(transaction_id);`
  );

  // ── v5 migration ─────────────────────────────────────────────
  const productTableInfo = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='products'"
  );
  const hasUnitConstraint =
    productTableInfo?.sql?.includes("unit IN ('pc','pack','sachet','kg')") ?? false;

  if (hasUnitConstraint) {
    await db.execAsync("PRAGMA foreign_keys = OFF;");
    try {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          CREATE TABLE products_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            barcode TEXT UNIQUE,
            category TEXT,
            pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('FIXED','WEIGHED')),
            unit TEXT NOT NULL,
            selling_price_cents INTEGER NOT NULL CHECK (selling_price_cents >= 0),
            cost_price_cents INTEGER CHECK (cost_price_cents IS NULL OR cost_price_cents >= 0),
            reorder_level REAL NOT NULL DEFAULT 0,
            track_stock INTEGER NOT NULL DEFAULT 1 CHECK (track_stock IN (0,1)),
            current_stock REAL NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);
        await db.execAsync(`
          INSERT INTO products_new
          SELECT id, name, barcode, category, pricing_mode, unit,
                 selling_price_cents, cost_price_cents, reorder_level,
                 track_stock, current_stock, is_active, created_at, updated_at
          FROM products;
        `);
        await db.execAsync("DROP TABLE products;");
        await db.execAsync("ALTER TABLE products_new RENAME TO products;");
        await db.execAsync(
          `CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);`
        );
        await db.execAsync(
          `CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);`
        );
    });
  } finally {
      await db.execAsync("PRAGMA foreign_keys = ON;");
  }
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "5"]
  );
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING",
    ["owner_pin", "1234"]
  );

  // ── v6 migration ─────────────────────────────────────────────
  const customersTableInfo = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='customers'"
  );
  const missingUnique = !(customersTableInfo?.sql?.includes("UNIQUE") ?? false);

  if (missingUnique) {
    const dupes = await db.getAllAsync<{
      name: string;
      keep_id: number;
      sum_balance: number;
  }>(
      `SELECT name, MIN(id) AS keep_id, SUM(balance_cents) AS sum_balance
       FROM customers
       GROUP BY name
       HAVING COUNT(*) > 1`
    );

    await db.execAsync("PRAGMA foreign_keys = OFF;");
    try {
      await db.withTransactionAsync(async () => {
        for (const dupe of dupes) {
          await db.runAsync(
            "UPDATE customers SET balance_cents = ? WHERE id = ?",
            [dupe.sum_balance, dupe.keep_id]
          );
          await db.runAsync(
            `UPDATE transactions SET customer_id = ?
             WHERE customer_id IN (
               SELECT id FROM customers WHERE name = ? AND id != ?
             )`,
            [dupe.keep_id, dupe.name, dupe.keep_id]
          );
          await db.runAsync(
            `UPDATE utang_payments SET customer_id = ?
             WHERE customer_id IN (
               SELECT id FROM customers WHERE name = ? AND id != ?
             )`,
            [dupe.keep_id, dupe.name, dupe.keep_id]
          );
          await db.runAsync(
            "DELETE FROM customers WHERE name = ? AND id != ?",
            [dupe.name, dupe.keep_id]
          );
      }

        await db.execAsync(`
          CREATE TABLE customers_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            phone TEXT,
            balance_cents INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
        `);
        await db.execAsync(`
          INSERT INTO customers_new
          SELECT id, name, phone, balance_cents, created_at FROM customers;
        `);
        await db.execAsync("DROP TABLE customers;");
        await db.execAsync("ALTER TABLE customers_new RENAME TO customers;");
    });
  } finally {
      await db.execAsync("PRAGMA foreign_keys = ON;");
  }
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "6"]
  );

  // ── v7 migration ─────────────────────────────────────────────
  const invTableInfo = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='inventory_movements'"
  );
  const missingVoidReturn = !invTableInfo?.sql?.includes("VOID_RETURN");

  if (missingVoidReturn) {
    await db.execAsync("PRAGMA foreign_keys = OFF;");
    try {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          CREATE TABLE inventory_movements_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            type TEXT NOT NULL CHECK (type IN ('SALE','RESTOCK','ADJUST','VOID_RETURN')),
            qty_delta REAL NOT NULL,
            ref_transaction_id INTEGER,
            note TEXT,
            datetime TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products(id),
            FOREIGN KEY (ref_transaction_id) REFERENCES transactions(id)
          );
        `);
        await db.execAsync(`
          INSERT INTO inventory_movements_new
          SELECT id, product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
          FROM inventory_movements;
        `);
        await db.execAsync("DROP TABLE inventory_movements;");
        await db.execAsync("ALTER TABLE inventory_movements_new RENAME TO inventory_movements;");
        await db.execAsync(
          `CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements(product_id);`
        );
    });
  } finally {
      await db.execAsync("PRAGMA foreign_keys = ON;");
  }
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "7"]
  );

  // ── v8 migration ─────────────────────────────────────────────
  const closingColsV8 = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(daily_closings)"
  );
  const hasUtangPaymentsCents = closingColsV8.some(
    (c) => c.name === "utang_payments_cents"
  );
  if (!hasUtangPaymentsCents) {
    await db.execAsync(
      "ALTER TABLE daily_closings ADD COLUMN utang_payments_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "8"]
  );

  // ── v9 migration ─────────────────────────────────────────────
  const expenseTableInfo = await db.getFirstAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='expenses'"
  );
  if (!expenseTableInfo) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        category TEXT NOT NULL,
        description TEXT,
        expense_date TEXT NOT NULL,
        closing_id INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (closing_id) REFERENCES daily_closings(id)
      );
    `);
    await db.execAsync(
      `CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);`
    );
    await db.execAsync(
      `CREATE INDEX IF NOT EXISTS idx_expenses_closing ON expenses(closing_id);`
    );
}

  const closingColsV9 = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(daily_closings)"
  );
  const hasExpensesCents = closingColsV9.some(
    (c) => c.name === "total_expenses_cents"
  );
  if (!hasExpensesCents) {
    await db.execAsync(
      "ALTER TABLE daily_closings ADD COLUMN total_expenses_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "9"]
  );

  // ── v10 migration ─────────────────────────────────────────────
  await migrateV10(db);

  // ── v11 migration ─────────────────────────────────────────────
  await migrateV11(db);

  // ── v12 migration ─────────────────────────────────────────────
  await migrateV12(db);

  // ── v13 migration ─────────────────────────────────────────────
  await migrateV13(db);

  // ── v14 migration ─────────────────────────────────────────────
  await migrateV14(db);

  // ── v15 migration ─────────────────────────────────────────────
  await migrateV15(db);

  // ── v16 migration ─────────────────────────────────────────────
  await migrateV16(db);

  // ── v17 migration ─────────────────────────────────────────────
  await migrateV17(db);

  // ── v18 migration ─────────────────────────────────────────────
  await migrateV18(db);

  // ── v19 migration ─────────────────────────────────────────────
  await migrateV19(db);

  // ── v20 migration ─────────────────────────────────────────────
  await migrateV20(db);

  // ── v21 migration ─────────────────────────────────────────────
  await migrateV21(db);

  // ── v22 migration ─────────────────────────────────────────────
  await migrateV22(db);

  // ── v23 migration ─────────────────────────────────────────────
  await migrateV23(db);
  await migrateV24(db);
  await migrateV25(db);
  await migrateV26(db);
}

// ── v10 extracted — called both from fresh chain and v9 shortcut ──
async function migrateV10(db: DB) {
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL,
        qty REAL NOT NULL CHECK (qty > 0),
        unit TEXT NOT NULL DEFAULT 'pc',
        updated_at TEXT,
        cost_per_unit_cents INTEGER NOT NULL DEFAULT 0,
        total_cost_cents INTEGER NOT NULL,
        other_costs_cents INTEGER NOT NULL DEFAULT 0,
        grand_total_cents INTEGER NOT NULL,
        supplier TEXT,
        purchase_date TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
      CREATE INDEX IF NOT EXISTS idx_purchases_product ON purchases(product_id);
    `);

    // FIX: Add updated_at column for v9→v10 upgrades (table already exists)
    const cols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(purchases)"
    );
    const hasUpdatedAt = cols.some((c) => c.name === "updated_at");
    if (!hasUpdatedAt) {
      await db.execAsync(
        "ALTER TABLE purchases ADD COLUMN updated_at TEXT;"
      );
  }

    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "10"]
    );
});
}

// ── v11 migration — cloud extension ──────────────────────────────
async function migrateV11(db: DB) {
  await db.withTransactionAsync(async () => {
    const newKeys: [string, string][] = [
      ["store_id", ""],      // e.g. "STORE-7F2A9B" — filled on device registration
      ["store_name", ""],    // e.g. "Tindahan ni Aling Maria" — filled by user in settings
      ["cloud_token", ""],   // Sanctum bearer token — filled after device registration
      ["team_code", ""],     // e.g. "EPR-27K" — cached from server
    ];

    for (const [key, value] of newKeys) {
      await db.runAsync(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING",
        [key, value]
      );
  }

    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "11"]
    );
});
}

// ── v12 migration — shrinkage tracking ──────────────────────────────
async function migrateV12(db: DB) {
  // 1. Create shrinkage_logs table
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS shrinkage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      qty REAL NOT NULL CHECK (qty > 0),
      reason TEXT NOT NULL CHECK (reason IN ('DAMAGE', 'EXPIRED')),
      cost_per_unit_cents INTEGER NOT NULL,
      total_loss_cents INTEGER NOT NULL,
      datetime TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
    CREATE INDEX IF NOT EXISTS idx_shrinkage_date ON shrinkage_logs(datetime);
  `);

  // 2. Add total_shrinkage_cents to daily_closings if missing
  const closingCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(daily_closings)"
  );
  const hasShrinkage = closingCols.some((c) => c.name === "total_shrinkage_cents");
  if (!hasShrinkage) {
    await db.execAsync(
      "ALTER TABLE daily_closings ADD COLUMN total_shrinkage_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  // 3. Update inventory_movements to allow 'SHRINKAGE' type
  const invTableInfo = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='inventory_movements'"
  );

  const missingShrinkage = !invTableInfo?.sql?.includes("SHRINKAGE");

  if (missingShrinkage) {
    await db.execAsync("PRAGMA foreign_keys = OFF;");
    try {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          CREATE TABLE inventory_movements_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            type TEXT NOT NULL CHECK (type IN ('SALE','RESTOCK','ADJUST','VOID_RETURN','SHRINKAGE')),
            qty_delta REAL NOT NULL,
            ref_transaction_id INTEGER,
            note TEXT,
            datetime TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products(id),
            FOREIGN KEY (ref_transaction_id) REFERENCES transactions(id)
          );
        `);
        await db.execAsync(`
          INSERT INTO inventory_movements_new
          SELECT id, product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
          FROM inventory_movements;
        `);
        await db.execAsync("DROP TABLE inventory_movements;");
        await db.execAsync("ALTER TABLE inventory_movements_new RENAME TO inventory_movements;");
        await db.execAsync(
          `CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements(product_id);`
        );
    });
  } finally {
      await db.execAsync("PRAGMA foreign_keys = ON;");
  }
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "12"]
  );
}

// ── v13 migration — wholesale pricing ──────────────────────────────
async function migrateV13(db: DB) {
  const cols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(products)"
  );

  const hasWholesalePrice = cols.some((c) => c.name === "wholesale_price_cents");
  if (!hasWholesalePrice) {
    await db.execAsync(
      "ALTER TABLE products ADD COLUMN wholesale_price_cents INTEGER;"
    );
}

  const hasWholesaleMinQty = cols.some((c) => c.name === "wholesale_min_qty");
  if (!hasWholesaleMinQty) {
    await db.execAsync(
      "ALTER TABLE products ADD COLUMN wholesale_min_qty REAL;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "13"]
  );
}

// ── v14 migration — item level refunds ─────────────────────────────
async function migrateV14(db: DB) {
  const cols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(transaction_items)"
  );

  const hasRefundedQty = cols.some((c) => c.name === "refunded_qty");
  if (!hasRefundedQty) {
    await db.execAsync(
      "ALTER TABLE transaction_items ADD COLUMN refunded_qty REAL NOT NULL DEFAULT 0;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "14"]
  );
}

// ── v15 migration — cashless utang payments ─────────────────────────────
async function migrateV15(db: DB) {
  const cols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(utang_payments)"
  );

  const hasPaymentType = cols.some((c) => c.name === "payment_type");
  if (!hasPaymentType) {
    await db.execAsync(
      "ALTER TABLE utang_payments ADD COLUMN payment_type TEXT NOT NULL DEFAULT 'CASH';"
    );
}

  const hasCashlessRef = cols.some((c) => c.name === "cashless_ref");
  if (!hasCashlessRef) {
    await db.execAsync(
      "ALTER TABLE utang_payments ADD COLUMN cashless_ref TEXT;"
    );
}

  const closingCols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(daily_closings)"
  );
  const hasUtangCashless = closingCols.some((c) => c.name === "utang_payments_cashless_cents");
  if (!hasUtangCashless) {
    await db.execAsync(
      "ALTER TABLE daily_closings ADD COLUMN utang_payments_cashless_cents INTEGER NOT NULL DEFAULT 0;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "15"]
  );
}

// ── v16 migration — from_drawer toggle for expenses ─────────────────────────────
async function migrateV16(db: DB) {
  const cols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(expenses)"
  );

  const hasFromDrawer = cols.some((c) => c.name === "from_drawer");
  if (!hasFromDrawer) {
    await db.execAsync(
      "ALTER TABLE expenses ADD COLUMN from_drawer INTEGER NOT NULL DEFAULT 1;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "16"]
  );
}

// ── v17 migration — markdown/sale prices ─────────────────────────────
async function migrateV17(db: DB) {
  const cols = await db.getAllAsync<{ name: string }>(
    "PRAGMA table_info(products)"
  );

  const hasIsOnSale = cols.some((c) => c.name === "is_on_sale");
  if (!hasIsOnSale) {
    await db.execAsync(
      "ALTER TABLE products ADD COLUMN is_on_sale INTEGER NOT NULL DEFAULT 0;"
    );
}

  const hasSalePrice = cols.some((c) => c.name === "sale_price_cents");
  if (!hasSalePrice) {
    await db.execAsync(
      "ALTER TABLE products ADD COLUMN sale_price_cents INTEGER;"
    );
}

  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["db_version", "17"]
  );
}

// ── v18 migration — old/new AGT for BIR compliance ─────────────────────────────
async function migrateV18(db: DB) {
  await db.withTransactionAsync(async () => {
    const cols = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(daily_closings)"
    );

    const hasOldAgt = cols.some((c) => c.name === "old_agt_cents");
    if (!hasOldAgt) {
      await db.execAsync(
        "ALTER TABLE daily_closings ADD COLUMN old_agt_cents INTEGER NOT NULL DEFAULT 0;"
      );
  }

    const hasNewAgt = cols.some((c) => c.name === "new_agt_cents");
    if (!hasNewAgt) {
      await db.execAsync(
        "ALTER TABLE daily_closings ADD COLUMN new_agt_cents INTEGER NOT NULL DEFAULT 0;"
      );
  }

    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "18"]
    );
});
}

async function migrateV19(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    // transactions
    let cols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(transactions);");

    if (!cols.some((c) => c.name === "vat_exempt_cents")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN vat_exempt_cents INTEGER NOT NULL DEFAULT 0;");
    }
    if (!cols.some((c) => c.name === "vat_amount_cents")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN vat_amount_cents INTEGER NOT NULL DEFAULT 0;");
    }
    if (!cols.some((c) => c.name === "sc_pwd_id")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN sc_pwd_id TEXT;");
    }
    if (!cols.some((c) => c.name === "sc_pwd_name")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN sc_pwd_name TEXT;");
    }

    // daily_closings
    let dcCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(daily_closings);");
    if (!dcCols.some((c) => c.name === "total_vat_exempt_cents")) {
      await txn.execAsync("ALTER TABLE daily_closings ADD COLUMN total_vat_exempt_cents INTEGER NOT NULL DEFAULT 0;");
    }

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "19"]
    );
  });
}

// ── v20 migration — cloud config ─────────────────────────────────────────────
async function migrateV20(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const newKeys: [string, string][] = [
      ["supabase_url", ""],
      ["supabase_anon_key", ""],
      ["cloud_auto_sync", "0"],
      ["cloud_owner_email", ""],
      ["cloud_last_sync", ""],
    ];

    for (const [key, value] of newKeys) {
      await txn.runAsync(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING",
        [key, value]
      );
    }

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "20"]
    );
  });
}

// ── v21 migration ─────────────────────────────────────────────
async function migrateV21(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    // 1. Add client_sale_id to transactions
    const txCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(transactions);");
    if (!txCols.some((c) => c.name === "client_sale_id")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN client_sale_id TEXT;");
    }
    await txn.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_client_sale_id ON transactions(client_sale_id);");

    // 2. Set owner_pin_must_change=1 if no owner_pin_hash exists
    const hash = await txn.getFirstAsync("SELECT value FROM app_meta WHERE key='owner_pin_hash'");
    if (!hash) {
      await txn.runAsync("INSERT OR IGNORE INTO app_meta(key,value) VALUES('owner_pin_must_change', '1')");
    }

    // 3. Delete legacy owner_pin seed
    await txn.runAsync("DELETE FROM app_meta WHERE key='owner_pin'");

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "21"]
    );
  });
}

// ── v22 migration ─────────────────────────────────────────────
async function migrateV22(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(
      "CREATE INDEX IF NOT EXISTS idx_products_active_name ON products(is_active, name COLLATE NOCASE);"
    );

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "22"]
    );
  });
}

// ── v23 migration ─────────────────────────────────────────────
async function migrateV23(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(
      "CREATE INDEX IF NOT EXISTS idx_transactions_customer_utang ON transactions(customer_id, payment_type, status);"
    );
    await txn.execAsync(
      "CREATE INDEX IF NOT EXISTS idx_transactions_utang_unpaid ON transactions(payment_type, status, sale_date);"
    );

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "23"]
    );
  });
}

// ✅ BIR compliance: audit_logs table migration
async function migrateV24(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(
      "CREATE TABLE IF NOT EXISTS audit_logs (\n" +
        "  id INTEGER PRIMARY KEY AUTOINCREMENT,\n" +
        "  event_type TEXT NOT NULL,\n" +
        "  actor TEXT,\n" +
        "  details TEXT,\n" +
        "  created_at TEXT NOT NULL\n" +
        ");\n" +
        "CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON audit_logs(event_type);\n" +
        "CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);"
    );

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "24"]
    );
  });
}

// ── v25 migration — client_id on utang_payments & expenses ─────
async function migrateV25(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const upCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(utang_payments)");
    if (!upCols.some((c) => c.name === "client_id")) {
      await txn.execAsync("ALTER TABLE utang_payments ADD COLUMN client_id TEXT;");
    }
    await txn.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_utang_payments_client_id ON utang_payments(client_id);");

    const expCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
    if (!expCols.some((c) => c.name === "client_id")) {
      await txn.execAsync("ALTER TABLE expenses ADD COLUMN client_id TEXT;");
    }
    await txn.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_client_id ON expenses(client_id);");

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "25"]
    );
  });
}

// ── v26 migration — BIR closing snapshots, tx vat_status & expense updated_at ──
async function migrateV26(db: DB) {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const txCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(transactions)");
    if (txCols.length > 0 && !txCols.some((c) => c.name === "vat_status")) {
      await txn.execAsync("ALTER TABLE transactions ADD COLUMN vat_status TEXT;");
    }

    const expCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
    if (expCols.length > 0 && !expCols.some((c) => c.name === "updated_at")) {
      await txn.execAsync("ALTER TABLE expenses ADD COLUMN updated_at TEXT;");
    }

    const dcCols = await txn.getAllAsync<{ name: string }>("PRAGMA table_info(daily_closings)");
    if (dcCols.length > 0) {
      if (!dcCols.some((c) => c.name === "z_counter")) {
        await txn.execAsync("ALTER TABLE daily_closings ADD COLUMN z_counter INTEGER NOT NULL DEFAULT 0;");
      }
      if (!dcCols.some((c) => c.name === "drawer_expenses_cents")) {
        await txn.execAsync("ALTER TABLE daily_closings ADD COLUMN drawer_expenses_cents INTEGER NOT NULL DEFAULT 0;");
      }
      if (!dcCols.some((c) => c.name === "gross_sales_cents")) {
        await txn.execAsync("ALTER TABLE daily_closings ADD COLUMN gross_sales_cents INTEGER NOT NULL DEFAULT 0;");
      }

      if (txCols.length > 0) {
        await txn.execAsync(`
          UPDATE daily_closings
          SET gross_sales_cents = COALESCE(
            (SELECT SUM(t.subtotal_cents) FROM transactions t WHERE t.sale_date = daily_closings.closing_date AND t.status = 'COMPLETED'),
            total_sales_cents + total_discount_cents
          )
          WHERE gross_sales_cents = 0;
        `);
      }

      if (expCols.length > 0) {
        await txn.execAsync(`
          UPDATE daily_closings
          SET drawer_expenses_cents = COALESCE(
            (SELECT SUM(e.amount_cents) FROM expenses e WHERE e.closing_id = daily_closings.id AND e.from_drawer = 1),
            0
          )
          WHERE drawer_expenses_cents = 0;
        `);
      }

      const unnumberedClosings = await txn.getAllAsync<{ id: number }>(
        "SELECT id FROM daily_closings WHERE z_counter = 0 ORDER BY closing_date ASC, id ASC"
      );
      if (unnumberedClosings.length > 0) {
        const maxRow = await txn.getFirstAsync<{ m: number }>(
          "SELECT COALESCE(MAX(z_counter), 0) AS m FROM daily_closings"
        );
        let nextCounter = maxRow?.m ?? 0;
        for (const c of unnumberedClosings) {
          nextCounter += 1;
          await txn.runAsync("UPDATE daily_closings SET z_counter = ? WHERE id = ?", [nextCounter, c.id]);
        }
        const metaRow = await txn.getFirstAsync<{ value: string }>(
          "SELECT value FROM app_meta WHERE key='z_reading_counter'"
        );
        const currentMeta = Number(metaRow?.value ?? "0");
        if (!Number.isFinite(currentMeta) || currentMeta < nextCounter) {
          await txn.runAsync(
            "INSERT INTO app_meta(key,value) VALUES('z_reading_counter', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            [String(nextCounter)]
          );
        }
      }
    }

    await txn.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["db_version", "26"]
    );
  });
}

let _txCounter = 0;
let _txQueue = Promise.resolve<any>(undefined);

export async function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    _txQueue = _txQueue
      .then(async () => {
        try {
          resolve(await fn());
        } catch (e) {
          reject(e);
        }
      })
      .catch((err) => {
        console.error("[runSerialized] Queue error recovered:", err);
      });
  });
}

export async function runInTx<T>(db: DB, fn: () => Promise<T>): Promise<T> {
  return runSerialized(async () => {
    const sp = `sp_${Date.now()}_${++_txCounter}`;
    try {
      await db.execAsync(`SAVEPOINT ${sp}`);
      const res = await fn();
      await db.execAsync(`RELEASE SAVEPOINT ${sp}`);
      return res;
    } catch (e) {
      try {
        await db.execAsync(`ROLLBACK TO SAVEPOINT ${sp}`);
        await db.execAsync(`RELEASE SAVEPOINT ${sp}`);
      } catch (rollbackError) {
        console.error("[runInTx] Rollback failed:", rollbackError);
      }
      throw e;
    }
  });
}

export async function runWithDbClosed<T>(fn: () => Promise<T>): Promise<T> {
  return runSerialized(async () => {
    let release!: () => void;
    const barrier = new Promise<void>((r) => {
      release = r;
    });
    _dbBarrierPromise = barrier;
    try {
      return await fn();
    } finally {
      if (_dbBarrierPromise === barrier) _dbBarrierPromise = null;
      release();
    }
  });
}

export function resetDbConnection() {
  _db = null;
  _migrated = false;
  _initPromise = null;
}