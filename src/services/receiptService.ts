// src/services/receiptService.ts
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { sumUtangPaymentsForDate } from "../infra/dailyClosingRepo";
import { getDb, runSerialized } from "../infra/db";
import { resolveTransactionVatStatus } from "./receipt/scPwdMath";
import {
  getBirAccNo,
  getBirMin,
  getBirModeEnabled,
  getBirPtuNo,
  getBirSerialNo,
  getBirTin,
  getBirVatStatus,
  getBusinessAddress,
  getBusinessDisplayName,
  getBusinessPhone,
  getReceiptPaperSize,
} from "./businessMode";
import { buildReceiptHtml, wrapHtmlTemplate } from "./receipt/receiptHtmlBuilder";
import { center, divider, formatDatetime, money, pad, twoCol, wrapAndCenter } from "./receipt/receiptTextBuilder";
import { PAPER_SPECS, PaperSize, ReceiptData } from "./receipt/receiptTypes";
import { logAuditEvent } from "../utils/auditLog";

export * from "./receipt/receiptHtmlBuilder";
export * from "./receipt/receiptTextBuilder";
export * from "./receipt/receiptTypes";

export async function printReceipt(data: ReceiptData): Promise<{ uri: string; fileName: string }> {
  const paperSize = data.paperSize ?? "80mm";
  const spec = PAPER_SPECS[paperSize];

  const finalData = { ...data };
  try {
    const db = await getDb();
    if (finalData.birModeEnabled === undefined) finalData.birModeEnabled = await getBirModeEnabled(db);
    if (!finalData.birTin) finalData.birTin = await getBirTin(db);
    if (!finalData.birVatStatus) finalData.birVatStatus = await getBirVatStatus(db);
    if (!finalData.birPtuNo) finalData.birPtuNo = await getBirPtuNo(db);
    if (!finalData.birSerialNo) finalData.birSerialNo = await getBirSerialNo(db);
    if (!finalData.birAccNo) finalData.birAccNo = await getBirAccNo(db);
    if (!finalData.birMin) finalData.birMin = await getBirMin(db);
  } catch (e) {
    console.warn("[receiptService] Failed to load BIR details from db:", e);
  }

  const html = buildReceiptHtml(finalData, spec, paperSize);

  // ✅ BIR: log receipt reprint (non-initial prints)
  if (data.reprint) {
    await logAuditEvent("REPRINT_RECEIPT", `receipt_no=${data.receiptNo}`, "cashier");
  }

  const file = await Print.printToFileAsync({ html, base64: false });

  const safeNo = data.receiptNo.replace(/[^a-zA-Z0-9-_]/g, "-");
  const fileName = `Receipt-${safeNo}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const destUri = `${baseDir}${fileName}`;

  try {
    const info = await FileSystem.getInfoAsync(destUri);
    if (info.exists) await FileSystem.deleteAsync(destUri, { idempotent: true });
  } catch (e) {
    console.warn("[receiptService] could not delete old receipt file:", e);
  }

  await FileSystem.copyAsync({ from: file.uri, to: destUri });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(destUri, {
        mimeType: "application/pdf",
        dialogTitle: `Receipt ${data.receiptNo}`,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[receiptService] Share failed, falling back to print:", e);
      await Print.printAsync({ uri: destUri });
    }
  } else {
    await Print.printAsync({ uri: destUri });
  }

  return { uri: destUri, fileName };
}

export async function printZReading(
  closingId: number,
  options?: { reprint?: boolean }
): Promise<{ uri: string; fileName: string }> {
  const db = await getDb();

  const closing = await db.getFirstAsync<any>(
    "SELECT * FROM daily_closings WHERE id = ?",
    [closingId]
  );
  if (!closing) {
    throw new Error("Closing record not found");
  }

  const [businessName, businessAddress, businessPhone, paperSize, tin, vatStatus, ptu, serial, acc, min] = await Promise.all([
    getBusinessDisplayName(db),
    getBusinessAddress(db),
    getBusinessPhone(db),
    getReceiptPaperSize(db),
    getBirTin(db),
    getBirVatStatus(db),
    getBirPtuNo(db),
    getBirSerialNo(db),
    getBirAccNo(db),
    getBirMin(db),
  ]);

  const dayTxRows = await db.getAllAsync<{
    vat_status: string | null;
    vat_amount_cents: number | null;
    vat_exempt_cents: number | null;
    sc_pwd_id: string | null;
    total_cents: number | null;
  }>(
    "SELECT vat_status, vat_amount_cents, vat_exempt_cents, sc_pwd_id, total_cents FROM transactions WHERE sale_date = ? ORDER BY id ASC",
    [closing.closing_date]
  );
  const effectiveVatStatus = dayTxRows.length > 0
    ? (dayTxRows.some((tx) => resolveTransactionVatStatus(tx, vatStatus) === "VAT") ? "VAT" : "NON-VAT")
    : vatStatus;

  const spec = PAPER_SPECS[paperSize] || PAPER_SPECS["80mm"];
  const W = spec.charW;
  const rows: string[] = [];

  rows.push(center(businessName.toUpperCase(), W));
  if (businessAddress && businessAddress.trim().length > 0) rows.push(...wrapAndCenter(businessAddress.trim(), W));
  if (businessPhone && businessPhone.trim().length > 0) rows.push(center(`Tel: ${businessPhone.trim()}`, W));
  if (tin && tin.trim().length > 0) {
    const vatLabel = effectiveVatStatus === "VAT" ? "VAT REG" : "NON-VAT REG";
    rows.push(center(`TIN: ${tin.trim()} ${vatLabel}`, W));
  }
  if (min && min.trim().length > 0) {
    rows.push(center(`MIN: ${min.trim()}`, W));
  }
  rows.push(center("Z-READING REPORT", W));
  if (options?.reprint) {
    rows.push(center("*** REPRINT ***", W));
  }
  rows.push(divider("=", W));
  rows.push(`Z-ID: ${closing.id}`);
  const zCounterRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='z_reading_counter'"
  );
  const effectiveZCounter = (closing.z_counter ?? 0) > 0
    ? Number(closing.z_counter)
    : Number(zCounterRow?.value ?? "0");
  rows.push(`Z-Counter: ${String(effectiveZCounter).padStart(6, "0")}`);
  rows.push(`Date: ${closing.closing_date}`);
  rows.push(`Time: ${formatDatetime(new Date(closing.closed_at))}`);
  rows.push(`By  : ${closing.closed_by}`);
  rows.push(divider("-", W));

  const orRows = await db.getAllAsync<{ receipt_no: string | null }>(
    "SELECT receipt_no FROM transactions WHERE sale_date = ? AND receipt_no IS NOT NULL ORDER BY id ASC",
    [closing.closing_date]
  );
  const begOr = orRows[0]?.receipt_no ?? null;
  const endOr = orRows.length > 0 ? (orRows[orRows.length - 1]?.receipt_no ?? null) : null;
  if (begOr && endOr) {
    rows.push(...twoCol("Beg OR", begOr, W));
    rows.push(...twoCol("End OR", endOr, W));
    rows.push(divider("-", W));
  }

  let grossSalesCents = closing.gross_sales_cents ?? 0;
  if (grossSalesCents === 0 && (closing.total_sales_cents > 0 || closing.total_discount_cents > 0)) {
    const grossRow = await db.getFirstAsync<{ s: number }>(
      "SELECT COALESCE(SUM(subtotal_cents),0) AS s FROM transactions WHERE status='COMPLETED' AND sale_date = ?",
      [closing.closing_date]
    );
    grossSalesCents =
      grossRow && grossRow.s > 0
        ? grossRow.s
        : closing.total_sales_cents + closing.total_discount_cents;
  }

  const taxRow = await db.getFirstAsync<{
    vat_removed_cents: number;
    vatable_cents: number;
    vat_amount_cents: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status='COMPLETED' AND vat_exempt_cents > 0 AND subtotal_cents > vat_exempt_cents THEN subtotal_cents - vat_exempt_cents ELSE 0 END), 0) AS vat_removed_cents,
       COALESCE(SUM(CASE WHEN status='COMPLETED' AND COALESCE(vat_exempt_cents, 0) = 0 AND (vat_status = 'VAT' OR (vat_status IS NULL AND COALESCE(vat_amount_cents, 0) > 0)) THEN CASE WHEN total_cents > vat_amount_cents THEN total_cents - vat_amount_cents ELSE 0 END ELSE 0 END), 0) AS vatable_cents,
       COALESCE(SUM(CASE WHEN status='COMPLETED' THEN vat_amount_cents ELSE 0 END), 0) AS vat_amount_cents
     FROM transactions WHERE sale_date = ?`,
    [closing.closing_date]
  );
  const vatRemovedCents = taxRow?.vat_removed_cents ?? 0;
  const vatableCents = taxRow?.vatable_cents ?? 0;
  const vatAmountCents = taxRow?.vat_amount_cents ?? 0;

  rows.push(...twoCol("Gross Sales", money(grossSalesCents), W));
  if (vatRemovedCents > 0) {
    rows.push(...twoCol("Less: VAT (SC/PWD)", money(-vatRemovedCents), W));
  }
  rows.push(...twoCol("Total Discounts", money(closing.total_discount_cents), W));
  rows.push(...twoCol("Net Sales", money(closing.total_sales_cents), W));
  rows.push(...twoCol("Void Count", String(closing.void_count), W));
  rows.push(...twoCol("Tx Count", String(closing.transaction_count), W));
  rows.push(divider("-", W));

  rows.push(...twoCol("Cash Sales", money(closing.total_cash_cents), W));
  rows.push(...twoCol("Cashless Sales", money(closing.total_cashless_cents), W));
  rows.push(...twoCol("Utang Sales", money(closing.total_utang_cents), W));
  if (vatableCents > 0 || vatAmountCents > 0) {
    rows.push(...twoCol("VATable Sales", money(vatableCents), W));
    rows.push(...twoCol("12% VAT", money(vatAmountCents), W));
  }
  if (closing.total_vat_exempt_cents > 0) {
    rows.push(...twoCol("VAT-Exempt Sales", money(closing.total_vat_exempt_cents), W));
  }
  rows.push(divider("-", W));

  const totalUtangPmts = (closing.utang_payments_cents ?? 0) + (closing.utang_payments_cashless_cents ?? 0);
  rows.push(...twoCol("Utang Payments Recd", money(totalUtangPmts), W));
  let drawerExpensesCents = closing.drawer_expenses_cents ?? 0;
  if (drawerExpensesCents === 0 && (closing.total_expenses_cents ?? 0) > 0) {
    const expRow = await db.getFirstAsync<{ s: number }>(
      "SELECT COALESCE(SUM(amount_cents), 0) AS s FROM expenses WHERE closing_id = ? AND from_drawer = 1",
      [closing.id]
    );
    drawerExpensesCents = expRow?.s ?? 0;
  }
  rows.push(...twoCol("Drawer Expenses", money(drawerExpensesCents), W));
  if (closing.total_expenses_cents !== drawerExpensesCents) {
    rows.push(...twoCol("Total Expenses", money(closing.total_expenses_cents), W));
  }
  rows.push(...twoCol("Shrinkage Logged", money(closing.total_shrinkage_cents), W));
  rows.push(divider("-", W));

  rows.push(...twoCol("Opening Float", money(closing.opening_float_cents), W));
  rows.push(...twoCol("Expected Cash", money(closing.expected_cash_cents), W));
  rows.push(...twoCol("Actual Cash", money(closing.actual_cash_cents), W));
  rows.push(...twoCol("Over/Short", money(closing.difference_cents), W));
  rows.push(divider("-", W));

  rows.push(...twoCol("OLD GRAND TOTAL", money(closing.old_agt_cents ?? 0), W));
  rows.push(...twoCol("NEW GRAND TOTAL", money(closing.new_agt_cents ?? 0), W));
  rows.push(divider("=", W));

  if (ptu && ptu.trim().length > 0) rows.push(center(`PTU No: ${ptu.trim()}`, W));
  if (serial && serial.trim().length > 0) rows.push(center(`Device SN: ${serial.trim()}`, W));
  if (acc && acc.trim().length > 0) {
    rows.push(center(`Accreditation No:`, W));
    rows.push(center(acc.trim(), W));
  }
  if (tin && effectiveVatStatus === "NON-VAT") {
    rows.push(divider("-", W));
    rows.push(...wrapAndCenter("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.", W));
  }
  rows.push("");

  const html = wrapHtmlTemplate(rows, spec, paperSize as PaperSize);

  const file = await Print.printToFileAsync({ html, base64: false });
  const fileName = `Z-Reading-${closing.closing_date}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const destUri = `${baseDir}${fileName}`;

  try {
    const info = await FileSystem.getInfoAsync(destUri);
    if (info.exists) await FileSystem.deleteAsync(destUri, { idempotent: true });
  } catch (e) {
    console.warn("[receiptService] could not delete old Z-Reading file:", e);
  }

  await FileSystem.copyAsync({ from: file.uri, to: destUri });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(destUri, {
        mimeType: "application/pdf",
        dialogTitle: `Z-Reading ${closing.closing_date}`,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[receiptService] Share Z-Reading failed, falling back to print:", e);
      await Print.printAsync({ uri: destUri });
    }
  } else {
    await Print.printAsync({ uri: destUri });
  }

  await runSerialized(() =>
    logAuditEvent(
      options?.reprint ? "REPRINT_Z_READING" : "PRINT_Z_READING",
      `closing_id=${closing.id} date=${closing.closing_date}`,
      "cashier",
      db
    )
  );

  return { uri: destUri, fileName };
}

export async function printXReading(): Promise<{ uri: string; fileName: string }> {
  const db = await getDb();

  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const todayStr = `${y}-${m}-${day}`;

  const salesRow = await db.getFirstAsync<{
    gross_s: number;
    net_s: number;
    vat_exempt_s: number;
    vat_removed_s: number;
  }>(
    `SELECT
       COALESCE(SUM(subtotal_cents),0) AS gross_s,
       COALESCE(SUM(total_cents),0) AS net_s,
       COALESCE(SUM(vat_exempt_cents),0) AS vat_exempt_s,
       COALESCE(SUM(CASE WHEN vat_exempt_cents > 0 AND subtotal_cents > vat_exempt_cents THEN subtotal_cents - vat_exempt_cents ELSE 0 END),0) AS vat_removed_s
     FROM transactions WHERE status='COMPLETED' AND sale_date = ?`,
    [todayStr]
  );
  const grossSalesCents = salesRow?.gross_s ?? 0;
  const totalSalesCents = salesRow?.net_s ?? 0;
  const vatExemptCents = salesRow?.vat_exempt_s ?? 0;
  const vatRemovedCents = salesRow?.vat_removed_s ?? 0;

  const discRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(discount_total_cents),0) AS s FROM transactions WHERE status='COMPLETED' AND sale_date = ?",
    [todayStr]
  );
  const totalDiscountCents = discRow?.s ?? 0;

  const cashRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(total_cents),0) AS s FROM transactions WHERE status='COMPLETED' AND payment_type='CASH' AND sale_date = ?",
    [todayStr]
  );
  const cashlessRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(total_cents),0) AS s FROM transactions WHERE status='COMPLETED' AND payment_type='CASHLESS' AND sale_date = ?",
    [todayStr]
  );
  const utangRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(total_cents),0) AS s FROM transactions WHERE status='COMPLETED' AND payment_type='UTANG' AND sale_date = ?",
    [todayStr]
  );

  const txCountRow = await db.getFirstAsync<{ c: number }>(
    "SELECT COUNT(*) AS c FROM transactions WHERE status='COMPLETED' AND sale_date = ?",
    [todayStr]
  );
  const voidCountRow = await db.getFirstAsync<{ c: number }>(
    "SELECT COUNT(*) AS c FROM transactions WHERE status='VOIDED' AND sale_date = ?",
    [todayStr]
  );

  const cashUtang = await sumUtangPaymentsForDate(db, todayStr, "CASH");
  const cashlessUtang = await sumUtangPaymentsForDate(db, todayStr, "CASHLESS");
  const totalUtangPmts = cashUtang + cashlessUtang;

  const drawerExpRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(amount_cents),0) AS s FROM expenses WHERE expense_date = ? AND from_drawer = 1",
    [todayStr]
  );
  const operatingExpRow = await db.getFirstAsync<{ s: number }>(
    "SELECT COALESCE(SUM(amount_cents),0) AS s FROM expenses WHERE expense_date = ? AND COALESCE(category, '') != 'REFUND_PAYOUT'",
    [todayStr]
  );
  const drawerExpensesCents = drawerExpRow?.s ?? 0;
  const totalExpensesCents = operatingExpRow?.s ?? 0;

  const agtRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='accumulated_grand_total_cents'"
  );
  const currentAgt = Number(agtRow?.value ?? "0");

  const [businessName, businessAddress, businessPhone, paperSize, tin, vatStatus, ptu, serial, acc, min] = await Promise.all([
    getBusinessDisplayName(db),
    getBusinessAddress(db),
    getBusinessPhone(db),
    getReceiptPaperSize(db),
    getBirTin(db),
    getBirVatStatus(db),
    getBirPtuNo(db),
    getBirSerialNo(db),
    getBirAccNo(db),
    getBirMin(db),
  ]);

  const spec = PAPER_SPECS[paperSize] || PAPER_SPECS["80mm"];
  const W = spec.charW;
  const rows: string[] = [];

  rows.push(center(businessName.toUpperCase(), W));
  if (businessAddress && businessAddress.trim().length > 0) rows.push(...wrapAndCenter(businessAddress.trim(), W));
  if (businessPhone && businessPhone.trim().length > 0) rows.push(center(`Tel: ${businessPhone.trim()}`, W));
  if (tin && tin.trim().length > 0) {
    const vatLabel = vatStatus === "VAT" ? "VAT REG" : "NON-VAT REG";
    rows.push(center(`TIN: ${tin.trim()} ${vatLabel}`, W));
  }
  rows.push(center("X-READING REPORT", W));
  rows.push(center("(MID-SHIFT SNAPSHOT)", W));
  rows.push(divider("=", W));
  rows.push(`Date: ${todayStr}`);
  rows.push(`Time: ${formatDatetime(new Date())}`);
  rows.push(divider("-", W));

  rows.push(...twoCol("Gross Sales", money(grossSalesCents), W));
  if (vatRemovedCents > 0) {
    rows.push(...twoCol("Less: VAT (SC/PWD)", money(-vatRemovedCents), W));
  }
  rows.push(...twoCol("Total Discounts", money(totalDiscountCents), W));
  rows.push(...twoCol("Net Sales", money(totalSalesCents), W));
  rows.push(...twoCol("Void Count", String(voidCountRow?.c ?? 0), W));
  rows.push(...twoCol("Tx Count", String(txCountRow?.c ?? 0), W));
  rows.push(divider("-", W));

  rows.push(...twoCol("Cash Sales", money(cashRow?.s ?? 0), W));
  rows.push(...twoCol("Cashless Sales", money(cashlessRow?.s ?? 0), W));
  rows.push(...twoCol("Utang Sales", money(utangRow?.s ?? 0), W));
  if (vatExemptCents > 0) {
    rows.push(...twoCol("VAT-Exempt Sales", money(vatExemptCents), W));
  }
  rows.push(divider("-", W));

  rows.push(...twoCol("Utang Payments Recd", money(totalUtangPmts), W));
  rows.push(...twoCol("Drawer Expenses", money(drawerExpensesCents), W));
  if (totalExpensesCents !== drawerExpensesCents) {
    rows.push(...twoCol("Total Expenses", money(totalExpensesCents), W));
  }
  rows.push(divider("-", W));

  rows.push(...twoCol("CURRENT AGT", money(currentAgt), W));
  rows.push(divider("=", W));

  if (ptu && ptu.trim().length > 0) rows.push(center(`PTU No: ${ptu.trim()}`, W));
  if (serial && serial.trim().length > 0) rows.push(center(`Device SN: ${serial.trim()}`, W));
  if (min && min.trim().length > 0) rows.push(center(`MIN: ${min.trim()}`, W));
  if (acc && acc.trim().length > 0) {
    rows.push(center(`Accreditation No:`, W));
    rows.push(center(acc.trim(), W));
  }
  if (tin && vatStatus === "NON-VAT") {
    rows.push(divider("-", W));
    rows.push(...wrapAndCenter("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.", W));
  }
  rows.push("");

  const html = wrapHtmlTemplate(rows, spec, paperSize as PaperSize);

  const file = await Print.printToFileAsync({ html, base64: false });
  const fileName = `X-Reading-${todayStr}.pdf`;
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const destUri = `${baseDir}${fileName}`;

  try {
    const info = await FileSystem.getInfoAsync(destUri);
    if (info.exists) await FileSystem.deleteAsync(destUri, { idempotent: true });
  } catch (e) {
    console.warn("[receiptService] could not delete old X-Reading file:", e);
  }

  await FileSystem.copyAsync({ from: file.uri, to: destUri });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(destUri, {
        mimeType: "application/pdf",
        dialogTitle: `X-Reading ${todayStr}`,
        UTI: "com.adobe.pdf",
      });
    } catch (e) {
      console.warn("[receiptService] Share X-Reading failed, falling back to print:", e);
      await Print.printAsync({ uri: destUri });
    }
  } else {
    await Print.printAsync({ uri: destUri });
  }

  await runSerialized(() => logAuditEvent("PRINT_X_READING", `date=${todayStr}`, "cashier", db));

  return { uri: destUri, fileName };
}