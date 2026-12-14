// src/services/utangReport.ts
// Generates a PDF showing all customers with utang,
// with their unpaid transaction items broken down per receipt.

import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export type UtangItem = {
  product_name_snapshot: string;
  qty: number;
  unit: string;
  unit_price_cents: number;
  line_total_cents: number;
  refunded_qty?: number;
};

export type UtangTransaction = {
  id: number;
  receipt_no: string;
  datetime: string;
  sale_date: string;
  total_cents: number;
  utang_paid_cents: number;
  items: UtangItem[];
};

export type CustomerUtangData = {
  id: number;
  name: string;
  phone: string | null;
  balance_cents: number;
  transactions: UtangTransaction[];
};

// ─── Helpers ──────────────────────────────────────────────────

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

function escHtml(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// FIX 1: prettyDate pins locale to "en-PH" with try/catch fallback
// toLocaleDateString(undefined, ...) is device-dependent — crashes on older Android
function prettyDate(dt: string) {
  try {
    return new Date(dt).toLocaleDateString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
    });
  } catch {
    try {
      const d = new Date(dt);
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    } catch {
      return dt;
    }
  }
}

// FIX 2: pinned date formatter for generatedAt — toLocaleString() unpinned crashes on older Android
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

function ymd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function timePart(d: Date) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((x) => String(x).padStart(2, "0"))
    .join("");
}

