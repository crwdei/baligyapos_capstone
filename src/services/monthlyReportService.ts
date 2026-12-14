import { DB } from "../infra/db";
import { getPurchaseBreakdown, getPurchaseTotals } from "../infra/purchaseRepo";

// ─── Types ────────────────────────────────────────────────────

export type TopProduct = {
  product_name: string;
  total_qty: number;
  unit: string;
  total_sales_cents: number;
};

export type KompraBreakdownItem = {
  product_name: string;
  total_qty: number;
  unit: string;
  grand_total_cents: number;
};

export type ShrinkageReportItem = {
  id: number;
  product_name: string;
  qty: number;
  unit: string;
  reason: "DAMAGE" | "EXPIRED";
  total_loss_cents: number;
  datetime: string;
  note: string | null;
};

export type MonthlyReport = {
  month: string; // 'YYYY-MM'
  total_sales_cents: number;
  total_kompra_cents: number;
  total_kompra_products_cents: number;
  total_kompra_other_cents: number;
  total_expenses_cents: number;
  total_shrinkage_cents: number;
  gross_profit_cents: number; // sales - kompra
  net_profit_cents: number;   // gross - expenses
  transaction_count: number;
  top_products: TopProduct[];
  kompra_breakdown: KompraBreakdownItem[];
  shrinkage_items: ShrinkageReportItem[];
  // Payment breakdown
  total_cash_cents: number;
  total_cashless_cents: number;
  total_utang_cents: number;
  utang_collected_cents: number;
  total_collectable_cents: number;
};

// ─── Service ─────────────────────────────────────────────────

