// scripts/audit_subagent6_dialogues.mjs
// Audit runner for Subagent 6: Multi-Turn Conversational Specialist

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Module from 'node:module';
import ts from 'typescript';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// TS hook
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith('expo-') || request.startsWith('react-native')) {
    return {};
  }
  return origLoad.call(this, request, parent, isMain);
};

Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

const { createNlpSession } = Module.createRequire(path.join(root, 'src/services/nlp/index.ts'))('./index.ts');

export function createAuditFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(Module.createRequire(path.join(root, 'src/infra/schema_v1.ts'))('./schema_v1.ts').SCHEMA_V1);
  const migrations = fs.readFileSync(path.join(root, 'src/infra/db.ts'), 'utf8');
  for (const pattern of [/ALTER TABLE transaction_items ADD COLUMN refunded_qty[^;]+;/, /ALTER TABLE utang_payments ADD COLUMN payment_type[^;]+;/]) {
    const match = migrations.match(pattern);
    if (match) try { db.exec(match[0]); } catch {}
  }

  const now = new Date(2026, 9, 24, 10);
  const stamp = now.toISOString();

  const product = (id, name, stock, reorder = 5, track = 1, active = 1, unit = 'pc') => 
    db.prepare("INSERT INTO products(id,name,pricing_mode,unit,selling_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,'FIXED',?,1000,?,?,?,?,?,?)").run(id, name, unit, stock, reorder, track, active, stamp, stamp);
  const customer = (id, name, balance) => 
    db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,?,?)').run(id, name, balance, stamp);
  const sale = (id, day, total, payment = 'CASH', status = 'COMPLETED', customerId = null, paid = 0) => 
    db.prepare('INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, `R-${id}`, stamp, day, total, total, payment, status, customerId, paid, stamp, stamp);
  const item = (id, tx, pid, qty, refunded = 0, unit = 'pc') => 
    db.prepare("INSERT INTO transaction_items(id,transaction_id,product_id,product_name_snapshot,qty,refunded_qty,unit,unit_price_cents,line_total_cents,created_at) VALUES (?,?,?,(SELECT name FROM products WHERE id=?),?,?,?,1000,?,?)").run(id, tx, pid, pid, qty, refunded, unit, qty * 1000, stamp);
  const pay = (customerId, tx, amount, date, type = 'CASH') => 
    db.prepare('INSERT INTO utang_payments(customer_id,transaction_id,amount_cents,datetime,payment_type,created_at) VALUES (?,?,?,?,?,?)').run(customerId, tx, amount, date.toISOString(), type, date.toISOString());
  const exp = (id, cat, cents, day) => 
    db.prepare('INSERT INTO expenses(id,category,amount_cents,expense_date,created_at) VALUES (?,?,?,?,?)').run(id, cat, cents, day, stamp);
  const pur = (id, supp, cents, day) => 
    db.prepare("INSERT INTO purchases(id,product_name,qty,unit,total_cost_cents,grand_total_cents,supplier,purchase_date,created_at) VALUES (?,'Item',1,'pc',?,?,?,?,?)").run(id, cents, cents, supp, day, stamp);

  // Products
  product(1, 'Coke 1.5L', 5, 10, 1, 1);
  product(2, 'Coke Mismo', 15, 10, 1, 1);
  product(3, 'Lucky Me Pancit Canton', 2, 5, 1, 1);
  product(4, 'Sardinas 555', 20, 5, 1, 1);
  product(5, 'Untracked Candy', 999, 5, 0, 1);

  for (let i = 6; i <= 25; i++) {
    product(i, `Pantry Item ${i}`, 15, 5, 1, 1);
  }

  // Customers
  customer(1, 'Juan Cruz', 2000);
  customer(2, 'Juana Cruz', 9000);
  customer(3, 'Pedro Santos', 0);

  for (let i = 4; i <= 15; i++) {
    customer(i, `Debtor Customer ${i}`, 1000 * (i - 3));
  }

  // Transactions
  sale(1, '2026-10-24', 6500, 'CASH');
  sale(2, '2026-10-24', 4000, 'CASHLESS');
  sale(3, '2026-10-24', 5000, 'UTANG', 'COMPLETED', 1, 0);
  sale(4, '2026-10-23', 8000, 'CASH');
  sale(5, '2026-10-20', 10000, 'CASH');
  sale(6, '2026-10-22', 12000, 'CASH');
  sale(7, '2026-10-21', 7500, 'CASH');

  item(1, 1, 1, 1);
  item(2, 2, 2, 2);
  item(3, 3, 3, 2);
  item(4, 4, 1, 1);
  item(5, 5, 1, 1);

  exp(1, 'Electricity', 15000, '2026-10-24');
  exp(2, 'Transportation', 5000, '2026-10-23');

  pur(1, 'San Miguel Wholesale', 50000, '2026-10-24');
  pur(2, 'Universal Robina', 35000, '2026-10-23');

  pay(1, 1, 2000, new Date(2026, 9, 24, 8), 'CASH');
  pay(2, 4, 1000, new Date(2026, 9, 23, 15), 'CASHLESS');

  db.exec('PRAGMA query_only=ON');

  const adapter = {
    async getAllAsync(sql, params = []) { return db.prepare(sql).all(...params); },
    async getFirstAsync(sql, params = []) { return db.prepare(sql).get(...params) ?? null; }
  };

  return { db, adapter };
}

