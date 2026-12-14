import { DB, runInTx } from "./db";
import { isDayClosed } from "./dailyClosingRepo";
import { assertDateNotRolledBack, formatDateKeyLocal } from "./dateGuard";

export type PricingMode = "FIXED" | "WEIGHED";

// FIX: Unit is now `string` to match the v5 migration which removed the
// 4-value CHECK constraint so stores can use custom units (e.g. "bottle",
// "tray", "dozen"). Keeping the old union type caused a TypeScript mismatch
// whenever a custom unit was read back from the DB.
export type Unit = string;

// Keep the common units as a const for UI dropdowns — but the type itself is open.
export const COMMON_UNITS = ["pc", "pack", "sachet", "kg"] as const;
export type CommonUnit = typeof COMMON_UNITS[number];

// Safe column whitelist for updateProduct to prevent SQL injection via key names.
const UPDATABLE_COLUMNS = new Set([
  "name",
  "barcode",
  "category",
  "pricing_mode",
  "unit",
  "selling_price_cents",
  "cost_price_cents",
  "wholesale_price_cents",
  "wholesale_min_qty",
  "reorder_level",
  "track_stock",
  "is_on_sale",
  "sale_price_cents",
]);

export type ProductCreate = {
  name: string;
  barcode?: string | null;
  category?: string | null;
  pricing_mode: PricingMode;
  unit: Unit;
  selling_price_cents: number;
  cost_price_cents?: number | null;
  wholesale_price_cents?: number | null;
  wholesale_min_qty?: number | null;
  reorder_level?: number;
  track_stock: 0 | 1;
  current_stock: number;
  is_on_sale?: 0 | 1;
  sale_price_cents?: number | null;
};

export type ProductRow = {
  id: number;
  name: string;
  barcode: string | null;
  category: string | null;
  pricing_mode: PricingMode;
  unit: Unit;
  selling_price_cents: number;
  cost_price_cents: number | null;
  wholesale_price_cents: number | null;
  wholesale_min_qty: number | null;
  reorder_level: number;
  track_stock: 0 | 1;
  current_stock: number;
  is_active: 0 | 1;
  is_on_sale: 0 | 1;
  sale_price_cents: number | null;
  created_at: string;
  updated_at: string;
};

export async function listActiveProducts(db: DB, limit?: number, offset?: number): Promise<ProductRow[]> {
  // If no limit specified, load all (backward compatible)
  if (limit === undefined) {
    return db.getAllAsync<ProductRow>(
      "SELECT * FROM products WHERE is_active=1 ORDER BY name COLLATE NOCASE ASC"
    );
  }
  
  // Paginated query
  return db.getAllAsync<ProductRow>(
    "SELECT * FROM products WHERE is_active=1 ORDER BY name COLLATE NOCASE ASC LIMIT ? OFFSET ?",
    [limit, offset ?? 0]
  );
}

export async function insertProduct(db: DB, p: ProductCreate): Promise<number> {
  return await runInTx(db, async () => {
    const now = new Date().toISOString();
    const res = await db.runAsync(
      `INSERT INTO products(
        name, barcode, category, pricing_mode, unit,
        selling_price_cents, cost_price_cents,
        wholesale_price_cents, wholesale_min_qty,
        reorder_level, track_stock, current_stock, is_active,
        is_on_sale, sale_price_cents,
        created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        p.name.trim(),
        p.barcode?.trim() || null,
        p.category?.trim() || null,
        p.pricing_mode,
        p.unit,
        p.selling_price_cents,
        p.cost_price_cents ?? null,
        p.wholesale_price_cents ?? null,
        p.wholesale_min_qty ?? null,
        p.reorder_level ?? 0,
        p.track_stock,
        p.current_stock,
        1,
        p.is_on_sale ?? 0,
        p.sale_price_cents ?? null,
        now,
        now,
      ]
    );
    return res.lastInsertRowId;
  });
}

export async function getProductById(db: DB, id: number): Promise<ProductRow | null> {
  const row = await db.getFirstAsync<ProductRow>(
    "SELECT * FROM products WHERE id=?",
    [id]
  );
  return row ?? null;
}

export async function updateProduct(
  db: DB,
  id: number,
  patch: Partial<Pick<
    ProductRow,
    | "name" | "barcode" | "category" | "pricing_mode" | "unit"
    | "selling_price_cents" | "cost_price_cents"
    | "wholesale_price_cents" | "wholesale_min_qty"
    | "reorder_level" | "track_stock" | "is_on_sale" | "sale_price_cents"
  >>
): Promise<void> {
  const fields: string[] = [];
  const values: any[] = [];

  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    // FIX: whitelist column names to prevent SQL injection via a crafted key.
    if (!UPDATABLE_COLUMNS.has(k)) {
      throw new Error(`updateProduct: illegal column "${k}"`);
    }
    let normalized: any = v;
    if (k === "barcode" || k === "category") {
      normalized = typeof v === "string" ? v.trim() || null : v;
    } else if (k === "name" && typeof v === "string") {
      normalized = v.trim();
    }
    fields.push(`${k}=?`);
    values.push(normalized);
  }

  if (fields.length === 0) return; // nothing to update

  await runInTx(db, async () => {
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE products SET ${fields.join(", ")}, updated_at=? WHERE id=?`,
      [...values, now, id]
    );
  });
}

export async function deactivateProduct(db: DB, id: number): Promise<void> {
  // Soft-delete only — never hard-delete products because transaction_items
  // holds a FK to products(id) and foreign_keys = ON. Hard deleting would
  // either throw or leave dangling references depending on the order of ops.
  await runInTx(db, async () => {
    const now = new Date().toISOString();
    await db.runAsync(
      "UPDATE products SET is_active=0, updated_at=? WHERE id=?",
      [now, id]
    );
  });
}

export async function applyInventoryMovement(
  db: DB,
  productId: number,
  type: "RESTOCK" | "ADJUST",
  qtyDelta: number,
  note?: string
): Promise<void> {
  if (qtyDelta === 0) return;

  // Validate qtyDelta is finite before entering the transaction
  if (!Number.isFinite(qtyDelta)) {
    throw new Error(`Invalid qtyDelta: ${qtyDelta} must be a finite number`);
  }

  await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    if (await isDayClosed(db, today)) {
      throw new Error("Hindi maaaring mag-adjust ng stock dahil naka-Z-Reading na ang araw.");
    }

    const product = await db.getFirstAsync<Pick<ProductRow, "id" | "track_stock">>(
      "SELECT id, track_stock FROM products WHERE id=?",
      [productId]
    );
    if (!product) throw new Error(`Product not found: id=${productId}`);

    await db.runAsync(
      `INSERT INTO inventory_movements(
        product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
      ) VALUES (?,?,?,?,?,?,?)`,
      [productId, type, qtyDelta, null, note ?? null, now, now]
    );

    // Only update stock if the product tracks it.
    // For ADJUST, we always update regardless of track_stock since the user
    // explicitly chose to set a stock level.
    await db.runAsync(
      `UPDATE products
       SET current_stock = current_stock + ?,
           updated_at = ?
       WHERE id = ?
         AND (track_stock = 1 OR ? = 'ADJUST')`,
      [qtyDelta, now, productId, type]
    );
  });
}