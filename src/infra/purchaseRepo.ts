import { DB, runInTx } from "./db";
import { isDayClosed } from "./dailyClosingRepo";
import { assertDateNotRolledBack, formatDateKeyLocal } from "./dateGuard";

// ─── Types ────────────────────────────────────────────────────

export type PurchaseCreate = {
  product_id: number | null;
  product_name: string;
  qty: number;
  unit: string;
  cost_per_unit_cents: number;
  total_cost_cents: number;       // qty × cost_per_unit_cents
  other_costs_cents: number;      // gas, fare, etc — defaults 0
  grand_total_cents: number;      // total_cost + other_costs
  supplier?: string | null;
  purchase_date: string;          // 'YYYY-MM-DD'
  notes?: string | null;
};

export type PurchaseRow = {
  id: number;
  product_id: number | null;
  product_name: string;
  qty: number;
  unit: string;
  cost_per_unit_cents: number;
  total_cost_cents: number;
  other_costs_cents: number;
  grand_total_cents: number;
  supplier: string | null;
  purchase_date: string;
  notes: string | null;
  created_at: string;
};

export type PurchaseTotals = {
  grand_total_cents: number;
  total_cost_cents: number;
  other_costs_cents: number;
  count: number;
};

// ─── Mutations ────────────────────────────────────────────────

/**
 * Record a kompra and auto-update stock in a single transaction.
 * - Inserts into purchases table
 * - Calls applyInventoryMovement('RESTOCK', qty) if product_id is set
 *   and the product has track_stock = 1
 */
function validatePurchaseCreate(data: PurchaseCreate) {
  if (!Number.isFinite(data.qty) || data.qty <= 0) {
    throw new Error("Quantity must be greater than 0");
  }

  for (const [label, val] of [
    ["cost_per_unit_cents", data.cost_per_unit_cents],
    ["total_cost_cents", data.total_cost_cents],
    ["other_costs_cents", data.other_costs_cents],
    ["grand_total_cents", data.grand_total_cents],
  ] as const) {
    if (!Number.isFinite(val) || val < 0) {
      throw new Error(`Invalid ${label}: must be a finite non-negative number`);
    }
  }

  if (data.grand_total_cents !== data.total_cost_cents + data.other_costs_cents) {
    throw new Error(
      `grand_total_cents mismatch: expected ${data.total_cost_cents + data.other_costs_cents}, got ${data.grand_total_cents}`
    );
  }
}

