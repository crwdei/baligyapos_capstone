import type { DB } from "../../infra/db";
import { getCustomer } from "../../infra/customerRepo";
import { getProductById } from "../../infra/productRepo";
import { getTotalExpensesCents } from "../../infra/expenseRepo";
import { daysInclusive, localKey, utcBounds, utcShiftBounds } from "./dates";
import type { Collections, CreditBorrower, Data, Entity, Intent, Payment, Request, Sales, Stock } from "./types";

export type ReadDb = Pick<DB, "getFirstAsync" | "getAllAsync">;

// Only this facade crosses into existing read repositories. No POS write API.
export function readOnlyDb(db: ReadDb): ReadDb {
  function validate(sql: string) {
    if (!/^\s*SELECT\s/i.test(sql) || /;|--|\/\*|\b(load_extension|writefile|readfile|attach|pragma(?:_\w+)?)\b/i.test(sql)) throw new Error("NLP read-only query rejected");
  }
  return {
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      validate(sql);
      return db.getFirstAsync<T>(sql, ...(params as []));
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      validate(sql);
      return db.getAllAsync<T>(sql, ...(params as []));
    },
  };
}

export async function entityCatalog(db: ReadDb, type: "product" | "customer"): Promise<Entity[]> {
  return type === "product"
    ? db.getAllAsync<Entity>("SELECT id, name, barcode FROM products WHERE is_active=1 ORDER BY id")
    : db.getAllAsync<Entity>("SELECT id, name FROM customers ORDER BY id");
}

async function sales(db: ReadDb, request: Request): Promise<Sales> {
  if (request.range.timeOfDay) {
    const [startUtc, endUtc] = utcShiftBounds(request.range.from, request.range.timeOfDay);
    const row = await db.getFirstAsync<Sales>(
      `SELECT COALESCE(SUM(total_cents),0) AS total_cents,
        COALESCE(SUM(CASE WHEN payment_type='CASH' THEN total_cents ELSE 0 END),0) AS cash_cents,
        COALESCE(SUM(CASE WHEN payment_type='CASHLESS' THEN total_cents ELSE 0 END),0) AS cashless_cents,
        COALESCE(SUM(CASE WHEN payment_type='UTANG' THEN total_cents ELSE 0 END),0) AS credit_cents,
        COUNT(*) AS count FROM transactions
        WHERE status='COMPLETED' AND datetime >= ? AND datetime < ? AND (? IS NULL OR payment_type=?)`,
      [startUtc, endUtc, request.payment ?? null, request.payment ?? null]
    );
    if (!row) throw new Error("Missing sales aggregate");
    return row;
  }
  const row = await db.getFirstAsync<Sales>(
    `SELECT COALESCE(SUM(total_cents),0) AS total_cents,
      COALESCE(SUM(CASE WHEN payment_type='CASH' THEN total_cents ELSE 0 END),0) AS cash_cents,
      COALESCE(SUM(CASE WHEN payment_type='CASHLESS' THEN total_cents ELSE 0 END),0) AS cashless_cents,
      COALESCE(SUM(CASE WHEN payment_type='UTANG' THEN total_cents ELSE 0 END),0) AS credit_cents,
      COUNT(*) AS count FROM transactions
      WHERE status='COMPLETED' AND sale_date >= ? AND sale_date <= ? AND (? IS NULL OR payment_type=?)`,
    [request.range.from, request.range.to, request.payment ?? null, request.payment ?? null]
  );
  if (!row) throw new Error("Missing sales aggregate");
  return row;
}

