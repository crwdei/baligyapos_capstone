import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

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
const { detectIntent } = require('../src/services/nlp/intents.ts');

function createAuditFixture(extra = () => {}) {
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

export const bisayaCorpus = [
  // 1. Sales (8)
  {
    id: 'CEB-001',
    category: 'sales',
    text: 'Pila may nahalin nato karon?',
    linguisticFeature: 'ligature_-y (may = ma\'y / man ang)',
    targetIntent: 'sales',
    expectedKind: 'answer',
    note: 'Everyday Bisaya question asking for total revenue today. Should map to sales.'
  },
  {
    id: 'CEB-002',
    category: 'sales',
    text: 'Dako bag halin gahapon?',
    linguisticFeature: 'ligature_-g / contraction (bag = ba\'g / ba ug)',
    targetIntent: 'sales_or_profit',
    expectedKind: 'clarification',
    note: 'Subjective comparison / ambiguous revenue vs profit inquiry for yesterday; expects clarification.'
  },
  {
    id: 'CEB-003',
    category: 'sales',
    text: 'Pila kabuok transactions nahitabo karong adlawa?',
    linguisticFeature: 'ligature_-a (adlawa) + transaction count',
    targetIntent: 'sales',
    expectedKind: 'answer',
    note: 'Transaction volume inquiry today with -a suffixed temporal noun.'
  },
  {
    id: 'CEB-004',
    category: 'sales',
    text: 'Halina karong adlawa, pila man?',
    linguisticFeature: 'inverted_word_order (topic-first) + ligature_-a (halina, adlawa)',
    targetIntent: 'sales_or_profit',
    expectedKind: 'clarification',
    note: 'Inverted predicate with topic "Halina" (halin + -a) followed by question.'
  },
  {
    id: 'CEB-005',
    category: 'sales',
    text: 'Kusog ba atong halin karong semanaha?',
    linguisticFeature: 'ligature_-a (semanaha) + qualitative question',
    targetIntent: 'sales_or_profit',
    expectedKind: 'clarification',
    note: 'Qualitative sales query for the week requiring revenue vs profit clarification.'
  },
  {
    id: 'CEB-006',
    category: 'sales',
    text: 'Pila ang halin sa miaging semana?',
    linguisticFeature: 'temporal_phrase (miaging semana) + halin',
    targetIntent: 'sales_or_profit',
    expectedKind: 'clarification',
    note: 'Sales vs profit ambiguity on past week period.'
  },
  {
    id: 'CEB-007',
    category: 'sales',
    text: 'Pila atong cash sales karong adlawa?',
    linguisticFeature: 'ligature_-a (adlawa) + payment_filter (cash sales)',
    targetIntent: 'sales',
    expectedKind: 'answer',
    note: 'Filtered sales query for CASH payments today.'
  },
  {
    id: 'CEB-008',
    category: 'sales',
    text: 'Nakahalin ba ta ug dako ganihang buntag?',
    linguisticFeature: 'verbal_prefix_naka- + time_marker (ganihang buntag)',
    targetIntent: 'sales_or_profit',
    expectedKind: 'clarification',
    note: 'Sub-day morning sales inquiry with qualitative marker dako.'
  },

  // 2. Inventory (9)
  {
    id: 'CEB-009',
    category: 'inventory',
    text: 'Naa pay nahabilin nga Sardinas 555?',
    linguisticFeature: 'adjectival_ligature (nahabilin nga) + item query',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Checking specific stock of Sardinas 555.'
  },
  {
    id: 'CEB-010',
    category: 'inventory',
    text: 'Pila pa kabuok nabilin sa Coke Mismo?',
    linguisticFeature: 'phonological_contraction (nabilin for nahabilin) + entity query',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Stock quantity query for specific product Coke Mismo.'
  },
  {
    id: 'CEB-011',
    category: 'inventory',
    text: 'Unsay mga paninda nga hapit na mahurot?',
    linguisticFeature: 'ligature_-y (unsay) + low_stock idiom (hapit na mahurot)',
    targetIntent: 'low_stock',
    expectedKind: 'answer',
    note: 'Low stock product list query.'
  },
  {
    id: 'CEB-012',
    category: 'inventory',
    text: 'Hurot na ba ang Lucky Me Pancit Canton?',
    linguisticFeature: 'stative_verb_fronting (hurot na ba) + single item',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Zero-stock inquiry for a specific product.'
  },
  {
    id: 'CEB-013',
    category: 'inventory',
    text: 'Stock sa Coke 1.5L, pila pa?',
    linguisticFeature: 'inverted_word_order (entity topic first, question post-posed)',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Inverted stock query specifying product before interrogative.'
  },
  {
    id: 'CEB-014',
    category: 'inventory',
    text: 'Naay Coke Mismo diha?',
    linguisticFeature: 'deictic_particle (diha) + bare existential (naay)',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Colloquial counter inquiry: Is there Coke Mismo there?'
  },
  {
    id: 'CEB-015',
    category: 'inventory',
    text: 'Pila kabuok paninda tanan sa tindahan karon?',
    linguisticFeature: 'catalog_size_inquiry (paninda tanan sa tindahan)',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    note: 'Total count of active catalog products in store.'
  },
  {
    id: 'CEB-016',
    category: 'inventory',
    text: 'Unsa may mga produkto nga nahutdan na?',
    linguisticFeature: 'particle_may (unsa may) + stative_verb (nahutdan na)',
    targetIntent: 'low_stock',
    expectedKind: 'answer',
    note: 'Out-of-stock items query.'
  },
  {
    id: 'CEB-017',
    category: 'inventory',
    text: 'Asa may gamay na lag stock sa atong mga tinda?',
    linguisticFeature: 'enclitic_cluster (na lag = na lang ug) + superlative/diminutive',
    targetIntent: 'low_stock',
    expectedKind: 'answer',
    note: 'Low stock items query using colloquial Cebuano enclitic cluster.'
  },

  // 3. Utang (10)
  {
    id: 'CEB-018',
    category: 'utang',
    text: 'Kinsay pinakadakog utang?',
    linguisticFeature: 'ligature_-g attached to superlative (pinakadakog = pinakadako ug)',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Customer with highest outstanding utang.'
  },
  {
    id: 'CEB-019',
    category: 'utang',
    text: 'Pila pay utang ni Juan Cruz?',
    linguisticFeature: 'contraction_pay (pa\'y = pa ang) + customer utang',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Customer debt query using everyday Bisaya pa\'y contraction.'
  },
  {
    id: 'CEB-020',
    category: 'utang',
    text: 'Naa ba siyay utang si Pedro Santos?',
    linguisticFeature: 'pronoun_contraction (siyay = siya ug / siya\'y) + right dislocation',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Customer utang balance check with pleonastic pronoun siyay.'
  },
  {
    id: 'CEB-021',
    category: 'utang',
    text: 'Kinsay mga nangutang ganihang buntag?',
    linguisticFeature: 'temporal_phrase (ganihang buntag) + credit transactions',
    targetIntent: 'credit_transactions',
    expectedKind: 'answer',
    note: 'Credit purchases made this morning (today credit sales).'
  },
  {
    id: 'CEB-022',
    category: 'utang',
    text: 'Pila tanan ang pautang sa tindahan karon?',
    linguisticFeature: 'lexical_variant (pautang sa tindahan) for total debt',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Total store-wide accounts receivable balance.'
  },
  {
    id: 'CEB-023',
    category: 'utang',
    text: 'Kinsa may dugay na kaayong wa nakabayad?',
    linguisticFeature: 'contraction_wa (wala) + intensifier_kaayong + verbal_prefix_naka-',
    targetIntent: 'stale_debt',
    expectedKind: 'answer',
    note: 'Stale debt (> 30 days) overdue customer query.'
  },
  {
    id: 'CEB-024',
    category: 'utang',
    text: 'Kinsay pinakaunang nangutang nga wa pa kabayad?',
    linguisticFeature: 'contraction_wa (wala) + oldest_debt superlative',
    targetIntent: 'oldest_debt',
    expectedKind: 'answer',
    note: 'Oldest uncollected credit account inquiry.'
  },
  {
    id: 'CEB-025',
    category: 'utang',
    text: 'Si Juana Cruz, pila iyang utang karon?',
    linguisticFeature: 'inverted_word_order (topicalized customer name first)',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Inverted customer debt balance query.'
  },
  {
    id: 'CEB-026',
    category: 'utang',
    text: 'Daghan bag utang ang mga suki karon?',
    linguisticFeature: 'ligature_-g / contraction (bag = ba\'g) + merchant_term (suki)',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Broad customer credit inquiry using merchant vocabulary suki.'
  },
  {
    id: 'CEB-027',
    category: 'utang',
    text: 'Pila kabuok tawo ang naay utang karon?',
    linguisticFeature: 'headcount_interrogative (pila kabuok tawo)',
    targetIntent: 'debt',
    expectedKind: 'answer',
    note: 'Count of customers with outstanding utang.'
  },

  // 4. Payments (8)
  {
    id: 'CEB-028',
    category: 'payments',
    text: 'Kinsay nibayad karong adlawa?',
    linguisticFeature: 'ligature_-a (adlawa) + collections actor query',
    targetIntent: 'collections',
    expectedKind: 'answer',
    note: 'Repayments / collections received today.'
  },
  {
    id: 'CEB-029',
    category: 'payments',
    text: 'Pila may nakolekta nga bayad karon?',
    linguisticFeature: 'ligature_-y (may) + verbal_past (nakolekta)',
    targetIntent: 'collections',
    expectedKind: 'answer',
    note: 'Collections amount received today.'
  },
  {
    id: 'CEB-030',
    category: 'payments',
    text: 'Kanus-a man ulihing nibayad si Juan Cruz?',
    linguisticFeature: 'regional_synonym (ulihing for last/huling) + customer query',
    targetIntent: 'last_payment',
    expectedKind: 'answer',
    note: 'Customer last repayment date query using Bisaya ulihing.'
  },
  {
    id: 'CEB-031',
    category: 'payments',
    text: 'Pila may gibayad ni Juana Cruz gahapon?',
    linguisticFeature: 'ligature_-y (may) + specific customer repayment amount',
    targetIntent: 'last_payment',
    expectedKind: 'answer',
    note: 'Amount paid by specific customer yesterday.'
  },
  {
    id: 'CEB-032',
    category: 'payments',
    text: 'Naa bay nibayad og utang gahapon?',
    linguisticFeature: 'preposition_og (og utang vs sa utang)',
    targetIntent: 'collections',
    expectedKind: 'answer',
    note: 'Repayments inquiry for yesterday.'
  },
  {
    id: 'CEB-033',
    category: 'payments',
    text: 'Si Juan Cruz, kanus-a siya last nibayad?',
    linguisticFeature: 'inverted_word_order (customer name fronted before question)',
    targetIntent: 'last_payment',
    expectedKind: 'answer',
    note: 'Inverted last payment query with topic-fronted customer.'
  },
  {
    id: 'CEB-034',
    category: 'payments',
    text: 'Kinsay nagbayad og utang karong semanaha?',
    linguisticFeature: 'ligature_-a (semanaha) + weekly collections query',
    targetIntent: 'collections',
    expectedKind: 'answer',
    note: 'Repayments list for the current week.'
  },
  {
    id: 'CEB-035',
    category: 'payments',
    text: 'Pila ang cashless collections karong adlawa?',
    linguisticFeature: 'payment_filter (cashless) + ligature_-a (adlawa)',
    targetIntent: 'collections',
    expectedKind: 'answer',
    note: 'E-wallet/cashless collections breakdown today.'
  },

  // 5. Expenses & Purchases (7)
  {
    id: 'CEB-036',
    category: 'expenses',
    text: 'Pila may nagasto nato karon?',
    linguisticFeature: 'ligature_-y (may) + nagasto verbal form',
    targetIntent: 'expenses',
    expectedKind: 'answer',
    note: 'Operating expenses recorded today.'
  },
  {
    id: 'CEB-037',
    category: 'expenses',
    text: 'Unsay pinakadakong gasto karong buwana?',
    linguisticFeature: 'ligature_-ng (pinakadakong) + ligature_-a (buwana)',
    targetIntent: 'expense_breakdown',
    expectedKind: 'answer',
    note: 'Largest operating expense category this month.'
  },
  {
    id: 'CEB-038',
    category: 'expenses',
    text: 'Pila atong nakompra karong adlawa?',
    linguisticFeature: 'verbal_form_nakompra (na- + kompra) + ligature_-a (adlawa)',
    targetIntent: 'purchases',
    expectedKind: 'answer',
    note: 'Total inventory purchases (kompra) recorded today.'
  },
  {
    id: 'CEB-039',
    category: 'expenses',
    text: 'Pila ang nagasto sa pamalit sa miaging semana?',
    linguisticFeature: 'lexical_variant (pamalit for inventory purchases) + miaging semana',
    targetIntent: 'purchases',
    expectedKind: 'answer',
    note: 'Purchases of store inventory last week.'
  },
  {
    id: 'CEB-040',
    category: 'expenses',
    text: 'Kompra gahapon, pila man?',
    linguisticFeature: 'inverted_word_order (kompra topic fronted)',
    targetIntent: 'purchases',
    expectedKind: 'answer',
    note: 'Inverted inquiry for yesterday inventory purchases.'
  },
  {
    id: 'CEB-041',
    category: 'expenses',
    text: 'Kinsa atong mga suppliers sa kompra?',
    linguisticFeature: 'supplier_directory_inquiry (suppliers sa kompra)',
    targetIntent: 'suppliers',
    expectedKind: 'answer',
    note: 'Supplier listing query.'
  },
  {
    id: 'CEB-042',
    category: 'expenses',
    text: 'Pila atong nagasto sa kuryente karong adlawa?',
    linguisticFeature: 'specific_expense_category (kuryente / electricity)',
    targetIntent: 'expenses',
    expectedKind: 'answer',
    note: 'Category-specific expense check.'
  },

  // 6. Store Health & Overview (5)
  {
    id: 'CEB-043',
    category: 'overview',
    text: 'Kumusta man atong tindahan karon?',
    linguisticFeature: 'enclitic_particle (kumusta man) + store summary',
    targetIntent: 'overview',
    expectedKind: 'answer',
    note: 'General store overview and daily pulse.'
  },
  {
    id: 'CEB-044',
    category: 'overview',
    text: 'Unsay kahimtang sa atong tindahan karong adlawa?',
    linguisticFeature: 'ligature_-y (unsay) + ligature_-a (adlawa) + kahimtang',
    targetIntent: 'overview',
    expectedKind: 'answer',
    note: 'Store status / performance overview.'
  },
  {
    id: 'CEB-045',
    category: 'overview',
    text: 'Unsay balita sa tindahan karon?',
    linguisticFeature: 'colloquial_pulse_query (unsay balita sa tindahan)',
    targetIntent: 'overview',
    expectedKind: 'answer',
    note: 'Everyday colloquial pulse of the shop.'
  },
  {
    id: 'CEB-046',
    category: 'overview',
    text: 'Unsay angay nakong bantayan sa tindahan?',
    linguisticFeature: 'regional_modal (angay for Tagalog dapat) + action items',
    targetIntent: 'overview',
    expectedKind: 'answer',
    note: 'Attention-requiring action items in store.'
  },
  {
    id: 'CEB-047',
    category: 'overview',
    text: 'Maayo ba ang dagan sa tindahan karon?',
    linguisticFeature: 'idiomatic_flow (dagan sa tindahan = store operational health)',
    targetIntent: 'overview',
    expectedKind: 'answer',
    note: 'Store health inquiry using idiomatic flow phrasing.'
  },

  // 7. Unsupported by Data & Strict Boundary Inquiries (5)
  {
    id: 'CEB-048',
    category: 'unsupported',
    text: 'Pila atong ginansya karon?',
    linguisticFeature: 'profit_query_without_cogs (ginansya)',
    targetIntent: 'profit',
    expectedKind: 'limitation',
    note: 'Profit cannot be calculated without item-level historical COGS; engine must return limitation.'
  },
  {
    id: 'CEB-049',
    category: 'unsupported',
    text: 'Unsa atong mga tinda nga hinay mahalin?',
    linguisticFeature: 'slow_moving_inventory (hinay mahalin)',
    targetIntent: 'unsupported',
    expectedKind: 'unsupported',
    note: 'Slow moving inventory requires multi-month turnover baseline not in single offline table.'
  },
  {
    id: 'CEB-050',
    category: 'unsupported',
    text: 'Kinsay pinakadaghan og napalit nga customer?',
    linguisticFeature: 'customer_ranking_by_sales (pinakadaghan og napalit)',
    targetIntent: 'unsupported',
    expectedKind: 'unsupported',
    note: 'Cash sales are anonymous; customer purchase volume is only partial.'
  },
  {
    id: 'CEB-051',
    category: 'unsupported',
    text: 'Tagpila ang Coke 1.5L?',
    linguisticFeature: 'price_lookup_inquiry (tagpila)',
    targetIntent: 'unsupported',
    expectedKind: 'unsupported',
    note: 'Assistant is analytics-oriented; standalone price check is unsupported query.'
  },
  {
    id: 'CEB-052',
    category: 'unsupported',
    text: 'Pila atong halin ugma?',
    linguisticFeature: 'future_temporal_marker (ugma / tomorrow)',
    targetIntent: 'date_rejection',
    expectedKind: 'clarification',
    note: 'Future date queries must be rejected with date error/clarification.'
  }
];

export async function runAudit() {
  const f = createAuditFixture();
  const now = new Date('2026-10-24T12:00:00.000Z');
  const results = [];

  for (const item of bisayaCorpus) {
    const session = createNlpSession();
    let response;

    try {
      response = await session.ask(f.adapter, item.text, now);

      let classification = 'SUPPORTED_CORRECT';
      let failureReason = '';

      const returnedIntents = response.request?.intents || [];

      if (response.kind === 'rejected') {
        if (item.expectedKind === 'rejected') {
          classification = 'SUPPORTED_CORRECT';
          failureReason = 'Correctly rejected mutating query';
        } else {
          classification = 'MISSING_CAPABILITY';
          failureReason = `Falsely rejected query with readonly error (matched mutation pattern)`;
        }
      } else if (response.kind === 'error') {
        classification = 'MISSING_CAPABILITY';
        failureReason = `Runtime error: ${response.text}`;
      } else if (item.expectedKind === 'limitation') {
        if (response.kind === 'limitation') {
          classification = 'SUPPORTED_CORRECT';
          failureReason = 'Correctly stated financial/historical schema limitation';
        } else {
          classification = 'MISCLASSIFIED';
          failureReason = `Expected limitation response, but got ${response.kind}`;
        }
      } else if (item.expectedKind === 'unsupported') {
        if (response.kind === 'unsupported' || response.kind === 'limitation') {
          classification = 'UNSUPPORTED_BY_DATA';
          failureReason = 'Safely identified unsupported scope';
        } else {
          classification = 'MISCLASSIFIED';
          failureReason = `Expected unsupported rejection, got ${response.kind}`;
        }
      } else if (item.expectedKind === 'clarification') {
        if (response.kind === 'clarification') {
          classification = 'SUPPORTED_CORRECT';
          failureReason = `Correctly requested clarification (${response.text.slice(0, 80)}...)`;
        } else {
          classification = 'MISCLASSIFIED';
          failureReason = `Expected clarification, got ${response.kind}`;
        }
      } else if (response.kind === 'unsupported') {
        classification = 'MISSING_CAPABILITY';
        failureReason = `Engine returned unsupported rejection on legitimate merchant question`;
      } else if (response.kind === 'clarification') {
        classification = 'SUPPORTED_BUT_FRAGILE';
        failureReason = `Unexpected clarification triggered on specific query (${response.text.slice(0, 80)}...)`;
      } else if (response.kind === 'not_found') {
        classification = 'MISSING_CAPABILITY';
        failureReason = `Entity resolution failed to find product/customer due to unstripped particles`;
      } else {
        // Answer returned
        if (item.targetIntent && !returnedIntents.includes(item.targetIntent)) {
          classification = 'MISCLASSIFIED';
          failureReason = `Misclassified: expected intent [${item.targetIntent}], got [${returnedIntents.join(', ')}]`;
        } else {
          classification = 'SUPPORTED_CORRECT';
          failureReason = `Correctly answered with intent [${returnedIntents.join(', ')}]`;
        }
      }

      results.push({
        id: item.id,
        category: item.category,
        text: item.text,
        linguisticFeature: item.linguisticFeature,
        targetIntent: item.targetIntent,
        expectedKind: item.expectedKind,
        actualKind: response.kind,
        actualIntents: returnedIntents,
        classification,
        reason: failureReason,
        sampleOutputText: response.text ? response.text.replace(/\s+/g, ' ').slice(0, 150) : ''
      });
    } catch (err) {
      results.push({
        id: item.id,
        category: item.category,
        text: item.text,
        linguisticFeature: item.linguisticFeature,
        targetIntent: item.targetIntent,
        expectedKind: item.expectedKind,
        actualKind: 'exception',
        actualIntents: [],
        classification: 'MISSING_CAPABILITY',
        reason: `Unhandled exception: ${err.message}`,
        sampleOutputText: ''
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

  return { counts, total: results.length, results };
}

if (process.argv[1] && process.argv[1].endsWith('audit_bisaya_phase2e.mjs')) {
  runAudit().then(({ counts, total, results }) => {
    console.log(`\n=== CEBUANO / BISAYA QUALITY AUDIT BASELINE (52 Questions) ===`);
    console.log(`Total questions: ${total}`);
    console.log(JSON.stringify(counts, null, 2));

    const gaps = results.filter(r => r.classification !== 'SUPPORTED_CORRECT');
    console.log(`\nIdentified Gaps / Fragilities (${gaps.length}):`);
    for (const g of gaps) {
      console.log(`- [${g.id}] [${g.category}] "${g.text}"`);
      console.log(`  Classification: ${g.classification}`);
      console.log(`  Reason: ${g.reason}`);
      console.log(`  Linguistic feature: ${g.linguisticFeature}`);
    }
  });
}
