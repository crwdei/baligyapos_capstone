import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ts = require('typescript');
const originalTs = Module._extensions['.ts'];
const originalLoad = Module._load;
Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);
Module._load = function (name, parent, main) {
  if (name.startsWith('expo-')) return {};
  return originalLoad.call(this, name, parent, main);
};
const { createNlpSession } = require('../src/services/nlp/index.ts');
const { parseComparisonDates, parseDates } = require('../src/services/nlp/dates.ts');
const { queryRequest } = require('../src/services/nlp/queries.ts');
const now = new Date(2026, 9, 24, 10);
const stamp = now.toISOString();
function fixture(extra = () => {}, empty = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(require('../src/infra/schema_v1.ts').SCHEMA_V1);
  const migrations = fs.readFileSync(path.join(root, 'src/infra/db.ts'), 'utf8');
  for (const pattern of [/ALTER TABLE transaction_items ADD COLUMN refunded_qty[^;]+;/, /ALTER TABLE utang_payments ADD COLUMN payment_type[^;]+;/]) {
    const sql = migrations.match(pattern)?.[0]; assert(sql); db.exec(sql);
  }
  const product = (id, name, stock, reorder = 5, track = 1, active = 1, unit = 'pc') => db.prepare("INSERT INTO products(id,name,pricing_mode,unit,selling_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,'FIXED',?,1000,?,?,?,?,?,?)").run(id, name, unit, stock, reorder, track, active, stamp, stamp);
  const customer = (id, name, balance) => db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,?,?)').run(id, name, balance, stamp);
  const sale = (id, day, total, payment = 'CASH', status = 'COMPLETED', customerId = null, paid = 0) => db.prepare('INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, `R-${id}`, stamp, day, total, total, payment, status, customerId, paid, stamp, stamp);
  const item = (id, tx, pid, qty, refunded = 0, unit = 'pc') => db.prepare("INSERT INTO transaction_items(id,transaction_id,product_id,product_name_snapshot,qty,refunded_qty,unit,unit_price_cents,line_total_cents,created_at) VALUES (?,?,?,(SELECT name FROM products WHERE id=?),?,?,?,1000,?,?)").run(id, tx, pid, pid, qty, refunded, unit, qty * 1000, stamp);
  const pay = (customerId, tx, amount, date, type = 'CASH') => db.prepare('INSERT INTO utang_payments(customer_id,transaction_id,amount_cents,datetime,payment_type,created_at) VALUES (?,?,?,?,?,?)').run(customerId, tx, amount, date.toISOString(), type, date.toISOString());
  if (!empty) {
    product(1, 'Soda 1L', 8); product(2, 'Soda 2L', 2, 3); product(3, 'Rice', 0, 5, 1, 1, 'kg');
    product(4, 'Service', 9999, 5, 0); product(5, 'Old Soda', -5, 5, 1, 0);
    customer(1, 'Juan Cruz', 2000); customer(2, 'Juan Dela Cruz', 0); customer(3, 'Juana Cruz', 9000);
    sale(1, '2026-10-24', 9000); sale(2, '2026-10-24', 4000, 'CASHLESS'); sale(3, '2026-10-24', 5000, 'UTANG', 'COMPLETED', 1, 3000);
    sale(4, '2026-10-24', 99000, 'CASH', 'VOIDED'); sale(5, '2026-10-23', 7000); sale(6, '2026-09-30', 8000, 'CASHLESS');
    sale(7, '2026-10-24', 0); sale(8, '2026-10-01', 9000, 'UTANG', 'COMPLETED', 3);
    item(1, 1, 1, 10); item(2, 2, 2, 3, 1); item(3, 3, 3, 5, 0, 'kg'); item(4, 4, 2, 99); item(5, 5, 2, 7); item(6, 7, 2, 4, 4);
    pay(1, 3, 1000, new Date(2026, 9, 24, 0)); pay(1, 3, 2000, new Date(2026, 9, 24, 23, 59, 59, 999), 'CASHLESS'); pay(1, 3, 400, new Date(2026, 9, 23, 23, 59, 59, 999), 'CASH');
  }
  extra({ db, product, customer, sale, item, pay });
  db.exec('PRAGMA query_only=ON');
  let reads = 0;
  const adapter = {
    async getFirstAsync(sql, params = []) { reads++; return db.prepare(sql).get(...params) ?? null; },
    async getAllAsync(sql, params = []) { reads++; return db.prepare(sql).all(...params); },
  };
  const snapshot = () => JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
  return { db, adapter, snapshot, reads: () => reads };
}
let checks = 0;
const failures = [];
const counts = {};
async function test(group, name, fn) {
  checks++; counts[group] = (counts[group] ?? 0) + 1;
  try { await fn(); } catch (error) { failures.push({ group, name, message: error.message }); }
}
const ask = (f, text) => createNlpSession().ask(f.adapter, text, now);
async function benchmark(output) {
  const { corpus } = await import('./nlp-corpus.mjs');
  const results = {};
  for (const [name, empty, large] of [['seeded', false, false], ['empty', true, false], ['large', false, true]]) {
    const f = fixture(({ product, customer }) => { if (large) for (let id = 10; id < 3010; id++) { product(id, `Product ${id}`, 1); customer(id, `Customer ${id}`, 100); } }, empty);
    const before = f.snapshot();
    for (const row of corpus) await ask(f, row.text);
    const samples = [];
    for (let pass = 0; pass < 3; pass++) for (const row of corpus) {
      const a = await ask(f, row.text); assert.notEqual(a.kind, 'error', row.text);
      const t = a.timings; samples.push({ parse: t.parseMs, retrieval: t.retrievalMs, format: t.formatMs, total: t.parseMs + t.retrievalMs + t.formatMs });
    }
    const summary = { samples: samples.length };
    for (const key of ['parse', 'retrieval', 'format', 'total']) {
      const values = samples.map(s => s[key]).sort((a, b) => a - b);
      summary[key] = { median_ms: values[Math.floor(values.length / 2)], p95_ms: values[Math.ceil(values.length * .95) - 1], max_ms: values.at(-1) };
    }
    assert.equal(f.snapshot(), before); results[name] = summary; f.db.close();
  }
  const data = { environment: { platform: process.platform, node: process.version, cpu: os.cpus()[0]?.model, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, runtime: 'host Node DatabaseSync :memory:, NOT Android' }, benchmarks: results };
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + '\n'); console.log(JSON.stringify(data, null, 2));
}
try {
  const benchIndex = process.argv.indexOf('--benchmark');
  if (benchIndex >= 0) await benchmark(process.argv[benchIndex + 1]);
  else {
    const f = fixture(); const before = f.snapshot();
    for (const [text, first, second] of [
      ['sales today vs yesterday', 18000, 7000], ["today's sales versus yesterday's", 18000, 7000],
      ['sales this week vs last week', 25000, 0], ['sales this month vs last month', 34000, 8000],
      ['halin karon batok gahapon', 18000, 7000], ['benta ngayon kumpara kahapon', 18000, 7000],
    ]) await test('sales', text, async () => { const a = await ask(f, text); assert.equal(a.kind, 'answer', a.text); const c = a.data.comparison; assert.equal(c.first.total_cents, first); assert.equal(c.second.total_cents, second); assert.equal(c.difference_cents, first - second); });
    await test('sales', 'exact requested conversation (via clarification)', async () => {
      const s = createNlpSession();
      const q = await s.ask(f.adapter, 'Pila atong kita karon?', now);
      assert.equal(q.kind, 'clarification');
      const a = await s.ask(f.adapter, 'sales', now);
      assert.equal(a.kind, 'answer', a.text);
      assert.equal(a.data.sales.total_cents, 18000);
      assert.equal((await s.ask(f.adapter, 'Unya gahapon?', now)).data.sales.total_cents, 7000);
      const higher = await s.ask(f.adapter, 'Asa mas dako?', now); assert.equal(higher.data.comparison.first.total_cents, 18000);
      const diff = await s.ask(f.adapter, 'Pila ang difference?', now); assert.equal(diff.data.comparison.difference_cents, 11000);
      const pct = await s.ask(f.adapter, 'Pila ka percent?', now); assert.equal(pct.data.comparison.percent, 157.1);
    });
    await test('sales', 'exact requested conversation (direct sales)', async () => {
      const s = createNlpSession();
      const a = await s.ask(f.adapter, 'Pila atong sales karon?', now);
      assert.equal(a.kind, 'answer', a.text);
      assert.equal(a.data.sales.total_cents, 18000);
      assert.equal((await s.ask(f.adapter, 'Unya gahapon?', now)).data.sales.total_cents, 7000);
      const higher = await s.ask(f.adapter, 'Asa mas dako?', now); assert.equal(higher.data.comparison.first.total_cents, 18000);
      const diff = await s.ask(f.adapter, 'Pila ang difference?', now); assert.equal(diff.data.comparison.difference_cents, 11000);
      const pct = await s.ask(f.adapter, 'Pila ka percent?', now); assert.equal(pct.data.comparison.percent, 157.1);
    });
    for (const text of ['compare profit today vs yesterday', 'sales and expenses today vs yesterday', 'not sales today vs yesterday', 'sales excluding credit today vs yesterday', 'sales today vs yesterday and weather', 'expenses today vs yesterday', 'sales 2026-02-30 vs 2026-10-23', 'sales 2026-10-25 vs 2026-10-23', 'sales today vs yesterday last 30 days', 'sales 50 today vs yesterday']) await test('sales', `scope guard ${text}`, async () => { const reads = f.reads(); const a = await ask(f, text); assert.notEqual(a.kind, 'answer', a.text); assert.equal(f.reads(), reads); });
    for (const text of ['Asa mas dako?', 'Pila ang difference?', 'Pila ka percent?', 'today vs yesterday']) await test('sales', `no context ${text}`, async () => assert.notEqual((await ask(f, text)).kind, 'answer'));
    for (const topic of ['expenses', 'inventory', 'weather', 'profit', 'sales of Nobody', 'sales tomorrow']) await test('sales', `topic invalidation ${topic}`, async () => { const s = createNlpSession(); await s.ask(f.adapter, 'sales today vs yesterday', now); await s.ask(f.adapter, topic, now); assert.notEqual((await s.ask(f.adapter, 'Pila ang difference?', now)).kind, 'answer'); });
    await test('sales', 'payment filter retained for comparison follow-ups', async () => { const s = createNlpSession(); await s.ask(f.adapter, 'cashless sales today', now); await s.ask(f.adapter, 'Unya gahapon?', now); const c = (await s.ask(f.adapter, 'Pila ang difference?', now)).data.comparison; assert.equal(c.payment, 'CASHLESS'); assert.equal(c.first.total_cents, 4000); assert.equal(c.second.total_cents, 0); });
    await test('sales', 'new payment scope invalidates comparison pair', async () => { const s = createNlpSession(); await s.ask(f.adapter, 'cash sales today', now); await s.ask(f.adapter, 'cashless sales yesterday', now); assert.notEqual((await s.ask(f.adapter, 'Pila ang difference?', now)).kind, 'answer'); });
    for (const mode of ['expire', 'reset', 'backward', 'rollover']) await test('sales', `expire pair ${mode}`, async () => { const s = createNlpSession(); await s.ask(f.adapter, 'sales today vs yesterday', now); if (mode === 'reset') s.reset(); const date = mode === 'expire' ? new Date(now.getTime() + 300001) : mode === 'backward' ? new Date(now.getTime() - 1) : mode === 'rollover' ? new Date(2026, 9, 25) : now; assert.notEqual((await s.ask(f.adapter, 'Pila ka percent?', date)).kind, 'answer'); });
    await test('sales', 'date-only after comparison drops comparison', async () => { const s = createNlpSession(); await s.ask(f.adapter, 'sales today vs yesterday', now); const a = await s.ask(f.adapter, 'Unya last month?', now); assert.equal(a.kind, 'answer'); assert.equal(a.data.comparison, undefined); assert.equal(a.data.sales.total_cents, 8000); });
    for (const [text, from, to] of [['sales this week vs last week', '2026-10-19', '2026-10-12'], ['sales this month vs last month', '2026-10-01', '2026-09-01']]) await test('sales', `periods ${text}`, () => { const c = parseComparisonDates(text, now); assert.equal(c.first.from, from); assert.equal(c.second.from, to); });
    await test('sales', 'January, leap-month and Monday boundaries', () => { const c = parseComparisonDates('sales this month vs last month', new Date(2024, 2, 1)); assert.deepEqual(c.second, { from: '2024-02-01', to: '2024-02-29' }); assert.equal(parseComparisonDates('sales this week vs last week', new Date(2026, 0, 5)).second.from, '2025-12-29'); assert.equal(parseDates('last 7 days', now).range.from, '2026-10-18'); });
    await test('sales', 'highest completed recorded day', async () => { const a = await ask(f, 'highest sales recorded day this week'); assert.equal(a.kind, 'answer', a.text); assert.equal(a.data.best_day.day, '2026-10-24'); assert.equal(a.data.best_day.total_cents, 18000); });
    await test('sales', 'averages explicit calendar and receipt days', async () => { const a = await ask(f, 'average daily sales this week'); assert.equal(a.kind, 'answer'); assert.deepEqual(a.data.average_sales, { total_cents: 25000, count: 5, calendar_days: 6, active_days: 2, per_calendar_day_cents: 4167, per_active_day_cents: 12500 }); });
    await test('sales', 'zero records and zero-value receipt differ', async () => { const e = fixture(({ sale }) => sale(1, '2026-10-24', 0), true); try { const a = await ask(e, 'sales today vs yesterday'); assert.equal(a.data.comparison.first.count, 1); assert.equal(a.data.comparison.second.count, 0); assert.equal(a.data.comparison.percent, null); assert.match(a.text, /no recorded|walay narekord|walang narekord/i); assert.match(a.text, /cannot calculate|dili makwenta|hindi makwenta/i); } finally { e.db.close(); } });
    await test('sales', 'query dispatcher cannot relabel expenses as sales comparison', async () => assert.rejects(() => queryRequest(f.adapter, { intents: ['expenses'], range: { from: '2026-10-24', to: '2026-10-24' }, compareWith: { from: '2026-10-23', to: '2026-10-23' }, language: 'en' })));
    await test('sales', 'comparison DB failure not zero', async () => { const broken = { async getFirstAsync() { throw Error('SQLITE_BUSY'); }, async getAllAsync() { throw Error('SQLITE_BUSY'); } }; const a = await createNlpSession().ask(broken, 'sales today vs yesterday', now); assert.equal(a.kind, 'error'); assert.equal(a.data, undefined); });
    // INCREMENT 2: Inventory Intelligence
    await test('inventory', 'highest-stock products', async () => {
      const a = await ask(f, 'highest stock products');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.inventory.products[0].name, 'Soda 1L');
      assert.equal(a.data.inventory.products[0].current_stock, 8);
    });
    await test('inventory', 'lowest-stock products', async () => {
      const a = await ask(f, 'lowest stock products');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.inventory.products[0].name, 'Rice');
      assert.equal(a.data.inventory.products[0].current_stock, 0);
    });
    await test('inventory', 'out of stock products', async () => {
      const a = await ask(f, 'out of stock products');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.low_stock.count, 1);
      assert.equal(a.data.low_stock.products[0].name, 'Rice');
      assert.equal(a.data.low_stock.products[0].current_stock, 0);
    });
    await test('inventory', 'products at or below reorder level', async () => {
      const a = await ask(f, 'low stock products');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.low_stock.count, 2);
      const names = a.data.low_stock.products.map(p => p.name);
      assert(names.includes('Rice'));
      assert(names.includes('Soda 2L'));
    });
    await test('inventory', 'active products count vs tracked units', async () => {
      const a = await ask(f, 'inventory');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.inventory.count, 4); // Soda 1L, Soda 2L, Rice, Service (active)
      assert.equal(a.data.inventory.total_units, 10); // 8 + 2 + 0 (tracked only; excludes Service)
      assert.equal(a.data.inventory.untracked_count, 1); // Service is untracked
      assert.match(a.text, /untracked|hindi sinusubaybayan|dili gi-track/i);
    });
    await test('inventory', 'restocking priorities', async () => {
      const a = await ask(f, 'Unsa akong unahon og kompra?');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.restock.products.length, 2);
      assert.equal(a.data.restock.products[0].name, 'Soda 2L'); // sold 7 net, stock 2
      assert.equal(a.data.restock.products[1].name, 'Rice'); // sold 5 net, stock 0
      assert.match(a.text, /recorded sales|reorder/i);
    });
    await test('inventory', 'multi-turn inventory conversation', async () => {
      const s = createNlpSession();
      const t1 = await s.ask(f.adapter, 'Unsa akong low stock?', now);
      assert.equal(t1.kind, 'answer');
      assert.equal(t1.data.low_stock.products.length, 2);

      const t2 = await s.ask(f.adapter, 'Kinsa ana ang pinakahalin?', now);
      assert.equal(t2.kind, 'answer');
      assert.equal(t2.data.top_sellers[0].id, 2); // Soda 2L sold 7
      assert.equal(t2.data.top_sellers[1].id, 3); // Rice sold 5

      const t3 = await s.ask(f.adapter, 'Pila ilang nahabilin?', now);
      assert.equal(t3.kind, 'answer');
      assert.equal(t3.data.inventory.products.length, 2);
      assert.equal(t3.data.inventory.products[0].id, 2);
      assert.equal(t3.data.inventory.products[0].current_stock, 2);
      assert.equal(t3.data.inventory.products[1].id, 3);
      assert.equal(t3.data.inventory.products[1].current_stock, 0);
    });
    await test('inventory', 'inactive and untracked excluded from restock', async () => {
      const a = await ask(f, 'Which products should I restock?');
      const ids = a.data.restock.products.map(p => p.id);
      assert(!ids.includes(4)); // Service is untracked
      assert(!ids.includes(5)); // Old Soda is inactive
    });
    await test('inventory', 'negative stock handled safely', async () => {
      const e = fixture(({ product }) => product(99, 'Negative Item', -3, 5, 1, 1), true);
      try {
        const a = await createNlpSession().ask(e.adapter, 'low stock products', now);
        assert.equal(a.kind, 'answer');
        assert.equal(a.data.low_stock.products[0].current_stock, -3);
      } finally { e.db.close(); }
    });
    await test('inventory', 'unsupported historical stock snapshots rejected', async () => {
      const reads = f.reads();
      const a = await ask(f, 'stock yesterday');
      assert.notEqual(a.kind, 'answer');
      assert.equal(f.reads(), reads);
    });
    await test('inventory', 'inventory pagination next/prev', async () => {
      const e = fixture(({ product }) => {
        for (let i = 10; i <= 25; i++) product(i, `Prod ${i}`, 5, 2, 1, 1);
      }, true);
      try {
        const s = createNlpSession();
        const p1 = await s.ask(e.adapter, 'inventory', now);
        assert.equal(p1.kind, 'answer');
        assert.equal(p1.data.inventory.page, 1);
        assert.equal(p1.data.inventory.totalPages, 2);
        assert.equal(p1.data.inventory.products.length, 10);

        const p2 = await s.ask(e.adapter, 'next', now);
        assert.equal(p2.kind, 'answer');
        assert.equal(p2.data.inventory.page, 2);
        assert.equal(p2.data.inventory.products.length, 6);

        const prev = await s.ask(e.adapter, 'previous', now);
        assert.equal(prev.kind, 'answer');
        assert.equal(prev.data.inventory.page, 1);
      } finally { e.db.close(); }
    });
    // INCREMENT 3: Advanced Utang Intelligence
    await test('debt', 'largest outstanding customer balances', async () => {
      const a = await ask(f, 'Kinsa pinakadako og utang?');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.debt.customers[0].name, 'Juana Cruz');
      assert.equal(a.data.debt.customers[0].balance_cents, 9000);
    });
    await test('debt', 'oldest remaining unpaid credit receipt', async () => {
      const a = await ask(f, 'oldest debt');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.oldest_debt.receipt_no, 'R-8');
      assert.equal(a.data.oldest_debt.customer_name, 'Juana Cruz');
      assert.equal(a.data.oldest_debt.remaining_cents, 9000);
    });
    await test('debt', 'total repayments today', async () => {
      const a = await ask(f, 'Pila akong nakolekta nga utang karon?');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.collections.cash_repayments_cents, 1000);
      assert.equal(a.data.collections.cashless_repayments_cents, 2000);
      assert.match(a.text, /CASH (?:utang repayments|nga bayad sa utang): ₱10\.00/);
    });
    await test('debt', 'who paid yesterday', async () => {
      const a = await ask(f, 'Kinsa nibayad gahapon?');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.repayments.length, 1);
      assert.equal(a.data.repayments[0].customer_name, 'Juan Cruz');
      assert.equal(a.data.repayments[0].amount_cents, 400);
    });
    await test('debt', 'customers with no recent repayments', async () => {
      const a = await ask(f, 'Kinsa dugay na wala kabayad?');
      assert.equal(a.kind, 'answer');
      assert(a.data.stale_debt.customers.length >= 1);
      assert.equal(a.data.stale_debt.customers[0].name, 'Juana Cruz');
    });
    await test('debt', 'customer utang and follow-up last payment', async () => {
      const s = createNlpSession();
      const t1 = await s.ask(f.adapter, 'Pila pa ang utang ni Juan Cruz?', now);
      assert.equal(t1.kind, 'answer');
      assert.equal(t1.data.debt.customers[0].balance_cents, 2000);

      const t2 = await s.ask(f.adapter, 'Kanus-a siya last nibayad?', now);
      assert.equal(t2.kind, 'answer');
      assert.match(t2.text, /2026-10-24/);
    });
    await test('debt', 'customers with multiple outstanding receipts', async () => {
      const e = fixture(() => {}, true);
      const stamp = now.toISOString();
      e.db.exec('PRAGMA query_only=OFF');
      e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (1,'Multi Buyer',5000,?)").run(stamp);
      e.db.prepare("INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (10,'R-10',?,'2026-10-20',2000,0,2000,'UTANG','COMPLETED',1,0,?,?),(11,'R-11',?,'2026-10-22',3000,0,3000,'UTANG','COMPLETED',1,0,?,?)").run(stamp, stamp, stamp, stamp, stamp, stamp);
      e.db.exec('PRAGMA query_only=ON');
      try {
        const a = await createNlpSession().ask(e.adapter, 'customers with multiple unpaid receipts', now);
        assert.equal(a.kind, 'answer');
        assert.equal(a.data.multiple_debts.customers[0].name, 'Multi Buyer');
        assert.equal(a.data.multiple_debts.customers[0].receipt_count, 2);
      } finally { e.db.close(); }
    });
    await test('debt', 'stale debt pagination next/prev', async () => {
      const e = fixture(() => {}, true);
      const stamp = now.toISOString();
      e.db.exec('PRAGMA query_only=OFF');
      for (let i = 1; i <= 15; i++) {
        e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,500,?)").run(i, `Debtor ${i}`, stamp);
      }
      e.db.exec('PRAGMA query_only=ON');
      try {
        const s = createNlpSession();
        const p1 = await s.ask(e.adapter, 'Kinsa dugay na wala kabayad?', now);
        assert.equal(p1.data.stale_debt.page, 1);
        assert.equal(p1.data.stale_debt.totalPages, 2);
        assert.equal(p1.data.stale_debt.customers.length, 10);
        const p2 = await s.ask(e.adapter, 'next', now);
        assert.equal(p2.data.stale_debt.page, 2);
        assert.equal(p2.data.stale_debt.customers.length, 5);
        const prev = await s.ask(e.adapter, 'previous', now);
        assert.equal(prev.data.stale_debt.page, 1);
      } finally { e.db.close(); }
    });
    await test('debt', 'ambiguous customer name requests clarification', async () => {
      const a = await ask(f, 'utang ni Juan');
      assert.equal(a.kind, 'clarification');
      assert.equal(a.choices.length, 2);
    });
    await test('debt', 'fully paid receipt skipped in oldest debt (FIFO)', async () => {
      const e = fixture(() => {}, true);
      const stamp = now.toISOString();
      e.db.exec('PRAGMA query_only=OFF');
      e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (10,'FIFO Customer',1500,?)").run(stamp);
      e.db.prepare("INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (101,'R-101',?,'2026-10-01',1000,0,1000,'UTANG','COMPLETED',10,1000,?,?)").run(stamp, stamp, stamp);
      e.db.prepare("INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (102,'R-102',?,'2026-10-05',2000,0,2000,'UTANG','COMPLETED',10,500,?,?)").run(stamp, stamp, stamp);
      e.db.exec('PRAGMA query_only=ON');
      try {
        const a = await createNlpSession().ask(e.adapter, 'oldest debt', now);
        assert.equal(a.kind, 'answer');
        assert.equal(a.data.oldest_debt.receipt_no, 'R-102');
        assert.equal(a.data.oldest_debt.remaining_cents, 1500);
      } finally { e.db.close(); }
    });
    await test('debt', 'customer with no payment history returns explanation', async () => {
      const e = fixture(() => {}, true);
      const stamp = now.toISOString();
      e.db.exec('PRAGMA query_only=OFF');
      e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (20,'No Pay Customer',3000,?)").run(stamp);
      e.db.exec('PRAGMA query_only=ON');
      try {
        const s = createNlpSession();
        const t1 = await s.ask(e.adapter, 'utang ni No Pay Customer', now);
        assert.equal(t1.kind, 'answer');
        const t2 = await s.ask(e.adapter, 'Kanus-a siya last nibayad?', now);
        assert.equal(t2.kind, 'answer');
        assert.equal(t2.data.last_payment.last_payment_date, null);
        assert.match(t2.text, /No recorded payment/);
      } finally { e.db.close(); }
    });
    await test('debt', 'credit sales does not return customer outstanding balance', async () => {
      const a = await ask(f, 'credit sales today');
      assert.equal(a.kind, 'answer');
      assert.equal(a.data.sales.credit_cents, 5000); // ₱50.00 credit sale today, not total customer balance (₱110.00)
    });
    await test('safety', 'fixture unchanged', () => assert.equal(f.snapshot(), before)); f.db.close();
    console.log(JSON.stringify({ checks, passed: checks - failures.length, failed: failures.length, skipped: 0, groups: counts, failures }, null, 2)); if (failures.length) process.exitCode = 1;
  }
} finally {
  Module._load = originalLoad; if (originalTs) Module._extensions['.ts'] = originalTs; else delete Module._extensions['.ts'];
}
