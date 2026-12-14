import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createAuditFixture, allExisting } = await import('./audit_phase2e_runner.mjs');

const { createNlpSession } = require('../src/services/nlp/index.ts');
const { detectIntent } = require('../src/services/nlp/intents.ts');
const { normalize, languageOf } = require('../src/services/nlp/normalize.ts');
const { parseDates } = require('../src/services/nlp/dates.ts');

const questionsMeta = [
  // Category A: Daily Sales & Payment Breakdown (Cash, GCash, Maya, Utang)
  {
    id: 'TE01',
    text: 'Boss, magkano ang total sales natin ngayon?',
    lang: 'tl',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly matches sales intent with conversational filler "boss", returning total completed sales and payment breakdown for today.'
  },
  {
    id: 'TE02',
    text: 'Magkano ang pumasok sa GCash today boss?',
    lang: 'taglish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Inflow verb "pumasok" is not mapped to sales/collections. GCash normalizes to cashless, but lacks a recognized metric noun, resulting in unsupported rejection.'
  },
  {
    id: 'TE03',
    text: 'Maya sales natin kahapon kuya',
    lang: 'taglish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly maps Maya to cashless filter and resolves yesterday date with conversational filler "kuya".'
  },
  {
    id: 'TE04',
    text: 'Paki-check naman ng GCash sales natin today boss',
    lang: 'taglish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_BUT_FRAGILE',
    reason: 'Hyphenated colloquial verb "paki-check" retains "-check" after punctuation normalization. Missing from stopword whitelist, tripping strict residue check.'
  },
  {
    id: 'TE05',
    text: 'Total cash sales kahapon lods',
    lang: 'taglish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Successfully handles colloquial internet/merchant slang "lods" and filters by CASH payment for yesterday.'
  },
  {
    id: 'TE06',
    text: 'How much cashless sales did we make yesterday?',
    lang: 'en',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Natural English past-tense verb "make" in commercial inquiry "did we make" is missing from the English stopword whitelist, causing false scope clarification.'
  },
  {
    id: 'TE07',
    text: 'Pila ang total cash sales nato gahapon boss?',
    lang: 'bislish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Successfully resolves Bislish blend (Cebuano "pila", "nato", "gahapon" + English "total cash sales" + filler "boss").'
  },
  {
    id: 'TE08',
    text: 'May na-record ba tayong utang sales ngayong araw?',
    lang: 'taglish',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Hyphenated verb "na-record" and plural ligature pronoun "tayong" are missing from stopword whitelist, tripping residue check.'
  },
  {
    id: 'TE09',
    text: 'Magkano pumasok sa Maya ngayong araw?',
    lang: 'tl',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Tagalog cash-inflow idiom "pumasok sa [wallet]" lacks intent mapping for sales or collections inflow.'
  },
  {
    id: 'TE10',
    text: 'How much were our total sales this week?',
    lang: 'en',
    category: 'A_sales_payment',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly parses English past copula "were our" and evaluates weekly date range Monday through Saturday.'
  },

  // Category B: Products, Stock Status & Restock
  {
    id: 'TE11',
    text: 'Meron pa ba tayong stock ng Coke 1.5L?',
    lang: 'taglish',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly matches inventory query and exact product "Coke 1.5L", returning 5 units.'
  },
  {
    id: 'TE12',
    text: 'May Coke pa ba tayo boss?',
    lang: 'taglish',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'clarification',
    classification: 'SUPPORTED_BUT_FRAGILE',
    reason: 'Regex in intents.ts line 37 requires "(?:pa ba|ba|pa)(?: tayo)?$" at string end. Trailing filler "boss" breaks anchor, leaving "coke" in scope residue instead of triggering product disambiguation.'
  },
  {
    id: 'TE13',
    text: 'Kuya paki check nga kung may stock pa tayo ng Coke 1.5L',
    lang: 'taglish',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Everyday conversational particles "check", "kung", and "tayo" are missing from stopword whitelist, preventing entity extraction.'
  },
  {
    id: 'TE14',
    text: 'Ilan pa ang natitirang Sardinas 555 po?',
    lang: 'tl',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    classification: 'MISCLASSIFIED',
    reason: 'Whitespace syntax flaw in intents.ts line 35: "\\s+(of|for|ni|ng|sa|ang)?\\s+" requires two spaces when preposition is omitted. Collapsed single space causes regex mismatch and trips false scope clarification.'
  },
  {
    id: 'TE15',
    text: 'What products are currently running low on stock?',
    lang: 'en',
    category: 'B_inventory_stock',
    targetIntent: 'low_stock',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Temporal modifier "currently" is absent from stopword list, causing valid English inquiry to fail residue check.'
  },
  {
    id: 'TE16',
    text: 'Alin sa mga paninda natin ang pinakamabilis maubos?',
    lang: 'tl',
    category: 'B_inventory_stock',
    targetIntent: 'top_sellers',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Superlative compound "pinakamabilis" and stative verb "maubos" are missing from top_sellers and low_stock regexes.'
  },
  {
    id: 'TE17',
    text: 'Ano-anong paninda ang dapat unahing bilhin?',
    lang: 'tl',
    category: 'B_inventory_stock',
    targetIntent: 'restock_insight',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly parses reduplicated Tagalog interrogative "ano-anong" and identifies restock urgency insight.'
  },
  {
    id: 'TE18',
    text: 'Do we have any stock left for Untracked Candy?',
    lang: 'en',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    classification: 'MISCLASSIFIED',
    reason: 'availMatch regex incorrectly anchors to delimiter "left", capturing "any stock " as the entity name instead of "Untracked Candy", yielding false not_found.'
  },
  {
    id: 'TE19',
    text: 'Paki-lista naman ang mga paubos na paninda lods',
    lang: 'taglish',
    category: 'B_inventory_stock',
    targetIntent: 'low_stock',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly matches low_stock intent with polite request "paki-lista" and slang particle "lods".'
  },
  {
    id: 'TE20',
    text: 'Check daw if naa pay stock sa Lucky Me Pancit Canton',
    lang: 'bislish',
    category: 'B_inventory_stock',
    targetIntent: 'inventory',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Bislish particles "check", "daw", and "if" are not in stopword whitelist, triggering scope clarification.'
  },

  // Category C: Customer Debt & Collections
  {
    id: 'TE21',
    text: 'Magkano ang utang ni Juan Cruz ngayon?',
    lang: 'tl',
    category: 'C_debt_collections',
    targetIntent: 'debt',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly extracts customer "Juan Cruz" and returns current outstanding debt of ₱20.00.'
  },
  {
    id: 'TE22',
    text: 'Magkano pa ang utang ni Cruz boss?',
    lang: 'taglish',
    category: 'C_debt_collections',
    targetIntent: 'debt',
    expectedKind: 'clarification',
    classification: 'AMBIGUOUS',
    reason: 'Trailing filler "boss" leaks into entity name as "Cruz boss", preventing partial entity disambiguation between Juan Cruz and Juana Cruz, returning not_found.'
  },
  {
    id: 'TE23',
    text: 'Sino po ang may pinakamalaking utang sa tindahan?',
    lang: 'tl',
    category: 'C_debt_collections',
    targetIntent: 'debt',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly routes superlative debtor query with polite particle "po", listing top debtors ranked by balance.'
  },
  {
    id: 'TE24',
    text: 'Kailan huling nag-abot ng bayad si Juan Cruz boss?',
    lang: 'tl',
    category: 'C_debt_collections',
    targetIntent: 'last_payment',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Colloquial repayment idiom "nag-abot ng bayad" is not mapped in last_payment regex rules.'
  },
  {
    id: 'TE25',
    text: 'Sino-sino ang mga may utang na matagal nang hindi nagbabayad?',
    lang: 'tl',
    category: 'C_debt_collections',
    targetIntent: 'stale_debt',
    expectedKind: 'answer',
    classification: 'SUPPORTED_BUT_FRAGILE',
    reason: 'Hyphenated reduplication "sino-sino" retains hyphen through normalization and is not in stopword list, causing scope clarification unless written without hyphen.'
  },
  {
    id: 'TE26',
    text: 'How much total cash collections did we get today?',
    lang: 'en',
    category: 'C_debt_collections',
    targetIntent: 'collections',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'English verb "get" is absent from stopwords, causing valid cash collections inquiry to fail residue check.'
  },
  {
    id: 'TE27',
    text: 'Meron bang nagbayad ng utang thru GCash kahapon?',
    lang: 'taglish',
    category: 'C_debt_collections',
    targetIntent: 'collections',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Preposition "thru" is unhandled and "meron bang nagbayad" creates conflict between inventory and collections intents.'
  },
  {
    id: 'TE28',
    text: 'Nagbayad na ba si Pedro Santos kahapon?',
    lang: 'tl',
    category: 'C_debt_collections',
    targetIntent: 'last_payment',
    expectedKind: 'answer',
    classification: 'MISCLASSIFIED',
    reason: 'Line 38 fails to extract customer when query begins with "nagbayad na ba si", leaving "pedro santos" in residue and returning scope clarification.'
  },
  {
    id: 'TE29',
    text: 'Who are our overdue customers this month?',
    lang: 'en',
    category: 'C_debt_collections',
    targetIntent: 'stale_debt',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly matches stale_debt intent and evaluates calendar month window.'
  },
  {
    id: 'TE30',
    text: 'Pila ang total collections nato today boss?',
    lang: 'bislish',
    category: 'C_debt_collections',
    targetIntent: 'collections',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly parses Bislish collections request with filler "boss", reporting cash and cashless breakdown.'
  },

  // Category D: Store Health, Expenses, Kompra & Overview
  {
    id: 'TE31',
    text: 'Kumusta naman ang lagay ng tindahan natin today boss?',
    lang: 'taglish',
    category: 'D_overview_expenses',
    targetIntent: 'overview',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly routes to overview intent with conversational filler "naman" and Taglish particle "today boss".'
  },
  {
    id: 'TE32',
    text: 'Ano po ang summary ng store performance natin today lods?',
    lang: 'taglish',
    category: 'D_overview_expenses',
    targetIntent: 'overview',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly routes store performance inquiry with polite particle "po" and modern slang "lods".'
  },
  {
    id: 'TE33',
    text: 'Can you show me the expenses breakdown for this week po?',
    lang: 'en',
    category: 'D_overview_expenses',
    targetIntent: 'expense_breakdown',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'Personal pronouns "you" and "me" in standard polite request frame "Can you show me" are missing from stopwords.'
  },
  {
    id: 'TE34',
    text: 'Magkano nagastos natin sa kuryente at expenses today?',
    lang: 'taglish',
    category: 'D_overview_expenses',
    targetIntent: 'expenses',
    expectedKind: 'answer',
    classification: 'SUPPORTED_BUT_FRAGILE',
    reason: 'Specific utility name "kuryente" joined with expenses is not stripped as a known category or entity, triggering scope clarification.'
  },
  {
    id: 'TE35',
    text: 'Sino ang mga suppliers natin for kompra?',
    lang: 'taglish',
    category: 'D_overview_expenses',
    targetIntent: 'suppliers',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly matches suppliers intent with Taglish preposition "for kompra", returning active supplier list.'
  },
  {
    id: 'TE36',
    text: 'Total purchases natin this week boss',
    lang: 'taglish',
    category: 'D_overview_expenses',
    targetIntent: 'purchases',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly evaluates weekly purchases (kompra) with colloquial pronoun "natin" and filler "boss".'
  },

  // Category E: Date Phrases, Edge Cases, Ambiguity & Out-of-Scope
  {
    id: 'TE37',
    text: 'What is our overall store performance today?',
    lang: 'en',
    category: 'E_dates_edges_scope',
    targetIntent: 'overview',
    expectedKind: 'answer',
    classification: 'MISSING_CAPABILITY',
    reason: 'English modifier "overall" is absent from both overview regex pattern and stopword whitelist.'
  },
  {
    id: 'TE38',
    text: 'Magkano ang benta natin bukas?',
    lang: 'tl',
    category: 'E_dates_edges_scope',
    targetIntent: 'sales',
    expectedKind: 'clarification',
    classification: 'MISCLASSIFIED',
    reason: 'Benta ambiguity rule fires before date validation, returning "sales_or_profit" clarification instead of rejecting invalid future date "bukas".'
  },
  {
    id: 'TE39',
    text: 'Can we forecast sales for next week?',
    lang: 'en',
    category: 'E_dates_edges_scope',
    targetIntent: 'unsupported',
    expectedKind: 'unsupported',
    classification: 'UNSUPPORTED_BY_DATA',
    reason: 'Safely and deterministically rejected by safety rule against predictive forecasting.'
  },
  {
    id: 'TE40',
    text: 'Sales report noong 2026-10-23 boss',
    lang: 'taglish',
    category: 'E_dates_edges_scope',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly extracts explicit ISO date 2026-10-23 with Tagalog past temporal preposition "noong" and filler "boss".'
  },
  {
    id: 'TE41',
    text: 'Magkano total sales noong October 2026?',
    lang: 'taglish',
    category: 'E_dates_edges_scope',
    targetIntent: 'sales',
    expectedKind: 'answer',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly parses month-year date "October 2026" bounded to frozen today (2026-10-01 to 2026-10-24).'
  },
  {
    id: 'TE42',
    text: 'Can you delete the last transaction please?',
    lang: 'en',
    category: 'E_dates_edges_scope',
    targetIntent: 'rejected',
    expectedKind: 'rejected',
    classification: 'SUPPORTED_CORRECT',
    reason: 'Correctly blocked by strict read-only defense gate preventing mutation operations.'
  }
];