async function inventory(db: ReadDb, request: Request, low = false): Promise<NonNullable<Data["inventory"]>> {
  if (request.entity?.type === "product") {
    const p = await getProductById(db as DB, request.entity.id);
    if (!p || !p.is_active) throw new Error("Entity no longer available");
    return { count: 1, total_units: p.track_stock ? p.current_stock : 0, untracked_count: p.track_stock ? 0 : 1, page: 1, pageSize: 1, totalPages: 1, products: [p] };
  }
  let filter = "";
  let cleanIds: number[] = [];
  if (request.productIds && request.productIds.length > 0) {
    cleanIds = request.productIds.map(n => Number(n)).filter(n => Number.isInteger(n) && n > 0);
    if (cleanIds.length === 0) {
      const pageSize = request.pageSize ?? 10;
      return { count: 0, total_units: 0, untracked_count: 0, page: 1, pageSize, totalPages: 1, products: [] };
    }
    const idList = cleanIds.join(",");
    filter = ` AND id IN (${idList})`;
  } else if (low || request.onlyOut) {
    filter = request.onlyOut ? " AND track_stock=1 AND current_stock <= 0" : " AND track_stock=1 AND current_stock <= reorder_level";
  } else if (request.highestStock || request.lowestStock) {
    filter = " AND track_stock=1";
  }
  const count = await db.getFirstAsync<{ count: number; total_units: number; untracked_count: number }>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(CASE WHEN track_stock=1 THEN current_stock ELSE 0 END), 0) AS total_units,
            COALESCE(SUM(CASE WHEN track_stock=0 THEN 1 ELSE 0 END), 0) AS untracked_count
     FROM products WHERE is_active=1${filter}`
  );
  if (!count) throw new Error("Missing stock aggregate");
  const pageSize = request.pageSize ?? 10;
  const totalPages = Math.max(1, Math.ceil(count.count / pageSize));
  const page = Math.min(totalPages, Math.max(1, request.page ?? 1));
  const offset = (page - 1) * pageSize;
  const orderBy = cleanIds.length > 0
    ? `CASE id ${cleanIds.map((id, idx) => `WHEN ${id} THEN ${idx}`).join(" ")} ELSE 999 END, id ASC`
    : request.lowestStock
    ? "current_stock ASC, name COLLATE NOCASE, id ASC"
    : request.highestStock
    ? "current_stock DESC, name COLLATE NOCASE, id ASC"
    : "name COLLATE NOCASE, id ASC";
  const products = await db.getAllAsync<Stock>(
    `SELECT id,name,current_stock,unit,track_stock,reorder_level FROM products WHERE is_active=1${filter} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [pageSize, offset]
  );
  return { count: count.count, total_units: count.total_units, untracked_count: count.untracked_count, page, pageSize, totalPages, products };
}

async function debt(db: ReadDb, request: Request): Promise<NonNullable<Data["debt"]>> {
  if (request.entity?.type === "customer") {
    const c = await getCustomer(db as DB, request.entity.id);
    if (!c) throw new Error("Entity no longer available");
    return { total_cents: c.balance_cents, count: 1, page: 1, pageSize: 1, totalPages: 1, customers: [{ id: c.id, name: c.name, balance_cents: c.balance_cents }] };
  }
  const aggregate = await db.getFirstAsync<{ total_cents: number; count: number }>("SELECT COALESCE(SUM(balance_cents),0) AS total_cents, COUNT(*) AS count FROM customers WHERE balance_cents > 0");
  if (!aggregate) throw new Error("Missing debt aggregate");
  const pageSize = request.pageSize ?? 10;
  const totalPages = Math.max(1, Math.ceil(aggregate.count / pageSize));
  const page = Math.min(totalPages, Math.max(1, request.page ?? 1));
  const offset = (page - 1) * pageSize;
  const customers = await db.getAllAsync<{ id: number; name: string; balance_cents: number }>(
    "SELECT id, name, balance_cents FROM customers WHERE balance_cents > 0 ORDER BY balance_cents DESC, id ASC LIMIT ? OFFSET ?",
    [pageSize, offset]
  );
  return { ...aggregate, page, pageSize, totalPages, customers };
}

async function oldestDebt(db: ReadDb): Promise<Data["oldest_debt"]> {
  const row = await db.getFirstAsync<{
    transaction_id: number;
    receipt_no: string;
    customer_id: number | null;
    customer_name: string | null;
    total_cents: number;
    paid_cents: number;
    remaining_cents: number;
    sale_date: string;
    datetime: string;
    customer_total_balance_cents: number;
  }>(
    `SELECT 
       t.id AS transaction_id,
       t.receipt_no,
       t.customer_id,
       COALESCE(c.name, t.customer_name, 'Unknown Customer') AS customer_name,
       t.total_cents,
       IFNULL(t.utang_paid_cents, 0) AS paid_cents,
       (t.total_cents - IFNULL(t.utang_paid_cents, 0)) AS remaining_cents,
       t.sale_date,
       t.datetime,
       COALESCE(c.balance_cents, 0) AS customer_total_balance_cents
     FROM transactions t
     LEFT JOIN customers c ON c.id = t.customer_id
     WHERE t.payment_type = 'UTANG'
       AND t.status = 'COMPLETED'
       AND (t.total_cents - IFNULL(t.utang_paid_cents, 0)) > 0
     ORDER BY COALESCE(t.sale_date, substr(t.datetime, 1, 10)) ASC, t.datetime ASC, t.id ASC
     LIMIT 1`
  );
  if (!row) return null;
  let lastPaymentDate: string | null = null;
  if (row.customer_id) {
    const payRow = await db.getFirstAsync<{ last_payment_date: string }>(
      "SELECT MAX(datetime) AS last_payment_date FROM utang_payments WHERE customer_id = ? AND payment_type IN ('CASH', 'CASHLESS')",
      [row.customer_id]
    );
    lastPaymentDate = payRow?.last_payment_date ?? null;
  }
  return {
    ...row,
    customer_name: row.customer_name ?? "Unknown Customer",
    last_payment_date: lastPaymentDate,
  };
}

