import { DB, runInTx } from "./db";
import { ProductRow } from "./productRepo";
import { assertDateNotRolledBack, formatDateKeyLocal } from "./dateGuard";
import { isDayClosed } from "./dailyClosingRepo";

export type ShrinkageReason = "DAMAGE" | "EXPIRED";

export type ShrinkageCreate = {
  product_id: number;
  qty: number;
  reason: ShrinkageReason;
  note?: string;
};

export async function recordShrinkage(
  db: DB,
  data: ShrinkageCreate
): Promise<number> {
  const { product_id, qty, reason, note } = data;

  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error("Quantity must be greater than 0");
  }

  return await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    // A closed day's Z-report is already final; a shrinkage posted now can never be
    // reconciled against it, leaving permanent variance.
    if (await isDayClosed(db, today)) {
      throw new Error("Hindi na maaaring mag-record ng shrinkage dahil naka-Z-Reading na ang araw.");
    }

    // 1. Get the current product to find its cost price and stock track status
    const product = await db.getFirstAsync<Pick<ProductRow, "id" | "cost_price_cents" | "track_stock">>(
      "SELECT id, cost_price_cents, track_stock FROM products WHERE id=?",
      [product_id]
    );

    if (!product) {
      throw new Error(`Product not found: id=${product_id}`);
    }

    // Default to 0 if cost price is null
    const cost_per_unit_cents = product.cost_price_cents ?? 0;
    const total_loss_cents = Math.round(qty * cost_per_unit_cents);
    if (!Number.isFinite(total_loss_cents) || total_loss_cents < 0) {
      throw new Error("Invalid shrinkage loss amount");
    }

    // 2. Insert into shrinkage_logs
    const res = await db.runAsync(
      `INSERT INTO shrinkage_logs (
        product_id, qty, reason, cost_per_unit_cents, total_loss_cents, datetime, note, created_at
      ) VALUES (?,?,?,?,?,?,?,?)`,
      [
        product_id,
        qty,
        reason,
        cost_per_unit_cents,
        total_loss_cents,
        now,
        note ?? null,
        now,
      ]
    );
    const shrinkageId = res.lastInsertRowId;

    // 3. Insert into inventory_movements (negative qty_delta)
    await db.runAsync(
      `INSERT INTO inventory_movements(
        product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
      ) VALUES (?,?,?,?,?,?,?)`,
      [product_id, "SHRINKAGE", -qty, null, note ?? null, now, now]
    );

    // 4. Update product current_stock if it tracks stock
    if (product.track_stock === 1) {
      await db.runAsync(
        `UPDATE products
         SET current_stock = current_stock - ?,
             updated_at = ?
         WHERE id = ?`,
        [qty, now, product_id]
      );
    }

    return shrinkageId;
  });
}
