// src/services/expensePdf.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { ExpenseRow } from "../infra/expenseRepo";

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

export async function exportExpensePdf(params: {
  businessName?: string;
  expenses: ExpenseRow[];
  filterLabel?: string;
}): Promise<{ uri: string; fileName: string }> {
  const businessName = params.businessName ?? "Baligya";
  const expenses     = params.expenses;
  const filterLabel  = params.filterLabel ?? "All";
  const now          = new Date();
  const generatedAt  = formatGeneratedAt(now);

  const totalRecords = expenses.length;
  const grandTotal   = expenses.reduce((s, r) => s + r.amount_cents, 0);

  const dates = expenses.map((r) => r.expense_date).sort();
  const dateRange = dates.length === 0
    ? "—"
    : dates[0] === dates[dates.length - 1]
    ? formatDateLabel(dates[0])
    : `${formatDateLabel(dates[0])} – ${formatDateLabel(dates[dates.length - 1])}`;

  const rowsHtml = expenses.map((r, i) => {
    const rowClass = i % 2 === 0 ? "row-even" : "row-odd";
    return `
      <tr class="${rowClass}">
        <td class="col-date">${escapeHtml(r.expense_date)}</td>
        <td class="col-category">${escapeHtml(r.category)}</td>
        <td class="col-desc">${escapeHtml(r.description || "—")}</td>
        <td class="col-drawer">${r.from_drawer === 1 ? "Yes" : "No"}</td>
        <td class="col-total">${money(r.amount_cents)}</td>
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
      .report-header {
        display: flex; justify-content: space-between; align-items: flex-start;
        border-bottom: 2.5px solid #1a1a2e; padding-bottom: 10px; margin-bottom: 14px;
      }
      .report-title { font-size: 20px; font-weight: 900; color: #1a1a2e; }
      .report-biz   { font-size: 13px; font-weight: 700; color: #444; margin-top: 2px; }
      .report-meta  { font-size: 9px; color: #666; text-align: right; line-height: 1.7; }

      .summary-row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
      .pill {
        border-radius: 8px; padding: 6px 14px; font-size: 9.5px; font-weight: 700;
        border: 1px solid #ddd; background: #f5f5f5; text-align: center; min-width: 90px;
      }
      .pill .pill-val { font-size: 16px; font-weight: 900; display: block; }
      .pill-total  { background: #fff1f2; border-color: #fecdd3; color: #9f1239; }
      .pill-records { background: #f0f4ff; border-color: #a5b4fc; color: #3730a3; }

      table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
      thead th {
        background: #1a1a2e; color: #fff; padding: 7px 8px; text-align: left;
        font-weight: 800; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px;
      }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
      td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: middle; }
      .row-even { background: #fff; }
      .row-odd  { background: #fafafa; }

      .col-date     { white-space: nowrap; width: 15%; }
      tbody td.col-date { color: #666; }
      .col-category { font-weight: 700; width: 20%; }
      .col-desc     { width: 40%; }
      .col-drawer   { text-align: center; width: 10%; }
      tbody td.col-drawer { color: #666; }
      .col-total    { text-align: right; font-weight: 900; width: 15%; }
      tbody td.col-total { color: #1a1a2e; }

      .totals-row td {
        font-weight: 900; background: #fff1f2 !important; border-top: 2px solid #fecdd3;
        font-size: 10px; color: #9f1239;
      }

      .report-footer {
        margin-top: 16px; border-top: 1px solid #ddd;
        padding-top: 8px; font-size: 8.5px; color: #aaa; text-align: center;
      }
    </style>
  </head>
  <body>

    <div class="report-header">
      <div>
        <div class="report-title">Expenses Report</div>
        <div class="report-biz">${escapeHtml(businessName)}</div>
      </div>
      <div class="report-meta">
        Period: ${escapeHtml(filterLabel)}<br/>
        Date range: ${escapeHtml(dateRange)}<br/>
        Generated: ${escapeHtml(generatedAt)}<br/>
        Total records: ${totalRecords}
      </div>
    </div>

    <div class="summary-row">
      <div class="pill pill-records">
        <span class="pill-val">${totalRecords}</span>
        Records
      </div>
      <div class="pill pill-total">
        <span class="pill-val">${money(grandTotal)}</span>
        Total Expenses
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="col-date">Date</th>
          <th class="col-category">Category</th>
          <th class="col-desc">Description</th>
          <th class="col-drawer">From Drawer</th>
          <th class="col-total">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="totals-row">
          <td colspan="4" style="text-align:right">GRAND TOTAL</td>
          <td class="col-total">${money(grandTotal)}</td>
        </tr>
      </tbody>
    </table>

    <div class="report-footer">
      ${escapeHtml(businessName)} · Expenses Report · ${escapeHtml(filterLabel)} · ${escapeHtml(generatedAt)}
    </div>

  </body>
</html>`;

  const { uri: tempUri } = await Print.printToFileAsync({ html, base64: false });

  const d = now;
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
  const filename = `${safeName}_Expenses_${dateStr}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const namedUri = `${baseDir}${filename}`;

  try {
    const info = await FileSystem.getInfoAsync(namedUri);
    if (info.exists) await FileSystem.deleteAsync(namedUri, { idempotent: true });
  } catch (e) {
    console.warn("[expensePdf] could not delete old file:", e);
  }

  try {
    await FileSystem.copyAsync({ from: tempUri, to: namedUri });
    if (await Sharing.isAvailableAsync()) {
      try {
        await Sharing.shareAsync(namedUri, {
          mimeType: "application/pdf",
          dialogTitle: `${businessName} — Expenses Report`,
          UTI: "com.adobe.pdf",
        });
      } catch (e) {
        console.warn("[expensePdf] Share failed:", e);
      }
    }
  } catch (e: any) {
    throw new Error(`Expense PDF export failed: ${e?.message ?? String(e)}`);
  }

  return { uri: namedUri, fileName: filename };
}
