// src/services/monthlyReportCsv.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { MonthlyReport, formatMonthLabel } from "./monthlyReportService";

// ─── Helpers ─────────────────────────────────────────────────

// For CSV: numeric value without currency symbol or thousand separators
function moneyNumeric(cents: number): string {
  const r = Math.round(Number.isFinite(cents) ? cents : 0);
  return ((r === 0 ? 0 : r) / 100).toFixed(2);
}

function escapeCsv(s: string | number) {
  let str = String(s);
  if (typeof s === "string" && /^[\t\r\n]|^\s*[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function safeFilePart(s: string) {
  return String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "report";
}

function formatLocalDateTime(dtInput: string | Date): string {
  const d = dtInput instanceof Date ? dtInput : new Date(dtInput);
  if (isNaN(d.getTime())) return String(dtInput ?? "");
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function timePart(d: Date) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join("");
}

// ─── Export ──────────────────────────────────────────────────

export async function exportMonthlyReportCsv(params: {
  businessName?: string;
  report: MonthlyReport;
}): Promise<{ uri: string; fileName: string }> {
  const now = new Date();
  const businessName = params.businessName ?? "Tindahan";
  const report = params.report;
  const monthLabel = formatMonthLabel(report.month);

  // Build CSV content
  let csv = "";

  // Header
  csv += `${escapeCsv(`${businessName} - Monthly Report`)}\n`;
  csv += `Period,${escapeCsv(monthLabel)} (${report.month})\n`;
  csv += `Generated,${formatLocalDateTime(now)}\n`;
  csv += `Transactions,${report.transaction_count}\n`;
  csv += "\n";

  // Summary
  csv += "SUMMARY\n";
  csv += "Metric,Amount (PHP)\n";
  csv += `Total Sales,${moneyNumeric(report.total_sales_cents)}\n`;
  csv += `Total Kompra,${moneyNumeric(report.total_kompra_cents)}\n`;
  csv += `Total Expenses,${moneyNumeric(report.total_expenses_cents)}\n`;
  csv += `Total Shrinkage (Loss),${moneyNumeric(report.total_shrinkage_cents)}\n`;
  csv += `Gross Profit,${moneyNumeric(report.gross_profit_cents)}\n`;
  csv += `Net Profit,${moneyNumeric(report.net_profit_cents)}\n`;
  csv += "\n";

  // Payment Breakdown
  csv += "PAYMENT BREAKDOWN\n";
  csv += "Type,Amount (PHP)\n";
  csv += `Cash,${moneyNumeric(report.total_cash_cents)}\n`;
  csv += `Cashless,${moneyNumeric(report.total_cashless_cents)}\n`;
  csv += `New Credit (Utang),${moneyNumeric(report.total_utang_cents)}\n`;
  csv += `Utang Collected (Payments),${moneyNumeric(report.utang_collected_cents)}\n`;
  csv += `Total Collectable (All Time),${moneyNumeric(report.total_collectable_cents)}\n`;
  csv += "\n";

  // Top Products
  csv += "TOP PRODUCTS SOLD\n";
  csv += "Rank,Product,Quantity,Unit,Revenue (PHP)\n";
  if (report.top_products.length === 0) {
    csv += "No sales recorded this month\n";
  } else {
    report.top_products.forEach((p, i) => {
      csv += `${i + 1},${escapeCsv(p.product_name)},${p.total_qty},${escapeCsv(p.unit)},${moneyNumeric(p.total_sales_cents)}\n`;
    });
  }
  csv += "\n";

  // Kompra Breakdown
  csv += "KOMPRA BREAKDOWN\n";
  csv += "Product,Quantity,Unit,Total Cost (PHP)\n";
  if (report.kompra_breakdown.length === 0) {
    csv += "No kompra recorded this month\n";
  } else {
    report.kompra_breakdown.forEach((k) => {
      csv += `${escapeCsv(k.product_name)},${k.total_qty},${escapeCsv(k.unit)},${moneyNumeric(k.grand_total_cents)}\n`;
    });
  }
  if (report.total_kompra_other_cents > 0) {
    csv += `\nNote: Includes ${moneyNumeric(report.total_kompra_other_cents)} in transport/other costs\n`;
  }
  csv += "\n";

  // Shrinkage Breakdown
  csv += "SHRINKAGE BREAKDOWN (BAD STOCK)\n";
  csv += "Product,Reason,Quantity,Unit,Loss Value (PHP),Notes,Date\n";
  if (report.shrinkage_items.length === 0) {
    csv += "No bad stock recorded this month\n";
  } else {
    report.shrinkage_items.forEach((s) => {
      csv += `${escapeCsv(s.product_name)},${s.reason === "DAMAGE" ? "Damaged" : "Expired"},${s.qty},${escapeCsv(s.unit)},${moneyNumeric(s.total_loss_cents)},${escapeCsv(s.note || "")},${escapeCsv(formatLocalDateTime(s.datetime))}\n`;
    });
  }

  // Save to file
  const cleanBiz = safeFilePart(businessName);
  const cleanMonth = safeFilePart(report.month);
  const stamp = timePart(now);
  const fileName = `${cleanBiz}-Monthly-${cleanMonth}-${stamp}.csv`;

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");

  const uri = `${baseDir}${fileName}`;

  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (e) {
    console.warn("[monthlyReportCsv] could not delete old file:", e);
  }

  // Add UTF-8 BOM for Excel compatibility
  const csvWithBom = "\uFEFF" + csv;
  await FileSystem.writeAsStringAsync(uri, csvWithBom, { encoding: FileSystem.EncodingType.UTF8 });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(uri, {
        mimeType: "text/csv",
        dialogTitle: fileName,
      });
    } catch (e) {
      console.warn("[monthlyReportCsv] Share failed:", e);
    }
  }

  return { uri, fileName };
}
