import { DB } from "./db";

export type SaleGroup = {
  sale_date: string;          // 'YYYY-MM-DD'
  total_cents: number;        // sum of non-voided totals
  count: number;              // non-voided count
  items: TransactionRow[];
};

export type TransactionRow = {
  id: number;
  receipt_no: string;
  datetime: string;
  sale_date: string | null;
  subtotal_cents: number;
  discount_total_cents: number;
  total_cents: number;
  payment_type: "CASH" | "CASHLESS" | "UTANG";
  status: "COMPLETED" | "VOIDED";
  cashless_ref: string | null;
  customer_id: number | null;
  customer_name: string | null;
  cash_received_cents: number | null;
  change_cents: number | null;
  utang_paid_cents: number;
  utang_paid_at: string | null;
  vat_exempt_cents: number;
  vat_amount_cents: number;
  sc_pwd_id: string | null;
  sc_pwd_name: string | null;
  vat_status?: string | null;
};

export type TransactionItemRow = {
  id: number;
  transaction_id: number;
  product_id: number;
  product_name_snapshot: string;
  qty: number;
  unit: string;
  unit_price_cents: number;
  line_total_cents: number;
  refunded_qty: number;
};

export type UtangPaymentRow = {
  id: number;
  customer_id: number;
  transaction_id: number | null;
  amount_cents: number;
  datetime: string;
  note: string | null;
  created_at: string;
};

export async function listTransactions(db: DB, limit = 50) {
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT id, receipt_no, datetime, total_cents, payment_type, status,
            cashless_ref, customer_name,
            COALESCE(utang_paid_cents, 0) AS utang_paid_cents,
            utang_paid_at
     FROM transactions
     ORDER BY datetime DESC
     LIMIT ?`,
    [limit]
  );
  return rows;
}

export async function getTransactionWithItems(db: DB, transactionId: number) {
  const tx = await db.getFirstAsync<TransactionRow>(
    `SELECT id, receipt_no, datetime, sale_date, subtotal_cents, discount_total_cents, total_cents,
            payment_type, status, cashless_ref, customer_id, customer_name,
            COALESCE(utang_paid_cents, 0) AS utang_paid_cents,
            utang_paid_at, cash_received_cents, change_cents,
            vat_exempt_cents, vat_amount_cents, sc_pwd_id, sc_pwd_name, vat_status
     FROM transactions
     WHERE id = ?`,
    [transactionId]
  );

  if (!tx) return null;

  const items = await db.getAllAsync<TransactionItemRow>(
    `SELECT id, transaction_id, product_id, product_name_snapshot, qty, unit, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
     FROM transaction_items
     WHERE transaction_id = ?
     ORDER BY id ASC`,
    [transactionId]
  );

  return { tx, items };
}

export async function listTransactionsBySaleDate(
  db: DB,
  params: {
    limit?: number | null;
    fromDate?: string | null; // 'YYYY-MM-DD'
    toDate?: string | null; // 'YYYY-MM-DD'
  }
) {
  const hasLimit = params.limit !== null;
  const limit = params.limit ?? 200;

  const where: string[] = [];
  const args: any[] = [];

  if (params.fromDate) {
    where.push("sale_date >= ?");
    args.push(params.fromDate);
  }
  if (params.toDate) {
    where.push("sale_date <= ?");
    args.push(params.toDate);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limitSql = hasLimit ? "LIMIT ?" : "";
  const queryArgs = hasLimit ? [...args, limit] : args;

  return db.getAllAsync<TransactionRow>(
    `SELECT id, receipt_no, datetime, total_cents, payment_type, status,
            cashless_ref, customer_name,
            COALESCE(utang_paid_cents, 0) AS utang_paid_cents,
            utang_paid_at
     FROM transactions
     ${whereSql}
     ORDER BY datetime DESC
     ${limitSql}`,
    queryArgs
  );
}

// ─── Group sales by day (for the grouped Sales screen) ────────────────────
export async function listSalesByDayGroups(
  db: DB,
  params: {
    fromDate?: string | null;
    toDate?: string | null;
    limitDays?: number; // max distinct days to return, default 60
    cursorDatetime?: string | null; // cursor for pagination: load rows older than this
    pageSize?: number; // rows per page, default 100
  } = {}
): Promise<SaleGroup[]> {
  const where: string[] = [];
  const args: any[] = [];

  if (params.fromDate) { where.push("sale_date >= ?"); args.push(params.fromDate); }
  if (params.toDate) { where.push("sale_date <= ?"); args.push(params.toDate); }
  if (params.cursorDatetime) { where.push("datetime < ?"); args.push(params.cursorDatetime); }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const pageSize = params.pageSize ?? 100;

  // Fetch rows with cursor-based pagination (full TransactionRow columns so
  // SaleCard shows SC/PWD badge and prewarmAllScreens caches complete receipts).
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT id, receipt_no, datetime, sale_date, subtotal_cents, discount_total_cents, total_cents,
            payment_type, status, cashless_ref, customer_id, customer_name,
            cash_received_cents, change_cents,
            COALESCE(utang_paid_cents, 0) AS utang_paid_cents,
            utang_paid_at,
            COALESCE(vat_exempt_cents, 0) AS vat_exempt_cents,
            COALESCE(vat_amount_cents, 0) AS vat_amount_cents,
            sc_pwd_id, sc_pwd_name, vat_status
     FROM transactions
     ${whereSql}
     ORDER BY datetime DESC
     LIMIT ?`,
    [...args, pageSize]
  );

  const map = new Map<string, TransactionRow[]>();
  for (const row of rows) {
    const key = row.sale_date ?? row.datetime.slice(0, 10);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(row);
  }

  const limitDays = params.limitDays ?? 60;
  const groups: SaleGroup[] = [];
  for (const [sale_date, items] of map.entries()) {
    if (groups.length >= limitDays) break;
    const nonVoided = items.filter((r) => r.status !== "VOIDED");
    groups.push({
      sale_date,
      total_cents: nonVoided.reduce((s, r) => s + (r.total_cents ?? 0), 0),
      count: nonVoided.length,
      items,
    });
  }
  return groups;
}

// ✅ NEW: payment history for THIS receipt
export async function listUtangPaymentsForTransaction(
  db: DB,
  transactionId: number
): Promise<UtangPaymentRow[]> {
  return db.getAllAsync<UtangPaymentRow>(
    `SELECT id, customer_id, transaction_id, amount_cents, datetime, note, created_at
     FROM utang_payments
     WHERE transaction_id = ?
     ORDER BY datetime DESC, id DESC`,
    [transactionId]
  );
}