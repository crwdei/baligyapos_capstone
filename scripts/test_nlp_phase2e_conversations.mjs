// scripts/test_nlp_phase2e_conversations.mjs
// Phase 2E Independent Quality Audit: Multi-Turn Conversational Reliability Specialist Test Runner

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

// Register TS hook with stub for native modules
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith('expo-') || request.startsWith('react-native')) {
    return {};
  }
  return origLoad.call(this, request, parent, isMain);
};

Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);

const { createNlpSession } = Module.createRequire(path.join(root, 'src/services/nlp/index.ts'))('./index.ts');
const { conversationsCorpus } = await import('./fixtures/phase2e_conversations_corpus.mjs');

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

  // Extra products for pagination (total 25)
  for (let i = 6; i <= 25; i++) {
    product(i, `Pantry Item ${i}`, 15, 5, 1, 1);
  }

  // Customers
  customer(1, 'Juan Cruz', 2000);
  customer(2, 'Juana Cruz', 9000);
  customer(3, 'Pedro Santos', 0);

  // Extra customers for debt pagination (total 15 with debt)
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

async function runConversationsAudit() {
  const f = createAuditFixture();
  const baseDate = new Date('2026-10-24T12:00:00.000Z');

  const auditSummary = {
    totalConversations: conversationsCorpus.length,
    passedConversations: 0,
    failedConversations: 0,
    totalTurns: 0,
    passedTurns: 0,
    failedTurns: 0,
    categories: {},
    failures: [],
    conversations: []
  };

  const timings = [];

  for (const conv of conversationsCorpus) {
    const session = createNlpSession();
    let convPassed = true;
    const cat = conv.category;
    if (!auditSummary.categories[cat]) {
      auditSummary.categories[cat] = { total: 0, passed: 0, turns: 0, passedTurns: 0 };
    }
    auditSummary.categories[cat].total++;

    const recordedTurns = [];

    for (let i = 0; i < conv.turns.length; i++) {
      const turn = conv.turns[i];
      auditSummary.totalTurns++;
      auditSummary.categories[cat].turns++;

      const turnTime = turn.timeOffsetSec !== undefined
        ? new Date(baseDate.getTime() + turn.timeOffsetSec * 1000)
        : baseDate;

      const start = performance.now();
      let res;
      let turnPassed = true;
      let failureReason = null;

      try {
        res = await session.ask(f.adapter, turn.user, turnTime);
        const elapsed = performance.now() - start;
        timings.push(elapsed);

        // Verify kind
        assert.equal(
          res.kind,
          turn.expectedKind,
          `Turn ${i + 1} "${turn.user}" expected kind ${turn.expectedKind}, got ${res.kind} (${res.text.slice(0, 80)})`
        );

        // Verify choices if required
        if (turn.assertChoices) {
          assert(res.choices && res.choices.length > 0, `Turn ${i + 1} "${turn.user}" expected choices, got none`);
        }

        // Verify text patterns
        if (turn.assertText) {
          const patterns = Array.isArray(turn.assertText) ? turn.assertText : [turn.assertText];
          for (const pat of patterns) {
            assert(
              pat.test(res.text),
              `Turn ${i + 1} "${turn.user}" text did not match pattern ${pat}:\n${res.text}`
            );
          }
        }

        auditSummary.passedTurns++;
        auditSummary.categories[cat].passedTurns++;
      } catch (err) {
        convPassed = false;
        turnPassed = false;
        failureReason = err.message;
        auditSummary.failedTurns++;
        auditSummary.failures.push({
          convId: conv.id,
          title: conv.title,
          category: conv.category,
          turnIndex: i + 1,
          user: turn.user,
          error: err.message,
          response: res ? { kind: res.kind, text: res.text } : null
        });
      }

      recordedTurns.push({
        turnIndex: i + 1,
        user: turn.user,
        timestamp: turnTime.toISOString(),
        expectedKind: turn.expectedKind,
        actualKind: res?.kind ?? 'error',
        passed: turnPassed,
        failureReason,
        responseSnippet: res?.text ? res.text.slice(0, 120).replace(/\n/g, ' ') : null,
        timings: res?.timings ?? null
      });
    }

    if (convPassed) {
      auditSummary.passedConversations++;
      auditSummary.categories[cat].passed++;
    } else {
      auditSummary.failedConversations++;
    }

    auditSummary.conversations.push({
      id: conv.id,
      category: conv.category,
      title: conv.title,
      turnsCount: conv.turns.length,
      passed: convPassed,
      turns: recordedTurns
    });
  }

  // Calculate stats
  timings.sort((a, b) => a - b);
  const minLatency = timings.length ? timings[0] : 0;
  const maxLatency = timings.length ? timings[timings.length - 1] : 0;
  const medianLatency = timings.length ? timings[Math.floor(timings.length * 0.5)] : 0;
  const p95Latency = timings.length ? timings[Math.floor(timings.length * 0.95)] : 0;
  const meanLatency = timings.length ? timings.reduce((s, t) => s + t, 0) / timings.length : 0;

  const resultsPayload = {
    metadata: {
      generatedAt: new Date().toISOString(),
      frozenBusinessDate: '2026-10-24T12:00:00.000Z',
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch
    },
    metrics: {
      totalConversations: auditSummary.totalConversations,
      passedConversations: auditSummary.passedConversations,
      failedConversations: auditSummary.failedConversations,
      conversationPassRate: (auditSummary.passedConversations / auditSummary.totalConversations) * 100,
      totalTurns: auditSummary.totalTurns,
      passedTurns: auditSummary.passedTurns,
      failedTurns: auditSummary.failedTurns,
      turnPassRate: (auditSummary.passedTurns / auditSummary.totalTurns) * 100,
      categories: auditSummary.categories,
      latenciesMs: {
        min: Number(minLatency.toFixed(3)),
        mean: Number(meanLatency.toFixed(3)),
        median: Number(medianLatency.toFixed(3)),
        p95: Number(p95Latency.toFixed(3)),
        max: Number(maxLatency.toFixed(3))
      }
    },
    failures: auditSummary.failures,
    conversations: auditSummary.conversations
  };

  // Ensure output directory exists
  const outDir = path.join(root, 'docs/nlp/phase-2e');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const jsonPath = path.join(outDir, 'long-conversations.json');
  fs.writeFileSync(jsonPath, JSON.stringify(resultsPayload, null, 2), 'utf8');
  console.log(`Saved long conversations audit results to: ${jsonPath}`);

  console.log('\n======================================================');
  console.log('--- PHASE 2E MULTI-TURN CONVERSATION AUDIT SUMMARY ---');
  console.log('======================================================');
  console.log(`Conversations: ${auditSummary.passedConversations} / ${auditSummary.totalConversations} passed (${resultsPayload.metrics.conversationPassRate.toFixed(1)}%)`);
  console.log(`Turns:         ${auditSummary.passedTurns} / ${auditSummary.totalTurns} passed (${resultsPayload.metrics.turnPassRate.toFixed(1)}%)`);
  console.log(`Latencies:     Min ${minLatency.toFixed(3)}ms | Median ${medianLatency.toFixed(3)}ms | P95 ${p95Latency.toFixed(3)}ms | Max ${maxLatency.toFixed(3)}ms`);
  console.log('------------------------------------------------------');
  console.log('Per-Category Breakdown:');
  for (const [cat, data] of Object.entries(auditSummary.categories)) {
    const cPassRate = ((data.passed / data.total) * 100).toFixed(1);
    const tPassRate = ((data.passedTurns / data.turns) * 100).toFixed(1);
    console.log(`  - ${cat.padEnd(22)}: Convs ${data.passed}/${data.total} (${cPassRate}%) | Turns ${data.passedTurns}/${data.turns} (${tPassRate}%)`);
  }
  console.log('======================================================');

  if (auditSummary.failures.length > 0) {
    console.log(`\nFailures detected: ${auditSummary.failures.length}`);
    for (const f of auditSummary.failures) {
      console.log(`[${f.convId}] Turn ${f.turnIndex} ("${f.user}"): ${f.error}`);
    }
  } else {
    console.log('\nAll multi-turn conversations passed with zero failures!');
  }

  return resultsPayload;
}

runConversationsAudit().catch(err => {
  console.error('Fatal audit failure:', err);
  process.exit(1);
});
