// src/services/eSalesService.ts
// ✅ BIR compliance: Monthly eSales export generator (RR 7-2024 format)

import * as FileSystem from "expo-file-system/legacy";
import { getDb } from "../infra/db";
import { logAuditEvent } from "../utils/auditLog";
import {
  getBirAccNo,
  getBirMin,
  getBirPtuNo,
  getBirSerialNo,
  getBirTin,
  getBirVatStatus,
  getBusinessAddress,
  getBusinessDisplayName,
} from "./businessMode";

/**
 * Generate BIR eSales monthly report file.
 * BIR format: text file with header row + one row per closing/Z-reading date.
 */
export async function generateESalesFile(
  year: number,
  month: number
): Promise<{ uri: string; fileName: string; content: string }> {
  const db = await getDb();

  const [
    businessName,
    businessAddress,
    tin,
    vatStatus,
    ptu,
    serial,
    acc,
    min,
  ] = await Promise.all([
    getBusinessDisplayName(db),
    getBusinessAddress(db),
    getBirTin(db),
    getBirVatStatus(db),
    getBirPtuNo(db),
    getBirSerialNo(db),
    getBirAccNo(db),
    getBirMin(db),
  ]);

  // First and last day of month
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  // Query daily closings (Z-readings) for the month
  const rows = await db.getAllAsync<{
    closing_date: string;
    total_sales_cents: number;
    total_discount_cents: number;
    total_vat_exempt_cents: number;
    total_cash_cents: number;
    total_cashless_cents: number;
    total_utang_cents: number;
    transaction_count: number;
    void_count: number;
    old_agt_cents: number;
    new_agt_cents: number;
  }>(
    `SELECT closing_date, total_sales_cents, total_discount_cents,
            total_vat_exempt_cents, total_cash_cents, total_cashless_cents,
            total_utang_cents, transaction_count, void_count,
            old_agt_cents, new_agt_cents
     FROM daily_closings
     WHERE closing_date >= ? AND closing_date <= ?
     ORDER BY closing_date ASC`,
    [startDate, endDate]
  );

  // Gross/discount/VAT figures come from `transactions`, NOT from daily_closings.
  // daily_closings.total_sales_cents is ALREADY NET (SUM of total_cents), so
  // reading it as gross and then subtracting discount again double-counted the
  // discount, and adding vat_exempt on top inflated NetSales above GrossSales.
  // daily_closings carries no gross-subtotal or per-day VAT column, so the
  // correct figures can only be re-aggregated per sale_date from transactions,
  // where subtotal_cents (gross), vat_amount_cents and vat_exempt_cents are all
  // stored per row.
  //
  // VOIDED rows stay in gross/discount (a void is still BIR-reportable) and are
  // excluded from VAT-bearing columns; historical per-row vat_status determines
  // whether each completed receipt contributed Vatable sales.
  const taxRows = await db.getAllAsync<{
    sale_date: string;
    gross_cents: number;
    discount_cents: number;
    net_cents: number;
    vat_cents: number;
    exempt_cents: number;
    vatable_cents: number;
  }>(
    `SELECT sale_date,
            COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN subtotal_cents ELSE 0 END), 0) AS gross_cents,
            COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN discount_total_cents ELSE 0 END), 0) AS discount_cents,
            COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN total_cents ELSE 0 END), 0) AS net_cents,
            COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN vat_amount_cents ELSE 0 END), 0) AS vat_cents,
            COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN vat_exempt_cents ELSE 0 END), 0) AS exempt_cents,
            COALESCE(SUM(
              CASE
                WHEN status = 'COMPLETED'
                  AND COALESCE(vat_exempt_cents, 0) = 0
                  AND (vat_status = 'VAT' OR (vat_status IS NULL AND COALESCE(vat_amount_cents, 0) > 0))
                THEN CASE WHEN total_cents > vat_amount_cents THEN total_cents - vat_amount_cents ELSE 0 END
                ELSE 0
              END
            ), 0) AS vatable_cents
     FROM transactions
     WHERE sale_date >= ? AND sale_date <= ?
     GROUP BY sale_date`,
    [startDate, endDate]
  );
  const taxByDate = new Map(taxRows.map((r) => [r.sale_date, r]));

  const orRows = await db.getAllAsync<{ sale_date: string; receipt_no: string }>(
    `SELECT sale_date, receipt_no
     FROM transactions
     WHERE sale_date >= ? AND sale_date <= ?
     ORDER BY id ASC`,
    [startDate, endDate]
  );
  const orBoundsByDate = new Map<string, { begin: string; end: string }>();
  for (const r of orRows) {
    const cur = orBoundsByDate.get(r.sale_date);
    if (!cur) {
      orBoundsByDate.set(r.sale_date, { begin: r.receipt_no, end: r.receipt_no });
    } else {
      cur.end = r.receipt_no;
    }
  }

  const cleanHeaderVal = (v: string) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

  // Build header + CSV lines
  const header = [
    cleanHeaderVal(businessName),
    cleanHeaderVal(businessAddress),
    `TIN: ${cleanHeaderVal(tin)}`,
    `VAT Status: ${cleanHeaderVal(vatStatus)}`,
    `PTU No: ${cleanHeaderVal(ptu)}`,
    `Serial No: ${cleanHeaderVal(serial)}`,
    `Accreditation No: ${cleanHeaderVal(acc)}`,
    `MIN: ${cleanHeaderVal(min)}`,
    `Month: ${String(month).padStart(2, "0")}/${year}`,
  ].join(" | ");

  // CSV columns per BIR eSales format
  const csvHeader = "Date,BeginningOR,EndingOR,GrossSales,TotalDiscount,NetSales,VATAmount,VATExempt,ZeroRated,Vatable,TotalReceipts,TotalVoids,Cash,Cashless,Utang,EndingAGT";

  const csvLines: string[] = [];

  for (const row of rows) {
    const tax = taxByDate.get(row.closing_date);
    const orBounds = orBoundsByDate.get(row.closing_date);
    const grossSales = (tax?.gross_cents ?? 0) / 100;
    const totalDiscount = (tax?.discount_cents ?? 0) / 100;
    const netSales = (tax?.net_cents ?? 0) / 100;
    const vatAmount = (tax?.vat_cents ?? 0) / 100;
    const vatExempt = (tax?.exempt_cents ?? 0) / 100;
    const zeroRated = 0;
    const vatable = (tax?.vatable_cents ?? 0) / 100;
    const totalReceipts = row.transaction_count;
    const cash = row.total_cash_cents / 100;
    const cashless = row.total_cashless_cents / 100;
    const utang = row.total_utang_cents / 100;
    const endingAGT = row.new_agt_cents / 100;

    csvLines.push([
      row.closing_date,
      orBounds?.begin ?? "",
      orBounds?.end ?? "",
      grossSales.toFixed(2),
      totalDiscount.toFixed(2),
      netSales.toFixed(2),
      vatAmount.toFixed(2),
      vatExempt.toFixed(2),
      zeroRated.toFixed(2),
      vatable.toFixed(2),
      totalReceipts,
      row.void_count,
      cash.toFixed(2),
      cashless.toFixed(2),
      utang.toFixed(2),
      endingAGT.toFixed(2),
    ].join(","));
  }

  const content = [header, csvHeader, ...csvLines].join("\n");

  // Write to file
  const fileName = `eSales_${year}_${String(month).padStart(2, "0")}.txt`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const destUri = `${baseDir}${fileName}`;

  await FileSystem.writeAsStringAsync(destUri, content, { encoding: FileSystem.EncodingType.UTF8 });

  // Log export event
  await logAuditEvent("ESALES_EXPORT", `month=${month}/${year} file=${fileName}`, "cashier");

  return { uri: destUri, fileName, content };
}
