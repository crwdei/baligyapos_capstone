// src/services/stockPdf.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { ProductRow } from "../infra/productRepo";

// FIX 1: Manual money formatter with toLocaleString fallback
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

function normalizeCatKey(category?: string | null): string {
  const raw = (category ?? "").trim().toLowerCase();
  return !raw || raw === "uncategorized" ? "" : raw;
}

function displayCatLabel(category?: string | null): string {
  const raw = (category ?? "").trim();
  if (!raw || raw.toLowerCase() === "uncategorized") return "Uncategorized";
  return raw;
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function qtyLabel(qty: number, unit: string): string {
  if (unit === "kg") return `${qty.toFixed(3)}kg`;
  if (["m", "ft", "L"].includes(unit)) {
    return `${qty % 1 === 0 ? qty : qty.toFixed(2)}${unit}`;
  }
  return `${qty}${unit}`;
}

// FIX 2: Manual generatedAt formatter — toLocaleString("en-PH") crashes on older Android
function formatGeneratedAt(d: Date): string {
  try {
    return d.toLocaleString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    });
  } catch {
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const h = d.getHours();
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${pad2(d.getMinutes())} ${ampm}`;
  }
}

export async function exportStockPdf(params: {
  businessName?: string;
  products: ProductRow[];
}): Promise<{ uri: string; fileName: string }> {
  const businessName = params.businessName ?? "Baligya";
  const products = params.products;
  const now = new Date();

  // FIX 2: use pinned formatter instead of toLocaleString("en-PH")
  const generatedAt = formatGeneratedAt(now);

  const totalActive = products.length;
  const totalTracked = products.filter((p) => p.track_stock === 1).length;
  const totalLow = products.filter(
    (p) => p.track_stock === 1 && p.current_stock > 0 && p.current_stock <= p.reorder_level
  ).length;
  const totalOut = products.filter(
    (p) => p.track_stock === 1 && p.current_stock <= 0
  ).length;

  // Sort products by normalized category (empty / "uncategorized" at the end), then by name
  const sortedProducts = [...products].sort((a, b) => {
    const catA = normalizeCatKey(a.category);
    const catB = normalizeCatKey(b.category);
    if (catA !== catB) {
      if (!catA) return 1;
      if (!catB) return -1;
      return catA.localeCompare(catB);
    }
    return a.name.localeCompare(b.name);
  });

  const grandTotalStockValueCents = sortedProducts.reduce((sum, p) => {
    if (p.track_stock === 1 && p.cost_price_cents != null) {
      const effectiveStock = Math.max(0, p.current_stock);
      return sum + Math.round(p.cost_price_cents * effectiveStock);
    }
    return sum;
  }, 0);

  const categoryTotalsMap = new Map<string, { label: string; cents: number }>();
  for (const p of sortedProducts) {
    const catKey = normalizeCatKey(p.category);
    const label = displayCatLabel(p.category);
    let entry = categoryTotalsMap.get(catKey);
    if (!entry) {
      entry = { label, cents: 0 };
      categoryTotalsMap.set(catKey, entry);
    }
    if (p.track_stock === 1 && p.cost_price_cents != null) {
      const effectiveStock = Math.max(0, p.current_stock);
      entry.cents += Math.round(p.cost_price_cents * effectiveStock);
    }
  }

  let currentCatKey = "__INIT__";
  let currentCategoryLabel = "";
  let categorySubtotalCents = 0;
  let rowsHtml = "";

  for (let i = 0; i < sortedProducts.length; i++) {
    const p = sortedProducts[i];
    const isOut = p.track_stock === 1 && p.current_stock <= 0;
    const isLow = p.track_stock === 1 && !isOut && p.current_stock <= p.reorder_level;

    let rowClass = i % 2 === 0 ? "row-even" : "row-odd";
    if (isOut) rowClass += " row-out";
    else if (isLow) rowClass += " row-low";

    const stockDisplay = p.track_stock === 1
      ? escapeHtml(qtyLabel(p.current_stock, p.unit))
      : "<span class=\"no-track\">—</span>";

    const effectiveStock = Math.max(0, p.current_stock);
    const stockValueCents = (p.track_stock === 1 && p.cost_price_cents != null)
      ? Math.round(p.cost_price_cents * effectiveStock)
      : null;
    const stockValueDisplay = stockValueCents !== null ? money(stockValueCents) : "—";

    let statusBadge = "";
    if (isOut) statusBadge = "<span class=\"badge-out\">OUT</span>";
    else if (isLow) statusBadge = "<span class=\"badge-low\">LOW</span>";
    else if (p.track_stock === 1) statusBadge = "<span class=\"badge-ok\">OK</span>";
    else statusBadge = "<span class=\"badge-notrack\">NO TRACK</span>";

    const itemCatKey = normalizeCatKey(p.category);
    const itemCategoryLabel = categoryTotalsMap.get(itemCatKey)?.label ?? displayCatLabel(p.category);

    let wholesaleDisplay = "—";
    if (p.wholesale_price_cents !== null && p.wholesale_min_qty !== null) {
      wholesaleDisplay = `${money(p.wholesale_price_cents)} <span style="font-size: 8px; color: #888;">(&ge;${p.wholesale_min_qty})</span>`;
    } else if (p.wholesale_price_cents !== null) {
      wholesaleDisplay = money(p.wholesale_price_cents);
    }

    if (itemCatKey !== currentCatKey) {
      if (currentCatKey !== "__INIT__") {
        rowsHtml += `
          <tr class="category-subtotal-row">
            <td colspan="6" class="category-subtotal-label">Subtotal (${escapeHtml(currentCategoryLabel)})</td>
            <td class="category-subtotal-val">${money(categorySubtotalCents)}</td>
            <td></td>
          </tr>`;
      }
      currentCatKey = itemCatKey;
      currentCategoryLabel = itemCategoryLabel;
      categorySubtotalCents = 0;
      rowsHtml += `
        <tr class="category-header-row">
          <td colspan="8" class="category-header-cell">${escapeHtml(currentCategoryLabel)}</td>
        </tr>`;
    }

    if (stockValueCents !== null) {
      categorySubtotalCents += stockValueCents;
    }

    const priceDisplay = (p.is_on_sale === 1 && p.sale_price_cents != null)
      ? `<span style="color: #b91c1c; font-weight: bold;">${money(p.sale_price_cents)}</span> <span style="text-decoration: line-through; color: #888; font-size: 8.5px;">${money(p.selling_price_cents)}</span>`
      : money(p.selling_price_cents);

    rowsHtml += `
      <tr class="${rowClass}">
        <td class="col-name">${escapeHtml(p.name)}</td>
        <td class="col-cat">${escapeHtml(p.category ?? "—")}</td>
        <td class="col-cost">${p.cost_price_cents != null ? money(p.cost_price_cents) : "—"}</td>
        <td class="col-price">${priceDisplay}</td>
        <td class="col-wholesale">${wholesaleDisplay}</td>
        <td class="col-stock">${stockDisplay}</td>
        <td class="col-stockval">${stockValueDisplay}</td>
        <td class="col-status">${statusBadge}</td>
      </tr>`;
  }

  if (currentCatKey !== "__INIT__") {
    rowsHtml += `
      <tr class="category-subtotal-row">
        <td colspan="6" class="category-subtotal-label">Subtotal (${escapeHtml(currentCategoryLabel)})</td>
        <td class="category-subtotal-val">${money(categorySubtotalCents)}</td>
        <td></td>
      </tr>`;
  }

  const sortedCategories = Array.from(categoryTotalsMap.values()).sort((a, b) => {
    return b.cents - a.cents;
  });

  const breakdownRowsHtml = sortedCategories.map((entry, idx) => {
    const valCents = entry.cents;
    const pct = grandTotalStockValueCents > 0 ? (valCents / grandTotalStockValueCents) * 100 : 0;
    const rowClass = idx % 2 === 0 ? "row-even" : "row-odd";
    return `
      <tr class="${rowClass}">
        <td class="col-breakdown-cat">${escapeHtml(entry.label)}</td>
        <td class="col-breakdown-val">${money(valCents)}</td>
        <td class="col-breakdown-pct">${pct.toFixed(1)}%</td>
      </tr>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @page {
        size: auto;
        margin: 12mm 10mm 16mm 10mm;
        @bottom-center {
          content: "Page " counter(page) " of " counter(pages);
          font-size: 8px;
          color: #999;
          font-family: Arial, Helvetica, sans-serif;
        }
      }

      * { box-sizing: border-box; margin: 0; padding: 0; }

      body {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 10px;
        color: #1a1a2e;
        background: #fff;
      }

      .report-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2.5px solid #1a1a2e;
        padding-bottom: 10px;
        margin-bottom: 14px;
      }
      .report-title  { font-size: 20px; font-weight: 900; color: #1a1a2e; }
      .report-biz    { font-size: 13px; font-weight: 700; color: #444; margin-top: 2px; }
      .report-meta   { font-size: 9px; color: #666; text-align: right; line-height: 1.6; }

      .summary-row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
      .pill {
        border-radius: 8px; padding: 6px 14px;
        font-size: 9.5px; font-weight: 700;
        border: 1px solid #ddd; background: #f5f5f5;
        text-align: center; min-width: 80px;
      }
      .pill .pill-val  { font-size: 16px; font-weight: 900; display: block; }
      .pill-out  { background: #fff1f1; border-color: #fca5a5; color: #b91c1c; }
      .pill-low  { background: #fffbeb; border-color: #fcd34d; color: #92400e; }
      .pill-ok   { background: #f0fdf4; border-color: #86efac; color: #166534; }

      table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
      thead th {
        background: #1a1a2e; color: #fff;
        padding: 7px 8px; text-align: left;
        font-weight: 800; font-size: 9px;
        text-transform: uppercase; letter-spacing: 0.5px;
        display: table-cell;
      }
      thead th.col-cost, thead th.col-price, thead th.col-wholesale, thead th.col-stock, thead th.col-stockval {
        text-align: right;
      }
      thead { display: table-header-group; }

      tr { page-break-inside: avoid; }
      td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: middle; }

      .row-even { background: #fff; }
      .row-odd  { background: #fafafa; }
      .row-out  { background: #fff5f5 !important; }
      .row-low  { background: #fffdf0 !important; }

      .col-name    { font-weight: 700; max-width: 160px; }
      tbody td.col-cat     { color: #666; }
      .col-cost    { text-align: right; }
      tbody td.col-cost    { color: #666; }
      .col-price   { font-weight: 700; text-align: right; }
      .col-wholesale { font-weight: 700; text-align: right; }
      tbody td.col-wholesale { color: #0284c7; }
      .col-stock   { font-weight: 800; text-align: right; }
      .col-stockval { font-weight: 700; text-align: right; }
      tbody td.col-stockval { color: #0f766e; }
      .grand-total-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: #f0fdf4;
        border: 1px solid #eee;
        border-top: 2px solid #1a1a2e;
        padding: 8px 12px;
        margin-top: -1px;
        page-break-inside: avoid;
      }
      .grand-total-label {
        font-weight: 900;
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        color: #1a1a2e;
      }
      .grand-total-value {
        font-weight: 900;
        font-size: 12px;
        color: #0f766e;
      }
      .col-status  { text-align: center; }

      .no-track { color: #bbb; }

      .badge-out, .badge-low, .badge-ok, .badge-notrack {
        display: inline-block; padding: 2px 7px;
        border-radius: 5px; font-size: 8.5px;
        font-weight: 900; letter-spacing: 0.3px;
      }
      .badge-out     { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
      .badge-low     { background: #fef9c3; color: #92400e; border: 1px solid #fcd34d; }
      .badge-ok      { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
      .badge-notrack { background: #f3f4f6; color: #9ca3af; border: 1px solid #e5e7eb; }

      .category-header-row {
        background: #f1f5f9;
      }
      .category-header-cell {
        font-weight: 800;
        font-size: 9.5px;
        color: #334155;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        padding: 6px 8px;
        border-bottom: 2px solid #cbd5e1;
        border-top: 1px solid #e2e8f0;
      }

      .category-subtotal-row {
        background: #f8fafc;
        border-top: 1px solid #e2e8f0;
        border-bottom: 1.5px solid #cbd5e1;
      }
      .category-subtotal-label {
        font-weight: 800;
        text-align: right;
        color: #475569;
        font-size: 9px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        padding: 6px 8px;
      }
      .category-subtotal-val {
        font-weight: 800;
        text-align: right;
        color: #0f766e;
        font-size: 9.5px;
        padding: 6px 8px;
      }
      .section-title {
        font-size: 11px;
        font-weight: 800;
        color: #1a1a2e;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        margin-top: 20px;
        margin-bottom: 6px;
        border-bottom: 1.5px solid #1a1a2e;
        padding-bottom: 3px;
      }
      .breakdown-table {
        width: 100%;
        max-width: 400px;
        margin-bottom: 20px;
      }
      .col-breakdown-cat {
        font-weight: 700;
      }
      .col-breakdown-val {
        text-align: right;
        font-weight: 700;
      }
      tbody td.col-breakdown-val {
        color: #0f766e;
      }
      .col-breakdown-pct {
        text-align: right;
      }
      tbody td.col-breakdown-pct {
        color: #666;
      }
      thead th.col-breakdown-val, thead th.col-breakdown-pct {
        text-align: right;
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
        <div class="report-title">Stock Report</div>
        <div class="report-biz">${escapeHtml(businessName)}</div>
      </div>
      <div class="report-meta">
        Generated: ${escapeHtml(generatedAt)}<br/>
        Total products: ${totalActive}
      </div>
    </div>

    <div class="summary-row">
      <div class="pill">
        <span class="pill-val">${totalActive}</span>
        Total Products
      </div>
      <div class="pill">
        <span class="pill-val">${totalTracked}</span>
        Tracked
      </div>
      <div class="pill pill-ok">
        <span class="pill-val">${totalTracked - totalLow - totalOut}</span>
        OK Stock
      </div>
      <div class="pill pill-low">
        <span class="pill-val">${totalLow}</span>
        Low Stock
      </div>
      <div class="pill pill-out">
        <span class="pill-val">${totalOut}</span>
        Out of Stock
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="col-name">Product</th>
          <th class="col-cat">Category</th>
          <th class="col-cost">Capital</th>
          <th class="col-price">Selling</th>
          <th class="col-wholesale">Wholesale</th>
          <th class="col-stock">Stock</th>
          <th class="col-stockval">Stock Value</th>
          <th class="col-status">Status</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div style="page-break-inside: avoid; margin-top: 20px;">
      <div class="section-title">Category Breakdown</div>
      <table class="breakdown-table">
        <thead>
          <tr>
            <th class="col-breakdown-cat">Category</th>
            <th class="col-breakdown-val">Total Stock Value</th>
            <th class="col-breakdown-pct">Share (%)</th>
          </tr>
        </thead>
        <tbody>
          ${breakdownRowsHtml}
        </tbody>
      </table>
    </div>

    <div class="grand-total-bar">
      <span class="grand-total-label">Total Stock Value</span>
      <span class="grand-total-value">${money(grandTotalStockValueCents)}</span>
    </div>

    <div class="report-footer">
      ${escapeHtml(businessName)} · Stock Report · ${escapeHtml(generatedAt)}
    </div>

  </body>
</html>`;

  const { uri: tempUri } = await Print.printToFileAsync({ html, base64: false });

  const d = now;
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
  const filename = `${safeName}_Stocks_${dateStr}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");

  const namedUri = `${baseDir}${filename}`;

  // FIX 3: Clean up old file before copy — prevents copyAsync failures on some Android versions
  try {
    const info = await FileSystem.getInfoAsync(namedUri);
    if (info.exists) await FileSystem.deleteAsync(namedUri, { idempotent: true });
  } catch (e) {
    console.warn("[stockPdf] could not delete old file:", e);
  }

  // FIX 4: try/catch around copy and share — errors now surface with a useful message
  try {
    await FileSystem.copyAsync({ from: tempUri, to: namedUri });

    if (await Sharing.isAvailableAsync()) {
      try {
        await Sharing.shareAsync(namedUri, {
          mimeType: "application/pdf",
          dialogTitle: `${businessName} — Stock Report`,
          UTI: "com.adobe.pdf",
        });
      } catch (e) {
        console.warn("[stockPdf] Share failed:", e);
        // File is still saved, just sharing failed
      }
    }
  } catch (e: any) {
    throw new Error(`Stock PDF export failed: ${e?.message ?? String(e)}`);
  }

  return { uri: namedUri, fileName: filename };
}