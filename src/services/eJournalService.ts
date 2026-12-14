import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { getDb } from "../infra/db";
import { getDailyClosingById } from "../infra/dailyClosingRepo";
import { listTransactionsBySaleDate, getTransactionWithItems } from "../infra/transactionRepo";
import { buildRows, PAPER_SPECS, ReceiptData } from "./receiptService";
import { center, formatDatetime, money, pad, twoCol } from "./receipt/receiptTextBuilder";
import { deriveStoredScPwdBreakdown, resolveTransactionVatStatus } from "./receipt/scPwdMath";
import {
  getBusinessDisplayName,
  getBusinessAddress,
  getBusinessPhone,
  getReceiptFooter,
  getBirTin,
  getBirVatStatus,
  getBirPtuNo,
  getBirSerialNo,
  getBirAccNo,
  getBirMin,
  getBirModeEnabled,
  getReceiptPaperSize,
} from "./businessMode";

type EJEvent = 
  | { type: 'TX', datetime: string, txId: number }
  | { type: 'UTANG PAYMENT', datetime: string, customer: string, amount: number, pType: string, txId: number | null }
  | { type: 'EXPENSE', datetime: string, category: string, amount: number, desc: string }
  | { type: 'PURCHASE', datetime: string, product: string, qty: number, amount: number }
  | { type: 'SHRINKAGE', datetime: string, product: string, qty: number, amount: number, reason: string };

export async function exportEJournalByClosing(closingId: number): Promise<void> {
  const db = await getDb();
  const closing = await getDailyClosingById(db, closingId);
  if (!closing || !closing.closing_date) {
    throw new Error("Closing record or date not found");
  }
  return exportEJournal(closing.closing_date, closing.closing_date);
}