async function insertPurchaseRowInTx(
  db: DB,
  data: PurchaseCreate,
  now: string,
  today: string
): Promise<number> {
  // Guard both the purchase's own date AND today (closing prevents any stock-moving write)
  if (await isDayClosed(db, data.purchase_date)) {
    throw new Error(
      `Hindi maaaring magdagdag ng kompra para sa ${data.purchase_date} dahil naka-Z-Reading na ang araw na iyon.`
    );
  }
  if (data.purchase_date !== today && (await isDayClosed(db, today))) {
    throw new Error(
      "Hindi na maaaring magdagdag ng kompra ngayong araw dahil naka-Z-Reading na."
    );
  }

  const res = await db.runAsync(
    `INSERT INTO purchases (
      product_id, product_name, qty, unit,
      cost_per_unit_cents, total_cost_cents,
      other_costs_cents, grand_total_cents,
      supplier, purchase_date, notes, created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.product_id ?? null,
      data.product_name.trim(),
      data.qty,
      data.unit,
      data.cost_per_unit_cents,
      data.total_cost_cents,
      data.other_costs_cents,
      data.grand_total_cents,
      data.supplier?.trim() || null,
      data.purchase_date,
      data.notes?.trim() || null,
      now,
    ]
  );
  const insertedId = res.lastInsertRowId;

  // Only update stock if product_id is linked
  if (data.product_id !== null) {
    const product = await db.getFirstAsync<{ id: number; track_stock: number }>(
      "SELECT id, track_stock FROM products WHERE id=?",
      [data.product_id]
    );

    if (!product) {
      throw new Error(`Product not found: id=${data.product_id}`);
    }

    const note = `Kompra: ${data.product_name}${data.supplier ? ` from ${data.supplier}` : ""}`;

    await db.runAsync(
      `INSERT INTO inventory_movements(
        product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
      ) VALUES (?,?,?,?,?,?,?)`,
      [data.product_id, "RESTOCK", data.qty, null, note, now, now]
    );

    await db.runAsync(
      `UPDATE products
       SET current_stock = current_stock + ?,
           updated_at = ?
       WHERE id = ?
         AND track_stock = 1`,
      [data.qty, now, data.product_id]
    );

    // Update product's cost price to the cost per unit of this purchase
    await db.runAsync(
      `UPDATE products SET cost_price_cents = ?, updated_at = ? WHERE id = ?`,
      [data.cost_per_unit_cents, now, data.product_id]
    );
  }

  return insertedId;
}

/**
 * Record multiple kompra rows and stock updates atomically in one transaction.
 */
export async function addPurchasesBatch(
  db: DB,
  items: PurchaseCreate[]
): Promise<number[]> {
  if (items.length === 0) return [];
  for (const item of items) {
    validatePurchaseCreate(item);
  }

  const insertedIds: number[] = [];

  await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    for (const item of items) {
      const id = await insertPurchaseRowInTx(db, item, now, today);
      insertedIds.push(id);
    }
  });

  return insertedIds;
}

/**
 * Record a kompra and auto-update stock in a single transaction.
 * - Inserts into purchases table
 * - Calls applyInventoryMovement('RESTOCK', qty) if product_id is set
 *   and the product has track_stock = 1
 */
export async function addPurchase(
  db: DB,
  data: PurchaseCreate
): Promise<number> {
  const ids = await addPurchasesBatch(db, [data]);
  return ids[0];
}

// ─── Queries ─────────────────────────────────────────────────

/**
 * List purchases filtered by date range.
 * Defaults to all purchases if no range given.
 */
export async function listPurchases(
  db: DB,
  opts?: { from?: string; to?: string }
): Promise<PurchaseRow[]> {
  if (opts?.from && opts?.to) {
    return db.getAllAsync<PurchaseRow>(
      `SELECT * FROM purchases
       WHERE purchase_date >= ? AND purchase_date <= ?
       ORDER BY purchase_date DESC, created_at DESC`,
      [opts.from, opts.to]
    );
  }
  if (opts?.from) {
    return db.getAllAsync<PurchaseRow>(
      `SELECT * FROM purchases
       WHERE purchase_date >= ?
       ORDER BY purchase_date DESC, created_at DESC`,
      [opts.from]
    );
  }
  return db.getAllAsync<PurchaseRow>(
    "SELECT * FROM purchases ORDER BY purchase_date DESC, created_at DESC"
  );
}

/**
 * Get purchase totals for a given month string 'YYYY-MM'.
 * Used by monthly report service.
 */
export async function getPurchaseTotals(
  db: DB,
  month: string // 'YYYY-MM'
): Promise<PurchaseTotals> {
  const row = await db.getFirstAsync<{
    grand_total: number;
    total_cost: number;
    other_costs: number;
    cnt: number;
  }>(
    `SELECT
       COALESCE(SUM(grand_total_cents), 0) AS grand_total,
       COALESCE(SUM(total_cost_cents), 0)  AS total_cost,
       COALESCE(SUM(other_costs_cents), 0) AS other_costs,
       COUNT(*) AS cnt
     FROM purchases
     WHERE purchase_date LIKE ?`,
    [`${month}%`]
  );

  return {
    grand_total_cents: row?.grand_total ?? 0,
    total_cost_cents: row?.total_cost ?? 0,
    other_costs_cents: row?.other_costs ?? 0,
    count: row?.cnt ?? 0,
  };
}

/**
 * Get per-product kompra breakdown for a given month.
 * Used by monthly report screen.
 */
export async function getPurchaseBreakdown(
  db: DB,
  month: string // 'YYYY-MM'
): Promise<{ product_name: string; total_qty: number; unit: string; grand_total_cents: number }[]> {
  return db.getAllAsync(
    `SELECT
       product_name,
       unit,
       SUM(qty) AS total_qty,
       SUM(grand_total_cents) AS grand_total_cents
     FROM purchases
     WHERE purchase_date LIKE ?
     GROUP BY product_name, unit
     ORDER BY grand_total_cents DESC`,
    [`${month}%`]
  );
}

/**
 * Get a single purchase by id.
 */
export async function getPurchaseById(
  db: DB,
  id: number
): Promise<PurchaseRow | null> {
  const row = await db.getFirstAsync<PurchaseRow>(
    "SELECT * FROM purchases WHERE id=?",
    [id]
  );
  return row ?? null;
}

async function enqueuePurchasePendingSyncDate(db: DB, date: string): Promise<void> {
  const storeRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='store_id'"
  );
  if (!storeRow?.value) return;
  const existing = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'"
  );
  const dates = existing?.value ? existing.value.split(",").filter(Boolean) : [];
  if (!dates.includes(date)) {
    dates.push(date);
    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES('cloud_pending_sync_dates', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [dates.join(",")]
    );
  }
}

export async function updatePurchase(
  db: DB,
  id: number,
  data: {
    qty: number;
    cost_per_unit_cents: number;
    total_cost_cents: number;
    other_costs_cents: number;
    grand_total_cents: number;
    supplier?: string | null;
    notes?: string | null;
    purchase_date: string;
  }
): Promise<void> {
  if (!Number.isFinite(data.qty) || data.qty <= 0) {
    throw new Error("Quantity must be greater than 0");
  }
  for (const [label, val] of [
    ["cost_per_unit_cents", data.cost_per_unit_cents],
    ["total_cost_cents", data.total_cost_cents],
    ["other_costs_cents", data.other_costs_cents],
    ["grand_total_cents", data.grand_total_cents],
  ] as const) {
    if (!Number.isFinite(val) || val < 0) {
      throw new Error(`Invalid ${label}: must be a finite non-negative number`);
    }
  }
  if (data.grand_total_cents !== data.total_cost_cents + data.other_costs_cents) {
    throw new Error("grand_total_cents mismatch");
  }

  await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);
    await assertDateNotRolledBack(db, txDate);

    const original = await db.getFirstAsync<PurchaseRow>(
      "SELECT * FROM purchases WHERE id=?",
      [id]
    );
    if (!original) throw new Error("Purchase not found");

    if (await isDayClosed(db, original.purchase_date)) {
      throw new Error(
        `Naka-Z-Reading na ang araw (${original.purchase_date}). Hindi na maaaring baguhin ang komprawan.`
      );
    }
    if (data.purchase_date !== original.purchase_date && (await isDayClosed(db, data.purchase_date))) {
      throw new Error(
        `Naka-Z-Reading na ang target na araw (${data.purchase_date}). Hindi maaaring ilipat doon ang komprawan.`
      );
    }
    if (await isDayClosed(db, today)) {
      throw new Error("Naka-Z-Reading na ang araw ngayon. Hindi na maaaring baguhin ang komprawan.");
    }

    const qtyDiff = data.qty - original.qty;
    if (qtyDiff !== 0 && original.product_id !== null) {
      await db.runAsync(
        `INSERT INTO inventory_movements(
          product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
        ) VALUES (?,?,?,?,?,?,?)`,
        [original.product_id, "ADJUST", qtyDiff, null, `Edited kompra: ${original.product_name}`, now, now]
      );
      await db.runAsync(
        `UPDATE products
         SET current_stock = current_stock + ?,
             updated_at = ?
         WHERE id = ? AND track_stock = 1`,
        [qtyDiff, now, original.product_id]
      );
    }

    const res = await db.runAsync(
      `UPDATE purchases SET
        qty=?, cost_per_unit_cents=?, total_cost_cents=?,
        other_costs_cents=?, grand_total_cents=?,
        supplier=?, notes=?, purchase_date=?, updated_at=?
       WHERE id=?`,
      [
        data.qty,
        data.cost_per_unit_cents,
        data.total_cost_cents,
        data.other_costs_cents,
        data.grand_total_cents,
        data.supplier?.trim() || null,
        data.notes?.trim() || null,
        data.purchase_date,
        now,
        id,
      ]
    );
    if (res.changes === 0) throw new Error("Purchase not found");

    if (original.product_id !== null) {
      await db.runAsync(
        `UPDATE products SET cost_price_cents = ?, updated_at = ? WHERE id = ?`,
        [data.cost_per_unit_cents, now, original.product_id]
      );
    }

    if (data.purchase_date !== original.purchase_date) {
      await enqueuePurchasePendingSyncDate(db, original.purchase_date);
    }
  });
}

export async function deletePurchase(db: DB, id: number): Promise<void> {
  await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);
    await assertDateNotRolledBack(db, txDate);

    const original = await db.getFirstAsync<PurchaseRow>(
      "SELECT * FROM purchases WHERE id=?",
      [id]
    );
    if (!original) throw new Error("Purchase not found");

    if (await isDayClosed(db, original.purchase_date)) {
      throw new Error(
        `Naka-Z-Reading na ang araw (${original.purchase_date}). Hindi na maaaring burahin ang komprawan.`
      );
    }
    if (await isDayClosed(db, today)) {
      throw new Error("Naka-Z-Reading na ang araw ngayon. Hindi na maaaring burahin ang komprawan.");
    }

    const delRes = await db.runAsync("DELETE FROM purchases WHERE id=?", [id]);
    if (delRes.changes === 0) {
      throw new Error("Purchase already deleted");
    }

    if (original.product_id !== null) {
      await db.runAsync(
        `INSERT INTO inventory_movements(
          product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
        ) VALUES (?,?,?,?,?,?,?)`,
        [original.product_id, "ADJUST", -original.qty, null, `Deleted kompra: ${original.product_name}`, now, now]
      );
      await db.runAsync(
        `UPDATE products
         SET current_stock = current_stock + ?,
             updated_at = ?
         WHERE id = ? AND track_stock = 1`,
        [-original.qty, now, original.product_id]
      );
    }

    await enqueuePurchasePendingSyncDate(db, original.purchase_date);
  });
}