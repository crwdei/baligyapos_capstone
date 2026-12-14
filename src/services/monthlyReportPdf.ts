// src/services/monthlyReportPdf.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { MonthlyReport, formatMonthLabel } from "./monthlyReportService";

// ─── Helpers ─────────────────────────────────────────────────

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

function safeFilePart(s: string) {
  return String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "report";
}

function timePart(d: Date) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join("");
}

function fmtQty(qty: number, unit: string) {
  const abs = Math.abs(qty);
  const sign = qty < 0 ? "-" : "";
  return `${sign}${Math.round(abs * 100) / 100} ${escapeHtml(unit)}`;
}

// ─── Export ──────────────────────────────────────────────────

export async function exportMonthlyReportPdf(params: {
  businessName?: string;
  report: MonthlyReport;
}): Promise<{ uri: string; fileName: string }> {
  const now          = new Date();
  const businessName = params.businessName ?? "Tindahan";
  const report       = params.report;
  const generatedAt  = formatGeneratedAt(now);
  const monthLabel   = formatMonthLabel(report.month);

  const netColor   = report.net_profit_cents >= 0   ? "#166534" : "#991b1b";
  const grossColor = report.gross_profit_cents >= 0 ? "#1e40af" : "#991b1b";

  // ── Top Products rows ──
  const topProductsHtml = report.top_products.length === 0
    ? `<tr><td colspan="4" class="empty">No sales recorded this month.</td></tr>`
    : report.top_products.map((p, i) => `
        <tr class="${i % 2 === 0 ? "row-even" : "row-odd"}">
          <td class="rank">#${i + 1}</td>
          <td>${escapeHtml(p.product_name)}</td>
          <td class="qty">${fmtQty(p.total_qty, p.unit)}</td>
          <td class="amount">${money(p.total_sales_cents)}</td>
        </tr>`
      ).join("");

  // ── Kompra Breakdown rows ──
  const kompraHtml = report.kompra_breakdown.length === 0
    ? `<tr><td colspan="3" class="empty">No kompra recorded this month.</td></tr>`
    : report.kompra_breakdown.map((k, i) => `
        <tr class="${i % 2 === 0 ? "row-even" : "row-odd"}">
          <td>${escapeHtml(k.product_name)}</td>
          <td class="qty">${fmtQty(k.total_qty, k.unit)}</td>
          <td class="amount amber">${money(k.grand_total_cents)}</td>
        </tr>`
      ).join("");

  // ── Shrinkage Breakdown rows ──
  const shrinkageHtml = report.shrinkage_items.length === 0
    ? `<tr><td colspan="4" class="empty">No bad stock recorded this month.</td></tr>`
    : report.shrinkage_items.map((s, i) => `
        <tr class="${i % 2 === 0 ? "row-even" : "row-odd"}">
          <td>${escapeHtml(s.product_name)}</td>
          <td>${s.reason === "DAMAGE" ? "Damaged" : "Expired"}${s.note ? `<br/><span style="font-size:8.5px;color:#666;">Note: ${escapeHtml(s.note)}</span>` : ""}</td>
          <td class="qty">${fmtQty(s.qty, s.unit)}</td>
          <td class="amount red">${money(s.total_loss_cents)}</td>
        </tr>`
      ).join("");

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
      .month-label  { font-size: 15px; font-weight: 900; color: #111; margin-top: 4px; }
      .meta-right   { text-align: right; color: #555; font-size: 10px; line-height: 1.7; }

      /* ── Summary pills ── */
      .summary { display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; }
      .pill {
        flex: 1; min-width: 80px;
        border: 1px solid #ddd; border-radius: 6px;
        padding: 8px 10px;
      }
      .pill-label { font-size: 9px; color: #888; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; }
      .pill-value { font-size: 15px; font-weight: 800; color: #111; margin-top: 2px; }
      .pill-value.green  { color: #166534; }
      .pill-value.amber  { color: #92400e; }
      .pill-value.red    { color: #991b1b; }
      .pill-value.blue   { color: #1e40af; }

      /* ── Profit box ── */
      .profit-box {
        border: 1px solid #ddd; border-radius: 8px;
        padding: 14px 16px; margin-bottom: 16px;
        page-break-inside: avoid;
      }
      .profit-box-title {
        font-size: 9px; font-weight: 800; color: #888;
        text-transform: uppercase; letter-spacing: 0.8px;
        margin-bottom: 10px;
      }
      .profit-row {
        display: flex; justify-content: space-between;
        align-items: center; margin-bottom: 4px;
      }
      .profit-label { font-size: 12px; color: #555; font-weight: 600; }
      .profit-value { font-size: 16px; font-weight: 800; }
      .profit-formula { font-size: 9px; color: #aaa; margin-bottom: 10px; }
      .profit-divider { border: none; border-top: 1px solid #eee; margin: 10px 0; }
      .profit-label.bold { color: #111; font-weight: 900; font-size: 13px; }
      .profit-value.big  { font-size: 20px; }

      /* ── Section headers ── */
      .section { margin-bottom: 16px; }
      .section-title {
        font-size: 9px; font-weight: 800; color: #888;
        text-transform: uppercase; letter-spacing: 0.8px;
        margin-bottom: 8px;
      }

      /* ── Tables ── */
      table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
      thead { display: table-header-group; }
      tfoot { display: table-row-group; }
      tr { page-break-inside: avoid; }

      th {
        background: #1e293b; color: #fff;
        padding: 7px 8px; text-align: left;
        font-size: 9.5px; font-weight: 700;
        letter-spacing: 0.3px;
      }
      th.amount, th.qty { text-align: right; }

      td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: middle; }
      td.amount { text-align: right; font-weight: 700; }
      td.qty    { text-align: right; color: #555; }
      td.rank   { color: #aaa; font-size: 10px; width: 28px; text-align: center; }
      td.amber  { color: #92400e; }
      td.red    { color: #991b1b; }
      td.empty  { text-align: center; color: #999; padding: 16px; }

      tfoot td {
        background: #f1f5f9; font-weight: 800;
        font-size: 11px; border-top: 2px solid #cbd5e1;
      }
      tfoot td.amount { text-align: right; }

      .row-even { background: #fff; }
      .row-odd  { background: #fafafa; }

      .report-footer {
        margin-top: 20px; border-top: 1px solid #ddd;
        padding-top: 8px; font-size: 8.5px; color: #aaa; text-align: center;
      }
    </style>
  </head>
  <body>

    <!-- ── Header ── -->
    <div class="report-header">
      <div>
        <div class="biz-name">${escapeHtml(businessName)}</div>
        <div class="report-title">Monthly Audit Report</div>
        <div class="month-label">${escapeHtml(monthLabel)}</div>
      </div>
      <div class="meta-right">
        Generated: <b>${escapeHtml(generatedAt)}</b><br/>
        Transactions: ${report.transaction_count}<br/>
        Period: ${escapeHtml(report.month)}
      </div>
    </div>

    <!-- ── Summary pills ── -->
    <div class="summary">
      <div class="pill">
        <div class="pill-label">Total Sales</div>
        <div class="pill-value green">${money(report.total_sales_cents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Total Kompra</div>
        <div class="pill-value amber">${money(report.total_kompra_cents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Total Expenses</div>
        <div class="pill-value red">${money(report.total_expenses_cents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Shrinkage Loss</div>
        <div class="pill-value red">${money(report.total_shrinkage_cents)}</div>
      </div>
      <div class="pill">
        <div class="pill-label">Net Profit</div>
        <div class="pill-value" style="color:${netColor}">${money(report.net_profit_cents)}</div>
      </div>
    </div>

    <!-- ── Profit breakdown ── -->
    <div class="profit-box">
      <div class="profit-box-title">Profit Breakdown</div>

      <div class="profit-row">
        <span class="profit-label">Total Sales</span>
        <span class="profit-value green">${money(report.total_sales_cents)}</span>
      </div>
      <div class="profit-row">
        <span class="profit-label">− Total Kompra</span>
        <span class="profit-value amber">${money(report.total_kompra_cents)}</span>
      </div>
      ${report.total_kompra_other_cents > 0 ? `
      <div class="profit-formula">&nbsp;&nbsp;&nbsp;(includes ${money(report.total_kompra_other_cents)} transport/other costs)</div>
      ` : ""}
      <div class="profit-row">
        <span class="profit-label">= Gross Profit</span>
        <span class="profit-value" style="color:${grossColor}">${money(report.gross_profit_cents)}</span>
      </div>
      <div class="profit-formula">Sales − Kompra</div>

      <hr class="profit-divider"/>

      <div class="profit-row">
        <span class="profit-label">− Total Expenses</span>
        <span class="profit-value red">${money(report.total_expenses_cents)}</span>
      </div>

      <div class="profit-row">
        <span class="profit-label bold">= Net Profit</span>
        <span class="profit-value big" style="color:${netColor}">${money(report.net_profit_cents)}</span>
      </div>
      <div class="profit-formula">Gross Profit − Expenses</div>
    </div>

    <!-- ── Payment & Utang Summary ── -->
    <div class="section" style="page-break-inside: avoid;">
      <div class="section-title">Payment & Utang Summary</div>
      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th class="amount">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr class="row-even">
            <td>Cash Sales</td>
            <td class="amount">${money(report.total_cash_cents)}</td>
          </tr>
          <tr class="row-odd">
            <td>Cashless Sales</td>
            <td class="amount">${money(report.total_cashless_cents)}</td>
          </tr>
          <tr class="row-even">
            <td>New Credit (Utang Issued)</td>
            <td class="amount">${money(report.total_utang_cents)}</td>
          </tr>
          <tr class="row-odd">
            <td>Utang Collected (Payments Received)</td>
            <td class="amount green">${money(report.utang_collected_cents)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td>Total Collectable (All Time Unpaid)</td>
            <td class="amount amber">${money(report.total_collectable_cents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <!-- ── Top Products ── -->
    <div class="section">
      <div class="section-title">Top Products Sold</div>
      <table>
        <thead>
          <tr>
            <th style="width:28px">#</th>
            <th>Product</th>
            <th class="qty">Qty Sold</th>
            <th class="amount">Revenue</th>
          </tr>
        </thead>
        <tbody>
          ${topProductsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3">Total Sales Revenue</td>
            <td class="amount">${money(report.total_sales_cents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <!-- ── Kompra Breakdown ── -->
    <div class="section">
      <div class="section-title">Kompra Breakdown</div>
      <table>
        <thead>
          <tr>
            <th>Product</th>
            <th class="qty">Total Qty</th>
            <th class="amount">Total Cost</th>
          </tr>
        </thead>
        <tbody>
          ${kompraHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2">Total Kompra Cost</td>
            <td class="amount amber">${money(report.total_kompra_cents)}</td>
          </tr>
        </tfoot>
      </table>
      ${report.total_kompra_other_cents > 0 ? `
      <div style="margin-top:6px; font-size:9.5px; color:#92400e; font-style:italic;">
        * Includes ${money(report.total_kompra_other_cents)} in transport/other costs spread across purchases.
      </div>
      ` : ""}
    </div>

    <!-- ── Shrinkage Breakdown ── -->
    <div class="section">
      <div class="section-title">Shrinkage Breakdown (Bad Stock)</div>
      <table>
        <thead>
          <tr>
            <th>Product</th>
            <th>Reason</th>
            <th class="qty">Qty</th>
            <th class="amount">Loss Value</th>
          </tr>
        </thead>
        <tbody>
          ${shrinkageHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3">Total Shrinkage Loss</td>
            <td class="amount red">${money(report.total_shrinkage_cents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <!-- ── Footer ── -->
    <div class="report-footer">
      ${escapeHtml(businessName)} · Monthly Report · ${escapeHtml(monthLabel)} · Generated ${escapeHtml(generatedAt)}
    </div>

  </body>
</html>`;

  // ── Print to file ──
  const { uri: tempUri } = await Print.printToFileAsync({ html, base64: false });

  const cleanBiz   = safeFilePart(businessName);
  const cleanMonth = safeFilePart(report.month);
  const stamp      = timePart(now);
  const fileName   = `${cleanBiz}-Monthly-${cleanMonth}-${stamp}.pdf`;

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");

  const newUri = `${baseDir}${fileName}`;

  try {
    const info = await FileSystem.getInfoAsync(newUri);
    if (info.exists) await FileSystem.deleteAsync(newUri, { idempotent: true });
  } catch (e) {
    console.warn("[monthlyReportPdf] could not delete old file:", e);
  }

  await FileSystem.copyAsync({ from: tempUri, to: newUri });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(newUri, {
        mimeType: "application/pdf",
        dialogTitle: fileName,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[monthlyReportPdf] Share failed:", e);
      // File is still saved, just sharing failed
    }
  }

  return { uri: newUri, fileName };
}