async function runProbes() {
  const f = createAuditFixture();
  const baseDate = new Date('2026-10-24T12:00:00.000Z');
  const results = [];

  // Helper to run a dialogue session
  async function testDialogue(title, turns) {
    const session = createNlpSession();
    const turnResults = [];
    let prevTime = baseDate.getTime();

    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      const curTime = turn.timeOffsetMs !== undefined ? new Date(baseDate.getTime() + turn.timeOffsetMs) : new Date(prevTime + 1000);
      prevTime = curTime.getTime();

      const start = performance.now();
      const ans = await session.ask(f.adapter, turn.user, curTime);
      const lat = performance.now() - start;

      const passedKind = !turn.expectedKind || ans.kind === turn.expectedKind;
      let passedText = true;
      if (turn.assertText) {
        for (const re of turn.assertText) {
          if (!re.test(ans.text)) {
            passedText = false;
            break;
          }
        }
      }
      let passedNotText = true;
      if (turn.assertNotText) {
        for (const re of turn.assertNotText) {
          if (re.test(ans.text)) {
            passedNotText = false;
            break;
          }
        }
      }

      turnResults.push({
        turnIndex: i + 1,
        user: turn.user,
        kind: ans.kind,
        expectedKind: turn.expectedKind,
        text: ans.text,
        request: ans.request,
        latencyMs: lat,
        passed: passedKind && passedText && passedNotText,
        error: !passedKind ? `Kind mismatch: expected ${turn.expectedKind}, got ${ans.kind}` : (!passedText ? `Text regex mismatch` : (!passedNotText ? `Text leaked negative regex` : null))
      });
    }

    const allPassed = turnResults.every(t => t.passed);
    results.push({ title, allPassed, turnResults });
    return { title, allPassed, turnResults };
  }

  console.log('--- RUNNING AUDIT PROBES ---');

  // Probe 1: Pronoun resolution & customer gender switching (12 turns)
  await testDialogue('PROBE 1: Pronoun resolution & customer gender switching', [
    { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'Pila pa iyang balanse?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
    { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'How much does Juana Cruz owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
    { user: 'How much does she owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
    { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
    { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
    { user: 'Pila pa iyang utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
    { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
  ]);

  // Probe 2: Product pronouns and subset resolution ('it', 'ana', 'nila') (10 turns)
  await testDialogue('PROBE 2: Product pronouns and subset resolution', [
    { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
    { user: 'Pila nahabilin nila?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    { user: 'Naa pay Lucky Me Pancit Canton?', expectedKind: 'answer', assertText: [/Lucky Me/, /2 pc/] },
    { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /2 pc/] },
    { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Lucky Me/, /2 pc/] },
    { user: 'Naa pay Coke Mismo?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
  ]);

  // Probe 3: Deep date comparison chaining & arithmetic (12 turns)
  await testDialogue('PROBE 3: Deep date comparison chaining', [
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
    { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
    { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
    { user: 'What about 2026-10-22?', expectedKind: 'answer', assertText: [/₱120\.00/] },
    { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
    { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/\+₱35\.00/] },
    { user: 'What about 2026-10-21?', expectedKind: 'answer', assertText: [/₱75\.00/] },
    { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
    { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/\+₱80\.00/] },
    { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+106\.7%/] },
  ]);

  // Probe 4: Topic switching marathon across sales -> inventory -> utang -> expenses -> sales (14 turns)
  await testDialogue('PROBE 4: Full topic switching marathon', [
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/₱65\.00/] },
    { user: 'Unya cashless?', expectedKind: 'answer', assertText: [/₱40\.00/] },
    // Switch to inventory
    { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    // Switch to utang
    { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
    { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz|Debtor Customer/] },
    { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
    // Switch to expenses
    { user: 'Pila atong gastos karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
    { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱50\.00/] },
    // Switch back to sales (must NOT retain cash/cashless filter or customer entity!)
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo|3 receipts/i] },
    { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
  ]);

  // Probe 5: Conversational pagination across inventory and debtors (12 turns)
  await testDialogue('PROBE 5: Conversational pagination', [
    { user: 'Tanang produkto', expectedKind: 'answer', assertText: [/Pahina 1|Page 1/i] },
    { user: 'Sunod', expectedKind: 'answer', assertText: [/Pahina 2|Page 2/i] },
    { user: 'Next', expectedKind: 'answer', assertText: [/Pahina 3|Page 3/i] },
    { user: 'Previous', expectedKind: 'answer', assertText: [/Pahina 2|Page 2/i] },
    { user: 'Miagi', expectedKind: 'answer', assertText: [/Pahina 1|Page 1/i] },
    // Switch to debtor pagination
    { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Pahina 1|Page 1/i] },
    { user: 'Sunod', expectedKind: 'answer', assertText: [/Pahina 2|Page 2/i] },
    { user: 'Next', expectedKind: 'answer', assertText: [/Pahina 2|Page 2/i] }, // Should clamp or stay on page 2 (14 debtors, 10 per page = 2 pages)
    { user: 'Previous', expectedKind: 'answer', assertText: [/Pahina 1|Page 1/i] },
    // Interruption & pagination invalidation
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    { user: 'Next', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
    { user: 'Previous', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
  ]);

  // Probe 6: In-memory context invalidation: unsupported / invalid queries (10 turns)
  await testDialogue('PROBE 6: Context invalidation on invalid / unsupported queries', [
    { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    // Turn 3: Unsupported query
    { user: 'What is the capital of France?', expectedKind: 'unsupported' },
    // Turn 4: Does 'he' leak back to Juan Cruz or require clarification?
    { user: 'How much does he owe?', expectedKind: 'clarification', assertText: [/context|topic|customer/i] },
    // Turn 5: Ask low stock
    { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    // Turn 6: Unsupported query
    { user: 'Tell me a funny story', expectedKind: 'unsupported' },
    // Turn 7: Does 'ana' leak back to previous low stock?
    { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'clarification', assertText: [/context|topic|scope/i] },
    // Turn 8: Sales today
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    // Turn 9: Rejected mutation command
    { user: 'Delete all records', expectedKind: 'rejected' },
    // Turn 10: Follow-up date: should previous sales be cleared?
    { user: 'What about yesterday?', expectedKind: 'clarification', assertText: [/context|topic/i] },
  ]);

  // Probe 7: Whole-store leak guard vs entity retention (10 turns)
  await testDialogue('PROBE 7: Whole-store leak guard vs entity retention', [
    // Entity in whole-store sales query: must clarify scope, not return ₱155.00!
    { user: 'Sales of Coke 1.5L', expectedKind: 'clarification', assertText: [/scope|unclear|specify/i] },
    { user: 'Sales ni Juan Cruz', expectedKind: 'clarification', assertText: [/scope|unclear|specify/i] },
    { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    // Product query
    { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    // Follow-up stock
    { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    // Now ask whole-store sales: must return total sales (₱155.00), NOT Coke 1.5L!
    { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
    // Customer query
    { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    // Follow-up payment
    { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
    // Storewide utang: must return total store utang (₱890.00), NOT Juan Cruz ₱20.00!
    { user: 'Total utang karon', expectedKind: 'answer', assertText: [/₱890\.00/] },
    // Follow-up pronoun after storewide utang: Juan Cruz must NOT leak!
    { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
  ]);

  // Probe 8: Everyday phrasing, dialectal variations, and conversational corrections (12 turns)
  await testDialogue('PROBE 8: Everyday phrasing, dialectal variants & corrections', [
    { user: 'Pila halin karon bai?', expectedKind: 'answer', assertText: [/₱155\.00/] },
    { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    { user: 'Asa mas dako ana nila?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
    { user: 'I mean 2026-10-22', expectedKind: 'answer', assertText: [/₱120\.00/] },
    { user: 'Akong pasabot cash sales', expectedKind: 'answer', assertText: [/CASH/i] },
    { user: 'Pila utang Juana Cruz', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
    { user: 'Kailan nagbayad si Juana?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
    { user: 'Magkano binayad niya?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    { user: 'Ibig sabihin Juan Cruz', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'Pila gibayad niya?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    { user: 'Available pa ba ang Sardinas 555?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc/] },
    { user: 'Pila kabuok nabilin?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc/] },
  ]);

  for (const res of results) {
    console.log(`\n=== ${res.title} ===`);
    console.log(`Status: ${res.allPassed ? 'PASSED' : 'FAILED'}`);
    for (const t of res.turnResults) {
      if (!t.passed) {
        console.log(`  FAIL Turn ${t.turnIndex}: "${t.user}" -> kind: ${t.kind}, error: ${t.error}`);
        console.log(`    Got text: ${t.text.slice(0, 150)}...`);
      } else {
        console.log(`  PASS Turn ${t.turnIndex}: "${t.user}" -> ${t.kind} (${t.latencyMs.toFixed(2)}ms)`);
      }
    }
  }

  return results;
}

runProbes().catch(err => {
  console.error('Fatal probe error:', err);
  process.exit(1);
});
