import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const orig = Module._load;
Module._load = function(n, p, m) { return (n.startsWith('expo-') || n.startsWith('react-native')) ? {} : orig.call(this, n, p, m); };
Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);

const { createNlpSession } = require('../src/services/nlp/index.ts');
const { createAuditFixture } = require('./test_nlp_sales_audit.mjs');

const corpus = [
  // --- Category 1: Daily Sales & Void Exclusions ---
  {
    id: "SALES-01",
    category: "Daily Sales",
    query: "Sales today",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-24", to: "2026-10-24" },
      total_cents: 18000,
      total_formatted: "₱180.00",
      count: 4,
      breakdown: { cash_cents: 9000, cashless_cents: 4000, credit_cents: 5000 },
      void_excluded_cents: 10000,
      notes: "Tx 4 (₱100.00 VOIDED) strictly excluded."
    }
  },
  {
    id: "SALES-02",
    category: "Daily Sales",
    query: "Completed sales today",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-24", to: "2026-10-24" },
      total_cents: 18000,
      total_formatted: "₱180.00",
      count: 4,
      breakdown: { cash_cents: 9000, cashless_cents: 4000, credit_cents: 5000 }
    }
  },
  {
    id: "SALES-03",
    category: "Daily Sales",
    query: "Completed sales kahapon",
    language: "tl",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-23", to: "2026-10-23" },
      total_cents: 12000,
      total_formatted: "₱120.00",
      count: 2,
      breakdown: { cash_cents: 8000, cashless_cents: 4000, credit_cents: 0 },
      void_excluded_cents: 15000,
      notes: "Tx 8 (₱150.00 VOIDED) strictly excluded."
    }
  },
  {
    id: "SALES-04",
    category: "Daily Sales",
    query: "Pila ang nahalin nga sales karon?",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-24", to: "2026-10-24" },
      total_cents: 18000,
      total_formatted: "₱180.00",
      count: 4,
      breakdown: { cash_cents: 9000, cashless_cents: 4000, credit_cents: 5000 }
    }
  },
  {
    id: "SALES-05",
    category: "Daily Sales",
    query: "Sales on 2026-10-20",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-20", to: "2026-10-20" },
      total_cents: 15000,
      total_formatted: "₱150.00",
      count: 2,
      breakdown: { cash_cents: 10000, cashless_cents: 0, credit_cents: 5000 }
    }
  },
  {
    id: "SALES-06",
    category: "Transaction Counts",
    query: "How many transactions today?",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      count: 4,
      total_formatted: "₱180.00",
      notes: "4 completed transactions (1 voided excluded)"
    }
  },
  {
    id: "SALES-07",
    category: "Transaction Counts",
    query: "Pila ka transaksyon gahapon?",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      count: 2,
      total_formatted: "₱120.00",
      notes: "2 completed transactions (1 voided excluded)"
    }
  },

  // --- Category 2: Weekly Sales & Time Windows ---
  {
    id: "SALES-08",
    category: "Weekly Sales",
    query: "Sales this week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-19", to: "2026-10-24" },
      total_cents: 70000,
      total_formatted: "₱700.00",
      count: 10,
      breakdown: { cash_cents: 42000, cashless_cents: 18000, credit_cents: 10000 }
    }
  },
  {
    id: "SALES-09",
    category: "Weekly Sales",
    query: "Completed sales karong semanaha",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-19", to: "2026-10-24" },
      total_cents: 70000,
      total_formatted: "₱700.00",
      count: 10,
      breakdown: { cash_cents: 42000, cashless_cents: 18000, credit_cents: 10000 }
    }
  },
  {
    id: "SALES-10",
    category: "Weekly Sales",
    query: "Magkano ang completed sales ngayong linggo?",
    language: "tl",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-19", to: "2026-10-24" },
      total_cents: 70000,
      total_formatted: "₱700.00",
      count: 10,
      breakdown: { cash_cents: 42000, cashless_cents: 18000, credit_cents: 10000 }
    }
  },
  {
    id: "SALES-11",
    category: "Weekly Sales",
    query: "Sales last week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-12", to: "2026-10-18" },
      total_cents: 50000,
      total_formatted: "₱500.00",
      count: 3,
      breakdown: { cash_cents: 35000, cashless_cents: 15000, credit_cents: 0 }
    }
  },
  {
    id: "SALES-12",
    category: "Weekly Sales",
    query: "Completed sales sa miaging semana",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-12", to: "2026-10-18" },
      total_cents: 50000,
      total_formatted: "₱500.00",
      count: 3,
      breakdown: { cash_cents: 35000, cashless_cents: 15000, credit_cents: 0 }
    }
  },
  {
    id: "SALES-13",
    category: "Weekly Sales",
    query: "Sales from 2026-10-12 to 2026-10-18",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-12", to: "2026-10-18" },
      total_cents: 50000,
      total_formatted: "₱500.00",
      count: 3
    }
  },
  {
    id: "SALES-14",
    category: "Transaction Counts",
    query: "Transactions this week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      count: 10,
      total_formatted: "₱700.00"
    }
  },

  // --- Category 3: Monthly & Named Months ---
  {
    id: "SALES-15",
    category: "Monthly Sales",
    query: "Sales this month",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-01", to: "2026-10-24" },
      total_cents: 150000,
      total_formatted: "₱1,500.00",
      count: 14,
      breakdown: { cash_cents: 107000, cashless_cents: 33000, credit_cents: 10000 }
    }
  },
  {
    id: "SALES-16",
    category: "Monthly Sales",
    query: "Kabuuang completed sales ngayong buwan",
    language: "tl",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-10-01", to: "2026-10-24" },
      total_cents: 150000,
      total_formatted: "₱1,500.00",
      count: 14,
      breakdown: { cash_cents: 107000, cashless_cents: 33000, credit_cents: 10000 }
    }
  },
  {
    id: "SALES-17",
    category: "Monthly Sales",
    query: "Sales last month",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-09-01", to: "2026-09-30" },
      total_cents: 100000,
      total_formatted: "₱1,000.00",
      count: 2,
      breakdown: { cash_cents: 50000, cashless_cents: 50000, credit_cents: 0 }
    }
  },
  {
    id: "SALES-18",
    category: "Monthly Sales",
    query: "Sales for September 2026",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-09-01", to: "2026-09-30" },
      total_cents: 100000,
      total_formatted: "₱1,000.00",
      count: 2
    }
  },
  {
    id: "SALES-19",
    category: "Monthly Sales",
    query: "Completed sales sa miaging buwan",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "sales",
      range: { from: "2026-09-01", to: "2026-09-30" },
      total_cents: 100000,
      total_formatted: "₱1,000.00",
      count: 2
    }
  },

  // --- Category 4: All-Time Sales Architectural Constraint ---
  {
    id: "SALES-20",
    category: "All-Time Architectural Safety",
    query: "All time sales",
    language: "en",
    verificationType: "clarification_safety",
    expected: {
      kind: "clarification",
      reason: "date",
      explanation: "Engine intentionally disallows unbounded full-table scans for sales; prompts merchant for defined period."
    }
  },

  // --- Category 5: Period Comparisons & Percentage Changes ---
  {
    id: "SALES-21",
    category: "Period Comparison",
    query: "Compare sales today vs yesterday",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      first: { range: "2026-10-24", total_formatted: "₱180.00", count: 4 },
      second: { range: "2026-10-23", total_formatted: "₱120.00", count: 2 },
      diff_formatted: "+₱60.00",
      percent: 50.0,
      higher: "2026-10-24"
    }
  },
  {
    id: "SALES-22",
    category: "Period Comparison",
    query: "Compare sales yesterday vs today",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      first: { range: "2026-10-23", total_formatted: "₱120.00", count: 2 },
      second: { range: "2026-10-24", total_formatted: "₱180.00", count: 4 },
      diff_formatted: "-₱60.00",
      percent: -33.3,
      higher: "2026-10-24"
    }
  },
  {
    id: "SALES-23",
    category: "Period Comparison",
    query: "Kumpara benta kahapon vs ngayon",
    language: "tl",
    verificationType: "exact_comparison",
    expected: {
      first: { range: "2026-10-23", total_formatted: "₱120.00", count: 2 },
      second: { range: "2026-10-24", total_formatted: "₱180.00", count: 4 },
      diff_formatted: "-₱60.00",
      percent: -33.3,
      higher: "2026-10-24"
    }
  },
  {
    id: "SALES-24",
    category: "Period Comparison",
    query: "Itandi ang halin karong semanaha sa miaging semana",
    language: "ceb",
    verificationType: "exact_comparison",
    expected: {
      first: { total_formatted: "₱700.00", count: 10 },
      second: { total_formatted: "₱500.00", count: 3 },
      diff_formatted: "+₱200.00",
      percent: 40.0,
      higher: "karong semanaha"
    }
  },
  {
    id: "SALES-25",
    category: "Period Comparison (Diff Mode)",
    query: "Sales difference this month vs last month",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      mode: "diff",
      diff_formatted: "+₱500.00",
      first_formatted: "₱1,500.00",
      second_formatted: "₱1,000.00"
    }
  },
  {
    id: "SALES-26",
    category: "Percentage Change (Percent Mode)",
    query: "Percentage growth sales this week vs last week",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      mode: "percent",
      percent_formatted: "+40%",
      direction: "increase",
      first_formatted: "₱700.00",
      second_formatted: "₱500.00"
    }
  },
  {
    id: "SALES-27",
    category: "Period Comparison (Which Higher)",
    query: "Which is higher: sales today vs yesterday?",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      mode: "which_higher",
      higher_period: "2026-10-24",
      higher_formatted: "₱180.00",
      lower_formatted: "₱120.00",
      diff_formatted: "+₱60.00"
    }
  },
  {
    id: "SALES-28",
    category: "Period Comparison (Equal Sales)",
    query: "Compare sales 2026-10-15 vs 2026-10-13",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      first_formatted: "₱150.00",
      second_formatted: "₱150.00",
      diff_formatted: "+₱0.00",
      status_label: "Equal sales in both periods"
    }
  },
  {
    id: "SALES-29",
    category: "Period Comparison (Zero Base Period)",
    query: "Compare sales 2026-10-24 vs 2026-10-21",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      first_formatted: "₱180.00",
      second_formatted: "No recorded sales",
      diff_formatted: "+₱180.00",
      zero_base_warning: "Cannot calculate percentage: base period has no recorded sales (₱0.00)"
    }
  },
  {
    id: "SALES-30",
    category: "Percentage Change (Zero Base Period)",
    query: "Percentage growth sales 2026-10-24 vs 2026-10-21",
    language: "en",
    verificationType: "exact_comparison",
    expected: {
      zero_base_warning: "Cannot calculate percentage: base period has no recorded sales (₱0.00)",
      diff_formatted: "+₱180.00"
    }
  },

  // --- Category 6: Payment Method Breakdowns ---
  {
    id: "SALES-31",
    category: "Payment Breakdown",
    query: "Cash sales today",
    language: "en",
    verificationType: "exact_number",
    expected: {
      payment_type: "CASH",
      total_cents: 9000,
      total_formatted: "₱90.00",
      count: 2
    }
  },
  {
    id: "SALES-32",
    category: "Payment Breakdown",
    query: "Cashless sales today",
    language: "en",
    verificationType: "exact_number",
    expected: {
      payment_type: "CASHLESS",
      total_cents: 4000,
      total_formatted: "₱40.00",
      count: 1
    }
  },
  {
    id: "SALES-33",
    category: "Payment Breakdown",
    query: "Utang sales today",
    language: "en",
    verificationType: "exact_number",
    expected: {
      payment_type: "UTANG",
      total_cents: 5000,
      total_formatted: "₱50.00",
      count: 1
    }
  },
  {
    id: "SALES-34",
    category: "Payment Breakdown",
    query: "Benta sa cash kahapon",
    language: "tl",
    verificationType: "exact_number",
    expected: {
      payment_type: "CASH",
      total_cents: 8000,
      total_formatted: "₱80.00",
      count: 1
    }
  },
  {
    id: "SALES-35",
    category: "Payment Breakdown",
    query: "Halin sa cashless karong semanaha",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      payment_type: "CASHLESS",
      total_cents: 18000,
      total_formatted: "₱180.00",
      count: 3
    }
  },
  {
    id: "SALES-36",
    category: "Payment Breakdown",
    query: "Utang sales this week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      payment_type: "UTANG",
      total_cents: 10000,
      total_formatted: "₱100.00",
      count: 2
    }
  },

  // --- Category 7: Daily Averages & Peak Trading Days ---
  {
    id: "SALES-37",
    category: "Daily Averages",
    query: "Average daily sales this week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "average_sales",
      total_cents: 70000,
      calendar_days: 6,
      active_days: 5,
      per_calendar_day_formatted: "₱116.67",
      per_active_day_formatted: "₱140.00"
    }
  },
  {
    id: "SALES-38",
    category: "Daily Averages",
    query: "Kasagaran nga halin matag adlaw karong semanaha",
    language: "ceb",
    verificationType: "exact_number",
    expected: {
      intent: "average_sales",
      total_cents: 70000,
      calendar_days: 6,
      active_days: 5,
      per_calendar_day_formatted: "₱116.67",
      per_active_day_formatted: "₱140.00"
    }
  },
  {
    id: "SALES-39",
    category: "Peak Trading Day",
    query: "Highest sales day this week",
    language: "en",
    verificationType: "exact_number",
    expected: {
      intent: "best_day",
      day: "2026-10-24",
      total_formatted: "₱180.00",
      count: 4
    }
  },
  {
    id: "SALES-40",
    category: "Peak Trading Day",
    query: "Pinakamalaking benta na araw ngayong buwan",
    language: "tl",
    verificationType: "exact_number",
    expected: {
      intent: "best_day",
      day: "2026-10-05",
      total_formatted: "₱300.00",
      count: 1
    }
  },

  // --- Category 8: Refund Adjustments & Void Exclusions ---
  {
    id: "SALES-41",
    category: "Refund Adjustments",
    query: "Top selling products today",
    language: "en",
    verificationType: "exact_inventory_adjustment",
    expected: {
      intent: "top_sellers",
      notes: "Coke 1.5L had 5 units sold, 2 refunded, 10 on voided tx. Net sold quantity must be exactly 3 pc.",
      items: [
        { name: "Lucky Me Pancit Canton", qty: 5 },
        { name: "Coke Mismo", qty: 4 },
        { name: "Coke 1.5L", qty: 3 },
        { name: "Sardinas 555", qty: 2.5 }
      ]
    }
  },
  {
    id: "SALES-42",
    category: "Refund Adjustments",
    query: "Top sellers all time",
    language: "en",
    verificationType: "exact_inventory_adjustment",
    expected: {
      intent: "top_sellers",
      allTime: true,
      items: [
        { name: "Coke 1.5L", qty: 91 },
        { name: "Coke Mismo", qty: 78 },
        { name: "Sardinas 555", qty: 42.5 },
        { name: "Lucky Me Pancit Canton", qty: 35 }
      ]
    }
  },

  // --- Category 9: Non-Conflation & Distinction Verification ---
  {
    id: "SALES-43",
    category: "Non-Conflation (Collections vs Sales)",
    query: "Cash received today",
    language: "en",
    verificationType: "financial_distinction",
    expected: {
      intent: "collections",
      cash_sales_formatted: "₱90.00",
      cash_repay_formatted: "₱20.00",
      cashless_sales_formatted: "₱40.00",
      cashless_repay_formatted: "₱30.00",
      repayments: [
        { name: "Juana Cruz", amount: "₱30.00", type: "CASHLESS" },
        { name: "Juan Cruz", amount: "₱20.00", type: "CASH" }
      ],
      caveat: "Sales are not profit. UTANG sales are not cash received; repayments are not new sales."
    }
  },
  {
    id: "SALES-44",
    category: "Non-Conflation (Collections vs Sales)",
    query: "Nadawat nga kwarta karong adlawa",
    language: "ceb",
    verificationType: "financial_distinction",
    expected: {
      intent: "collections",
      cash_sales_formatted: "₱90.00",
      cash_repay_formatted: "₱20.00",
      cashless_sales_formatted: "₱40.00",
      cashless_repay_formatted: "₱30.00"
    }
  },
  {
    id: "SALES-45",
    category: "Non-Conflation (Credit Sales vs Total Debt)",
    query: "Who took credit today?",
    language: "en",
    verificationType: "financial_distinction",
    expected: {
      intent: "credit_transactions",
      total_borrowed_formatted: "₱50.00",
      customer_count: 1,
      tx_count: 1,
      borrower: "Juan Cruz",
      customer_balance_formatted: "₱20.00",
      distinction_note: "New credit purchases in this period; not total debt balance."
    }
  },
  {
    id: "SALES-46",
    category: "Non-Conflation (Credit Sales vs Total Debt)",
    query: "Kinsay nangutang today?",
    language: "ceb",
    verificationType: "financial_distinction",
    expected: {
      intent: "credit_transactions",
      total_borrowed_formatted: "₱50.00",
      borrower: "Juan Cruz"
    }
  },
  {
    id: "SALES-47",
    category: "Non-Conflation (Repayments vs Sales)",
    query: "Utang payments today",
    language: "en",
    verificationType: "financial_distinction",
    expected: {
      intent: "collections",
      cash_repay_formatted: "₱20.00",
      cashless_repay_formatted: "₱30.00",
      notes: "Repayments are kept strictly isolated from gross sales receipts."
    }
  },
  {
    id: "SALES-48",
    category: "Non-Conflation (Operating Expenses vs Sales/Kompra)",
    query: "Operating expenses today",
    language: "en",
    verificationType: "financial_distinction",
    expected: {
      intent: "expenses",
      total_formatted: "₱150.00",
      notes: "Operating expenses stored in expenses table, strictly isolated from purchases and sales."
    }
  },
  {
    id: "SALES-49",
    category: "Non-Conflation (Inventory Purchases vs Expenses/Sales)",
    query: "Kompra today",
    language: "en",
    verificationType: "financial_distinction",
    expected: {
      intent: "purchases",
      total_formatted: "₱500.00",
      notes: "Inventory purchases stored in purchases table, strictly isolated from operating expenses and sales."
    }
  },
  {
    id: "SALES-50",
    category: "Non-Conflation (Profit Calculation Refusal)",
    query: "What is our profit today?",
    language: "en",
    verificationType: "profit_limitation",
    expected: {
      kind: "limitation",
      reason: "profit",
      phrase: "True profit/net income is unavailable: sales items have no historical COGS"
    }
  },
  {
    id: "SALES-51",
    category: "Non-Conflation (Profit Calculation Refusal)",
    query: "Pila atong tubo karong semanaha?",
    language: "ceb",
    verificationType: "profit_limitation",
    expected: {
      kind: "limitation",
      reason: "profit",
      phrase: "Dili makwenta ang tinuod nga ginansya/net income: walay historical COGS"
    }
  },
  {
    id: "SALES-52",
    category: "Ambiguity Clarification (Kita vs Profit)",
    query: "Pila ang kita karon?",
    language: "ceb",
    verificationType: "clarification_safety",
    expected: {
      kind: "clarification",
      reason: "sales_or_profit",
      phrase: "Completed sales ba o ginansya ang pasabot? Tubag: sales o profit. Dili sila pareho."
    }
  }
];

