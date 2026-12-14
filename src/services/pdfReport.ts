// src/services/pdfReport.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

type TransactionItemLike = {
  product_name_snapshot: string;
  qty: number;
  unit: string;
  unit_price_cents: number;
  line_total_cents: number;
  refunded_qty?: number;
};

type TransactionLike = {
  id: number;
  receipt_no: string;
  datetime: string;
  total_cents: number;
  payment_type: "CASH" | "CASHLESS" | "UTANG";
  status: "COMPLETED" | "VOIDED";
  cashless_ref?: string | null;
  customer_name?: string | null;
  utang_paid_cents?: number | null;
  items?: TransactionItemLike[];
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
    const pesosStr = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${sign}₱${pesosStr}.${centsPart}`;
  }
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// FIX 1: prettyDate pins locale to "en-PH" with try/catch fallback
// toLocaleString() with no locale is device-dependent and crashes on older Android
function prettyDate(dt: string) {
  try {
    return new Date(dt).toLocaleString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    });
  } catch {
    return dt;
  }
}

// FIX 2: prettyShort pins locale to "en-PH" with try/catch fallback
// toLocaleDateString(undefined, ...) uses device locale — inconsistent on Android
function prettyShort(d: Date) {
  try {
    return d.toLocaleDateString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
    });
  } catch {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }
}

function rangeLabel(from: Date | null, to: Date | null) {
  if (!from && !to) return "Any";
  if (from && !to) return `From ${prettyShort(from)}`;
  if (!from && to) return `Up to ${prettyShort(to)}`;
  return `${prettyShort(from!)} – ${prettyShort(to!)}`;
}

function safeFilePart(s: string) {
  return String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "report";
}

function ymd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function timePart(d: Date) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}${mm}${ss}`;
}

async function ensureDir(dirUri: string) {
  try {
    const info = await FileSystem.getInfoAsync(dirUri);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
    }
  } catch (e: any) {
    throw new Error(`Failed to create directory ${dirUri}: ${e?.message ?? String(e)}`);
  }
}

