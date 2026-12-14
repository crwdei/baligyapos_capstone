import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const orig = Module._load;
Module._load = function(n, p, m) { return (n.startsWith('expo-') || n.startsWith('react-native')) ? {} : orig.call(this, n, p, m); };
Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);

const { createNlpSession } = require('../src/services/nlp/index.ts');
const { SCHEMA_V1 } = require('../src/infra/schema_v1.ts');

export function createAuditFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA_V1);
  const migrations = fs.readFileSync('src/infra/db.ts', 'utf8');
  for (const pattern of [/ALTER TABLE transaction_items ADD COLUMN refunded_qty[^;]+;/, /ALTER TABLE utang_payments ADD COLUMN payment_type[^;]+;/]) {
    const match = migrations.match(pattern);
    if (match) try { db.exec(match[0]); } catch {}
  }

  const stamp = '2026-10-24T10:00:00.000Z';

  const product = (id, name, stock, reorder = 5, track = 1, active = 1, unit = 'pc') => 
    db.prepare("INSERT INTO products(id,name,pricing_mode,unit,selling_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,'FIXED',?,1000,?,?,?,?,?,?)").run(id, name, unit, stock, reorder, track, active, stamp, stamp);
  
  const customer = (id, name, balance) => 
    db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,?,?)').run(id, name, balance, stamp);
  
  const sale = (id, day, total, payment = 'CASH', status = 'COMPLETED', customerId = null, paid = 0) => 
    db.prepare('INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, `R-${id}`, `${day}T10:00:00.000Z`, day, total, total, payment, status, customerId, paid, stamp, stamp);
  
  const item = (id, tx, pid, qty, refunded = 0, unit = 'pc', price = 1000) => 
    db.prepare("INSERT INTO transaction_items(id,transaction_id,product_id,product_name_snapshot,qty,refunded_qty,unit,unit_price_cents,line_total_cents,created_at) VALUES (?,?,?,(SELECT name FROM products WHERE id=?),?,?,?,?,?,?)").run(id, tx, pid, pid, qty, refunded, unit, price, qty * price, stamp);
  
  const pay = (customerId, tx, amount, dtStr, type = 'CASH') => 
    db.prepare('INSERT INTO utang_payments(customer_id,transaction_id,amount_cents,datetime,payment_type,created_at) VALUES (?,?,?,?,?,?)').run(customerId, tx, amount, dtStr, type, dtStr);
  
  const exp = (id, cat, cents, day) => 
    db.prepare('INSERT INTO expenses(id,category,amount_cents,expense_date,created_at) VALUES (?,?,?,?,?)').run(id, cat, cents, day, stamp);
  
  const pur = (id, supp, cents, day) => 
    db.prepare("INSERT INTO purchases(id,product_name,qty,unit,total_cost_cents,grand_total_cents,supplier,purchase_date,created_at) VALUES (?,'Item',1,'pc',?,?,?,?,?)").run(id, cents, cents, supp, day, stamp);

  // Products
  product(1, 'Coke 1.5L', 10, 5, 1, 1);
  product(2, 'Coke Mismo', 15, 10, 1, 1);
  product(3, 'Lucky Me Pancit Canton', 2, 5, 1, 1);
  product(4, 'Sardinas 555', 20, 5, 1, 1);
  product(5, 'Magic Sarap', 50, 10, 1, 1);

  // Customers
  customer(1, 'Juan Cruz', 2000);
  customer(2, 'Juana Cruz', 9000);
  customer(3, 'Pedro Santos', 0);
  customer(4, 'Maria Clara', 5000);

  // Today (2026-10-24)
  sale(1, '2026-10-24', 6500, 'CASH', 'COMPLETED');
  sale(2, '2026-10-24', 4000, 'CASHLESS', 'COMPLETED');
  sale(3, '2026-10-24', 5000, 'UTANG', 'COMPLETED', 1, 0);
  sale(4, '2026-10-24', 10000, 'CASH', 'VOIDED'); // VOIDED - must be excluded
  sale(5, '2026-10-24', 2500, 'CASH', 'COMPLETED');

  // Items for today
  item(1, 1, 1, 5, 2, 'pc', 1300); // 5 qty, 2 refunded -> 3 net
  item(2, 2, 2, 4, 0, 'pc', 1000); // 4 qty
  item(3, 3, 3, 5, 0, 'pc', 1000); // 5 qty
  item(4, 4, 1, 10, 0, 'pc', 1000); // on VOIDED tx -> must not count in top sellers!
  item(5, 5, 4, 2.5, 0, 'pc', 1000);

  // Yesterday (2026-10-23)
  sale(6, '2026-10-23', 8000, 'CASH', 'COMPLETED');
  sale(7, '2026-10-23', 4000, 'CASHLESS', 'COMPLETED');
  sale(8, '2026-10-23', 15000, 'CASH', 'VOIDED'); // VOIDED

  item(6, 6, 1, 8, 0, 'pc', 1000);
  item(7, 7, 2, 4, 0, 'pc', 1000);

  // Earlier this week (2026-10-19 to 2026-10-24)
  // Thursday 2026-10-22
  sale(9, '2026-10-22', 15000, 'CASH', 'COMPLETED');
  item(8, 9, 3, 15, 0, 'pc', 1000);

  // Tuesday 2026-10-20
  sale(10, '2026-10-20', 10000, 'CASH', 'COMPLETED');
  sale(11, '2026-10-20', 5000, 'UTANG', 'COMPLETED', 2, 0);
  item(9, 10, 4, 10, 0, 'pc', 1000);
  item(10, 11, 2, 5, 0, 'pc', 1000);

  // Monday 2026-10-19
  sale(12, '2026-10-19', 10000, 'CASHLESS', 'COMPLETED');
  item(11, 12, 1, 10, 0, 'pc', 1000);

  // Last week (2026-10-12 to 2026-10-18)
  // Saturday 2026-10-17
  sale(13, '2026-10-17', 20000, 'CASH', 'COMPLETED');
  item(12, 13, 1, 20, 0, 'pc', 1000);

  // Thursday 2026-10-15
  sale(14, '2026-10-15', 15000, 'CASH', 'COMPLETED');
  item(13, 14, 2, 15, 0, 'pc', 1000);

  // Tuesday 2026-10-13
  sale(15, '2026-10-13', 15000, 'CASHLESS', 'COMPLETED');
  item(14, 15, 3, 15, 0, 'pc', 1000);

  // Earlier this month (Monday 2026-10-05)
  sale(16, '2026-10-05', 30000, 'CASH', 'COMPLETED');
  item(15, 16, 4, 30, 0, 'pc', 1000);

  // Last month (September 2026: 2026-09-01 to 2026-09-30)
  sale(17, '2026-09-10', 50000, 'CASH', 'COMPLETED');
  sale(18, '2026-09-25', 50000, 'CASHLESS', 'COMPLETED');
  item(16, 17, 1, 50, 0, 'pc', 1000);
  item(17, 18, 2, 50, 0, 'pc', 1000);

  // Repayments
  pay(1, 1, 2000, '2026-10-24T08:00:00.000Z', 'CASH');
  pay(2, 3, 3000, '2026-10-24T09:30:00.000Z', 'CASHLESS');
  pay(4, 6, 1000, '2026-10-23T15:00:00.000Z', 'CASHLESS');
  pay(1, 10, 5000, '2026-10-20T09:00:00.000Z', 'CASH');

  // Operating Expenses
  exp(1, 'Electricity', 15000, '2026-10-24');
  exp(2, 'Transportation', 5000, '2026-10-23');
  exp(3, 'Store Supplies', 3000, '2026-10-20');
  exp(4, 'Repair', 8000, '2026-10-15');
  exp(5, 'Rent', 50000, '2026-09-15');

  // Inventory Purchases (Kompra)
  pur(1, 'San Miguel Wholesale', 50000, '2026-10-24');
  pur(2, 'Universal Robina', 35000, '2026-10-23');
  pur(3, 'Mega Sardines Inc', 20000, '2026-10-14');
  pur(4, 'Coca-Cola Bottlers', 100000, '2026-09-20');

  db.exec('PRAGMA query_only=ON');

  const adapter = {
    async getAllAsync(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async getFirstAsync(sql, params = []) {
      return db.prepare(sql).get(...params) ?? null;
    }
  };

  return { db, adapter };
}

const f = createAuditFixture();
console.log("Audit fixture successfully created!");
console.log("Today completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, SUM(CASE WHEN payment_type='CASH' THEN total_cents ELSE 0 END) as cash, SUM(CASE WHEN payment_type='CASHLESS' THEN total_cents ELSE 0 END) as cashless, SUM(CASE WHEN payment_type='UTANG' THEN total_cents ELSE 0 END) as utang FROM transactions WHERE status='COMPLETED' AND sale_date='2026-10-24'").get());
console.log("Today voided transactions:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total FROM transactions WHERE status='VOIDED' AND sale_date='2026-10-24'").get());
console.log("Yesterday completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, SUM(CASE WHEN payment_type='CASH' THEN total_cents ELSE 0 END) as cash, SUM(CASE WHEN payment_type='CASHLESS' THEN total_cents ELSE 0 END) as cashless, SUM(CASE WHEN payment_type='UTANG' THEN total_cents ELSE 0 END) as utang FROM transactions WHERE status='COMPLETED' AND sale_date='2026-10-23'").get());
console.log("This week completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, COUNT(DISTINCT sale_date) as active_days FROM transactions WHERE status='COMPLETED' AND sale_date >= '2026-10-19' AND sale_date <= '2026-10-24'").get());
console.log("Last week completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, COUNT(DISTINCT sale_date) as active_days FROM transactions WHERE status='COMPLETED' AND sale_date >= '2026-10-12' AND sale_date <= '2026-10-18'").get());
console.log("This month completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, COUNT(DISTINCT sale_date) as active_days FROM transactions WHERE status='COMPLETED' AND sale_date >= '2026-10-01' AND sale_date <= '2026-10-24'").get());
console.log("Last month completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total, COUNT(DISTINCT sale_date) as active_days FROM transactions WHERE status='COMPLETED' AND sale_date >= '2026-09-01' AND sale_date <= '2026-09-30'").get());
console.log("All-time completed sales:", f.db.prepare("SELECT COUNT(*) as count, SUM(total_cents) as total FROM transactions WHERE status='COMPLETED'").get());