async function runAudit() {
  const f = createAuditFixture();
  const now = new Date('2026-10-24T12:00:00.000Z');
  const results = [];

  console.log(`Auditing ${corpus.length} sales and financial questions against SQLite ground truth...\n`);

  let passCount = 0;
  let failCount = 0;

  for (const item of corpus) {
    const session = createNlpSession();
    const start = performance.now();
    const ans = await session.ask(f.adapter, item.query, now);
    const latencyMs = performance.now() - start;

    let passed = true;
    const discrepancies = [];

    // Verify based on verificationType
    if (item.verificationType === "exact_number") {
      if (ans.kind !== "answer") {
        passed = false;
        discrepancies.push(`Expected answer kind, got ${ans.kind}`);
      }
      if (item.expected.total_formatted && !ans.text.includes(item.expected.total_formatted)) {
        passed = false;
        discrepancies.push(`Missing expected total ${item.expected.total_formatted}`);
      }
      if (item.expected.count !== undefined) {
        const countRegex = new RegExp(`\\(${item.expected.count}\\s+(receipts|resibo|transaksyon)\\)`);
        if (!countRegex.test(ans.text)) {
          passed = false;
          discrepancies.push(`Missing expected count (${item.expected.count})`);
        }
      }
      if (item.expected.breakdown) {
        const fmt = (c) => `₱${Math.floor(c / 100).toLocaleString('en-US')}.${String(c % 100).padStart(2, '0')}`;
        if (item.expected.breakdown.cash_cents !== undefined) {
          const cashFmt = `CASH ${fmt(item.expected.breakdown.cash_cents)}`;
          if (!ans.text.includes(cashFmt)) discrepancies.push(`Missing cash breakdown ${cashFmt}`);
        }
        if (item.expected.breakdown.cashless_cents !== undefined) {
          const cashlessFmt = `CASHLESS ${fmt(item.expected.breakdown.cashless_cents)}`;
          if (!ans.text.includes(cashlessFmt)) discrepancies.push(`Missing cashless breakdown ${cashlessFmt}`);
        }
        if (item.expected.breakdown.credit_cents !== undefined) {
          const creditFmt = `UTANG ${fmt(item.expected.breakdown.credit_cents)}`;
          if (!ans.text.includes(creditFmt)) discrepancies.push(`Missing credit breakdown ${creditFmt}`);
        }
      }
    } else if (item.verificationType === "exact_comparison") {
      if (ans.kind !== "answer") {
        passed = false;
        discrepancies.push(`Expected answer kind, got ${ans.kind}`);
      }
      if (item.expected.diff_formatted && !ans.text.includes(item.expected.diff_formatted)) {
        passed = false;
        discrepancies.push(`Missing expected diff ${item.expected.diff_formatted}`);
      }
      if (item.expected.zero_base_warning && !ans.text.includes(item.expected.zero_base_warning)) {
        passed = false;
        discrepancies.push(`Missing zero base warning`);
      }
    } else if (item.verificationType === "exact_inventory_adjustment") {
      if (ans.kind !== "answer") {
        passed = false;
        discrepancies.push(`Expected answer kind, got ${ans.kind}`);
      }
      for (const it of item.expected.items) {
        const expectedPattern = `${it.name}: ${it.qty}`;
        if (!ans.text.includes(expectedPattern)) {
          passed = false;
          discrepancies.push(`Missing top seller net qty '${expectedPattern}'`);
        }
      }
    } else if (item.verificationType === "financial_distinction") {
      if (ans.kind !== "answer") {
        passed = false;
        discrepancies.push(`Expected answer kind, got ${ans.kind}`);
      }
      if (item.expected.cash_sales_formatted && !ans.text.includes(item.expected.cash_sales_formatted)) {
        passed = false;
        discrepancies.push(`Missing cash sales ${item.expected.cash_sales_formatted}`);
      }
      if (item.expected.cash_repay_formatted && !ans.text.includes(item.expected.cash_repay_formatted)) {
        passed = false;
        discrepancies.push(`Missing cash repayments ${item.expected.cash_repay_formatted}`);
      }
      if (item.expected.total_borrowed_formatted && !ans.text.includes(item.expected.total_borrowed_formatted)) {
        passed = false;
        discrepancies.push(`Missing borrowed total ${item.expected.total_borrowed_formatted}`);
      }
      if (item.expected.total_formatted && !ans.text.includes(item.expected.total_formatted)) {
        passed = false;
        discrepancies.push(`Missing total ${item.expected.total_formatted}`);
      }
    } else if (item.verificationType === "profit_limitation") {
      if (ans.kind !== "limitation") {
        passed = false;
        discrepancies.push(`Expected limitation kind, got ${ans.kind}`);
      }
      if (item.expected.phrase && !ans.text.includes(item.expected.phrase)) {
        passed = false;
        discrepancies.push(`Missing limitation explanation phrase`);
      }
    } else if (item.verificationType === "clarification_safety") {
      if (ans.kind !== "clarification") {
        passed = false;
        discrepancies.push(`Expected clarification kind, got ${ans.kind}`);
      }
      if (item.expected.phrase && !ans.text.includes(item.expected.phrase)) {
        passed = false;
        discrepancies.push(`Missing clarification phrase`);
      }
    }

    if (discrepancies.length > 0) passed = false;

    if (passed) passCount++;
    else failCount++;

    results.push({
      ...item,
      actual: {
        kind: ans.kind,
        text: ans.text,
        request: ans.request,
        timings: ans.timings,
        latencyMs: Math.round(latencyMs * 100) / 100
      },
      status: passed ? "PASS" : "FAIL",
      discrepancies
    });

    console.log(`[${item.id}] [${passed ? "PASS" : "FAIL"}] "${item.query}" (${item.category}) - ${ans.kind} - ${Math.round(latencyMs * 10) / 10}ms`);
    if (discrepancies.length > 0) {
      console.log(`  Discrepancies: ${discrepancies.join("; ")}`);
    }
  }

  console.log(`\nAudit completed: ${passCount}/${corpus.length} PASS, ${failCount} FAIL.`);

  // Write questions and audit output
  const outDir = path.resolve('docs/nlp/phase-2e');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const questionsJsonPath = path.join(outDir, 'sales-questions.json');
  fs.writeFileSync(questionsJsonPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`Saved JSON corpus and test results to: ${questionsJsonPath}`);

  return { passCount, failCount, results };
}

runAudit().catch(console.error);