export async function exportEJournal(fromDate: string, toDate: string): Promise<void> {
  const db = await getDb();

  const [
    businessName,
    businessAddress,
    businessPhone,
    receiptFooter,
    birTin,
    birVatStatus,
    birPtuNo,
    birSerialNo,
    birAccNo,
    birMin,
    birModeEnabled,
    paperSizeStr,
  ] = await Promise.all([
    getBusinessDisplayName(db),
    getBusinessAddress(db),
    getBusinessPhone(db),
    getReceiptFooter(db),
    getBirTin(db),
    getBirVatStatus(db),
    getBirPtuNo(db),
    getBirSerialNo(db),
    getBirAccNo(db),
    getBirMin(db),
    getBirModeEnabled(db),
    getReceiptPaperSize(db),
  ]);

  const spec = PAPER_SPECS[paperSizeStr] ?? PAPER_SPECS["80mm"];
  const W = spec.charW;

  // 1. Get transactions (no truncation limit for BIR audit export)
  const txList = await listTransactionsBySaleDate(db, { fromDate, toDate, limit: null });
  const events: EJEvent[] = txList.map(tx => ({
    type: 'TX', datetime: tx.datetime, txId: tx.id
  }));

  // Create UTC boundaries for the local day(s)
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const startUTC = new Date(fy, fm - 1, fd, 0, 0, 0, 0).toISOString();
  const endUTC = new Date(ty, tm - 1, td, 23, 59, 59, 999).toISOString();

  // 2. Get Utang Payments
  const utangRows = await db.getAllAsync<{ datetime: string, amount_cents: number, payment_type: string, transaction_id: number, name: string }>(
    `SELECT u.datetime, u.amount_cents, u.payment_type, u.transaction_id, c.name
     FROM utang_payments u
     LEFT JOIN customers c ON u.customer_id = c.id
     WHERE u.datetime >= ? AND u.datetime <= ?`, [startUTC, endUTC]
  );
  for (const row of utangRows) {
    events.push({ type: 'UTANG PAYMENT', datetime: row.datetime, customer: row.name || 'Unknown', amount: row.amount_cents, pType: row.payment_type, txId: row.transaction_id });
  }

  // 3. Get Expenses (filter by business expense_date)
  const expRows = await db.getAllAsync<{ created_at: string, expense_date: string, category: string, amount_cents: number, description: string }>(
    `SELECT created_at, expense_date, category, amount_cents, description FROM expenses WHERE expense_date >= ? AND expense_date <= ?`,
    [fromDate, toDate]
  );
  for (const row of expRows) {
    events.push({ type: 'EXPENSE', datetime: row.created_at, category: row.category, amount: row.amount_cents, desc: row.description || '' });
  }

  // 4. Get Purchases (filter by business purchase_date and use stored product_name for unlinked rows)
  const purRows = await db.getAllAsync<{ created_at: string, purchase_date: string, grand_total_cents: number, qty: number, name: string }>(
    `SELECT p.created_at, p.purchase_date, p.grand_total_cents, p.qty, COALESCE(NULLIF(p.product_name, ''), pr.name, 'Unknown') AS name
     FROM purchases p
     LEFT JOIN products pr ON p.product_id = pr.id
     WHERE p.purchase_date >= ? AND p.purchase_date <= ?`,
    [fromDate, toDate]
  );
  for (const row of purRows) {
    events.push({ type: 'PURCHASE', datetime: row.created_at, product: row.name || 'Unknown', qty: row.qty, amount: row.grand_total_cents });
  }

  // 5. Get Shrinkage
  const shrRows = await db.getAllAsync<{ datetime: string, total_loss_cents: number, qty: number, reason: string, name: string }>(
    `SELECT s.datetime, s.total_loss_cents, s.qty, s.reason, pr.name
     FROM shrinkage_logs s
     LEFT JOIN products pr ON s.product_id = pr.id
     WHERE s.datetime >= ? AND s.datetime <= ?`, [startUTC, endUTC]
  );
  for (const row of shrRows) {
    events.push({ type: 'SHRINKAGE', datetime: row.datetime, product: row.name || 'Unknown', qty: row.qty, amount: row.total_loss_cents, reason: row.reason });
  }

  events.sort((a, b) => a.datetime.localeCompare(b.datetime));

  if (events.length === 0) {
    throw new Error("No events found for this date.");
  }

  const eJournalLines: string[] = [];
  eJournalLines.push("=".repeat(W));
  eJournalLines.push(center("ELECTRONIC JOURNAL", W));
  eJournalLines.push(center(`Date: ${fromDate === toDate ? fromDate : fromDate + ' to ' + toDate}`, W));
  eJournalLines.push("=".repeat(W));
  eJournalLines.push("");

  for (const ev of events) {
    if (ev.type === 'TX') {
      const fullTx = await getTransactionWithItems(db, ev.txId);
      if (!fullTx) continue;

      const sc = deriveStoredScPwdBreakdown({
        subtotalCents: fullTx.tx.subtotal_cents,
        vatExemptCents: fullTx.tx.vat_exempt_cents,
        discountTotalCents: fullTx.tx.discount_total_cents,
        scPwdId: fullTx.tx.sc_pwd_id,
      });
      const txVatStatus = resolveTransactionVatStatus(fullTx.tx, birVatStatus);
      const netItems = fullTx.items
        .map((i) => ({ ...i, netQty: i.qty - (i.refunded_qty ?? 0) }))
        .filter((i) => i.netQty > 1e-6);
      const isFullyRefunded = fullTx.tx.subtotal_cents === 0 && netItems.length === 0 && fullTx.items.length > 0;
      const renderedItems = isFullyRefunded
        ? []
        : netItems.length > 0
        ? netItems
        : fullTx.items.map((i) => ({ ...i, netQty: i.qty }));

      const data: ReceiptData = {
        businessName, businessAddress, businessPhone, receiptFooter,
        receiptNo: fullTx.tx.receipt_no,
        datetime: new Date(fullTx.tx.datetime),
        subtotalCents: fullTx.tx.subtotal_cents,
        totalCents: fullTx.tx.total_cents,
        paymentType: fullTx.tx.payment_type,
        cashReceivedCents: fullTx.tx.cash_received_cents ?? undefined,
        changeCents: fullTx.tx.change_cents ?? undefined,
        cashlessRef: fullTx.tx.cashless_ref ?? undefined,
        customerName: fullTx.tx.customer_name ?? undefined,
        scPwdId: fullTx.tx.sc_pwd_id ?? undefined,
        scPwdName: fullTx.tx.sc_pwd_name ?? undefined,
        vatExemptCents: sc.vatExemptCents,
        vatAmountCents: fullTx.tx.vat_amount_cents,
        scPwdDiscountCents: fullTx.tx.sc_pwd_id ? sc.scPwdDiscountCents : undefined,
        baseDiscountCents: sc.baseDiscountCents,
        lines: renderedItems.map((i) => ({
          name: i.product_name_snapshot,
          qty: i.netQty,
          unit: i.unit,
          unitPriceCents: i.unit_price_cents,
        })),
        birTin, birVatStatus: txVatStatus, birPtuNo, birSerialNo, birAccNo, birMin, birModeEnabled,
      };

      eJournalLines.push(...buildRows(data, spec));
      if (isFullyRefunded) {
        eJournalLines.push(center("*** FULLY REFUNDED ***", W));
      }
      if (fullTx.tx.status === "VOIDED") {
        eJournalLines.push(center(" *** VOIDED TRANSACTION *** ", W));
      }
    } else {
      eJournalLines.push(center(`--- ${ev.type} ---`, W));
      eJournalLines.push(`Date: ${formatDatetime(new Date(ev.datetime))}`);
      
      if (ev.type === 'UTANG PAYMENT') {
        eJournalLines.push(`Customer: ${ev.customer}`);
        eJournalLines.push(`Type: ${ev.pType}`);
        if (ev.txId) eJournalLines.push(`For TX ID: ${ev.txId}`);
        eJournalLines.push(...twoCol("Paid Amount:", money(ev.amount), W));
      } else if (ev.type === 'EXPENSE') {
        eJournalLines.push(`Category: ${ev.category}`);
        if (ev.desc) eJournalLines.push(`Desc: ${ev.desc}`);
        eJournalLines.push(...twoCol("Expense Amount:", money(ev.amount), W));
      } else if (ev.type === 'PURCHASE') {
        eJournalLines.push(`Item: ${ev.product} (x${ev.qty})`);
        eJournalLines.push(...twoCol("Cost:", money(ev.amount), W));
      } else if (ev.type === 'SHRINKAGE') {
        eJournalLines.push(`Item: ${ev.product} (x${ev.qty})`);
        eJournalLines.push(`Reason: ${ev.reason}`);
        eJournalLines.push(...twoCol("Total Loss:", money(ev.amount), W));
      }
    }
    
    eJournalLines.push("");
    eJournalLines.push("-".repeat(W));
    eJournalLines.push("");
  }
  
  eJournalLines.push("=".repeat(W));
  eJournalLines.push(center("END OF JOURNAL", W));
  eJournalLines.push("=".repeat(W));

  const eJournalText = eJournalLines.join("\n");
  const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
  const dateLabel = fromDate === toDate ? fromDate : `${fromDate}_to_${toDate}`;
  const filename = `${safeName}_eJournal_${dateLabel}.txt`;

  // BIR 10-year retention requirement: preserve permanent local copy in documentDirectory
  if (FileSystem.documentDirectory) {
    try {
      const journalDir = `${FileSystem.documentDirectory}ejournal/`;
      await FileSystem.makeDirectoryAsync(journalDir, { intermediates: true });
      const permanentUri = `${journalDir}${filename}`;
      await FileSystem.writeAsStringAsync(permanentUri, eJournalText, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    } catch (permErr) {
      console.warn("[eJournalService] Failed to save permanent copy:", permErr);
    }
  }

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) throw new Error("No writable directory available on this device.");
  const uri = `${baseDir}${filename}`;

  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (e) {
    console.warn("[eJournalService] could not delete old file:", e);
  }

  await FileSystem.writeAsStringAsync(uri, eJournalText, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(uri, { mimeType: "text/plain", dialogTitle: filename });
    } catch (e) {
      console.warn("[eJournalService] Share failed:", e);
      throw e;
    }
  } else {
    throw new Error("Sharing is not available on this device");
  }
}