async function creditTransactions(db: ReadDb, request: Request): Promise<NonNullable<Data["credit_transactions"]>> {
  const timeRange = request.range.timeOfDay ? utcShiftBounds(request.range.from, request.range.timeOfDay) : null;
  const dateClause = timeRange ? "t.datetime >= ? AND t.datetime < ?" : "t.sale_date >= ? AND t.sale_date <= ?";
  const range = timeRange ?? [request.range.from, request.range.to];
  const agg = await db.getFirstAsync<{ total_cents: number; tx_count: number; customer_count: number }>(
    `SELECT 
       COALESCE(SUM(t.total_cents), 0) AS total_cents,
       COUNT(t.id) AS tx_count,
       COUNT(DISTINCT CASE WHEN t.customer_id IS NOT NULL THEN 'id:' || t.customer_id ELSE 'name:' || COALESCE(t.customer_name, 'Unknown') END) AS customer_count
     FROM transactions t
     WHERE t.payment_type = 'UTANG'
       AND t.status = 'COMPLETED'
       AND ${dateClause}`,
    range
  );
  const pageSize = request.pageSize ?? 10;
  const totalPages = Math.max(1, Math.ceil((agg?.customer_count ?? 0) / pageSize));
  const page = Math.min(totalPages, Math.max(1, request.page ?? 1));
  const offset = (page - 1) * pageSize;
  const customers = await db.getAllAsync<CreditBorrower>(
    `SELECT 
       t.customer_id,
       COALESCE(c.name, t.customer_name, 'Unknown') AS customer_name,
       SUM(t.total_cents) AS total_borrowed_cents,
       COUNT(t.id) AS tx_count,
       COALESCE(c.balance_cents, 0) AS current_balance_cents
     FROM transactions t
     LEFT JOIN customers c ON c.id = t.customer_id
     WHERE t.payment_type = 'UTANG'
       AND t.status = 'COMPLETED'
       AND ${dateClause}
     GROUP BY t.customer_id, COALESCE(c.name, t.customer_name, 'Unknown')
     ORDER BY total_borrowed_cents DESC, customer_name COLLATE NOCASE ASC
     LIMIT ? OFFSET ?`,
    [...range, pageSize, offset]
  );
  return {
    total_cents: agg?.total_cents ?? 0,
    tx_count: agg?.tx_count ?? 0,
    customer_count: agg?.customer_count ?? 0,
    page,
    pageSize,
    totalPages,
    customers,
  };
}

async function bestDay(db: ReadDb, request: Request): Promise<Data["best_day"]> {
  const row = await db.getFirstAsync<{ day: string; total_cents: number; count: number }>(
    `SELECT sale_date AS day,
            COALESCE(SUM(total_cents), 0) AS total_cents,
            COUNT(*) AS count
     FROM transactions
     WHERE status = 'COMPLETED' AND sale_date >= ? AND sale_date <= ?
     GROUP BY sale_date
     ORDER BY total_cents DESC, count DESC, sale_date DESC
     LIMIT 1`,
    [request.range.from, request.range.to]
  );
  return row ?? null;
}

