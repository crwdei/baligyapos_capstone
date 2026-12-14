import { DB } from "../infra/db";

// closeToday lives in dailyClosingService.ts — do not duplicate here

async function sumInt(db: DB, sql: string, params: any[] = []) {
  const row = await db.getFirstAsync<{ s: number }>(sql, params);
  return row?.s ?? 0;
}

export type DailyClosingRow = {
  id: number;
  closing_date: string;
  total_sales_cents: number;
  total_cash_cents: number;
  total_cashless_cents: number;
  total_utang_cents: number;
  total_discount_cents: number;
  transaction_count: number;
  void_count: number;
  opening_float_cents: number;
  expected_cash_cents: number;
  actual_cash_cents: number;
  difference_cents: number;
  closed_by: string;
  closed_at: string;
  utang_payments_cents: number;
  utang_payments_cashless_cents: number; // ← v15
  total_expenses_cents: number; // ← v9
  total_shrinkage_cents: number; // ← v12
  total_vat_exempt_cents: number; // ← v19
  z_counter?: number; // ← v26
  drawer_expenses_cents?: number; // ← v26
  gross_sales_cents?: number; // ← v26
  old_agt_cents?: number;
  new_agt_cents?: number;
};

// Exported so closing/[id].tsx can import it instead of duplicating
export async function sumUtangPaymentsForDate(
  db: DB,
  ymd: string,
  paymentType: "CASH" | "CASHLESS" = "CASH"
): Promise<number> {
  // Fix #10: utang_payments.datetime is stored as UTC ISO string.
  // Instead of joining transactions (which grouped payments by the date
  // the sale was originally made, rather than the date it was paid),
  // we compute the absolute UTC range for the given local day, and
  // query utang_payments.datetime securely.
  const [y, m, d] = ymd.split("-").map(Number);
  // local start of day
  const startLocal = new Date(y, m - 1, d, 0, 0, 0, 0);
  // local end of day
  const endLocal = new Date(y, m - 1, d, 23, 59, 59, 999);

  return sumInt(
    db,
    `SELECT COALESCE(SUM(amount_cents),0) AS s
     FROM utang_payments
     WHERE datetime >= ? AND datetime <= ? AND payment_type = ?`,
    [startLocal.toISOString(), endLocal.toISOString(), paymentType]
  );
}

export async function listDailyClosings(
  db: DB,
  limit = 90
): Promise<DailyClosingRow[]> {
  return db.getAllAsync<DailyClosingRow>(
    `SELECT * FROM daily_closings ORDER BY closing_date DESC LIMIT ?`,
    [limit]
  );
}

export async function getDailyClosingById(
  db: DB,
  id: number
): Promise<DailyClosingRow | null> {
  const row = await db.getFirstAsync<DailyClosingRow>(
    `SELECT * FROM daily_closings WHERE id = ?`,
    [id]
  );
  return row ?? null;
}

/**
 * Whether a specific YYYY-MM-DD day is already Z-read and therefore locked.
 * Every stock- or money-moving service must refuse writes on a closed day: the
 * day's totals are already finalized, so a later entry cannot be reconciled and
 * the variance is permanent.
 */
export async function isDayClosed(db: DB, dateKey: string): Promise<boolean> {
  const existing = await db.getFirstAsync<{ id: number }>(
    "SELECT id FROM daily_closings WHERE closing_date = ?",
    [dateKey]
  );
  return !!existing;
}