export async function getMonthlyReport(
  db: DB,
  month: string // 'YYYY-MM'
): Promise<MonthlyReport> {
  // Validate format
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error(`Invalid month format: "${month}". Expected YYYY-MM.`);
  }

  const [y, m] = month.split("-").map(Number);
  if (m < 1 || m > 12) {
    throw new Error(`Invalid month: ${m}. Must be 1-12.`);
  }

  const pattern = `${month}%`;

  const [salesRow, expensesRow, shrinkageRow, purchaseTotals, topProducts, kompraBreakdown, payBreakdown, shrinkageItems, utangCollectedRow, totalCollectableRow] =
    await Promise.all([
      // Sales + transaction count
      db.getFirstAsync<{ total: number; cnt: number }>(
        `SELECT
           COALESCE(SUM(total_cents), 0) AS total,
           COUNT(*) AS cnt
         FROM transactions
         WHERE sale_date LIKE ? AND status = 'COMPLETED'`,
        [pattern]
      ),

      // Expenses (exclude internal system REFUND_PAYOUT cash drawer rows)
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM expenses
         WHERE expense_date LIKE ? AND COALESCE(category, '') != 'REFUND_PAYOUT'`,
        [pattern]
      ),

      // Shrinkage total (Local timezone aware)
      (() => {
        const [y, m] = month.split("-").map(Number);
        const startLocal = new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString();
        const endLocal = new Date(y, m, 0, 23, 59, 59, 999).toISOString();
        return db.getFirstAsync<{ total: number }>(
          `SELECT COALESCE(SUM(total_loss_cents), 0) AS total
           FROM shrinkage_logs
           WHERE datetime >= ? AND datetime <= ?`,
          [startLocal, endLocal]
        );
      })(),

      // Kompra totals
      getPurchaseTotals(db, month),

      // Top 5 products by qty sold
      db.getAllAsync<TopProduct>(
        `SELECT
           ti.product_name_snapshot AS product_name,
           ti.unit,
           SUM(ti.qty - COALESCE(ti.refunded_qty, 0)) AS total_qty,
           ROUND(SUM(ROUND((ti.qty - COALESCE(ti.refunded_qty, 0)) * ti.unit_price_cents))) AS total_sales_cents
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         WHERE t.sale_date LIKE ? AND t.status = 'COMPLETED'
         GROUP BY ti.product_name_snapshot, ti.unit
         HAVING total_qty > 0
         ORDER BY total_qty DESC
         LIMIT 5`,
        [pattern]
      ),

      // Kompra breakdown per product
      getPurchaseBreakdown(db, month),

      // Payment type breakdown
      db.getFirstAsync<{ cash: number; cashless: number; utang: number }>(
        `SELECT
           COALESCE(SUM(CASE WHEN payment_type='CASH' THEN total_cents ELSE 0 END), 0) AS cash,
           COALESCE(SUM(CASE WHEN payment_type='CASHLESS' THEN total_cents ELSE 0 END), 0) AS cashless,
           COALESCE(SUM(CASE WHEN payment_type='UTANG' THEN total_cents ELSE 0 END), 0) AS utang
         FROM transactions
         WHERE sale_date LIKE ? AND status = 'COMPLETED'`,
        [pattern]
      ),

      // Shrinkage breakdown per item
      (() => {
        const [y, m] = month.split("-").map(Number);
        const startLocal = new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString();
        const endLocal = new Date(y, m, 0, 23, 59, 59, 999).toISOString();
        return db.getAllAsync<ShrinkageReportItem>(
          `SELECT
             s.id,
             COALESCE(p.name, 'Unknown Product') AS product_name,
             s.qty,
             COALESCE(p.unit, 'pc') AS unit,
             s.reason,
             s.total_loss_cents,
             s.datetime,
             s.note
           FROM shrinkage_logs s
           LEFT JOIN products p ON p.id = s.product_id
           WHERE s.datetime >= ? AND s.datetime <= ?
           ORDER BY s.datetime DESC`,
          [startLocal, endLocal]
        );
      })(),

      // Utang payments collected this month
      (() => {
        const [y, m] = month.split("-").map(Number);
        const startLocal = new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString();
        const endLocal = new Date(y, m, 0, 23, 59, 59, 999).toISOString();
        return db.getFirstAsync<{ total: number }>(
          `SELECT COALESCE(SUM(amount_cents), 0) AS total
           FROM utang_payments
           WHERE datetime >= ? AND datetime <= ? AND payment_type != 'CREDIT_TRANSFER'`,
          [startLocal, endLocal]
        );
      })(),

      // Total collectable (all time)
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(balance_cents), 0) AS total
         FROM customers`
      ),
    ]);

  const totalSales = salesRow?.total ?? 0;
  const totalExpenses = expensesRow?.total ?? 0;
  const totalShrinkage = shrinkageRow?.total ?? 0;
  const totalKompra = purchaseTotals.grand_total_cents;
  const grossProfit = totalSales - totalKompra;
  const netProfit = grossProfit - totalExpenses;
  return {
    month,
    total_sales_cents: totalSales,
    total_kompra_cents: totalKompra,
    total_kompra_products_cents: purchaseTotals.total_cost_cents,
    total_kompra_other_cents: purchaseTotals.other_costs_cents,
    total_expenses_cents: totalExpenses,
    total_shrinkage_cents: totalShrinkage,
    gross_profit_cents: grossProfit,
    net_profit_cents: netProfit,
    transaction_count: salesRow?.cnt ?? 0,
    top_products: topProducts,
    kompra_breakdown: kompraBreakdown,
    shrinkage_items: shrinkageItems,
    total_cash_cents: payBreakdown?.cash ?? 0,
    total_cashless_cents: payBreakdown?.cashless ?? 0,
    total_utang_cents: payBreakdown?.utang ?? 0,
    utang_collected_cents: utangCollectedRow?.total ?? 0,
    total_collectable_cents: totalCollectableRow?.total ?? 0,
  };
}

// ─── Helpers ─────────────────────────────────────────────────

/** Returns 'YYYY-MM' for the current month */
export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Step month forward or backward by n months */
export function stepMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Format 'YYYY-MM' → 'March 2026' */
export function formatMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${months[m - 1]} ${y}`;
}