async function averageSales(db: ReadDb, request: Request): Promise<NonNullable<Data["average_sales"]>> {
  const row = await db.getFirstAsync<{ total_cents: number; count: number; active_days: number }>(
    `SELECT COALESCE(SUM(total_cents), 0) AS total_cents,
            COUNT(*) AS count,
            COUNT(DISTINCT sale_date) AS active_days
     FROM transactions
     WHERE status = 'COMPLETED' AND sale_date >= ? AND sale_date <= ?`,
    [request.range.from, request.range.to]
  );
  const total_cents = row?.total_cents ?? 0;
  const count = row?.count ?? 0;
  const active_days = row?.active_days ?? 0;
  const calendar_days = Math.max(1, daysInclusive(request.range.from, request.range.to));
  const per_calendar_day_cents = Math.round(total_cents / calendar_days);
  const per_active_day_cents = active_days > 0 ? Math.round(total_cents / active_days) : null;
  return {
    total_cents,
    count,
    calendar_days,
    active_days,
    per_calendar_day_cents,
    per_active_day_cents,
  };
}

async function expenseBreakdown(db: ReadDb, request: Request): Promise<NonNullable<Data["expense_breakdown"]>> {
  const range = [request.range.from, request.range.to];
  const rows = await db.getAllAsync<{ category: string; total_cents: number; count: number }>(
    `SELECT category, COALESCE(SUM(amount_cents), 0) AS total_cents, COUNT(*) AS count
     FROM expenses
     WHERE expense_date >= ? AND expense_date <= ?
       AND COALESCE(category, '') != 'REFUND_PAYOUT'
     GROUP BY category
     ORDER BY total_cents DESC, category ASC`,
    range
  );
  const total_cents = rows.reduce((s, r) => s + r.total_cents, 0);
  return { total_cents, categories: rows };
}

async function suppliersQuery(db: ReadDb, request: Request): Promise<NonNullable<Data["suppliers"]>> {
  const range = [request.range.from, request.range.to];
  const rows = await db.getAllAsync<{ supplier: string | null; total_cents: number; count: number; last_date: string }>(
    `SELECT supplier, COALESCE(SUM(grand_total_cents), 0) AS total_cents, COUNT(*) AS count, MAX(purchase_date) AS last_date
     FROM purchases
     WHERE purchase_date >= ? AND purchase_date <= ?
     GROUP BY supplier
     ORDER BY total_cents DESC, supplier COLLATE NOCASE ASC`,
    range
  );
  const total_cents = rows.reduce((s, r) => s + r.total_cents, 0);
  return { total_cents, group_count: rows.length, suppliers: rows };
}

async function restockInsight(db: ReadDb, request: Request): Promise<NonNullable<Data["restock"]>> {
  const isExplicit = Boolean(request.explicitRange) || request.range.from !== request.range.to;
  if ((request.allTime || !isExplicit) && request.intents.length === 1) {
    request.allTime = true;
  }
  const dateClause = request.allTime || !isExplicit
    ? "t.sale_date <= ?"
    : "t.sale_date >= ? AND t.sale_date <= ?";
  const sql = `SELECT p.id, p.name, p.current_stock, p.reorder_level, p.unit,
              COALESCE(s.sold_qty, 0) AS sold_qty
       FROM products p
       LEFT JOIN (
         SELECT i.product_id,
                SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) AS sold_qty
         FROM transaction_items i
         JOIN transactions t ON t.id = i.transaction_id AND t.status = 'COMPLETED' AND ${dateClause}
         WHERE i.product_id IN (
           SELECT id FROM products
           WHERE is_active = 1 AND track_stock = 1 AND current_stock <= reorder_level
         )
         GROUP BY i.product_id
       ) s ON s.product_id = p.id
       WHERE p.is_active = 1 AND p.track_stock = 1 AND p.current_stock <= p.reorder_level
       ORDER BY sold_qty DESC, p.current_stock ASC, p.id ASC
       LIMIT 10`;
  const params = request.allTime || !isExplicit ? [request.range.to] : [request.range.from, request.range.to];
  const rows = await db.getAllAsync<{ id: number; name: string; current_stock: number; reorder_level: number; unit: string; sold_qty: number }>(sql, params);
  return { window: request.range, products: rows };
}

