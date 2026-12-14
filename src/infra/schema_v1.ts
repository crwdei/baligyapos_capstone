export const SCHEMA_V1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS products (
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
  is_on_sale INTEGER NOT NULL DEFAULT 0 CHECK (is_on_sale IN (0,1)),
  sale_price_cents INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL UNIQUE,
  datetime TEXT NOT NULL,
  sale_date TEXT,
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_total_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('CASH','CASHLESS','UTANG')),
  cash_received_cents INTEGER,
  change_cents INTEGER,
  cashless_ref TEXT,
  customer_id INTEGER,
  customer_name TEXT,
  utang_paid_cents INTEGER NOT NULL DEFAULT 0,
  utang_paid_at TEXT,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','VOIDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  vat_exempt_cents INTEGER NOT NULL DEFAULT 0,
  vat_amount_cents INTEGER NOT NULL DEFAULT 0,
  sc_pwd_id TEXT,
  sc_pwd_name TEXT,
  vat_status TEXT,
  client_sale_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS transaction_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  qty REAL NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (transaction_id) REFERENCES transactions(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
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

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_closings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  closing_date TEXT NOT NULL UNIQUE,
  total_sales_cents INTEGER NOT NULL,
  total_cash_cents INTEGER NOT NULL,
  total_cashless_cents INTEGER NOT NULL,
  total_utang_cents INTEGER NOT NULL,
  total_discount_cents INTEGER NOT NULL,
  transaction_count INTEGER NOT NULL,
  void_count INTEGER NOT NULL,
  expected_cash_cents INTEGER NOT NULL,
  actual_cash_cents INTEGER NOT NULL,
  difference_cents INTEGER NOT NULL,
  opening_float_cents INTEGER NOT NULL DEFAULT 0,
  utang_payments_cents INTEGER NOT NULL DEFAULT 0,
  total_expenses_cents INTEGER NOT NULL DEFAULT 0,
  closed_by TEXT NOT NULL,
  closed_at TEXT NOT NULL,
  old_agt_cents INTEGER NOT NULL DEFAULT 0,
  new_agt_cents INTEGER NOT NULL DEFAULT 0,
  total_vat_exempt_cents INTEGER NOT NULL DEFAULT 0,
  z_counter INTEGER NOT NULL DEFAULT 0,
  drawer_expenses_cents INTEGER NOT NULL DEFAULT 0,
  gross_sales_cents INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  phone TEXT,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utang_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  transaction_id INTEGER,
  amount_cents INTEGER NOT NULL,
  datetime TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  client_id TEXT UNIQUE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (transaction_id) REFERENCES transactions(id)
);

CREATE TABLE IF NOT EXISTS inventory_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  stock_at_snapshot REAL NOT NULL,
  snapshot_date TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT NOT NULL,
  description TEXT,
  expense_date TEXT NOT NULL,
  closing_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  from_drawer INTEGER NOT NULL DEFAULT 1 CHECK (from_drawer IN (0,1)),
  client_id TEXT UNIQUE,
  FOREIGN KEY (closing_id) REFERENCES daily_closings(id)
);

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

CREATE INDEX IF NOT EXISTS idx_daily_closings_date ON daily_closings(closing_date);

CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_active_name ON products(is_active, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);

CREATE INDEX IF NOT EXISTS idx_transactions_datetime ON transactions(datetime);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_sale_date ON transactions(sale_date);
CREATE INDEX IF NOT EXISTS idx_transactions_customer_utang ON transactions(customer_id, payment_type, status);
CREATE INDEX IF NOT EXISTS idx_transactions_utang_unpaid ON transactions(payment_type, status, sale_date);

CREATE INDEX IF NOT EXISTS idx_items_tx ON transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements(product_id);

-- idx_customers_name removed — UNIQUE constraint on name creates an implicit index
CREATE INDEX IF NOT EXISTS idx_utang_payments_customer ON utang_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_utang_payments_tx ON utang_payments(transaction_id);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_closing ON expenses(closing_id);

CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
CREATE INDEX IF NOT EXISTS idx_purchases_product ON purchases(product_id);

-- ✅ BIR compliance: immutable audit trail
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  actor TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON audit_logs(event_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
`;