import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { corpus, ambiguous, negatives, phase16Corpus, phase17Corpus } from './nlp-corpus.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const originalTs = Module._extensions['.ts'];
Module._extensions['.ts'] = (mod, filename) => {
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  mod._compile(compiled, filename);
};
const originalLoad = Module._load;
Module._load = function (name, parent, main) {
  if (name.startsWith('expo-')) return {};
  return originalLoad.call(this, name, parent, main);
};
function fixture(empty = false, large = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(require('../src/infra/schema_v1.ts').SCHEMA_V1);
  // Execute the actual installed-source ALTER statements, not invented columns.
  const migrations = fs.readFileSync(path.join(root, 'src/infra/db.ts'), 'utf8');
  for (const pattern of [/ALTER TABLE transaction_items ADD COLUMN refunded_qty[^;]+;/, /ALTER TABLE utang_payments ADD COLUMN payment_type[^;]+;/]) {
    const statement = migrations.match(pattern)?.[0];
    assert(statement, 'Fixture migration missing from source');
    db.exec(statement);
  }
  const stamp = new Date(2026, 9, 24, 10).toISOString();
  if (!empty) {
    for (const [id, name, barcode, stock, reorder, track, active, unit] of [
      [1, 'Coke 1L', '1001', 8, 5, 1, 1, 'bottle'], [2, 'Coke 2L', '1002', 2, 3, 1, 1, 'bottle'],
      [3, 'Rice', '1003', 0, 5, 1, 1, 'kg'], [4, 'Service', null, 0, 5, 0, 1, 'pc'], [5, 'Old Soda', '1005', 0, 5, 1, 0, 'pc'],
    ]) db.prepare('INSERT INTO products(id,name,barcode,pricing_mode,unit,selling_price_cents,cost_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,?,\'FIXED\',?,1000,500,?,?,?,?,?,?)').run(id, name, barcode, unit, stock, reorder, track, active, stamp, stamp);
    for (const [id, name, balance] of [[1,'Juan Cruz',2000],[2,'Juan Dela Cruz',0],[3,'Juana Cruz',9000]]) db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,?,?)').run(id,name,balance,stamp);
    for (const [id, sale, total, discount, payment, status, customer, paid] of [
      [1,'2026-10-24',9000,1000,'CASH','COMPLETED',null,0], [2,'2026-10-24',4000,0,'CASHLESS','COMPLETED',null,0],
      [3,'2026-10-24',5000,0,'UTANG','COMPLETED',1,3000], [4,'2026-10-24',99000,0,'CASH','VOIDED',null,0],
      [5,'2026-10-23',7000,0,'CASH','COMPLETED',null,0], [6,'2026-09-30',8000,0,'CASHLESS','COMPLETED',null,0],
      [7,'2026-10-24',0,0,'CASH','COMPLETED',null,0], [8,'2026-10-01',9000,0,'UTANG','COMPLETED',3,0],
    ]) db.prepare('INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,cash_received_cents,change_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,`TX-${id}`,stamp,sale,total+discount,discount,total,payment,status,customer,paid,payment==='CASH'?20000:null,payment==='CASH'?20000-total:null,stamp,stamp);
    for (const [id,tx,product,name,qty,refunded,unit,price] of [[1,1,1,'Coke 1L',10,0,'bottle',1000],[2,2,2,'Coke 2L',3,1,'bottle',2000],[3,3,3,'Rice',5,0,'kg',1000],[4,4,1,'Coke 1L',99,0,'bottle',1000],[5,5,1,'Coke 1L',7,0,'bottle',1000],[6,7,1,'Coke 1L',4,4,'bottle',1000]]) db.prepare('INSERT INTO transaction_items(id,transaction_id,product_id,product_name_snapshot,qty,refunded_qty,unit,unit_price_cents,line_total_cents,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,tx,product,name,qty,refunded,unit,price,qty*price,stamp);
    for (const [id,amount,date,drawer] of [[1,1000,'2026-10-24',1],[2,2000,'2026-10-24',0],[3,500,'2026-10-23',1]]) db.prepare('INSERT INTO expenses(id,amount_cents,category,expense_date,from_drawer,created_at) VALUES (?,?,\'Other\',?,?,?)').run(id,amount,date,drawer,stamp);
    for (const [id,amount,date] of [[1,20000,'2026-10-24'],[2,10000,'2026-10-23']]) db.prepare('INSERT INTO purchases(id,product_name,qty,total_cost_cents,grand_total_cents,purchase_date,created_at) VALUES (?,\'Rice\',1,?,?,?,?)').run(id,amount,amount,date,stamp);
    const payment = db.prepare('INSERT INTO utang_payments(customer_id,transaction_id,amount_cents,payment_type,datetime,created_at) VALUES (1,3,?,?,?,?)');
    for (const [amount,type,when] of [[1000,'CASH',new Date(2026,9,24,0)], [2000,'CASHLESS',new Date(2026,9,24,23,59,59,999)], [400,'CASH',new Date(2026,9,23,23,59,59,999)], [800,'CASH',new Date(2026,9,25,0)]]) payment.run(amount,type,when.toISOString(),when.toISOString());
  }
  if (large) {
    db.exec('BEGIN');
    for (let i=10;i<3010;i++) {
      db.prepare('INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,100,?)').run(i,`Customer ${i}`,stamp);
      db.prepare('INSERT INTO products(id,name,pricing_mode,unit,selling_price_cents,created_at,updated_at) VALUES (?,?,\'FIXED\',\'pc\',100,?,?)').run(i,`Product ${i}`,stamp,stamp);
    }
    db.exec('COMMIT');
  }
  db.exec('PRAGMA query_only=ON');
  let reads=0;
  const adapter = {
    async getFirstAsync(sql, params=[]) { reads++; return db.prepare(sql).get(...params) ?? null; },
    async getAllAsync(sql, params=[]) { reads++; return db.prepare(sql).all(...params); },
  };
  const snapshot = () => JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({name})=>[name,db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
  return {db, adapter, snapshot, reads:()=>reads};
}
let checks = 0;
const failures = [];
async function test(name, fn) {
  checks++;
  try { await fn(); } catch (error) { failures.push({ name, message: error.message }); }
}
try {
  await test('intent module exists before implementation', () => assert(fs.existsSync(path.join(root, 'src/services/nlp/intents.ts')), 'NLP intent module not implemented'));
  if (!failures.length) {
    const { detectIntent } = require('../src/services/nlp/intents.ts');
    const { parseDates, parseComparisonDates } = require('../src/services/nlp/dates.ts');
    const { resolveEntity } = require('../src/services/nlp/entities.ts');
    await test('corpus contains >=150 distinct utterances', () => {
      assert(corpus.length >= 150);
      assert.equal(new Set(corpus.map(c => c.text)).size, corpus.length);
      for (const language of ['en', 'tl', 'ceb', 'mixed']) assert(corpus.filter(c => c.language === language).length >= 30);
    });
    for (const row of corpus) await test(`intent: ${row.text}`, () => {
      const result = detectIntent(row.text);
      assert.equal(result.kind, 'request');
      assert.deepEqual(result.intents, [row.intent]);
      assert(Number.isFinite(result.score));
    });
    const now = new Date(2026, 9, 24, 10, 0);
    for (const [text, from, to] of [
      ['today', '2026-10-24', '2026-10-24'], ['kahapon', '2026-10-23', '2026-10-23'],
      ['gahapon', '2026-10-23', '2026-10-23'], ['this week', '2026-10-19', '2026-10-24'],
      ['last week', '2026-10-12', '2026-10-18'], ['last 7 days', '2026-10-18', '2026-10-24'],
      ['this month', '2026-10-01', '2026-10-24'], ['last month', '2026-09-01', '2026-09-30'],
      ['2026-10-01 to 2026-10-05', '2026-10-01', '2026-10-05'], ['September 2026', '2026-09-01', '2026-09-30'],
      ['Pebrero 2024', '2024-02-01', '2024-02-29'], ['2026-10-23', '2026-10-23', '2026-10-23'],
    ]) await test(`date: ${text}`, () => assert.deepEqual(parseDates(text, now).range, { from, to }));
    for (const text of ['today and yesterday', '2026-02-30', '2026-10-25', '03/04/2026', 'next month', '2026-10-24 to 2026-10-01']) {
      await test(`invalid/unclear date: ${text}`, () => assert.equal(parseDates(text, now).kind, 'clarification'));
    }
    const records = [{id: 1, name: 'Juan Cruz'}, {id: 2, name: 'Juan Dela Cruz'}, {id: 3, name: 'Juana Cruz'}];
    await test('exact entity wins', () => assert.equal(resolveEntity(records, 'Juan Cruz').entity.id, 1));
    await test('partial name remains ambiguous', () => assert.equal(resolveEntity(records, 'Juan').kind, 'ambiguous'));
    await test('typo entity only offers confirmation', () => assert.equal(resolveEntity(records, 'Juna Cruz').kind, 'ambiguous'));
    await test('unknown entity never returns all records', () => assert.equal(resolveEntity(records, 'Nobody').kind, 'missing'));
    await test('numbered variant must not fuzzy-match', () => assert.equal(resolveEntity([{id: 1, name: 'Coke 1L'}, {id: 2, name: 'Coke 2L'}], 'Coke 3L').kind, 'missing'));
    for (const text of ambiguous) await test(`ambiguous: ${text}`, () => {
      const detection = detectIntent(text);
      const date = parseDates(text, now);
      assert(detection.kind === 'clarification' || date.kind === 'clarification', JSON.stringify({detection, date}));
    });
    for (const text of negatives) await test(`negative: ${text}`, () => assert(['unsupported', 'rejected'].includes(detectIntent(text).kind), JSON.stringify(detectIntent(text))));
    if (!process.argv.includes('--parse')) {
      await test('development mode policy exists',()=>assert(fs.existsSync(path.join(root,'src/services/assistantMode.ts')),'Assistant development comparison policy not implemented'));
      if(fs.existsSync(path.join(root,'src/services/assistantMode.ts'))) {
        const {selectAssistantEngine, assistantLandingRoute}=require('../src/services/assistantMode.ts');
        await test('development flag and release policy (Phase 2)',()=>{
          assert.equal(selectAssistantEngine(true),'nlp');
          for(const flag of [undefined,'nlp','qwen','bad'])assert.equal(selectAssistantEngine(false,flag),'nlp');
        });
        await test('startup gates outrank assistant selection',()=>{
          const valid={activated:true,expired:false,clockWarning:false};
          assert.equal(assistantLandingRoute({...valid,activated:false},false,true),'/activate');
          assert.equal(assistantLandingRoute({...valid,expired:true,clockWarning:true},false,true),'/date-error');
          assert.equal(assistantLandingRoute({...valid,expired:true},false,true),'/expired');
          assert.equal(assistantLandingRoute(valid,true,true),'/set-owner-pin');
          assert.equal(assistantLandingRoute(valid,false,true),'/(tabs)');
          assert.equal(assistantLandingRoute(valid,false,false),'/(tabs)');
        });
      }
      await test('session engine exists', () => assert(fs.existsSync(path.join(root, 'src/services/nlp/index.ts')), 'NLP session/query engine not implemented'));
      if (fs.existsSync(path.join(root, 'src/services/nlp/index.ts'))) {
        const { createNlpSession } = require('../src/services/nlp/index.ts');
        const f = fixture();
        const before = f.snapshot();
        for (const row of corpus) await test(`SQLite utterance: ${row.text}`, async () => {
          const a = await createNlpSession().ask(f.adapter, row.text, now);
          const yesterday = /yesterday|kahapon|gahapon/.test(row.text);
          assert.equal(a.kind, row.intent === 'profit' ? 'limitation' : 'answer', a.text);
          if (row.intent === 'sales') {
            const total = yesterday ? 7000 : /cashless/.test(row.text) ? 4000 : /credit/.test(row.text) ? 5000 : /\bcash\b/.test(row.text) ? 9000 : 18000;
            assert.equal(a.data.sales.total_cents, total);
          }
          if (row.intent === 'expenses') assert.equal(a.data.expenses.total_cents, yesterday ? 500 : 3000);
          if (row.intent === 'purchases') assert.equal(a.data.purchases.total_cents, yesterday ? 10000 : 20000);
          if (row.intent === 'debt') assert.equal(a.data.debt.total_cents, 11000);
          if (row.intent === 'inventory') assert.equal(a.data.inventory.count, 4);
          if (row.intent === 'low_stock') assert.equal(a.data.low_stock.count, /out of stock|ubos na|nahurot/.test(row.text) ? 1 : 2);
          if (row.intent === 'top_sellers') assert.deepEqual(a.data.top_sellers.map(p=>[p.id,p.qty]), yesterday ? [[1,7]] : [[1,10],[3,5],[2,2]]);
          if (row.intent === 'overview') { assert.equal(a.data.sales.total_cents,18000); assert.equal(a.data.expenses.total_cents,3000); assert.equal(a.data.purchases.total_cents,20000); }
          if (row.intent === 'collections') assert.deepEqual(a.data.collections, yesterday ? {cash_sales_cents:7000,cashless_sales_cents:0,cash_repayments_cents:400,cashless_repayments_cents:0} : {cash_sales_cents:9000,cashless_sales_cents:4000,cash_repayments_cents:1000,cashless_repayments_cents:2000});
          if (row.intent === 'profit') { assert.match(a.text,/COGS/); assert.equal(a.data,undefined); }
          for (const v of Object.values(a.timings)) assert(v>=0 && Number.isFinite(v));
        });
        for (const text of [...ambiguous, ...negatives]) await test(`abstains without DB reads: ${text}`, async () => {
          const reads=f.reads();
          const a=await createNlpSession().ask(f.adapter,text,now);
          assert(['clarification','unsupported','rejected'].includes(a.kind),a.text);
          assert.equal(f.reads(),reads);
        });
        for (const [text,kind,expected] of [
          ['stock of Coke 1L','answer',8], ['stock ng Coke 2L','answer',2], ['stock sa Rice','answer',0], ['stock of 1001','answer',8],
          ['stock of Coke','clarification',null], ['stock of Coke 3L','not_found',null], ['stock of Nobody','not_found',null],
          ['utang ni Juan Cruz','answer',2000], ['debt of Juan','clarification',null], ['utang ni Nobody','not_found',null],
        ]) await test(`entity request: ${text}`,async()=>{
          const a=await createNlpSession().ask(f.adapter,text,now);
          assert.equal(a.kind,kind,a.text);
          if(expected!==null) assert.equal(a.data.inventory?.products[0]?.current_stock ?? a.data.debt?.total_cents,expected);
        });
        await test('follow-up date retains intent, unrelated topic drops old date',async()=>{
          const s=createNlpSession();
          await s.ask(f.adapter,'sales today',now);
          const a=await s.ask(f.adapter,'what about yesterday?',now);
          assert.equal(a.data.sales.total_cents,7000);
          assert.equal((await s.ask(f.adapter,'expenses',now)).data.expenses.total_cents,3000);
        });
        await test('pending partial customer requires explicit selection',async()=>{
          const s=createNlpSession();
          const q=await s.ask(f.adapter,'utang ni Juan',now);
          assert.equal(q.kind,'clarification');
          assert(q.choices.length>=2);
          assert.equal((await s.ask(f.adapter,'Juan Cruz',now)).data.debt.total_cents,2000);
        });
        await test('ambiguous sales term accepts sales choice',async()=>{
          const s=createNlpSession();
          assert.equal((await s.ask(f.adapter,'halin gahapon',now)).kind,'clarification');
          assert.equal((await s.ask(f.adapter,'sales',now)).data.sales.total_cents,7000);
        });
        await test('expired, reset and day-rolled sessions do not infer',async()=>{
          for (const mode of ['expire','reset','rollover']) {
            const s=createNlpSession(); await s.ask(f.adapter,'sales today',now);
            if(mode==='reset')s.reset();
            const later=mode==='expire'?new Date(now.getTime()+300001):mode==='rollover'?new Date(2026,9,25,0):now;
            assert.equal((await s.ask(f.adapter,'what about yesterday?',later)).kind,'clarification');
          }
        });
        await test('context preserves product on explicit follow-up only',async()=>{
          const s=createNlpSession();
          await s.ask(f.adapter,'stock of Coke 1L',now);
          assert.equal((await s.ask(f.adapter,'and its stock?',now)).data.inventory.products[0].id,1);
          assert.equal((await s.ask(f.adapter,'inventory',now)).data.inventory.count,4);
        });
        await test('compound returns independent labels and refuses conflicting dates',async()=>{
          const s=createNlpSession();
          const a=await s.ask(f.adapter,'sales and expenses today',now);
          assert.equal(a.data.sales.total_cents,18000);assert.equal(a.data.expenses.total_cents,3000);
          assert.equal((await s.ask(f.adapter,'sales today and expenses yesterday',now)).kind,'clarification');
        });
        await test('historical current-only stock/debt requests abstain',async()=>{
          for(const text of ['stock yesterday','utang last month'])assert.equal((await createNlpSession().ask(f.adapter,text,now)).kind,'clarification');
        });
        await test('database failure returns error not false zero',async()=>{
          const broken={async getFirstAsync(){throw Error('SQLITE_BUSY')},async getAllAsync(){throw Error('SQLITE_BUSY')}};
          const a=await createNlpSession().ask(broken,'sales today',now);assert.equal(a.kind,'error');assert.equal(a.data,undefined);
        });
        await test('empty DB returns real zero totals',async()=>{
          const e=fixture(true);
          try{const a=await createNlpSession().ask(e.adapter,'store overview',now);assert.equal(a.kind,'answer');assert.equal(a.data.sales.total_cents,0);assert.equal(a.data.debt.total_cents,0);}finally{e.db.close();}
        });
        await test('large DB totals and entity beyond default 500 remain correct',async()=>{
          const l=fixture(false,true);
          try{const s=createNlpSession();const a=await s.ask(l.adapter,'customer debt',now);assert.equal(a.data.debt.total_cents,311000);assert.equal(a.data.debt.count,3002);assert.equal((await s.ask(l.adapter,'utang ni Customer 2999',now)).data.debt.total_cents,100);assert.equal((await s.ask(l.adapter,'stock of Product 2999',now)).data.inventory.products[0].id,2999);}finally{l.db.close();}
        });
        for(const text of ['sales of Coke 1L','sales ni Juan Cruz','sales last 30 days','sales in September','sales 2026-1-01','sales excluding credit','cash and cashless sales','sales and weather today','not sales today','stock of Coke 1L and Coke 2L','what about weather?','how about deleting records','top sellers by revenue']) await test(`unsupported scope never returns broad answer: ${text}`,async()=>{
          const s=createNlpSession();await s.ask(f.adapter,'sales today',now);
          const a=await s.ask(f.adapter,text,now);assert.notEqual(a.kind,'answer',a.text);
        });
        await test('explicit UTANG sales not ambiguous',async()=>assert.equal((await createNlpSession().ask(f.adapter,'utang sales today',now)).data.sales.total_cents,5000));
        await test('customer balance synonym resolves person',async()=>assert.equal((await createNlpSession().ask(f.adapter,'balance ni Juan Cruz',now)).data.debt.total_cents,2000));
        await test('pending metric does not leak to unrelated topic',async()=>{
          const s=createNlpSession();await s.ask(f.adapter,'halin gahapon',now);
          assert.equal((await s.ask(f.adapter,'expenses',now)).data.expenses.total_cents,3000);
        });
        await test('new entity replaces previous entity on follow-up',async()=>{
          const s=createNlpSession();await s.ask(f.adapter,'stock of Coke 1L',now);
          assert.equal((await s.ask(f.adapter,'and stock of Coke 2L',now)).data.inventory.products[0].id,2);
        });
        await test('filters survive date-only follow-up',async()=>{
          const s=createNlpSession();await s.ask(f.adapter,'out of stock',now);
          assert.equal((await s.ask(f.adapter,'and its stock?',now)).data.low_stock.count,1);
        });
        await test('parser cannot reuse context for free text',async()=>{
          const s=createNlpSession();await s.ask(f.adapter,'sales today',now);
          assert.notEqual((await s.ask(f.adapter,'what about the weather?',now)).kind,'answer');
        });
        await test('read-only facade rejects non-allowlisted statement forms',async()=>{
          const {readOnlyDb}=require('../src/services/nlp/queries.ts');const safe=readOnlyDb(f.adapter);
          for(const sql of ['DELETE FROM customers','SELECT 1; DELETE FROM customers','PRAGMA query_only=OFF','SELECT load_extension(?)','SELECT 1 --comment']) await assert.rejects(()=>safe.getFirstAsync(sql),/read-only/);
        });
        await test('labels preserve finance and translations',async()=>{
          for(const [text,word] of [['expenses today','Recorded operating expenses'],['magkano ang gastos ngayon','Naitalang gastos'],['pila ang gasto karon','Narekord nga gasto']])assert((await createNlpSession().ask(f.adapter,text,now)).text.includes(word));
          const a=await createNlpSession().ask(f.adapter,'sales today',now);assert.match(a.text,/Completed sales: ₱180.00/);assert.match(a.text,/Sales are not profit/);
          assert.match((await createNlpSession().ask(f.adapter,'inventory purchases',now)).text,/Inventory purchases \(kompra\): ₱200.00/);
        });
        await test('adversarial: gross sales asks for clarification', async () => {
          const a = await createNlpSession().ask(f.adapter, 'gross sales today', now);
          assert.notEqual(a.kind, 'answer');
        });
        await test('adversarial: selection accepts plain number without hash', async () => {
          const s = createNlpSession();
          const q = await s.ask(f.adapter, 'utang ni Juan', now);
          assert.equal(q.kind, 'clarification');
          const a = await s.ask(f.adapter, '1', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.debt.total_cents, 2000);
        });
        await test('adversarial: restock products targets low stock', async () => {
          const a = await createNlpSession().ask(f.adapter, 'restock products', now);
          assert.equal(a.kind, 'answer');
          assert(a.data.low_stock !== undefined);
        });
        await test('adversarial: retail products containing action words not rejected as mutation', async () => {
          for (const text of ['stock of Record Book', 'inventory sa Add-on item']) {
            const a = await createNlpSession().ask(f.adapter, text, now);
            assert.notEqual(a.kind, 'rejected');
          }
        });
        await test('adversarial: pronoun follow-up on entity cannot drop into broad purchases or sales', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'stock of Coke 1L', now);
          const p = await s.ask(f.adapter, 'what about its purchases?', now);
          assert.notEqual(p.kind, 'answer');
          const sales = await s.ask(f.adapter, 'what about its sales today?', now);
          assert.notEqual(sales.kind, 'answer');
        });
        await test('adversarial: bayad sa utang with customer name does not drop into store-wide collections', async () => {
          const a = await createNlpSession().ask(f.adapter, 'bayad sa utang ni Juan Cruz', now);
          assert.notEqual(a.kind, 'answer');
        });
        await test('scope and date: sales yesterday never returns today or all-time sales', async () => {
          const a = await createNlpSession().ask(f.adapter, 'sales yesterday', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.sales.total_cents, 7000);
          assert.notEqual(a.data.sales.total_cents, 18000);
        });
        await test('scope and date: sales last week never returns this week sales', async () => {
          const a = await createNlpSession().ask(f.adapter, 'sales last week', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.sales.total_cents, 0);
          assert.notEqual(a.data.sales.total_cents, 18000);
        });
        await test('scope and date: utang ni Juan never returns total customer debt', async () => {
          const a = await createNlpSession().ask(f.adapter, 'utang ni Juan', now);
          assert.equal(a.kind, 'clarification');
          assert.equal(a.data, undefined);
        });
        await test('scope and date: sales of Coke yesterday never returns all-product sales', async () => {
          const a = await createNlpSession().ask(f.adapter, 'sales of Coke yesterday', now);
          assert.notEqual(a.kind, 'answer');
        });
        await test('scope and date: invalid dates produce explicit clarification', async () => {
          for (const d of ['sales 2026-02-30', 'sales tomorrow', 'sales 03/04/2026', 'sales 2026-10-25']) {
            const a = await createNlpSession().ask(f.adapter, d, now);
            assert.equal(a.kind, 'clarification');
          }
        });
        await test('scope and date: unsupported reporting periods never default to today or all-time', async () => {
          for (const p of ['sales in 2025', 'sales last year', 'sales past 30 days', 'sales all time', 'sales ever']) {
            const a = await createNlpSession().ask(f.adapter, p, now);
            assert.notEqual(a.kind, 'answer');
          }
        });
        await test('scope and date: compound with unsupported metric clarifies rather than silent drop', async () => {
          for (const c of ['sales and weather today', 'sales and bitcoin today', 'sales and flights today']) {
            const a = await createNlpSession().ask(f.adapter, c, now);
            assert.notEqual(a.kind, 'answer');
          }
        });
        await test('context: failed and unsupported questions do not poison later context', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'sales today', now);
          const bad = await s.ask(f.adapter, 'what about the weather?', now);
          assert.notEqual(bad.kind, 'answer');
          // Following unsupported question, context must not silently carry over old intent to new follow-up
          const follow = await s.ask(f.adapter, 'what about yesterday?', now);
          assert.equal(follow.kind, 'clarification'); // Previous intent was cleared by bad input!
        });
        await test('context: ambiguous follow-ups ask for clarification', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'sales today', now);
          const a = await s.ask(f.adapter, 'how about it?', now);
          assert.equal(a.kind, 'clarification');
        });
        // Phase 1.6: Real-World Language & Failure Resolution Suite
        await test('phase 1.6: Android Failure 1 - kumuta typo store overview', async () => {
          const s = createNlpSession();
          const res = await s.ask(f.adapter, 'kumuta ang tindahan karon', now);
          assert.equal(res.kind, 'answer');
          assert.equal(res.data.sales.total_cents, 18000);
          assert.equal(res.data.expenses.total_cents, 3000);
          assert.equal(res.data.purchases.total_cents, 20000);
        });
        await test('phase 1.6: Android Failure 2 - general inventory queries succeed without product entity', async () => {
          const s = createNlpSession();
          for (const q of ['Stock', 'Stocks', 'Unsa atong stocks?', 'Show inventory', 'Pila ka produkto naa sa tindahan?']) {
            s.reset();
            const res = await s.ask(f.adapter, q, now);
            assert.equal(res.kind, 'answer', `Failed on ${q}`);
            assert.equal(res.data.inventory.count, 4, `Product count mismatch on ${q}`);
            assert.equal(res.data.inventory.total_units, 10, `Total units mismatch on ${q}`);
          }
        });
        await test('phase 1.6: product entity disambiguation and specific quantity', async () => {
          const s = createNlpSession();
          const ambig = await s.ask(f.adapter, 'Naa pay Coke?', now);
          assert.equal(ambig.kind, 'clarification');
          s.reset();
          const specific = await s.ask(f.adapter, 'Naa pay Coke 1L?', now);
          assert.equal(specific.kind, 'answer');
          assert.equal(specific.data.inventory.count, 1);
          assert.equal(specific.data.inventory.total_units, 8);
          assert.equal(specific.data.inventory.products[0].name, 'Coke 1L');
          s.reset();
          const priceStock = await s.ask(f.adapter, 'Pila stock sa Coke 1L?', now);
          assert.equal(priceStock.kind, 'answer');
          assert.equal(priceStock.data.inventory.total_units, 8);
        });
        await test('phase 1.6: highest stock ordering', async () => {
          const s = createNlpSession();
          const res = await s.ask(f.adapter, 'Unsa atong pinakadaghan nga stock?', now);
          assert.equal(res.kind, 'answer');
          assert.equal(res.data.inventory.products[0].name, 'Coke 1L');
          assert.equal(res.data.inventory.products[0].current_stock, 8);
        });
        await test('phase 1.6: empty store overview explains no activity without inventing metrics', async () => {
          const emptyFixture = fixture(true);
          const s = createNlpSession();
          const res = await s.ask(emptyFixture.adapter, 'kumusta ang tindahan karon', now);
          assert.equal(res.kind, 'answer');
          assert.equal(res.data.sales.count, 0);
          assert.equal(res.data.sales.total_cents, 0);
          assert.match(res.text, /Walay narekord|No recorded|Walang narekord/i);
          emptyFixture.db.close();
        });
        for (const item of phase16Corpus) {
          await test(`phase 1.6 corpus: ${item.text}`, async () => {
            const d = detectIntent(item.text);
            if (item.intent === 'sales_or_profit') {
              assert.equal(d.kind, 'clarification');
              assert.equal(d.reason, 'sales_or_profit');
              return;
            }
            assert.equal(d.kind, 'request', `Intent mismatch on ${item.text}: expected request, got ${d.kind} (${d.reason})`);
            assert.equal(d.intents[0], item.intent, `Intent mismatch on ${item.text}: expected ${item.intent}, got ${d.intents[0]}`);
            const s = createNlpSession();
            const res = await s.ask(f.adapter, item.text, now);
            const yesterday = /yesterday|kahapon|gahapon/.test(item.text);
            assert.equal(res.kind, 'answer', `Execution failed on ${item.text}`);
            if (item.intent === 'sales') {
              const total = yesterday ? 7000 : 18000;
              assert.equal(res.data.sales.total_cents, total, `Sales total mismatch on ${item.text}`);
            }
          });
        }
        // Phase 1.7: Advanced Utang, All-Time Rankings, and Pagination Suite
        await test('phase 1.7: oldest debt identifies earliest unpaid credit transaction', async () => {
          const s = createNlpSession();
          const res = await s.ask(f.adapter, 'Who has the oldest utang?', now);
          assert.equal(res.kind, 'answer');
          assert(res.data.oldest_debt, 'Missing oldest_debt data');
          assert.equal(res.data.oldest_debt.customer_name, 'Juana Cruz');
          assert.equal(res.data.oldest_debt.receipt_no, 'TX-8');
          assert.equal(res.data.oldest_debt.sale_date, '2026-10-01');
          assert.equal(res.data.oldest_debt.remaining_cents, 9000);
          assert.equal(res.data.oldest_debt.total_cents, 9000);
          assert.match(res.text, /Juana Cruz/);
          assert.match(res.text, /TX-8/);
        });
        await test('phase 1.7: all-time top-selling products', async () => {
          const s = createNlpSession();
          const res = await s.ask(f.adapter, 'All-time top-selling products', now);
          assert.equal(res.kind, 'answer');
          assert.equal(res.request.allTime, true);
          assert.equal(res.data.top_sellers[0].name, 'Coke 1L');
          assert.equal(res.data.top_sellers[0].qty, 17); // TX 1 (10) + TX 5 (7)
          assert.equal(res.data.top_sellers[1].name, 'Rice');
          assert.equal(res.data.top_sellers[1].qty, 5); // TX 3
          assert.equal(res.data.top_sellers[2].name, 'Coke 2L');
          assert.equal(res.data.top_sellers[2].qty, 2); // TX 2 (3 - 1 refunded)
          assert.match(res.text, /All time \(since opening\)/);
        });
        await test('phase 1.7: who borrowed today identifies new credit sales', async () => {
          const s = createNlpSession();
          const res = await s.ask(f.adapter, 'Kinsay nangutang karon?', now);
          assert.equal(res.kind, 'answer');
          assert.equal(res.request.intents[0], 'credit_transactions');
          assert.equal(res.data.credit_transactions.customer_count, 1);
          assert.equal(res.data.credit_transactions.total_cents, 5000);
          assert.equal(res.data.credit_transactions.customers[0].customer_name, 'Juan Cruz');
          assert.equal(res.data.credit_transactions.customers[0].total_borrowed_cents, 5000);
          assert.match(res.text, /Juan Cruz/);
        });
        await test('phase 1.7: conversational context switch and date follow-up', async () => {
          const s = createNlpSession();
          // 1. Debt
          const r1 = await s.ask(f.adapter, 'Kinsa naay utang?', now);
          assert.equal(r1.request.intents[0], 'debt');
          // 2. Who borrowed today
          const r2 = await s.ask(f.adapter, 'Kinsay nangutang karon?', now);
          assert.equal(r2.request.intents[0], 'credit_transactions');
          assert.equal(r2.data.credit_transactions.total_cents, 5000);
          // 3. Follow-up: "Unya gahapon?" retains credit_transactions with yesterday
          const r3 = await s.ask(f.adapter, 'Unya gahapon?', now);
          assert.equal(r3.request.intents[0], 'credit_transactions');
          assert.equal(r3.request.range.from, '2026-10-23');
          assert.equal(r3.data.credit_transactions.total_cents, 0); // No utang on 2026-10-23
          assert.match(r3.text, /Walay narekord nga nangutang/);
        });
        await test('phase 1.7: pagination on large debt dataset', async () => {
          const lf = fixture(false, true);
          const s = createNlpSession();
          const p1 = await s.ask(lf.adapter, 'Show all customers with utang', now);
          assert.equal(p1.kind, 'answer');
          assert.equal(p1.data.debt.page, 1);
          assert.equal(p1.data.debt.customers.length, 10);
          assert(p1.data.debt.count > 10, 'Count should be > 10');
          assert.match(p1.text, /Showing 1–10 of/);
          assert.match(p1.text, /next/);

          const p2 = await s.ask(lf.adapter, 'Show next', now);
          assert.equal(p2.kind, 'answer');
          assert.equal(p2.data.debt.page, 2);
          assert.equal(p2.data.debt.customers.length, 10);
          assert.match(p2.text, /Showing 11–20 of/);

          const p3 = await s.ask(lf.adapter, 'Sunod', now);
          assert.equal(p3.data.debt.page, 3);
          assert.match(p3.text, /Showing 21–30 of/);

          const prev = await s.ask(lf.adapter, 'Previous page', now);
          assert.equal(prev.data.debt.page, 2);
          assert.match(prev.text, /Showing 11–20 of/);

          const back = await s.ask(lf.adapter, 'Bumalik', now);
          assert.equal(back.data.debt.page, 1);
          assert.match(back.text, /Showing 1–10 of/);

          lf.db.close();
        });
        for (const item of phase17Corpus) {
          await test(`phase 1.7 corpus: ${item.text}`, async () => {
            const d = detectIntent(item.text);
            assert.equal(d.kind, 'request', `Intent mismatch on ${item.text}: expected request, got ${d.kind} (${d.reason})`);
            assert.equal(d.intents[0], item.intent, `Intent mismatch on ${item.text}: expected ${item.intent}, got ${d.intents[0]}`);
            const s = createNlpSession();
            const res = await s.ask(f.adapter, item.text, now);
            assert.equal(res.kind, 'answer', `Execution failed on ${item.text}: ${res.kind}`);
          });
        }
        // Phase 2C Increment 1: Sales Intelligence & Conversational Comparisons
        for (const [text, first, second] of [
          ['sales today vs yesterday', 18000, 7000],
          ["today's sales versus yesterday's", 18000, 7000],
          ['sales this week vs last week', 25000, 0],
          ['sales this month vs last month', 34000, 8000],
          ['halin karon batok gahapon', 18000, 7000],
          ['benta ngayon kumpara kahapon', 18000, 7000],
        ]) {
          await test(`phase 2C sales comparison: ${text}`, async () => {
            const s = createNlpSession();
            const a = await s.ask(f.adapter, text, now);
            assert.equal(a.kind, 'answer', a.text);
            const c = a.data.comparison;
            assert.equal(c.first.total_cents, first);
            assert.equal(c.second.total_cents, second);
            assert.equal(c.difference_cents, first - second);
          });
        }
        await test('phase 2C: multi-turn conversational sequence (via clarification)', async () => {
          const s = createNlpSession();
          const q = await s.ask(f.adapter, 'Pila atong kita karon?', now);
          assert.equal(q.kind, 'clarification');
          const a = await s.ask(f.adapter, 'sales', now);
          assert.equal(a.kind, 'answer', a.text);
          assert.equal(a.data.sales.total_cents, 18000);
          assert.equal((await s.ask(f.adapter, 'Unya gahapon?', now)).data.sales.total_cents, 7000);
          const higher = await s.ask(f.adapter, 'Asa mas dako?', now);
          assert.equal(higher.data.comparison.first.total_cents, 18000);
          const diff = await s.ask(f.adapter, 'Pila ang difference?', now);
          assert.equal(diff.data.comparison.difference_cents, 11000);
          const pct = await s.ask(f.adapter, 'Pila ka percent?', now);
          assert.equal(pct.data.comparison.percent, 157.1);
        });
        await test('phase 2C: multi-turn conversational sequence (direct sales)', async () => {
          const s = createNlpSession();
          const a = await s.ask(f.adapter, 'Pila atong sales karon?', now);
          assert.equal(a.kind, 'answer', a.text);
          assert.equal(a.data.sales.total_cents, 18000);
          assert.equal((await s.ask(f.adapter, 'Unya gahapon?', now)).data.sales.total_cents, 7000);
          const higher = await s.ask(f.adapter, 'Asa mas dako?', now);
          assert.equal(higher.data.comparison.first.total_cents, 18000);
          const diff = await s.ask(f.adapter, 'Pila ang difference?', now);
          assert.equal(diff.data.comparison.difference_cents, 11000);
          const pct = await s.ask(f.adapter, 'Pila ka percent?', now);
          assert.equal(pct.data.comparison.percent, 157.1);
        });
        for (const text of [
          'compare profit today vs yesterday',
          'sales and expenses today vs yesterday',
          'not sales today vs yesterday',
          'sales excluding credit today vs yesterday',
          'sales today vs yesterday and weather',
          'expenses today vs yesterday',
          'sales 2026-02-30 vs 2026-10-23',
          'sales 2026-10-25 vs 2026-10-23',
          'sales today vs yesterday last 30 days',
          'sales 50 today vs yesterday',
        ]) {
          await test(`phase 2C scope guard: ${text}`, async () => {
            const reads = f.reads();
            const a = await createNlpSession().ask(f.adapter, text, now);
            assert.notEqual(a.kind, 'answer', a.text);
            assert.equal(f.reads(), reads);
          });
        }
        for (const text of ['Asa mas dako?', 'Pila ang difference?', 'Pila ka percent?', 'today vs yesterday']) {
          await test(`phase 2C no context: ${text}`, async () => {
            assert.notEqual((await createNlpSession().ask(f.adapter, text, now)).kind, 'answer');
          });
        }
        for (const topic of ['expenses', 'inventory', 'weather', 'profit', 'sales of Nobody', 'sales tomorrow']) {
          await test(`phase 2C topic invalidation: ${topic}`, async () => {
            const s = createNlpSession();
            await s.ask(f.adapter, 'sales today vs yesterday', now);
            await s.ask(f.adapter, topic, now);
            assert.notEqual((await s.ask(f.adapter, 'Pila ang difference?', now)).kind, 'answer');
          });
        }
        await test('phase 2C: payment filter retained for comparison follow-ups', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'cashless sales today', now);
          await s.ask(f.adapter, 'Unya gahapon?', now);
          const c = (await s.ask(f.adapter, 'Pila ang difference?', now)).data.comparison;
          assert.equal(c.payment, 'CASHLESS');
          assert.equal(c.first.total_cents, 4000);
          assert.equal(c.second.total_cents, 0);
        });
        await test('phase 2C: new payment scope invalidates comparison pair', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'cash sales today', now);
          await s.ask(f.adapter, 'cashless sales yesterday', now);
          assert.notEqual((await s.ask(f.adapter, 'Pila ang difference?', now)).kind, 'answer');
        });
        for (const mode of ['expire', 'reset', 'backward', 'rollover']) {
          await test(`phase 2C expire pair: ${mode}`, async () => {
            const s = createNlpSession();
            await s.ask(f.adapter, 'sales today vs yesterday', now);
            if (mode === 'reset') s.reset();
            const date = mode === 'expire' ? new Date(now.getTime() + 300001) : mode === 'backward' ? new Date(now.getTime() - 1) : mode === 'rollover' ? new Date(2026, 9, 25) : now;
            assert.notEqual((await s.ask(f.adapter, 'Pila ka percent?', date)).kind, 'answer');
          });
        }
        await test('phase 2C: date-only after comparison drops comparison', async () => {
          const s = createNlpSession();
          await s.ask(f.adapter, 'sales today vs yesterday', now);
          const a = await s.ask(f.adapter, 'Unya last month?', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.comparison, undefined);
          assert.equal(a.data.sales.total_cents, 8000);
        });
        for (const [text, from, to] of [
          ['sales this week vs last week', '2026-10-19', '2026-10-12'],
          ['sales this month vs last month', '2026-10-01', '2026-09-01'],
        ]) {
          await test(`phase 2C periods: ${text}`, () => {
            const c = parseComparisonDates(text, now);
            assert.equal(c.first.from, from);
            assert.equal(c.second.from, to);
          });
        }
        await test('phase 2C: January, leap-month and Monday boundaries', () => {
          const c = parseComparisonDates('sales this month vs last month', new Date(2024, 2, 1));
          assert.deepEqual(c.second, { from: '2024-02-01', to: '2024-02-29' });
          assert.equal(parseComparisonDates('sales this week vs last week', new Date(2026, 0, 5)).second.from, '2025-12-29');
          assert.equal(parseDates('last 7 days', now).range.from, '2026-10-18');
        });
        await test('phase 2C: highest completed recorded day', async () => {
          const a = await createNlpSession().ask(f.adapter, 'highest sales recorded day this week', now);
          assert.equal(a.kind, 'answer', a.text);
          assert.equal(a.data.best_day.day, '2026-10-24');
          assert.equal(a.data.best_day.total_cents, 18000);
        });
        await test('phase 2C: averages explicit calendar and receipt days', async () => {
          const a = await createNlpSession().ask(f.adapter, 'average daily sales this week', now);
          assert.equal(a.kind, 'answer');
          assert.deepEqual(a.data.average_sales, {
            total_cents: 25000,
            count: 5,
            calendar_days: 6,
            active_days: 2,
            per_calendar_day_cents: 4167,
            per_active_day_cents: 12500,
          });
        });
        await test('phase 2C: zero records and zero-value receipt differ', async () => {
          const e = fixture(true);
          const stamp = now.toISOString();
          e.db.exec('PRAGMA query_only=OFF');
          e.db.prepare("INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,created_at,updated_at) VALUES (1,'R-1',?,?,0,0,0,'CASH','COMPLETED',?,?)").run(stamp, '2026-10-24', stamp, stamp);
          e.db.exec('PRAGMA query_only=ON');
          try {
            const a = await createNlpSession().ask(e.adapter, 'sales today vs yesterday', now);
            assert.equal(a.data.comparison.first.count, 1);
            assert.equal(a.data.comparison.second.count, 0);
            assert.equal(a.data.comparison.percent, null);
            assert.match(a.text, /no recorded|walay narekord|walang narekord/i);
            assert.match(a.text, /cannot calculate|dili makwenta|hindi makwenta/i);
          } finally { e.db.close(); }
        });
        await test('phase 2C: query dispatcher cannot relabel expenses as sales comparison', async () => {
          const { queryRequest } = require('../src/services/nlp/queries.ts');
          await assert.rejects(() => queryRequest(f.adapter, {
            intents: ['expenses'],
            range: { from: '2026-10-24', to: '2026-10-24' },
            compareWith: { from: '2026-10-23', to: '2026-10-23' },
            language: 'en',
          }));
        });
        // Phase 2C Increment 2: Inventory Intelligence
        await test('phase 2C inventory: highest stock products', async () => {
          const a = await createNlpSession().ask(f.adapter, 'highest stock products', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.inventory.products[0].name, 'Coke 1L');
          assert.equal(a.data.inventory.products[0].current_stock, 8);
        });
        await test('phase 2C inventory: lowest stock products', async () => {
          const a = await createNlpSession().ask(f.adapter, 'lowest stock products', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.inventory.products[0].name, 'Rice');
          assert.equal(a.data.inventory.products[0].current_stock, 0);
        });
        await test('phase 2C inventory: out of stock products', async () => {
          const a = await createNlpSession().ask(f.adapter, 'out of stock products', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.low_stock.count, 1);
          assert.equal(a.data.low_stock.products[0].name, 'Rice');
        });
        await test('phase 2C inventory: low stock reorder level', async () => {
          const a = await createNlpSession().ask(f.adapter, 'low stock products', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.low_stock.count, 2);
        });
        await test('phase 2C inventory: restock priorities', async () => {
          const a = await createNlpSession().ask(f.adapter, 'Unsa akong unahon og kompra?', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.restock.products.length, 2);
          assert.equal(a.data.restock.products[0].name, 'Rice');
          assert.equal(a.data.restock.products[1].name, 'Coke 2L');
        });
        await test('phase 2C inventory: multi-turn conversation', async () => {
          const s = createNlpSession();
          const t1 = await s.ask(f.adapter, 'Unsa akong low stock?', now);
          assert.equal(t1.kind, 'answer');
          const t2 = await s.ask(f.adapter, 'Kinsa ana ang pinakahalin?', now);
          assert.equal(t2.kind, 'answer');
          assert.equal(t2.data.top_sellers[0].id, 3); // Rice sold 5
          assert.equal(t2.data.top_sellers[1].id, 2); // Coke 2L sold 2
          const t3 = await s.ask(f.adapter, 'Pila ilang nahabilin?', now);
          assert.equal(t3.kind, 'answer');
          assert.equal(t3.data.inventory.products[0].id, 3);
          assert.equal(t3.data.inventory.products[0].current_stock, 0);
          assert.equal(t3.data.inventory.products[1].id, 2);
          assert.equal(t3.data.inventory.products[1].current_stock, 2);
        });
        await test('phase 2C inventory: pagination next/prev', async () => {
          const e = fixture(true);
          const stamp = now.toISOString();
          e.db.exec('PRAGMA query_only=OFF');
          for (let i = 1; i <= 16; i++) {
            e.db.prepare("INSERT INTO products(id,name,barcode,pricing_mode,unit,selling_price_cents,cost_price_cents,current_stock,reorder_level,track_stock,is_active,created_at,updated_at) VALUES (?,?,?,'FIXED','pc',1000,500,5,2,1,1,?,?)").run(i, `Prod ${i}`, `B${i}`, stamp, stamp);
          }
          e.db.exec('PRAGMA query_only=ON');
          try {
            const s = createNlpSession();
            const p1 = await s.ask(e.adapter, 'inventory', now);
            assert.equal(p1.data.inventory.page, 1);
            assert.equal(p1.data.inventory.totalPages, 2);
            assert.equal(p1.data.inventory.products.length, 10);
            const p2 = await s.ask(e.adapter, 'next', now);
            assert.equal(p2.data.inventory.page, 2);
            assert.equal(p2.data.inventory.products.length, 6);
            const prev = await s.ask(e.adapter, 'previous', now);
            assert.equal(prev.data.inventory.page, 1);
          } finally { e.db.close(); }
        });
        await test('phase 2C debt: largest outstanding customer balances', async () => {
          const a = await createNlpSession().ask(f.adapter, 'Kinsa pinakadako og utang?', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.debt.customers[0].name, 'Juana Cruz');
          assert.equal(a.data.debt.customers[0].balance_cents, 9000);
        });
        await test('phase 2C debt: oldest remaining unpaid credit receipt', async () => {
          const a = await createNlpSession().ask(f.adapter, 'oldest debt', now);
          assert.equal(a.kind, 'answer');
          assert.equal(a.data.oldest_debt.receipt_no, 'TX-8');
          assert.equal(a.data.oldest_debt.customer_name, 'Juana Cruz');
          assert.equal(a.data.oldest_debt.remaining_cents, 9000);
        });
        await test('phase 2C debt: customer utang and follow-up last payment', async () => {
          const s = createNlpSession();
          const t1 = await s.ask(f.adapter, 'Pila pa ang utang ni Juan Cruz?', now);
          assert.equal(t1.kind, 'answer');
          assert.equal(t1.data.debt.customers[0].balance_cents, 2000);
          const t2 = await s.ask(f.adapter, 'Kanus-a siya last nibayad?', now);
          assert.equal(t2.kind, 'answer');
          assert.match(t2.text, /2026-10-24/);
        });
        await test('phase 2C debt: customers with multiple outstanding receipts', async () => {
          const e = fixture(true);
          const stamp = now.toISOString();
          e.db.exec('PRAGMA query_only=OFF');
          e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (10,'Multi Buyer',5000,?)").run(stamp);
          e.db.prepare("INSERT INTO transactions(id,receipt_no,datetime,sale_date,subtotal_cents,discount_total_cents,total_cents,payment_type,status,customer_id,utang_paid_cents,created_at,updated_at) VALUES (101,'R-101',?,'2026-10-20',2000,0,2000,'UTANG','COMPLETED',10,0,?,?),(102,'R-102',?,'2026-10-22',3000,0,3000,'UTANG','COMPLETED',10,0,?,?)").run(stamp, stamp, stamp, stamp, stamp, stamp);
          e.db.exec('PRAGMA query_only=ON');
          try {
            const a = await createNlpSession().ask(e.adapter, 'customers with multiple unpaid receipts', now);
            assert.equal(a.kind, 'answer');
            assert.equal(a.data.multiple_debts.customers[0].name, 'Multi Buyer');
            assert.equal(a.data.multiple_debts.customers[0].receipt_count, 2);
          } finally { e.db.close(); }
        });
        await test('phase 2C debt: stale debt pagination next/prev', async () => {
          const e = fixture(true);
          const stamp = now.toISOString();
          e.db.exec('PRAGMA query_only=OFF');
          for (let i = 1; i <= 15; i++) {
            e.db.prepare("INSERT INTO customers(id,name,balance_cents,created_at) VALUES (?,?,500,?)").run(i + 10, `Debtor ${i}`, stamp);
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
        // Phase 2E.3: Everyday Language Refinement & Quality Gate Suite
        const phase2e3Cases = [
          { name: 'phase 2e.3: inventory colloquial check', text: 'Check daw if naa pay stock sa Coke 1L diha boss', kind: 'answer', intent: 'inventory' },
          { name: 'phase 2e.3: fronted customer utang list check', text: 'Naa bay utang si Juana Cruz sa atong listahan?', kind: 'answer', intent: 'debt' },
          { name: 'phase 2e.3: cash collections drawer inflow', text: 'Magkano ang pumasok na cash sa drawer ngayong araw?', kind: 'answer', intent: 'collections' },
          { name: 'phase 2e.3: debt repayments transaction list', text: 'Show all debt repayment transactions collected today', kind: 'answer', intent: 'collections' },
          { name: 'phase 2e.3: morning restock purchase query limitation', text: 'Pila ang nagasto sa kompra ganihang buntag?', kind: 'limitation', intent: 'purchases' },
          { name: 'phase 2e.3: weekly stock purchasing expenses', text: 'Magkano ang kabuuang gastos sa pamimili ng stock ngayong linggo?', kind: 'answer', intent: 'purchases' },
          { name: 'phase 2e.3: overview for this day', text: 'Pangkalahatang ulat ng tindahan para sa araw na ito', kind: 'answer', intent: 'overview' },
          { name: 'phase 2e.3: future profit limitation refusal', text: 'What is our projected net profit for next month?', kind: 'limitation', intent: 'profit' },
          { name: 'phase 2e.3: sub-day evening sales query', text: 'Sales yesterday evening', kind: 'answer', intent: 'sales' },
        ];
        for (const c of phase2e3Cases) {
          await test(c.name, async () => {
            const s = createNlpSession();
            const a = await s.ask(f.adapter, c.text, now);
            assert.equal(a.kind, c.kind, `Expected kind ${c.kind} for ${c.text}, got ${a.kind}`);
            if (c.kind === 'answer') {
              assert(a.request && a.request.intents.includes(c.intent), `Expected intent ${c.intent} for ${c.text}, got ${a.request?.intents}`);
            }
          });
        }
        await test('all tables unchanged after full suite',()=>assert.equal(f.snapshot(),before));
        f.db.close();
      }
    }
  }
} finally {
  Module._load = originalLoad;
  if (originalTs) Module._extensions['.ts'] = originalTs; else delete Module._extensions['.ts'];
}
console.log(JSON.stringify({ checks, corpus: corpus.length, phase16: phase16Corpus.length, phase17: phase17Corpus.length, ambiguous: ambiguous.length, negatives: negatives.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
