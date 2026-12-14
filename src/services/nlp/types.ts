export type Language = "en" | "tl" | "ceb";
export type Intent = "sales" | "inventory" | "low_stock" | "debt" | "expenses" | "purchases" | "top_sellers" | "overview" | "collections" | "profit" | "credit_transactions" | "oldest_debt"
  | "best_day" | "average_sales" | "expense_breakdown" | "suppliers" | "restock_insight" | "stale_debt" | "multiple_debts" | "last_payment";
export type Comparable = "sales" | "expenses" | "purchases";
export type TimeOfDay = "morning" | "afternoon" | "evening" | "early_morning" | "earlier";
export type DateRange = { from: string; to: string; timeOfDay?: TimeOfDay };
export type Entity = { id: number; name: string; barcode?: string | null };
export type EntityRef = { type: "product" | "customer"; id: number };
export type Payment = "CASH" | "CASHLESS" | "UTANG";
export type Detection = {
  kind: "request" | "clarification" | "unsupported" | "rejected";
  intents: Intent[];
  score: number; // Ranking weight, NOT a calibrated probability.
  reason?: string;
};
export type DateParse = { kind: "ok" | "clarification"; range?: DateRange; explicit: boolean; allTime?: boolean; reason?: string };
export type Request = {
  intents: Intent[];
  range: DateRange;
  explicitRange?: boolean;
  language: Language;
  entity?: EntityRef;
  payment?: Payment;
  onlyOut?: boolean;
  highestStock?: boolean;
  lowestStock?: boolean;
  productIds?: number[];
  allTime?: boolean;
  page?: number;
  pageSize?: number;
  oldestDebt?: boolean;
  compareWith?: DateRange;
  comparisonMode?: "diff" | "percent" | "which_higher" | "full";
};
export type Sales = { total_cents: number; cash_cents: number; cashless_cents: number; credit_cents: number; count: number };
export type Stock = { id: number; name: string; current_stock: number; unit: string; track_stock: number; reorder_level: number };
export type OldestDebt = {
  transaction_id: number;
  receipt_no: string;
  customer_id: number | null;
  customer_name: string;
  total_cents: number;
  paid_cents: number;
  remaining_cents: number;
  sale_date: string;
  datetime: string;
  customer_total_balance_cents: number;
  last_payment_date: string | null;
};
export type Debt = {
  total_cents: number;
  count: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  customers: { id: number; name: string; balance_cents: number }[];
  oldest?: OldestDebt | null;
};
export type CreditBorrower = {
  customer_id: number | null;
  customer_name: string;
  total_borrowed_cents: number;
  tx_count: number;
  current_balance_cents: number;
};
export type CreditTransactionsData = {
  total_cents: number;
  tx_count: number;
  customer_count: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  customers: CreditBorrower[];
};
export type ComparisonSide = { range: DateRange; total_cents: number; count: number };
export type Comparison = { intent: Comparable; payment?: Payment; first: ComparisonSide; second: ComparisonSide; difference_cents: number; percent: number | null; mode?: "diff" | "percent" | "which_higher" | "full" };
export type Paged = { count: number; total_cents: number; page: number; pageSize: number; totalPages: number };
export type RepaymentEntry = { customer_id: number; customer_name: string; amount_cents: number; payment_type: Payment; datetime: string };
export type Collections = {
  cash_sales_cents: number;
  cashless_sales_cents: number;
  cash_repayments_cents: number;
  cashless_repayments_cents: number;
};
export type Data = {
  sales?: Sales;
  inventory?: { count: number; total_units?: number; untracked_count?: number; page?: number; pageSize?: number; totalPages?: number; products: Stock[] };
  low_stock?: { count: number; total_units?: number; untracked_count?: number; page?: number; pageSize?: number; totalPages?: number; products: Stock[] };
  debt?: Debt;
  expenses?: { total_cents: number };
  purchases?: { total_cents: number };
  top_sellers?: { id: number; name: string; qty: number; unit: string }[];
  collections?: Collections;
  credit_transactions?: CreditTransactionsData;
  oldest_debt?: OldestDebt | null;
  comparison?: Comparison;
  best_day?: { day: string; total_cents: number; count: number } | null;
  average_sales?: { total_cents: number; count: number; calendar_days: number; active_days: number; per_calendar_day_cents: number; per_active_day_cents: number | null };
  expense_breakdown?: { total_cents: number; categories: { category: string; total_cents: number; count: number }[] };
  suppliers?: { total_cents: number; group_count: number; suppliers: { supplier: string | null; total_cents: number; count: number; last_date: string }[] };
  restock?: { window: DateRange; products: { id: number; name: string; current_stock: number; reorder_level: number; unit: string; sold_qty: number }[] };
  stale_debt?: Paged & { days: number; since: string; customers: { id: number; name: string; balance_cents: number; last_payment_date: string | null }[] };
  multiple_debts?: { count: number; customers: { id: number; name: string; balance_cents: number; receipt_count: number }[] };
  last_payment?: { customer_id: number; customer_name: string; last_payment_date: string | null; last_amount_cents?: number };
  repayments?: RepaymentEntry[];
};
export type Answer = {
  kind: "answer" | "clarification" | "unsupported" | "rejected" | "limitation" | "not_found" | "error";
  text: string;
  request?: Request;
  data?: Data;
  choices?: { id: number; name: string }[];
  timings: { parseMs: number; retrievalMs: number; formatMs: number };
};