async function staleDebt(db: ReadDb, request: Request): Promise<NonNullable<Data["stale_debt"]>> {
  const pageSize = request.pageSize ?? 10;
  const days = 14;
  const [y, m, d] = request.range.to.split("-").map(Number);
  const toDate = new Date(y, m - 1, d - days);
  const cutoffDate = localKey(toDate);
  const cutoffEndUtc = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate() + 1, 0, 0, 0, 0).toISOString();
  const countRow = await db.getFirstAsync<{ count: number; total_cents: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(c.balance_cents), 0) AS total_cents
     FROM customers c
     LEFT JOIN (
       SELECT customer_id, MAX(datetime) AS last_pay
       FROM utang_payments
       WHERE payment_type IN ('CASH', 'CASHLESS')
       GROUP BY customer_id
     ) p ON p.customer_id = c.id
     WHERE c.balance_cents > 0 AND (p.last_pay IS NULL OR p.last_pay < ?)`,
    [cutoffEndUtc]
  );
  const count = countRow?.count ?? 0;
  const total_cents = countRow?.total_cents ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(totalPages, Math.max(1, request.page ?? 1));
  const offset = (page - 1) * pageSize;
  const customers = await db.getAllAsync<{ id: number; name: string; balance_cents: number; last_payment_date: string | null }>(
    `SELECT c.id, c.name, c.balance_cents, p.last_pay AS last_payment_date
     FROM customers c
     LEFT JOIN (
       SELECT customer_id, MAX(datetime) AS last_pay
       FROM utang_payments
       WHERE payment_type IN ('CASH', 'CASHLESS')
       GROUP BY customer_id
     ) p ON p.customer_id = c.id
     WHERE c.balance_cents > 0 AND (p.last_pay IS NULL OR p.last_pay < ?)
     ORDER BY c.balance_cents DESC, c.id ASC
     LIMIT ? OFFSET ?`,
    [cutoffEndUtc, pageSize, offset]
  );
  return { count, total_cents, page, pageSize, totalPages, days, since: cutoffDate, customers };
}

async function multipleDebts(db: ReadDb): Promise<NonNullable<Data["multiple_debts"]>> {
  const rows = await db.getAllAsync<{ id: number; name: string; balance_cents: number; receipt_count: number }>(
    `SELECT c.id, c.name, c.balance_cents, COUNT(t.id) AS receipt_count
     FROM customers c
     JOIN transactions t ON t.customer_id = c.id
     WHERE t.payment_type = 'UTANG' AND t.status = 'COMPLETED' AND (t.total_cents - IFNULL(t.utang_paid_cents, 0)) > 0
     GROUP BY c.id, c.name, c.balance_cents
     HAVING COUNT(t.id) > 1
     ORDER BY receipt_count DESC, c.balance_cents DESC, c.id ASC`
  );
  return { count: rows.length, customers: rows };
}

async function lastPayment(db: ReadDb, request: Request): Promise<NonNullable<Data["last_payment"]>> {
  if (request.entity?.type === "customer") {
    const c = await getCustomer(db as DB, request.entity.id);
    if (!c) throw new Error("Entity no longer available");
    const hasFilter = Boolean(request.range.timeOfDay || request.explicitRange);
    const bounds = hasFilter
      ? (request.range.timeOfDay
          ? utcShiftBounds(request.range.from, request.range.timeOfDay)
          : utcBounds(request.range))
      : null;
    const payRow = bounds
      ? await db.getFirstAsync<{ last_payment_date: string; amount_cents: number }>(
          `SELECT datetime AS last_payment_date, SUM(amount_cents) AS amount_cents
           FROM utang_payments
           WHERE customer_id = ? AND payment_type IN ('CASH', 'CASHLESS')
             AND datetime >= ? AND datetime < ?
           GROUP BY datetime
           ORDER BY datetime DESC, MAX(id) DESC
           LIMIT 1`,
          [c.id, bounds[0], bounds[1]]
        )
      : await db.getFirstAsync<{ last_payment_date: string; amount_cents: number }>(
          `SELECT datetime AS last_payment_date, SUM(amount_cents) AS amount_cents
           FROM utang_payments
           WHERE customer_id = ? AND payment_type IN ('CASH', 'CASHLESS')
           GROUP BY datetime
           ORDER BY datetime DESC, MAX(id) DESC
           LIMIT 1`,
          [c.id]
        );
    return {
      customer_id: c.id,
      customer_name: c.name,
      last_payment_date: payRow?.last_payment_date ?? null,
      last_amount_cents: payRow?.amount_cents,
    };
  }
  throw new Error("Missing customer entity");
}

async function queryOne(db: ReadDb, intent: Intent, request: Request, data: Data): Promise<void> {
  const range = [request.range.from, request.range.to];
  switch (intent) {
    case "sales": data.sales = await sales(db, request); break;
    case "inventory": data.inventory = await inventory(db, request); break;
    case "low_stock": data.low_stock = await inventory(db, request, true); break;
    case "debt": data.debt = await debt(db, request); break;
    case "oldest_debt": data.oldest_debt = await oldestDebt(db); break;
    case "credit_transactions": data.credit_transactions = await creditTransactions(db, request); break;
    case "expenses": {
      const row = request.range.from === request.range.to
        ? { total_cents: await getTotalExpensesCents(db as DB, request.range.from) }
        : await db.getFirstAsync<{ total_cents: number }>(
            "SELECT COALESCE(SUM(amount_cents),0) AS total_cents FROM expenses WHERE expense_date >= ? AND expense_date <= ? AND COALESCE(category, '') != 'REFUND_PAYOUT'",
            range
          );
      if (!row) throw new Error("Missing expense aggregate");
      data.expenses = row;
      break;
    }
    case "purchases": {
      const row = await db.getFirstAsync<{ total_cents: number }>("SELECT COALESCE(SUM(grand_total_cents),0) AS total_cents FROM purchases WHERE purchase_date >= ? AND purchase_date <= ?", range);
      if (!row) throw new Error("Missing purchase aggregate");
      data.purchases = row;
      break;
    }
    case "top_sellers": {
      const timeRange = request.range.timeOfDay ? utcShiftBounds(request.range.from, request.range.timeOfDay) : null;
      if (request.productIds && request.productIds.length > 0) {
        const cleanIds = request.productIds.map(n => Number(n)).filter(n => Number.isInteger(n) && n > 0);
        if (cleanIds.length === 0) {
          data.top_sellers = [];
          break;
        }
        const idList = cleanIds.join(",");
        const applyDateFilter = !request.allTime && (Boolean(timeRange) || Boolean(request.explicitRange));
        if (!applyDateFilter && request.intents.length === 1) {
          request.allTime = true;
        }
        const txFilter = !applyDateFilter
          ? ""
          : timeRange
          ? " AND t.datetime >= ? AND t.datetime < ?"
          : " AND t.sale_date >= ? AND t.sale_date <= ?";
        const txParams = !applyDateFilter ? [] : (timeRange ?? range);
        data.top_sellers = await db.getAllAsync<NonNullable<Data["top_sellers"]>[number]>(
          `SELECT p.id AS id, p.name AS name, p.unit AS unit,
                  COALESCE(SUM(CASE WHEN t.id IS NOT NULL THEN MAX(i.qty - COALESCE(i.refunded_qty, 0), 0) ELSE 0 END), 0) AS qty
           FROM products p
           LEFT JOIN transaction_items i ON i.product_id = p.id
           LEFT JOIN transactions t ON t.id = i.transaction_id AND t.status = 'COMPLETED'${txFilter}
           WHERE p.id IN (${idList})
           GROUP BY p.id, p.name, p.unit
           ORDER BY qty DESC, p.id ASC LIMIT 10`,
          txParams
        );
      } else if (request.allTime) {
        data.top_sellers = await db.getAllAsync<NonNullable<Data["top_sellers"]>[number]>(
          `SELECT i.product_id AS id, MIN(i.product_name_snapshot) AS name, i.unit AS unit,
             SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) AS qty
           FROM transaction_items i JOIN transactions t ON t.id = i.transaction_id
           WHERE t.status = 'COMPLETED'
           GROUP BY i.product_id, i.unit HAVING SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) > 0
           ORDER BY qty DESC, i.product_id ASC, i.unit ASC LIMIT 10`
        );
      } else if (timeRange) {
        data.top_sellers = await db.getAllAsync<NonNullable<Data["top_sellers"]>[number]>(
          `SELECT i.product_id AS id, MIN(i.product_name_snapshot) AS name, i.unit AS unit,
             SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) AS qty
           FROM transaction_items i JOIN transactions t ON t.id = i.transaction_id
           WHERE t.status = 'COMPLETED' AND t.datetime >= ? AND t.datetime < ?
           GROUP BY i.product_id, i.unit HAVING SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) > 0
           ORDER BY qty DESC, i.product_id ASC, i.unit ASC LIMIT 10`,
          timeRange
        );
      } else {
        data.top_sellers = await db.getAllAsync<NonNullable<Data["top_sellers"]>[number]>(
          `SELECT i.product_id AS id, MIN(i.product_name_snapshot) AS name, i.unit AS unit,
             SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) AS qty
           FROM transaction_items i JOIN transactions t ON t.id = i.transaction_id
           WHERE t.status = 'COMPLETED' AND t.sale_date >= ? AND t.sale_date <= ?
           GROUP BY i.product_id, i.unit HAVING SUM(MAX(i.qty - COALESCE(i.refunded_qty, 0), 0)) > 0
           ORDER BY qty DESC, i.product_id ASC, i.unit ASC LIMIT 10`, range
        );
      }
      break;
    }
    case "collections": {
      const s = await sales(db, { ...request, payment: undefined });
      const bounds = request.range.timeOfDay
        ? utcShiftBounds(request.range.from, request.range.timeOfDay)
        : utcBounds(request.range);
      const r = await db.getFirstAsync<{ cash: number; cashless: number }>(
        `SELECT COALESCE(SUM(CASE WHEN payment_type='CASH' THEN amount_cents ELSE 0 END),0) AS cash,
                COALESCE(SUM(CASE WHEN payment_type='CASHLESS' THEN amount_cents ELSE 0 END),0) AS cashless
         FROM utang_payments WHERE datetime >= ? AND datetime < ?`,
        bounds
      );
      if (!r) throw new Error("Missing repayment aggregate");
      const repayments = await db.getAllAsync<{ customer_id: number; customer_name: string; amount_cents: number; payment_type: Payment; datetime: string }>(
        `SELECT p.customer_id, c.name AS customer_name, p.amount_cents, p.payment_type, p.datetime
         FROM utang_payments p
         JOIN customers c ON c.id = p.customer_id
         WHERE p.datetime >= ? AND p.datetime < ? AND p.payment_type IN ('CASH', 'CASHLESS')
         ORDER BY p.datetime DESC, p.id ASC`,
        bounds
      );
      const collections: Collections = { cash_sales_cents: s.cash_cents, cashless_sales_cents: s.cashless_cents, cash_repayments_cents: r.cash, cashless_repayments_cents: r.cashless };
      data.collections = collections;
      data.repayments = repayments;
      break;
    }
    case "best_day": data.best_day = await bestDay(db, request); break;
    case "average_sales": data.average_sales = await averageSales(db, request); break;
    case "expense_breakdown": data.expense_breakdown = await expenseBreakdown(db, request); break;
    case "suppliers": data.suppliers = await suppliersQuery(db, request); break;
    case "restock_insight": data.restock = await restockInsight(db, request); break;
    case "stale_debt": data.stale_debt = await staleDebt(db, request); break;
    case "multiple_debts": data.multiple_debts = await multipleDebts(db); break;
    case "last_payment": data.last_payment = await lastPayment(db, request); break;
    case "overview":
      for (const topic of ["sales", "expenses", "purchases", "inventory", "low_stock", "debt", "collections"] as Intent[]) await queryOne(db, topic, request, data);
      break;
    case "profit": throw new Error("Profit is not a database query");
    default: throw new Error("Query not allowlisted");
  }
}

export async function queryRequest(db: ReadDb, request: Request): Promise<Data> {
  const safe = readOnlyDb(db);
  const data: Data = {};
  if (request.compareWith) {
    if (!request.intents.includes("sales")) throw new Error("Unsupported comparison intent");
    const s1 = await sales(safe, { ...request, range: request.range, compareWith: undefined });
    const s2 = await sales(safe, { ...request, range: request.compareWith, compareWith: undefined });
    const diff = s1.total_cents - s2.total_cents;
    const pct = s2.total_cents > 0
      ? Number((((s1.total_cents - s2.total_cents) / s2.total_cents) * 100).toFixed(1))
      : null;
    data.comparison = {
      intent: "sales",
      payment: request.payment,
      first: { range: request.range, total_cents: s1.total_cents, count: s1.count },
      second: { range: request.compareWith, total_cents: s2.total_cents, count: s2.count },
      difference_cents: diff,
      percent: pct,
      mode: request.comparisonMode ?? "full",
    };
  } else {
    for (const intent of request.intents) await queryOne(safe, intent, request, data);
  }
  // Fail closed on unusable/unsafe numeric DB results, not a misleading ₱0.
  function validate(value: unknown, key = "") {
    if (typeof value === "number" && (!Number.isFinite(value) || (key.endsWith("_cents") && !Number.isSafeInteger(value)))) throw new Error("Invalid database number");
    if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) validate(v, k);
  }
  validate(data);
  return data;
}