export async function exportSalesPdf(params: {
  businessName?: string;
  rows: TransactionLike[];  // Required - no optional
  filterLabel: string;
  fromDate: Date | null;
  toDate: Date | null;
  includeItems?: boolean;
  onProgress?: (step: string) => void;
}) {
  // rows is now required, no need for ?? []
  const safeRows = params.rows;

  params.onProgress?.("Preparing report data...");

  const now = new Date();
  const businessName = params.businessName ?? "Baligya";
  const includeItems = params.includeItems ?? false;
  const generatedAt = prettyDate(now.toISOString());
  const dateRangeText = rangeLabel(params.fromDate, params.toDate);

  // Warn about large reports
  if (includeItems && safeRows.length > 100) {
    console.warn(`[pdfReport] Large report: ${safeRows.length} transactions with line items. Generation may take 30+ seconds.`);
  }

  const completed = safeRows.filter((r) => r.status !== "VOIDED");
  const voided = safeRows.filter((r) => r.status === "VOIDED");
  const completedTotal = completed.reduce((sum, r) => sum + r.total_cents, 0);
  const voidedTotal = voided.reduce((sum, r) => sum + r.total_cents, 0);

  // ── Payment type breakdown ──────────────────────────────────
  const cashTotal = completed.filter(r => r.payment_type === "CASH").reduce((s, r) => s + r.total_cents, 0);
  const cashlessTotal = completed.filter(r => r.payment_type === "CASHLESS").reduce((s, r) => s + r.total_cents, 0);
  const utangTotal = completed.filter(r => r.payment_type === "UTANG").reduce((s, r) => s + r.total_cents, 0);

  const rowsHtml = safeRows.length === 0
    ? `<tr><td colspan="5" class="empty">No results for this filter.</td></tr>`
    : safeRows.map((r, idx) => {
      const isVoided = r.status === "VOIDED";
      const isEven = idx % 2 === 0;

      let paymentLabel: string = r.payment_type;
      if (r.payment_type === "UTANG") {
        const paid = r.utang_paid_cents ?? 0;
        const total = r.total_cents ?? 0;
        if (total > 0 && paid >= total) paymentLabel = "UTANG-PAID";
        else if (paid > 0) paymentLabel = "UTANG-PARTIAL";
        else paymentLabel = "UTANG";
      }

      const extra = r.payment_type === "UTANG" && r.customer_name
        ? ` · ${escapeHtml(r.customer_name)}`
        : r.payment_type === "CASHLESS" && r.cashless_ref
          ? ` · Ref: ${escapeHtml(r.cashless_ref)}`
          : "";

      const rowStyle = isVoided
        ? "background:#fff5f5; color:#999; text-decoration:line-through;"
        : isEven ? "background:#fafafa;" : "background:#fff;";

      const itemRows = (includeItems && r.items && r.items.length > 0)
        ? r.items.map((it) => {
          const fmtQty = (q: number) => {
            const rounded = Math.round(q * 1000) / 1000;
            return rounded % 1 === 0 ? String(rounded) : Number(rounded.toFixed(3)).toString();
          };
          const refundedQty = it.refunded_qty ?? 0;
          const hasRefund = refundedQty > 1e-6;
          const netQty = Math.max(0, it.qty - refundedQty);
          const netLineCents = netQty <= 1e-6
            ? 0
            : Math.min(it.line_total_cents, Math.round(netQty * it.unit_price_cents));
          const refundedText = hasRefund
            ? ` <span style="color:#991b1b; font-weight:bold;">(Refunded: ${fmtQty(refundedQty)})</span>`
            : "";
          const lineTotalHtml = hasRefund
            ? `<span style="text-decoration:line-through; color:#999;">${money(it.line_total_cents)}</span><br/><span style="color:#166534; font-weight:bold;">${money(netLineCents)}</span>`
            : money(it.line_total_cents);
          const qtyDisplay = hasRefund
            ? `${fmtQty(netQty)} / ${fmtQty(it.qty)} ${escapeHtml(it.unit)}`
            : `${fmtQty(it.qty)} ${escapeHtml(it.unit)}`;

          return `
            <tr class="item-row">
              <td colspan="2" class="item-name">&nbsp;&nbsp;&nbsp;↳ ${escapeHtml(it.product_name_snapshot)}${refundedText}</td>
              <td class="item-qty">${qtyDisplay} <span class="item-price">@ ${money(it.unit_price_cents)}</span></td>
              <td class="amount item-total">${lineTotalHtml}</td>
              <td></td>
            </tr>`;
        }).join("")
        : "";

      return `
          <tr style="${rowStyle}">
            <td>${escapeHtml(r.receipt_no)}</td>
            <td>${escapeHtml(prettyDate(r.datetime))}</td>
            <td>
              <span class="badge badge-${r.payment_type.toLowerCase()}">${escapeHtml(paymentLabel)}</span>
              ${extra ? `<span class="extra">${extra}</span>` : ""}
            </td>
            <td class="amount">${money(r.total_cents)}</td>
            <td class="txid">#${r.id}</td>
          </tr>${itemRows}`;
    }).join("");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      /* ── Page setup ── */
      @page {
        size: A4;
        margin: 15mm 12mm;
      }

      * { box-sizing: border-box; margin: 0; padding: 0; }

      body {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        color: #111;
        background: #fff;
      }

      /* ── Header ── */
      .report-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #111;
        padding-bottom: 10px;
        margin-bottom: 12px;
      }
      .biz-name { font-size: 18px; font-weight: 800; }
      .report-title { font-size: 12px; color: #555; margin-top: 2px; }
      .meta-right { text-align: right; color: #555; font-size: 10px; line-height: 1.6; }

      /* ── Summary boxes ── */
      .summary {
        display: flex;
        gap: 8px;
        margin-bottom: 14px;
        flex-wrap: wrap;
      }
      .box {
        flex: 1;
        min-width: 90px;
        border: 1px solid #ddd;
        border-radius: 6px;
        padding: 8px 10px;
      }
      .box-label { font-size: 9px; color: #888; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; }
      .box-value { font-size: 14px; font-weight: 800; color: #111; margin-top: 2px; }
      .box-value.green { color: #166534; }
      .box-value.red   { color: #991b1b; }
      .box-value.blue  { color: #1e40af; }
      .box-value.amber { color: #92400e; }

      /* ── Table ── */
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 10.5px;
      }

      /* Repeat headers on every printed page */
      thead { display: table-header-group; }
      tfoot { display: table-row-group; }

      th {
        background: #1e293b;
        color: #fff;
        padding: 7px 8px;
        text-align: left;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.3px;
      }
      th.amount, th.txid { text-align: right; }

      td {
        padding: 6px 8px;
        border-bottom: 1px solid #eee;
        vertical-align: middle;
      }
      td.amount { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
      td.txid   { text-align: right; color: #aaa; font-size: 9px; }
      td.empty  { text-align: center; color: #999; padding: 20px; }
      .extra    { color: #888; font-size: 9.5px; }

      /* Prevent rows from splitting across pages */
      tr { page-break-inside: avoid; }

      /* Item sub-rows */
      tr.item-row td { background: #f8fafc; border-bottom: 1px solid #f0f0f0; padding: 3px 8px; font-size: 9.5px; color: #555; }
      .item-name  { color: #444; }
      .item-price { color: #999; margin-left: 4px; }
      .item-total { color: #333; font-weight: 700; }

      /* Payment badges */
      .badge {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.3px;
      }
      .badge-cash     { background: #dcfce7; color: #166534; }
      .badge-cashless { background: #dbeafe; color: #1e40af; }
      .badge-utang    { background: #fef3c7; color: #92400e; }

      /* ── Footer ── */
      tfoot td {
        background: #f8fafc;
        font-weight: 700;
        border-top: 2px solid #cbd5e1;
        font-size: 11px;
      }

      /* ── Page number (print only) ── */
      @media print {
        .page-num::after {
          content: "Page " counter(page) " of " counter(pages);
        }
      }
    </style>
  </head>
  <body>

    <div class="report-header">
      <div>
        <div class="biz-name">${escapeHtml(businessName)}</div>
        <div class="report-title">Sales Report</div>
      </div>
      <div class="meta-right">
        Generated: ${escapeHtml(generatedAt)}<br/>
        Date Range: ${escapeHtml(dateRangeText)}<br/>
        Filter: ${escapeHtml(params.filterLabel)}
        ${includeItems ? "<br/>Line items: included" : ""}
      </div>
    </div>

    <div class="summary">
      <div class="box">
        <div class="box-label">Total Transactions</div>
        <div class="box-value">${safeRows.length}</div>
      </div>
      <div class="box">
        <div class="box-label">Completed Sales</div>
        <div class="box-value green">${money(completedTotal)}</div>
      </div>
      <div class="box">
        <div class="box-label">Cash</div>
        <div class="box-value">${money(cashTotal)}</div>
      </div>
      <div class="box">
        <div class="box-label">Cashless</div>
        <div class="box-value blue">${money(cashlessTotal)}</div>
      </div>
      <div class="box">
        <div class="box-label">Utang</div>
        <div class="box-value amber">${money(utangTotal)}</div>
      </div>
      <div class="box">
        <div class="box-label">Voided</div>
        <div class="box-value red">${money(voidedTotal)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Receipt No.</th>
          <th>Date / Time</th>
          <th>Payment</th>
          <th class="amount">Total</th>
          <th class="txid">ID</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3">Total (${completed.length} completed, ${voided.length} voided)</td>
          <td class="amount">${money(completedTotal)}</td>
          <td></td>
        </tr>
      </tfoot>
    </table>

  </body>
</html>`;

  params.onProgress?.("Generating PDF...");
  const file = await Print.printToFileAsync({ html, base64: false });

  const fromPart = params.fromDate ? ymd(params.fromDate) : "any";
  const toPart = params.toDate ? ymd(params.toDate) : "any";
  const timeStamp = timePart(now);
  const cleanName = safeFilePart(businessName);
  const cleanFilter = safeFilePart(params.filterLabel);
  const fileName = `${cleanName}-Sales-${fromPart}_to_${toPart}-${cleanFilter}-${timeStamp}.pdf`;

  const rootDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!rootDir) throw new Error("No writable directory available on this device.");

  const reportsDir = rootDir.endsWith("/") ? `${rootDir}reports/` : `${rootDir}/reports/`;
  params.onProgress?.("Creating directory...");
  await ensureDir(reportsDir);

  const newUri = `${reportsDir}${fileName}`;

  params.onProgress?.("Saving file...");

  try {
    const info = await FileSystem.getInfoAsync(newUri);
    if (info.exists) await FileSystem.deleteAsync(newUri, { idempotent: true });
  } catch (e) {
    console.warn("[pdfReport] could not delete old report file:", e);
  }

  await FileSystem.copyAsync({ from: file.uri, to: newUri });

  params.onProgress?.("Sharing...");
  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(newUri, {
        mimeType: "application/pdf",
        dialogTitle: fileName,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[pdfReport] Share failed:", e);
      // File is still saved, just sharing failed
    }
  }

  params.onProgress?.("Done!");
  return { uri: newUri, fileName };
}