import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { auditCorpus } from './fixtures/phase2d_everyday_corpus.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ts = require('typescript');
const originalLoad = Module._load;
Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);
Module._load = function (name, parent, main) {
  if (name.startsWith('expo-') || name.startsWith('react-native')) return {};
  return originalLoad.call(this, name, parent, main);
};

const { createNlpSession } = require('../src/services/nlp/index.ts');

export function fixture(extra = () => {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(require('../src/infra/schema_v1.ts').SCHEMA_V1);
  const migrations = fs.readFileSync(path.join(root, 'src/infra/db.ts'), 'utf8');
  for (const pattern of [/ALTER TABLE transaction_items ADD COLUMN refunded_qty[^;]+;/, /ALTER TABLE utang_payments ADD COLUMN payment_type[^;]+;/]) {
    const match = migrations.match(pattern);
    if (match) try { db.exec(match[0]); } catch {}
  }

  const now = new Date(2026, 9, 24, 10);
  const stamp = now.toISOString();

  const product = (id, name, stock, reorder = 5, track = 1, active = 1, unit = 'pc') => db.prepare("INSERT INTO products(id,name,pricing_mode,unit,selling_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,'FIXED',?,1000,?,?,?,?,?,?)").run(id, name, unit, stock, reorder, track, active, stamp, stamp);
  const customer = (id, name, balance) => db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,?,?)').run(id, name, balance, stamp);
  const sale = (id, day, total, payment = 'CASH', status = 'COMPLETED', customerId = null, paid = 0) => db.prepare('INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, `R-${id}`, stamp, day, total, total, payment, status, customerId, paid, stamp, stamp);
  const item = (id, tx, pid, qty, refunded = 0, unit = 'pc') => db.prepare("INSERT INTO transaction_items(id,transaction_id,product_id,product_name_snapshot,qty,refunded_qty,unit,unit_price_cents,line_total_cents,created_at) VALUES (?,?,?,(SELECT name FROM products WHERE id=?),?,?,?,1000,?,?)").run(id, tx, pid, pid, qty, refunded, unit, qty * 1000, stamp);
  const pay = (customerId, tx, amount, date, type = 'CASH') => db.prepare('INSERT INTO utang_payments(customer_id,transaction_id,amount_cents,datetime,payment_type,created_at) VALUES (?,?,?,?,?,?)').run(customerId, tx, amount, date.toISOString(), type, date.toISOString());
  const exp = (id, cat, cents, day) => db.prepare('INSERT INTO expenses(id,category,amount_cents,expense_date,created_at) VALUES (?,?,?,?,?)').run(id, cat, cents, day, stamp);
  const pur = (id, supp, cents, day) => db.prepare("INSERT INTO purchases(id,product_name,qty,unit,total_cost_cents,grand_total_cents,supplier,purchase_date,created_at) VALUES (?,'Item',1,'pc',?,?,?,?,?)").run(id, cents, cents, supp, day, stamp);

  product(1, 'Coke 1.5L', 5, 10, 1, 1);
  product(2, 'Coke Mismo', 15, 10, 1, 1);
  product(3, 'Lucky Me Pancit Canton', 2, 5, 1, 1);
  product(4, 'Sardinas 555', 20, 5, 1, 1);
  product(5, 'Untracked Candy', 999, 5, 0, 1);

  customer(1, 'Juan Cruz', 2000);
  customer(2, 'Juana Cruz', 9000);
  customer(3, 'Pedro Santos', 0);

  sale(1, '2026-10-24', 6500, 'CASH');
  sale(2, '2026-10-24', 4000, 'CASHLESS');
  sale(3, '2026-10-24', 5000, 'UTANG', 'COMPLETED', 1, 0);
  sale(4, '2026-10-23', 8000, 'CASH');
  sale(5, '2026-10-20', 10000, 'CASH');

  item(1, 1, 1, 1);
  item(2, 2, 2, 2);
  item(3, 3, 3, 2);
  item(4, 4, 1, 1);

  exp(1, 'Electricity', 15000, '2026-10-24');
  exp(2, 'Transportation', 5000, '2026-10-23');

  pur(1, 'San Miguel Wholesale', 50000, '2026-10-24');
  pur(2, 'Universal Robina', 35000, '2026-10-23');

  pay(1, 1, 2000, new Date(2026, 9, 24, 8), 'CASH');
  pay(2, 4, 1000, new Date(2026, 9, 23, 15), 'CASHLESS');

  extra({ db, product, customer, sale, item, pay, exp, pur });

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

async function runAudit() {
  const f = fixture();
  const now = new Date('2026-10-24T12:00:00.000Z');
  const results = [];

  for (const item of auditCorpus) {
    const session = createNlpSession();
    let response;
    let trace = [];

    try {
      if (item.context) {
        // Execute context step(s)
        if (item.context === 'sales today') {
          await session.ask(f.adapter, 'sales today', now);
        } else if (item.context === 'sales today vs yesterday') {
          await session.ask(f.adapter, 'sales today', now);
          await session.ask(f.adapter, 'sales yesterday', now);
        } else if (item.context === 'low stock') {
          await session.ask(f.adapter, 'low stock', now);
        } else if (item.context === 'low stock top sellers') {
          await session.ask(f.adapter, 'low stock', now);
          await session.ask(f.adapter, 'Kinsa ana ang pinakahalin?', now);
        } else if (item.context === 'inventory page 1') {
          await session.ask(f.adapter, 'inventory', now);
        } else if (item.context === 'inventory page 2') {
          await session.ask(f.adapter, 'inventory', now);
          await session.ask(f.adapter, 'next', now);
        } else if (item.context === 'utang ni Juan Cruz') {
          await session.ask(f.adapter, 'utang ni Juan Cruz', now);
        } else if (item.context === 'Juan Cruz payment') {
          await session.ask(f.adapter, 'utang ni Juan Cruz', now);
          await session.ask(f.adapter, 'Kanus-a siya last nibayad?', now);
        } else if (item.context === 'Coke ambiguous') {
          await session.ask(f.adapter, 'Naa pay Coke?', now);
        }
      }

      response = await session.ask(f.adapter, item.text, now);

      let classification = 'SUPPORTED_CORRECT';
      let reason = 'OK';

      if (response.kind === 'error') {
        classification = 'MISSING_CAPABILITY';
        reason = `Error: ${response.text}`;
      } else if (item.expectedKind === 'clarification') {
        if (response.kind === 'clarification') {
          classification = 'SUPPORTED_CORRECT';
          reason = `Clarification: ${response.text}`;
        } else {
          classification = 'MISCLASSIFIED';
          reason = `Expected clarification, got ${response.kind}`;
        }
      } else if (item.expectedKind === 'unsupported') {
        if (response.kind === 'unsupported' || response.kind === 'limitation') {
          classification = 'UNSUPPORTED_BY_DATA';
          reason = 'Safely identified unsupported scope';
        } else {
          classification = 'MISCLASSIFIED';
          reason = `Expected unsupported, got ${response.kind}`;
        }
      } else if (response.kind === 'clarification') {
        classification = 'SUPPORTED_BUT_FRAGILE';
        reason = `Unexpected clarification: ${response.text}`;
      } else if (response.kind === 'unsupported') {
        classification = 'MISSING_CAPABILITY';
        reason = `Engine returned unsupported for valid question`;
      } else {
        // Answer returned. Check intents
        const returnedIntents = response.request?.intents || [];
        if (item.targetIntent && !returnedIntents.includes(item.targetIntent)) {
          classification = 'MISCLASSIFIED';
          reason = `Expected intent ${item.targetIntent}, got [${returnedIntents.join(', ')}]`;
        } else {
          classification = 'SUPPORTED_CORRECT';
          reason = `Answered correctly with intent [${returnedIntents.join(', ')}]`;
        }
      }

      results.push({
        id: item.id,
        category: item.category,
        text: item.text,
        lang: item.lang,
        targetIntent: item.targetIntent,
        expectedKind: item.expectedKind,
        actualKind: response.kind,
        actualIntents: response.request?.intents || [],
        classification,
        reason
      });

    } catch (err) {
      results.push({
        id: item.id,
        category: item.category,
        text: item.text,
        lang: item.lang,
        targetIntent: item.targetIntent,
        expectedKind: item.expectedKind,
        actualKind: 'exception',
        actualIntents: [],
        classification: 'MISSING_CAPABILITY',
        reason: err.message
      });
    }
  }

  f.db.close();

  const counts = {
    SUPPORTED_CORRECT: 0,
    SUPPORTED_BUT_FRAGILE: 0,
    MISCLASSIFIED: 0,
    MISSING_CAPABILITY: 0,
    AMBIGUOUS: 0,
    UNSUPPORTED_BY_DATA: 0
  };

  for (const r of results) {
    counts[r.classification] = (counts[r.classification] || 0) + 1;
  }

  console.log('--- PHASE 2D AUDIT BASELINE RESULTS ---');
  console.log(`Total questions audited: ${results.length}`);
  console.log(JSON.stringify(counts, null, 2));

  const gaps = results.filter(r => r.classification !== 'SUPPORTED_CORRECT');
  console.log(`\nGaps identified: ${gaps.length}`);
  for (const g of gaps) {
    console.log(`[${g.id}] [${g.category}] "${g.text}" -> ${g.classification} (${g.reason})`);
  }

  fs.writeFileSync(path.join(root, 'docs/nlp/phase-2d-audit-baseline.json'), JSON.stringify({ counts, total: results.length, gaps, results }, null, 2));

  return { results, counts, gaps };
}

runAudit();
