import * as Crypto from "expo-crypto";
import { getCustomer, getOrCreateCustomerByName, syncCustomerBalance } from "../infra/customerRepo";
import { DB, runInTx, runSerialized } from "../infra/db";
import { assertDateNotRolledBack, formatDateKeyLocal } from "../infra/dateGuard";
import { ProductRow } from "../infra/productRepo";
import { logAuditEvent } from "../utils/auditLog";
import { getBirVatStatus } from "./businessMode";
import { computeScPwdTotals, deriveStoredScPwdBreakdown } from "./receipt/scPwdMath";

export type PaymentType = "CASH" | "CASHLESS" | "UTANG";

// Ceiling for a single receipt, in cents (PHP 10,000,000.00). Rejects pasted
// values that are finite but absurd (e.g. "1e21"), which Number.isFinite alone
// lets through. Guards the non-resettable AGT accumulator and customer balances.
const MAX_TXN_CENTS = 1_000_000_000;

export type CartLine = {
  productId: number;
  name: string;
  unit: string;
  unitPriceCents: number;
  qty: number;
};

async function metaGet(db: DB, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key=?",
    [key]
  );
  return row?.value ?? null;
}

async function metaSet(db: DB, key: string, value: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [key, value]
  );
}

async function ensureDeviceId(db: DB): Promise<string> {
  let id = await metaGet(db, "device_id");
  if (!id) {
    const bytes = Crypto.getRandomBytes(4);
    const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    id = `POS-${hex.toUpperCase()}`;
    await metaSet(db, "device_id", id);
  }
  return id;
}

// NOTE: nextReceiptNo runs inside the savepoint to reduce (not eliminate)
// the race window on double-tap. Savepoints don't acquire a write lock so
// the counter CAN increment even if the outer savepoint rolls back — this
// causes harmless gaps in receipt numbers (e.g. 0001 then 0003) but never
// duplicates, because the UNIQUE constraint on receipt_no is the true guard.
async function nextReceiptNo(db: DB, today: string): Promise<string> {
  await ensureDeviceId(db);

  const lastDate = (await metaGet(db, "last_receipt_date")) ?? "";

  // FIX: Detect date rollback before resetting counter to prevent duplicate
  // receipt numbers. This is defense-in-depth alongside the app-level check
  // in licenseService.ts which uses last_app_open_date.
  if (lastDate && today < lastDate) {
    throw new Error(
      `Hindi makagawa ng resibo: ang petsa ng phone ay bumalik mula ${lastDate} papunta sa ${today}. ` +
      `Ayusin ang petsa at oras sa settings at i-restart ang app.`
    );
  }

  if (lastDate !== today) {
    await metaSet(db, "last_receipt_date", today);
  }

  const counterRaw = (await metaGet(db, "global_receipt_counter")) ?? "0";
  const next = Number(counterRaw) + 1;
  await metaSet(db, "global_receipt_counter", String(next));

  return `TX-${String(next).padStart(8, "0")}`;
}


