// src/services/closingPdf.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

type ClosingLike = {
  id: number;
  closing_date: string;
  total_sales_cents: number;
  total_cash_cents: number;
  total_cashless_cents: number;
  total_utang_cents: number;
  total_discount_cents: number;
  total_vat_exempt_cents?: number; // ← v19
  transaction_count: number;
  void_count: number;
  expected_cash_cents: number;
  actual_cash_cents: number;
  difference_cents: number;
  closed_by: string;
  closed_at: string;
  opening_float_cents?: number;
  utang_payments_cents?: number;
  utang_payments_cashless_cents?: number; // ← v15
  total_expenses_cents?: number; // ← v9
  total_shrinkage_cents?: number; // ← v12
  drawer_expenses_cents?: number;
};

function money(cents: number) {
  const rounded = Math.round(Number.isFinite(cents) ? cents : 0);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  try {
    return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
  } catch {
    // Manual comma insertion for Android 4.x-5.x
    const pesosStr = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${sign}₱${pesosStr}.${centsPart}`;
  }
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeFilePart(s: string) {
  return String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "report";
}

function timePart(d: Date) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join("");
}

function prettyDate(dt: string) {
  try {
    return new Date(dt).toLocaleString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    });
  } catch {
    try {
      const d = new Date(dt);
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      const pad2 = (n: number) => String(n).padStart(2, "0");
      const h = d.getHours();
      const ampm = h >= 12 ? "PM" : "AM";
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${pad2(d.getMinutes())} ${ampm}`;
    } catch {
      return dt;
    }
  }
}