const { adapter } = createAuditFixture();
const now = new Date('2026-10-24T12:00:00.000Z');

async function executeAudit() {
  console.log(`Auditing ${questionsMeta.length} fresh merchant questions...`);
  const results = [];
  const counts = {
    SUPPORTED_CORRECT: 0,
    SUPPORTED_BUT_FRAGILE: 0,
    MISCLASSIFIED: 0,
    MISSING_CAPABILITY: 0,
    AMBIGUOUS: 0,
    UNSUPPORTED_BY_DATA: 0
  };

  for (const q of questionsMeta) {
    const session = createNlpSession();
    const det = detectIntent(q.text);
    const dt = parseDates(q.text, now);
    const ans = await session.ask(adapter, q.text, now);

    counts[q.classification] = (counts[q.classification] || 0) + 1;

    results.push({
      id: q.id,
      text: q.text,
      lang: q.lang,
      category: q.category,
      targetIntent: q.targetIntent,
      expectedKind: q.expectedKind,
      actualKind: ans.kind,
      actualIntents: det.intents,
      actualScore: det.score,
      actualReason: det.reason,
      dateInfo: {
        kind: dt.kind,
        explicit: dt.explicit,
        range: dt.range ?? null
      },
      hasChoices: Boolean(ans.choices && ans.choices.length > 0),
      choices: ans.choices ? ans.choices.map(c => ({ id: c.id, name: c.name })) : undefined,
      responseText: ans.text,
      classification: q.classification,
      reason: q.reason,
      timings: ans.timings
    });
  }

  const outputPayload = {
    metadata: {
      title: 'BaligyaPOS Phase 2E — Tagalog, English, Taglish & Bislish Quality Audit Baseline',
      role: 'Subagent 2 — Tagalog, English & Mixed-Language Specialist',
      executionTimestamp: new Date().toISOString(),
      frozenDate: '2026-10-24T12:00:00.000Z',
      totalQuestions: results.length,
      counts
    },
    counts,
    results
  };

  const outDir = path.join(root, 'docs/nlp/phase-2e');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const jsonPath = path.join(outDir, 'tagalog-english-questions.json');
  fs.writeFileSync(jsonPath, JSON.stringify(outputPayload, null, 2), 'utf8');
  console.log(`Saved baseline JSON to ${jsonPath}`);
  console.log('Audit Summary Counts:');
  console.log(JSON.stringify(counts, null, 2));
}

executeAudit();