export async function checkoutAtomic(
  db: DB,
  params: {
    cart: CartLine[];
    paymentType: PaymentType;
    cashReceivedCents?: number | null;
    cashlessRef?: string | null;
    customerId?: number | null;
    customerName?: string | null;
    allowNegativeStock?: boolean;
    discountTotalCents?: number;
    scPwdDetails?: { id: string; name: string } | null;
    clientSaleId?: string;
  }
): Promise<{
  transactionId: number;
  receiptNo: string;
  /** Gross subtotal before discount/VAT removal — what the receipt must show. */
  subtotalCents: number;
  vatExemptCents: number;
  vatAmountCents: number; 
  scPwdDiscountCents: number; 
  discountTotalCents: number;
  /** Base (non-SC/PWD) discount alone — the receipt needs it split out. */
  baseDiscountCents: number;
  totalCents: number;
}> {
  if (params.cart.length === 0) throw new Error("Empty cart");

  for (const line of params.cart) {
    if (!Number.isFinite(line.qty) || line.qty <= 0) {
      throw new Error(`Invalid quantity for product: ${line.name}`);
    }
    if (!Number.isFinite(line.unitPriceCents) || line.unitPriceCents < 0) {
      throw new Error(`Invalid price for product: ${line.name}`);
    }
  }

  const subtotalCents = params.cart.reduce(
    (sum, l) => sum + Math.round(l.qty * l.unitPriceCents),
    0
  );

  // Trust boundary: the qty modal only validates its INPUT (Number.isFinite(qty)),
  // never its OUTPUT. A pasted "1e308" is finite but yields
  // Math.round(1e308 * 500) = Infinity, and "1e21" yields 5e+23 — both would
  // permanently poison the non-resettable accumulated_grand_total_cents and (for
  // UTANG) customers.balance_cents.
  //
  // MAX_TXN_CENTS = PHP 10,000,000.00 per receipt — far above any real basket,
  // far below any value that could damage an accumulator.
  if (!Number.isFinite(subtotalCents) || Math.abs(subtotalCents) > MAX_TXN_CENTS) {
    throw new Error("Invalid cart amount. Please re-enter the quantities.");
  }

  if (
    params.discountTotalCents != null &&
    (!Number.isFinite(params.discountTotalCents) || params.discountTotalCents < 0)
  ) {
    throw new Error("Invalid discount amount. Please check the discount.");
  }

  if (params.paymentType === "UTANG") {
    const hasId =
      typeof params.customerId === "number" &&
      Number.isInteger(params.customerId) &&
      params.customerId > 0;
    const name = (params.customerName ?? "").trim();
    if (!hasId && !name) throw new Error("Customer name required for UTANG");
  }

  // Aggregate quantities per productId so duplicate cart lines cannot bypass the stock guard
  const qtyByProduct = new Map<number, { qty: number; name: string }>();
  for (const line of params.cart) {
    const prev = qtyByProduct.get(line.productId);
    qtyByProduct.set(line.productId, {
      qty: (prev?.qty ?? 0) + line.qty,
      name: prev?.name ?? line.name,
    });
  }

  const cleanClientSaleId = params.clientSaleId?.trim() || null;

  try {
    const txOut = await runInTx(db, async () => {
      // Idempotency check runs INSIDE runInTx before stock/closed-day checks so
      // concurrent retries on last-item stock or right before closing still resolve.
      if (cleanClientSaleId) {
        const existing = await db.getFirstAsync<{
          id: number;
          receipt_no: string;
          subtotal_cents: number;
          vat_exempt_cents: number;
          vat_amount_cents: number;
          discount_total_cents: number;
          total_cents: number;
          sc_pwd_id: string | null;
        }>(
          `SELECT id, receipt_no, subtotal_cents, vat_exempt_cents, vat_amount_cents, discount_total_cents, total_cents, sc_pwd_id
           FROM transactions WHERE client_sale_id = ?`,
          [cleanClientSaleId]
        );
        if (existing) {
          const breakdown = deriveStoredScPwdBreakdown({
            subtotalCents: existing.subtotal_cents,
            vatExemptCents: existing.vat_exempt_cents,
            discountTotalCents: existing.discount_total_cents,
            scPwdId: existing.sc_pwd_id,
          });
          return {
            wasDuplicate: true,
            result: {
              transactionId: existing.id,
              receiptNo: existing.receipt_no,
              subtotalCents: existing.subtotal_cents,
              vatExemptCents: existing.vat_exempt_cents,
              vatAmountCents: existing.vat_amount_cents,
              scPwdDiscountCents: breakdown.scPwdDiscountCents,
              discountTotalCents: existing.discount_total_cents,
              baseDiscountCents: breakdown.baseDiscountCents,
              totalCents: existing.total_cents,
            },
          };
        }
      }

      const txDate = new Date();
      const now = txDate.toISOString();
      const saleDate = formatDateKeyLocal(txDate);

      await assertDateNotRolledBack(db, txDate);

      const rawVatStatus = await getBirVatStatus(db);
      const vatStatus = rawVatStatus === "VAT" ? "VAT" : "NON-VAT";
      const {
        vatExemptCents,
        vatAmountCents,
        scPwdDiscountCents,
        baseDiscountCents,
        discountTotalCents,
        totalCents,
      } = computeScPwdTotals({
        subtotalCents,
        vatStatus,
        applyScPwd: Boolean(params.scPwdDetails),
        baseDiscountCents: params.discountTotalCents ?? 0,
      });

      if (!Number.isFinite(totalCents) || totalCents < 0) {
        throw new Error("Invalid total amount. Please check the discount.");
      }

      let cashReceivedCents: number | null = null;
      if (params.paymentType === "CASH") {
        const rawCash = params.cashReceivedCents ?? 0;
        if (!Number.isFinite(rawCash)) {
          throw new Error("Invalid cash received amount");
        }
        cashReceivedCents = Math.round(rawCash);
        if (cashReceivedCents < totalCents) {
          throw new Error("Insufficient cash received");
        }
      }

      if (!params.allowNegativeStock) {
        for (const [productId, entry] of qtyByProduct.entries()) {
          const p = await db.getFirstAsync<
            Pick<ProductRow, "current_stock" | "track_stock">
          >("SELECT current_stock, track_stock FROM products WHERE id=?", [
            productId,
          ]);

          if (!p) throw new Error(`Product not found: id=${productId}`);
          if (p.track_stock === 1 && p.current_stock - entry.qty < 0) {
            throw new Error(`Not enough stock for: ${entry.name}`);
          }
        }
      }

      // Block checkout if already closed today
      const closed = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM daily_closings WHERE closing_date = ?",
        [saleDate]
      );
      if (closed) {
        throw new Error("Day is already closed. Cannot checkout anymore today.");
      }

      const receiptNo = await nextReceiptNo(db, saleDate);

      // Update Accumulated Grand Total (AGT) in app_meta
      const currentAgtRaw = (await metaGet(db, "accumulated_grand_total_cents")) ?? "0";
      const nextAgt = Number(currentAgtRaw) + totalCents;
      await metaSet(db, "accumulated_grand_total_cents", String(nextAgt));

      const changeCents =
        params.paymentType === "CASH"
          ? Math.max((cashReceivedCents ?? 0) - totalCents, 0)
          : null;

      let resolvedCustomerId: number | null = null;
      let resolvedCustomerName: string | null = null;

      if (params.paymentType === "UTANG") {
        const hasId =
          typeof params.customerId === "number" &&
          Number.isInteger(params.customerId) &&
          params.customerId > 0;
        if (hasId) {
          const byId = await getCustomer(db, params.customerId!);
          if (byId) {
            resolvedCustomerId = byId.id;
            resolvedCustomerName = byId.name;
          } else if ((params.customerName ?? "").trim()) {
            const cust = await getOrCreateCustomerByName(db, params.customerName!);
            resolvedCustomerId = cust.id;
            resolvedCustomerName = cust.name;
          } else {
            throw new Error("Customer not found");
          }
        } else {
          const cust = await getOrCreateCustomerByName(db, params.customerName ?? "");
          resolvedCustomerId = cust.id;
          resolvedCustomerName = cust.name;
        }
      }

      const txRes = await db.runAsync(
        `INSERT INTO transactions(
          receipt_no, datetime, sale_date, subtotal_cents, discount_total_cents, total_cents,
          payment_type, cash_received_cents, change_cents, cashless_ref, customer_id, customer_name,
          status, created_at, updated_at, vat_exempt_cents, vat_amount_cents, sc_pwd_id, sc_pwd_name,
          vat_status, client_sale_id
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          receiptNo,
          now,
          saleDate,
          subtotalCents,
          discountTotalCents,
          totalCents,
          params.paymentType,
          cashReceivedCents,
          changeCents,
          params.paymentType === "CASHLESS" ? (params.cashlessRef?.trim() || null) : null,
          params.paymentType === "UTANG" ? resolvedCustomerId : null,
          params.paymentType === "UTANG" ? resolvedCustomerName : null,
          "COMPLETED",
          now,
          now,
          vatExemptCents,
          vatAmountCents,
          params.scPwdDetails?.id ?? null,
          params.scPwdDetails?.name ?? null,
          vatStatus,
          params.clientSaleId ?? null,
        ]
      );

    const transactionId = txRes.lastInsertRowId;

    for (const line of params.cart) {
      await db.runAsync(
        `INSERT INTO transaction_items(
          transaction_id, product_id, product_name_snapshot,
          qty, unit, unit_price_cents, line_total_cents, created_at
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          transactionId,
          line.productId,
          line.name,
          line.qty,
          line.unit,
          line.unitPriceCents,
          Math.round(line.qty * line.unitPriceCents),
          now,
        ]
      );

      await db.runAsync(
        `INSERT INTO inventory_movements(
          product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
        ) VALUES (?,?,?,?,?,?,?)`,
        [line.productId, "SALE", -line.qty, transactionId, null, now, now]
      );

      await db.runAsync(
        `UPDATE products
         SET current_stock = CASE
           WHEN track_stock=1 THEN current_stock - ?
           ELSE current_stock
         END,
         updated_at = ?
         WHERE id=?`,
        [line.qty, now, line.productId]
      );
    }

    if (params.paymentType === "UTANG") {
      await syncCustomerBalance(db, resolvedCustomerId!);
    }

    return {
      wasDuplicate: false as const,
      result: {
        transactionId,
        receiptNo,
        subtotalCents,
        vatExemptCents,
        vatAmountCents,
        scPwdDiscountCents,
        discountTotalCents,
        baseDiscountCents,
        totalCents,
      },
    };
  });

  if (!txOut.wasDuplicate) {
    await runSerialized(() =>
      logAuditEvent(
        "SALE",
        `receipt_no=${txOut.result.receiptNo} total_cents=${txOut.result.totalCents} payment_type=${params.paymentType}`,
        "cashier",
        db
      )
    );
  }
  return txOut.result;
  } catch (err: any) {
    if (cleanClientSaleId && (err.message?.includes("UNIQUE") || err.message?.includes("constraint failed"))) {
    const existing = await db.getFirstAsync<{
      id: number;
      receipt_no: string;
      subtotal_cents: number;
      vat_exempt_cents: number;
      vat_amount_cents: number;
      discount_total_cents: number;
      total_cents: number;
      sc_pwd_id: string | null;
    }>(
      "SELECT id, receipt_no, subtotal_cents, vat_exempt_cents, vat_amount_cents, discount_total_cents, total_cents, sc_pwd_id FROM transactions WHERE client_sale_id = ?",
      [cleanClientSaleId]
    );
      
      if (existing) {
        const breakdown = deriveStoredScPwdBreakdown({
          subtotalCents: existing.subtotal_cents,
          vatExemptCents: existing.vat_exempt_cents,
          discountTotalCents: existing.discount_total_cents,
          scPwdId: existing.sc_pwd_id,
        });
        return {
          transactionId: existing.id,
          receiptNo: existing.receipt_no,
          subtotalCents: existing.subtotal_cents,
          vatExemptCents: existing.vat_exempt_cents,
          vatAmountCents: existing.vat_amount_cents,
          scPwdDiscountCents: breakdown.scPwdDiscountCents,
          discountTotalCents: existing.discount_total_cents,
          baseDiscountCents: breakdown.baseDiscountCents,
          totalCents: existing.total_cents,
        };
      }
    }
    throw err;
  }
}