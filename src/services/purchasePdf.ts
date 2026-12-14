// src/services/purchasePdf.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { PurchaseRow } from "../infra/purchaseRepo";

// ─── Helpers (mirrored from stockPdf.ts) ─────────────────────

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
    .replace(/>/g, "&gt;");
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

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${months[parseInt(m) - 1]} ${parseInt(d)}, ${y}`;
}

// ─── Main export ──────────────────────────────────────────────

export async function exportPurchasePdf(params: {
  businessName?: string;
  purchases: PurchaseRow[];
  filterLabel?: string; // "Today", "This week", "This month", "All"
}): Promise<{ uri: string; fileName: string }> {
  const businessName = params.businessName ?? "Baligya";
  const purchases    = params.purchases;
  const filterLabel  = params.filterLabel ?? "All";
  const now          = new Date();
  const generatedAt  = formatGeneratedAt(now);

  // ── Summary stats ──
  const totalRecords     = purchases.length;
  const grandTotal       = purchases.reduce((s, r) => s + r.grand_total_cents, 0);
  const totalItemsCost   = purchases.reduce((s, r) => s + r.total_cost_cents, 0);
  const totalOtherCosts  = purchases.reduce((s, r) => s + r.other_costs_cents, 0);

  // Unique suppliers
  const suppliers = [...new Set(
    purchases.map((r) => r.supplier?.trim()).filter(Boolean)
  )];

  // Date range
  const dates = purchases.map((r) => r.purchase_date).sort();
  const dateRange = dates.length === 0
    ? "—"
    : dates[0] === dates[dates.length - 1]
    ? formatDateLabel(dates[0])
    : `${formatDateLabel(dates[0])} – ${formatDateLabel(dates[dates.length - 1])}`;

  // ── Table rows ──
  const rowsHtml = purchases.map((r, i) => {
    const rowClass = i % 2 === 0 ? "row-even" : "row-odd";
    const hasOther = r.other_costs_cents > 0;
    return `
      <tr class="${rowClass}">
        <td class="col-date">${escapeHtml(r.purchase_date)}</td>
        <td class="col-product">${escapeHtml(r.product_name)}</td>
        <td class="col-qty">${r.qty} ${escapeHtml(r.unit)}</td>
        <td class="col-cost">${money(r.cost_per_unit_cents)}</td>
        <td class="col-subtotal">${money(r.total_cost_cents)}</td>
        <td class="col-other">${hasOther ? money(r.other_costs_cents) : "<span class=\"muted\">—</span>"}</td>
        <td class="col-total">${money(r.grand_total_cents)}</td>
        <td class="col-supplier">${escapeHtml(r.supplier ?? "—")}</td>
      </tr>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @page { size: auto; margin: 12mm 10mm; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 10px;
        color: #1a1a2e;
        background: #fff;
      }

      /* ── Header ── */
      .report-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2.5px solid #1a1a2e;
        padding-bottom: 10px;
        margin-bottom: 14px;
      }
      .report-title { font-size: 20px; font-weight: 900; color: #1a1a2e; }
      .report-biz   { font-size: 13px; font-weight: 700; color: #444; margin-top: 2px; }
      .report-meta  { font-size: 9px; color: #666; text-align: right; line-height: 1.7; }

      /* ── Summary pills ── */
      .summary-row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
      .pill {
        border-radius: 8px; padding: 6px 14px;
        font-size: 9.5px; font-weight: 700;
        border: 1px solid #ddd; background: #f5f5f5;
        text-align: center; min-width: 90px;
      }
      .pill .pill-val { font-size: 16px; font-weight: 900; display: block; }
      .pill-total  { background: #f0f4ff; border-color: #a5b4fc; color: #3730a3; }
      .pill-cost   { background: #f0fdf4; border-color: #86efac; color: #166534; }
      .pill-other  { background: #fffbeb; border-color: #fcd34d; color: #92400e; }

      /* ── Table ── */
      table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
      thead th {
        background: #1a1a2e; color: #fff;
        padding: 7px 8px; text-align: left;
        font-weight: 800; font-size: 9px;
        text-transform: uppercase; letter-spacing: 0.5px;
      }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
      td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: middle; }

      .row-even { background: #fff; }
      .row-odd  { background: #fafafa; }

      .col-date     { white-space: nowrap; }
      tbody td.col-date     { color: #666; }
      .col-product  { font-weight: 700; }
      .col-qty      { text-align: right; }
      .col-cost     { text-align: right; }
      .col-subtotal { text-align: right; }
      .col-other    { text-align: right; }
      tbody td.col-other    { color: #888; }
      .col-total    { text-align: right; font-weight: 900; }
      tbody td.col-total    { color: #1a1a2e; }
      tbody td.col-supplier { color: #666; }
      .muted        { color: #ccc; }

      /* ── Totals row ── */
      .totals-row td {
        font-weight: 900;
        background: #f0f4ff !important;
        border-top: 2px solid #a5b4fc;
        font-size: 10px;
      }

      /* ── Footer ── */
      .report-footer {
        margin-top: 16px; border-top: 1px solid #ddd;
        padding-top: 8px; font-size: 8.5px; color: #aaa; text-align: center;
      }
    </style>
  </head>
  <body>

    <div class="report-header">
      <div>
        <div class="report-title">Kompra Report</div>
        <div class="report-biz">${escapeHtml(businessName)}</div>
      </div>
      <div class="report-meta">
        Period: ${escapeHtml(filterLabel)}<br/>
        Date range: ${escapeHtml(dateRange)}<br/>
        ${suppliers.length > 0 ? `Suppliers: ${escapeHtml(suppliers.join(", "))}<br/>` : ""}
        Generated: ${escapeHtml(generatedAt)}<br/>
        Total records: ${totalRecords}
      </div>
    </div>

    <div class="summary-row">
      <div class="pill pill-total">
        <span class="pill-val">${totalRecords}</span>
        Records
      </div>
      <div class="pill pill-cost">
        <span class="pill-val">${money(totalItemsCost)}</span>
        Items Cost
      </div>
      <div class="pill pill-other">
        <span class="pill-val">${money(totalOtherCosts)}</span>
        Other Costs
      </div>
      <div class="pill pill-total">
        <span class="pill-val">${money(grandTotal)}</span>
        Grand Total
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="col-date">Date</th>
          <th class="col-product">Product</th>
          <th class="col-qty">Qty</th>
          <th class="col-cost">Cost/Unit</th>
          <th class="col-subtotal">Subtotal</th>
          <th class="col-other">Other</th>
          <th class="col-total">Total</th>
          <th class="col-supplier">Supplier</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="totals-row">
          <td colspan="4" style="text-align:right">TOTAL</td>
          <td class="col-subtotal">${money(totalItemsCost)}</td>
          <td class="col-other">${money(totalOtherCosts)}</td>
          <td class="col-total">${money(grandTotal)}</td>
          <td></td>
        </tr>
      </tbody>
    </table>

    <div class="report-footer">
      ${escapeHtml(businessName)} · Kompra Report · ${escapeHtml(filterLabel)} · ${escapeHtml(generatedAt)}
    </div>

  </body>
</html>`;

  // ── Write + share (same pattern as stockPdf.ts) ──
  const { uri: tempUri } = await Print.printToFileAsync({ html, base64: false });

  const d = now;
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
  const filename = `${safeName}_Kompra_${dateStr}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const namedUri = `${baseDir}${filename}`;

  try {
    const info = await FileSystem.getInfoAsync(namedUri);
    if (info.exists) await FileSystem.deleteAsync(namedUri, { idempotent: true });
  } catch (e) {
    console.warn("[purchasePdf] could not delete old file:", e);
  }

  try {
    await FileSystem.copyAsync({ from: tempUri, to: namedUri });
    if (await Sharing.isAvailableAsync()) {
      try {
        await Sharing.shareAsync(namedUri, {
          mimeType: "application/pdf",
          dialogTitle: `${businessName} — Kompra Report`,
          UTI: "com.adobe.pdf",
        });
      } catch (e) {
        console.warn("[purchasePdf] Share failed:", e);
        // File is still saved, just sharing failed
      }
    }
  } catch (e: any) {
    throw new Error(`Kompra PDF export failed: ${e?.message ?? String(e)}`);
  }

  return { uri: namedUri, fileName: filename };
}