function safeFilePart(s: string) {
  return String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "report";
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

// ─── HTML builder ─────────────────────────────────────────────

function buildHtml(params: {
  businessName: string;
  customers: CustomerUtangData[];
  generatedAt: string;
  showOnlyUnpaid: boolean;
  dateRangeLabel?: string;
}): string {
  const { businessName, customers, generatedAt, showOnlyUnpaid, dateRangeLabel } = params;

  const preparedCustomers = customers
    .map((c) => {
      const filteredTxs = showOnlyUnpaid
        ? c.transactions.filter((tx) => tx.total_cents - tx.utang_paid_cents > 0)
        : c.transactions;
      return { ...c, transactions: filteredTxs };
    })
    .filter((c) => !showOnlyUnpaid || c.transactions.length > 0);

  const totalOwed = preparedCustomers.reduce((s, c) =>
    s + c.transactions.reduce((ts, tx) =>
      ts + Math.max(tx.total_cents - tx.utang_paid_cents, 0), 0
    ), 0
  );
  const totalCustomers = preparedCustomers.length;

  const customerBlocks = preparedCustomers.length === 0
    ? `<div class="empty">No customers with outstanding utang.</div>`
    : preparedCustomers.map((c, cidx) => {
        const initials = c.name.trim().split(" ")
          .map((w) => w[0] ?? "").slice(0, 2).join("").toUpperCase();

        const txRows = c.transactions.map((tx) => {
          const outstanding = tx.total_cents - tx.utang_paid_cents;
          const isPaid = outstanding <= 0;

          if (showOnlyUnpaid && isPaid) return "";

          const itemRows = tx.items.map((it) => {
            const netQty = Math.max(0, it.qty - (it.refunded_qty ?? 0));
            if (netQty <= 1e-6) return "";
            const netLineCents = Math.min(
              it.line_total_cents,
              Math.round(netQty * it.unit_price_cents)
            );
            const cleanQty = Math.round(netQty * 1000) / 1000;
            const qtyLabel = cleanQty % 1 === 0
              ? `${cleanQty} ${escHtml(it.unit)}`
              : `${Number(cleanQty.toFixed(3))} ${escHtml(it.unit)}`;
            return `
              <tr class="item-row">
                <td colspan="2" class="item-name">&#8627; ${escHtml(it.product_name_snapshot)}</td>
                <td class="item-qty">${qtyLabel} <span class="item-price">@ ${money(it.unit_price_cents)}</span></td>
                <td class="item-total">${money(netLineCents)}</td>
                <td></td>
                <td></td>
              </tr>`;
          }).join("");

          const statusBadge = isPaid
            ? `<span class="badge badge-paid">PAID</span>`
            : tx.utang_paid_cents > 0
            ? `<span class="badge badge-partial">PARTIAL</span>`
            : `<span class="badge badge-unpaid">UNPAID</span>`;

          return `
            <tr class="tx-row">
              <td class="tx-receipt">${escHtml(tx.receipt_no)}</td>
              <td class="tx-date">${escHtml(prettyDate(tx.datetime))}</td>
              <td>${statusBadge}</td>
              <td class="tx-total">${money(tx.total_cents)}</td>
              <td class="tx-paid green">${money(tx.utang_paid_cents)}</td>
              <td class="tx-outstanding ${outstanding > 0 ? "red" : "green"}">${money(outstanding)}</td>
            </tr>
            ${itemRows}`;
        }).join("");

        return `
          <div class="customer-block ${cidx > 0 ? "page-break-before" : ""}">
            <div class="customer-header">
              <div class="customer-avatar">${escHtml(initials)}</div>
              <div class="customer-info">
                <div class="customer-name">${escHtml(c.name)}</div>
                ${c.phone ? `<div class="customer-phone">${escHtml(c.phone)}</div>` : ""}
              </div>
              <div class="customer-balance-box">
                <div class="balance-label">OUTSTANDING</div>
                <div class="balance-amount">${money(c.balance_cents)}</div>
              </div>
            </div>

            <table class="tx-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th class="right">Total</th>
                  <th class="right">Paid</th>
                  <th class="right">Remaining</th>
                </tr>
              </thead>
              <tbody>
                ${txRows || `<tr><td colspan="6" class="empty">No transactions.</td></tr>`}
              </tbody>
            </table>
          </div>`;
      }).join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <style>
    @page { size: A4; margin: 14mm 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #111; background: #fff; }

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
    .meta-right { text-align: right; color: #555; font-size: 10px; line-height: 1.7; }

    .summary { display: flex; gap: 8px; margin-bottom: 16px; }
    .box { flex: 1; border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
    .box-label { font-size: 9px; color: #888; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; }
    .box-value { font-size: 15px; font-weight: 800; color: #111; margin-top: 2px; }
    .box-value.red { color: #991b1b; }

    .customer-block { margin-bottom: 20px; border: 1px solid #e2e8f0; border-radius: 8px; }
    .page-break-before { page-break-before: always; }

    .customer-header {
      display: flex; align-items: center; gap: 12px;
      background: #1e293b; padding: 10px 14px; color: #fff;
      page-break-inside: avoid;
    }
    .customer-avatar {
      width: 38px; height: 38px; border-radius: 19px;
      background: #334155; border: 2px solid #ef444444;
      display: flex; align-items: center; justify-content: center;
      font-size: 13px; font-weight: 900; color: #fca5a5;
      flex-shrink: 0; text-align: center; line-height: 38px;
    }
    .customer-info { flex: 1; }
    .customer-name { font-size: 14px; font-weight: 800; color: #f1f5f9; }
    .customer-phone { font-size: 10px; color: #94a3b8; margin-top: 2px; }
    .customer-balance-box { text-align: right; }
    .balance-label { font-size: 9px; color: #94a3b8; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; }
    .balance-amount { font-size: 16px; font-weight: 900; color: #fca5a5; margin-top: 1px; }

    .tx-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    thead { display: table-header-group; }

    th {
      background: #f1f5f9; color: #475569;
      padding: 6px 8px; text-align: left;
      font-size: 9.5px; font-weight: 700;
      letter-spacing: 0.3px; border-bottom: 1px solid #e2e8f0;
    }
    th.right { text-align: right; }

    td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    tr { page-break-inside: avoid; }

    .tx-row { background: #fff; }
    .tx-row:nth-child(even) { background: #fafafa; }
    .tx-receipt { font-size: 9.5px; color: #64748b; }
    .tx-date { color: #475569; }
    .tx-total { text-align: right; font-weight: 700; }
    .tx-paid  { text-align: right; font-weight: 700; }
    .tx-outstanding { text-align: right; font-weight: 900; }

    .green { color: #166534; }
    .red   { color: #991b1b; }

    .item-row td {
      background: #f8fafc; padding: 3px 8px 3px 24px;
      font-size: 9.5px; color: #64748b; border-bottom: 1px solid #f0f4f8;
    }
    .item-price { text-align: right; color: #94a3b8; }
    .item-total { text-align: right; color: #475569; font-weight: 700; }

    .badge {
      display: inline-block; padding: 2px 7px; border-radius: 4px;
      font-size: 9px; font-weight: 800; letter-spacing: 0.3px;
    }
    .badge-unpaid  { background: #fee2e2; color: #991b1b; }
    .badge-partial { background: #fef3c7; color: #92400e; }
    .badge-paid    { background: #dcfce7; color: #166534; }

    .empty { text-align: center; color: #999; padding: 16px; font-style: italic; }
  </style>
</head>
<body>

  <div class="report-header">
    <div>
      <div class="biz-name">${escHtml(businessName)}</div>
      <div class="report-title">Utang Report — Customer Balances</div>
    </div>
    <div class="meta-right">
      Generated: ${escHtml(generatedAt)}<br/>
      Customers: ${totalCustomers}<br/>
      ${dateRangeLabel ? `Date range: ${escHtml(dateRangeLabel)}<br/>` : ""}
      ${showOnlyUnpaid ? "Showing: Unpaid only" : "Showing: All utang transactions"}
    </div>
  </div>

  <div class="summary">
    <div class="box">
      <div class="box-label">Customers with Utang</div>
      <div class="box-value">${totalCustomers}</div>
    </div>
    <div class="box">
      <div class="box-label">Total Outstanding</div>
      <div class="box-value red">${money(totalOwed)}</div>
    </div>
  </div>

  ${customerBlocks}

</body>
</html>`;
}

// ─── Main export function ──────────────────────────────────────

export async function exportUtangPdf(params: {
  businessName?: string;
  customers: CustomerUtangData[];
  showOnlyUnpaid?: boolean;
  dateRangeLabel?: string;
}): Promise<{ uri: string; fileName: string }> {
  const now            = new Date();
  const businessName   = params.businessName ?? "Baligya";
  const showOnlyUnpaid = params.showOnlyUnpaid ?? true;

  // FIX 2: generatedAt uses pinned formatter — toLocaleString() unpinned crashes on older Android
  const generatedAt = formatGeneratedAt(now);

  const html = buildHtml({
    businessName,
    customers: params.customers,
    generatedAt,
    showOnlyUnpaid,
    dateRangeLabel: params.dateRangeLabel,
  });

  const file = await Print.printToFileAsync({ html, base64: false });

  const cleanName  = safeFilePart(businessName);
  const datePart   = ymd(now);
  const timeSuffix = timePart(now);
  const fileName   = `${cleanName}-Utang-${datePart}-${timeSuffix}.pdf`;

  const rootDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!rootDir) throw new Error("No writable directory on this device.");

  const reportsDir = rootDir.endsWith("/")
    ? `${rootDir}reports/`
    : `${rootDir}/reports/`;
  await ensureDir(reportsDir);

  const newUri = `${reportsDir}${fileName}`;

  // FIX 4: bare catch {} → console.warn so file cleanup errors are visible
  try {
    const info = await FileSystem.getInfoAsync(newUri);
    if (info.exists) await FileSystem.deleteAsync(newUri, { idempotent: true });
  } catch (e) {
    console.warn("[utangReport] could not delete old file:", e);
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
      console.warn("[utangReport] Share failed:", e);
      // File is still saved, just sharing failed
    }
  }

  return { uri: newUri, fileName };
}