function formatGeneratedAt(d: Date): string {
  try {
    return d.toLocaleString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    });
  } catch {
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const h = d.getHours();
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${pad2(d.getMinutes())} ${ampm}`;
  }
}

function row(label: string, value: string, cls = "") {
  return `<tr>
    <td class="label">${escapeHtml(label)}</td>
    <td class="val ${cls}">${escapeHtml(value)}</td>
  </tr>`;
}

function sectionTitle(title: string) {
  return `<tr class="section-header"><td colspan="2">${escapeHtml(title)}</td></tr>`;
}

export async function exportClosingPdf(params: {
  businessName?: string;
  row: ClosingLike;
}) {
  const now          = new Date();
  const businessName = params.businessName ?? "Baligya";
  const r            = params.row;

  const generatedAt = formatGeneratedAt(now);

  const openingFloatCents  = r.opening_float_cents  ?? 0;
  const utangPaymentsCents = r.utang_payments_cents ?? 0;
  const utangPaymentsCashlessCents = r.utang_payments_cashless_cents ?? 0;
  const totalExpensesCents = r.total_expenses_cents ?? 0;
  const drawerExpensesCents = r.drawer_expenses_cents ?? 0;
  const totalShrinkageCents = r.total_shrinkage_cents ?? 0;

  // Net profit = sales - expenses - shrinkage
  const netProfitCents = r.total_sales_cents - totalExpensesCents - totalShrinkageCents;

  const diff      = r.difference_cents ?? 0;
  const diffAbs   = Math.abs(diff);
  const diffLabel = diff === 0 ? "Balanced" : diff > 0 ? "Over" : "Short";
  const diffClass = diff === 0 ? "balanced" : diff > 0 ? "over" : "short";

  const diffExplainer = diff === 0
    ? "Actual cash matches what was expected. Great job!"
    : diff > 0
    ? "More cash than expected — may be a counting error or unrecorded income."
    : "Less cash than expected — check for change errors or missing entries.";

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @page { size: A4; margin: 15mm 12mm; }

      * { box-sizing: border-box; margin: 0; padding: 0; }

      body {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        color: #111;
        background: #fff;
      }

      .report-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #111;
        padding-bottom: 10px;
        margin-bottom: 16px;
      }
      .biz-name     { font-size: 18px; font-weight: 800; }
      .report-title { font-size: 12px; color: #555; margin-top: 2px; }
      .meta-right   { text-align: right; color: #555; font-size: 10px; line-height: 1.7; }

      .summary { display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; }
      .pill {
        flex: 1; min-width: 80px; border: 1px solid #ddd;
        border-radius: 6px; padding: 8px 10px;
      }
      .pill-label { font-size: 9px; color: #888; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; }
      .pill-value { font-size: 15px; font-weight: 800; color: #111; margin-top: 2px; }
      .pill-value.green  { color: #166534; }
      .pill-value.blue   { color: #1e40af; }
      .pill-value.amber  { color: #92400e; }
      .pill-value.red    { color: #991b1b; }

      .section { margin-bottom: 16px; page-break-inside: avoid; }

      table { width: 100%; border-collapse: collapse; font-size: 11px; }

      tr.section-header td {
        background: #1e293b; color: #fff; font-weight: 800;
        font-size: 10px; letter-spacing: 0.5px;
        text-transform: uppercase; padding: 6px 10px;
      }

      td { padding: 7px 10px; border-bottom: 1px solid #eee; }
      td.label { color: #555; width: 60%; }
      td.val    { font-weight: 700; text-align: right; }

      tr:nth-child(even) td { background: #fafafa; }

      td.over      { color: #166534; font-size: 13px; }
      td.short     { color: #991b1b; font-size: 13px; }
      td.balanced  { color: #1e40af; font-size: 13px; }
      td.expense   { color: #92400e; font-size: 13px; }
      td.profit    { color: #166534; font-size: 13px; }
      td.loss      { color: #991b1b; font-size: 13px; }

      tr.total-row td {
        background: #f1f5f9; font-weight: 800;
        font-size: 12px; border-top: 2px solid #cbd5e1;
      }

      .note {
        margin-top: 8px; font-size: 9.5px; color: #888;
        font-style: italic; padding: 0 4px;
      }

      .diff-explainer {
        margin-top: 8px;
        padding: 8px 12px;
        border-radius: 6px;
        font-size: 10px;
        font-weight: 700;
        line-height: 1.5;
      }
      .diff-explainer.balanced { background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; }
      .diff-explainer.over     { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
      .diff-explainer.short    { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }

      .credit-box {
        margin-top: 0;
        padding: 10px 12px;
        background: #f0fdf4;
        border: 1px solid #bbf7d0;
        border-top: none;
        font-size: 10px;
        color: #166534;
        line-height: 1.6;
      }
      .credit-box strong { font-size: 11px; }

      .expense-box {
        margin-top: 0;
        padding: 10px 12px;
        background: #fffbeb;
        border: 1px solid #fde68a;
        border-top: none;
        font-size: 10px;
        color: #92400e;
        line-height: 1.6;
      }
    </style>
  </head>
  <body>

    <div class="report-header">
      <div>
        <div class="biz-name">${escapeHtml(businessName)}</div>
        <div class="report-title">End-of-Day Closing Report</div>
      </div>
      <div class="meta-right">
        Closing Date: <b>${escapeHtml(r.closing_date)}</b><br/>
        Closing ID: #${escapeHtml(String(r.id))}<br/>
        Closed by: ${escapeHtml(r.closed_by)}<br/>
        Closed at: ${escapeHtml(prettyDate(r.closed_at))}<br/>
        Generated: ${escapeHtml(generatedAt)}
      </div>
    </div>

    <div class="summary">
      <div class="pill">
        <div class="pill-label">Total Sales</div>
        <div class="pill-value green">${money(r.total_sales_cents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Transactions</div>
        <div class="pill-value">${r.transaction_count}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Cash Drawer</div>
        <div class="pill-value ${diff === 0 ? "blue" : diff > 0 ? "green" : "red"}">${diffLabel}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Expenses</div>
        <div class="pill-value amber">${money(totalExpensesCents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Shrinkage Loss</div>
        <div class="pill-value red">${money(totalShrinkageCents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Net Profit</div>
        <div class="pill-value ${netProfitCents >= 0 ? "green" : "red"}">${money(netProfitCents)}</div>
      </div>
      
    </div>

    <div class="section">
      <table>
        ${sectionTitle("Sales Breakdown")}
        ${row("Total Sales",             money(r.total_sales_cents))}
        ${row("Cash Sales",              money(r.total_cash_cents))}
        ${row("Cashless / GCash",        money(r.total_cashless_cents))}
        ${row("Utang Sales (Credit)",    money(r.total_utang_cents))}
        ${r.total_discount_cents > 0 ? row("Discounts Given", money(r.total_discount_cents), "short") : ""}
        ${r.total_vat_exempt_cents ? row("VAT-Exempt Sales", money(r.total_vat_exempt_cents)) : ""}
        <tr class="total-row">
          <td>Cash Collected (Cash + Cashless)</td>
          <td class="val">${money(r.total_cash_cents + r.total_cashless_cents)}</td>
        </tr>
      </table>
    </div>

    

    <div class="section">
      <table>
        ${sectionTitle("Cash Drawer Check")}
        ${row("Opening Float (Panukli)",   money(openingFloatCents))}
        ${row("+ Cash Sales Today",        money(r.total_cash_cents))}
        ${row("+ Utang Payments Received (Cash)", money(utangPaymentsCents))}
        ${row("− Expenses Paid from Drawer", money(drawerExpensesCents))}
        ${row("= Expected Drawer Cash",    money(r.expected_cash_cents))}
        ${row("Actual Cash Counted",       money(r.actual_cash_cents))}
        <tr class="total-row">
          <td>${escapeHtml(diffLabel)} (Variance)</td>
          <td class="val ${diffClass}">${money(diffAbs)}</td>
        </tr>
      </table>

      <div class="diff-explainer ${diffClass}">
        ${escapeHtml(diffExplainer)}
      </div>
    </div>

    ${utangPaymentsCents > 0 || utangPaymentsCashlessCents > 0 ? `
    <div class="section">
      <table>
        ${sectionTitle("Credit Collections")}
        ${utangPaymentsCents > 0 ? row("Utang Payments Received (Cash)", money(utangPaymentsCents), "over") : ""}
        ${utangPaymentsCashlessCents > 0 ? row("Utang Payments Received (GCash/Maya)", money(utangPaymentsCashlessCents), "balanced") : ""}
      </table>
      <div class="credit-box">
        <strong>Note:</strong> These collections are <strong>NOT</strong> part of today's sales — they are payments for existing customer credit (utang).
      </div>
    </div>
    ` : ""}

      <!-- Expenses Section — always shown -->
    <div class="section">
      <table>
        ${sectionTitle("Expenses & Losses")}
        ${row("Total Expenses Today", money(totalExpensesCents), "expense")}
        ${row("Shrinkage Loss (Damaged/Expired)", money(totalShrinkageCents), "loss")}
        <tr class="total-row">
          <td>Net Profit (Sales − Expenses − Shrinkage)</td>
          <td class="val ${netProfitCents >= 0 ? "profit" : "loss"}">${money(netProfitCents)}</td>
        </tr>
      </table>
      ${totalExpensesCents > 0 || totalShrinkageCents > 0 ? `
      <div class="expense-box">
        <strong>Note:</strong> Expenses are costs recorded during the day. Shrinkage is the cost of damaged or expired goods. Both are deducted from total sales to arrive at net profit.
      </div>
      ` : ""}
    </div>

  </body>
</html>`;

  const file = await Print.printToFileAsync({ html, base64: false });

  const cleanBiz  = safeFilePart(businessName);
  const cleanDate = safeFilePart(r.closing_date);
  const stamp     = timePart(now);
  const fileName  = `${cleanBiz}-Closing-${cleanDate}-ID${r.id}-${stamp}.pdf`;

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");

  const newUri = baseDir + fileName;

  try {
    const info = await FileSystem.getInfoAsync(newUri);
    if (info.exists) await FileSystem.deleteAsync(newUri, { idempotent: true });
  } catch (e) {
    console.warn("[closingPdf] could not delete old file:", e);
  }

  await FileSystem.copyAsync({ from: file.uri, to: newUri });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(newUri, {
        mimeType: "application/pdf",
        dialogTitle: fileName,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[closingPdf] Share failed:", e);
      // File is still saved, just sharing failed
    }
  }

  return { uri: newUri, fileName };
}