import { syncCustomerBalance } from "../infra/customerRepo";
import { DB, runInTx, runSerialized } from "../infra/db";
import { assertDateNotRolledBack, formatDateKeyLocal } from "../infra/dateGuard";
import { isDayClosed } from "../infra/dailyClosingRepo";
import * as Crypto from "expo-crypto";
import { logAuditEvent } from "../utils/auditLog";
import { computeScPwdTotals, deriveStoredScPwdBreakdown } from "./receipt/scPwdMath";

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

// Hash PIN using SHA-256 with salt.
// Iteration count is stored alongside the salt (owner_pin_kdf_params) so it can
// be tuned later without breaking existing hashes. Legacy hashes used 100
// iterations; new hashes default to 100 (20,000 caused JS bridge hanging).
const DEFAULT_KDF_ITERATIONS = 100;

async function getKdfIterations(db: DB): Promise<number> {
  const raw = await metaGet(db, "owner_pin_kdf_params");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        Number.isFinite(parsed.iterations) &&
        parsed.iterations >= 1
      ) {
        return Math.floor(parsed.iterations);
      }
    } catch {
      // fall through to default
    }
  }
  return DEFAULT_KDF_ITERATIONS;
}

async function hashPin(
  pin: string,
  salt: string,
  iterations: number = DEFAULT_KDF_ITERATIONS
): Promise<string> {
  let hash = salt + pin;

  for (let i = 0; i < iterations; i++) {
    hash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      hash
    );
  }

  return hash;
}

// Reject weak/trivially guessable PINs. Returns an error message, or null if OK.
export function validateNewPin(pin: string): string | null {
  const p = String(pin ?? "").trim();
  if (!/^\d{4,8}$/.test(p)) {
    return "PIN must be 4 to 8 digits.";
  }
  if (p === "1234" || p === "0000" || p === "000000" || p === "111111") {
    return "That PIN is too common. Please choose a different one.";
  }
  if (/^(\d)\1+$/.test(p)) {
    return "PIN cannot be all repeated digits.";
  }
  // Reject fully sequential runs (e.g. 1234, 4321, 5678, 8765)
  let asc = true;
  let desc = true;
  for (let i = 1; i < p.length; i++) {
    const d = Number(p[i]) - Number(p[i - 1]);
    if (d !== 1) asc = false;
    if (d !== -1) desc = false;
  }
  if (asc || desc) {
    return "PIN cannot be sequential digits (e.g. 1234 or 4321).";
  }
  return null;
}

// Generate random salt
function generateSalt(): string {
  // Generate 16 random bytes and convert to hex
  const bytes = Crypto.getRandomBytes(16);
  return [...bytes]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * @deprecated PINs are now hashed (owner_pin_hash) and cannot be retrieved in plaintext.
 * This function will throw an error to prevent usage of stale plaintext PINs.
 */
export async function getOwnerPin(db: DB): Promise<string> {
  throw new Error("getOwnerPin is deprecated: PINs are now hashed and cannot be read in plaintext");
}

export async function getOwnerPinMustChange(db: DB): Promise<boolean> {
  const flag = await metaGet(db, "owner_pin_must_change");
  return flag === "1";
}

export async function setOwnerPin(db: DB, newPin: string): Promise<void> {
  const normalizedPin = String(newPin ?? "").trim();
  const weak = validateNewPin(normalizedPin);
  if (weak) throw new Error(weak);

  const salt = generateSalt();
  const hash = await hashPin(normalizedPin, salt);

  await runInTx(db, async () => {
    await metaSet(db, "owner_pin_hash", hash);
    await metaSet(db, "owner_pin_salt", salt);
    await metaSet(
      db,
      "owner_pin_kdf_params",
      JSON.stringify({ iterations: DEFAULT_KDF_ITERATIONS })
    );

    // Remove old plaintext PIN if it exists
    await db.runAsync("DELETE FROM app_meta WHERE key='owner_pin'");
    // Clear the force change flag
    await metaSet(db, "owner_pin_must_change", "0");
    // Reset failed attempts and lockout
    await metaSet(db, "owner_pin_failed_attempts", "0");
    await metaSet(db, "owner_pin_locked_until", "0");
    await metaSet(db, "owner_pin_lock_started_at", "0");
  });
}

export async function getOwnerPinLockRemainingSeconds(db: DB): Promise<number> {
  const lockedUntil = parseInt((await metaGet(db, "owner_pin_locked_until")) ?? "0", 10);
  const lockStartedAt = parseInt((await metaGet(db, "owner_pin_lock_started_at")) ?? "0", 10);
  const now = Date.now();

  // If clock was rewound before lockStartedAt, maintain lockout
  if (Number.isFinite(lockStartedAt) && lockStartedAt > 0 && now < lockStartedAt) {
    return 30;
  }

  if (Number.isFinite(lockedUntil) && now < lockedUntil) {
    return Math.ceil((lockedUntil - now) / 1000);
  }
  return 0;
}

export async function verifyOwnerPin(db: DB, pin: string): Promise<boolean> {
  const normalizedPin = String(pin ?? "").trim();

  // While the force-change flag is set, NO legacy/default PIN works —
  // the owner must set a new PIN first (see app/set-owner-pin.tsx).
  if (await getOwnerPinMustChange(db)) {
    return false;
  }

  const remainingLockSec = await getOwnerPinLockRemainingSeconds(db);
  if (remainingLockSec > 0) {
    return false;
  }

  const storedHash = await metaGet(db, "owner_pin_hash");
  const salt = await metaGet(db, "owner_pin_salt");

  let isValid = false;
  let migrateLegacyWeak = false;
  let migrateLegacyStrong = false;
  if (!storedHash || !salt) {
    const oldPin = await metaGet(db, "owner_pin");
    if (!oldPin) return false;

    isValid = String(oldPin).trim() === normalizedPin;
    if (isValid && normalizedPin) {
      if (validateNewPin(normalizedPin) === null) {
        migrateLegacyStrong = true;
      } else {
        migrateLegacyWeak = true;
      }
    }
  } else {
    const iterations = await getKdfIterations(db);
    const inputHash = await hashPin(normalizedPin, salt, iterations);
    isValid = inputHash === storedHash;
  }

  if (migrateLegacyStrong) {
    await setOwnerPin(db, normalizedPin);
  }

  return await runInTx(db, async () => {
    if (await getOwnerPinMustChange(db)) {
      return false;
    }
    if ((await getOwnerPinLockRemainingSeconds(db)) > 0) {
      return false;
    }
    if (migrateLegacyWeak) {
      await metaSet(db, "owner_pin_must_change", "1");
    }
    if (isValid) {
      await metaSet(db, "owner_pin_failed_attempts", "0");
      await metaSet(db, "owner_pin_locked_until", "0");
      await metaSet(db, "owner_pin_lock_started_at", "0");
      return true;
    } else {
      const attempts = parseInt((await metaGet(db, "owner_pin_failed_attempts")) ?? "0", 10) + 1;
      if (attempts >= 5) {
        const lockNow = Date.now();
        await metaSet(db, "owner_pin_failed_attempts", "0");
        await metaSet(db, "owner_pin_lock_started_at", String(lockNow));
        await metaSet(db, "owner_pin_locked_until", String(lockNow + 30_000));
      } else {
        await metaSet(db, "owner_pin_failed_attempts", String(attempts));
      }
      return false;
    }
  });
}

export async function voidTransaction(
  db: DB,
  params: { transactionId: number; reason?: string | null }
): Promise<void> {
  // ✅ BIR: log void attempt OUTSIDE runInTx so rejected voids remain in audit_logs
  await runSerialized(() =>
    logAuditEvent(
      "VOID_ATTEMPT",
      `tx_id=${params.transactionId} reason=${params.reason ?? "none"}`,
      "cashier",
      db
    )
  );

  const txOut = await runInTx(db, async (): Promise<{
    voided: boolean;
    paymentType?: "CASH" | "CASHLESS" | "UTANG";
    totalCents?: number;
  }> => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    if (await isDayClosed(db, today)) {
      throw new Error("Cannot void a transaction after today has been closed.");
    }

    const tx = await db.getFirstAsync<{
      status: "COMPLETED" | "VOIDED";
      payment_type: "CASH" | "CASHLESS" | "UTANG";
      total_cents: number;
      customer_id: number | null;
      utang_paid_cents: number;
      sale_date: string;
    }>(
      `SELECT status, payment_type, total_cents, customer_id,
              sale_date,
              COALESCE(utang_paid_cents, 0) AS utang_paid_cents
       FROM transactions WHERE id = ?`,
      [params.transactionId]
    );

    if (!tx) throw new Error("Transaction not found");

    // Block void if the sale's own day has already been closed
    if (tx.sale_date && tx.sale_date !== today && (await isDayClosed(db, tx.sale_date))) {
      throw new Error("Cannot void a transaction after the day has been closed.");
    }

    if (tx.payment_type === "UTANG" && (tx.utang_paid_cents ?? 0) > 0) {
      throw new Error(
        `Hindi maaaring i-void ang resibo na mayroon nang bayad (₱${((tx.utang_paid_cents ?? 0) / 100).toFixed(2)}). ` +
        `Mag-refund ng item na lamang kung may isinauling paninda.`
      );
    }

    // Idempotent — only void if currently COMPLETED.
    // 0 rows changed = already voided, silent return.
    const res = await db.runAsync(
      `UPDATE transactions
       SET status = 'VOIDED', updated_at = ?
       WHERE id = ? AND status = 'COMPLETED'`,
      [now, params.transactionId]
    );
    if (res.changes === 0) return { voided: false };

    // Restore stock for every line item (excluding any quantity already refunded)
    const items = await db.getAllAsync<{
      product_id: number;
      qty: number;
      refunded_qty: number;
    }>(
      `SELECT product_id, qty, COALESCE(refunded_qty, 0) AS refunded_qty
       FROM transaction_items
       WHERE transaction_id = ?`,
      [params.transactionId]
    );

    for (const it of items) {
      const restorableQty = Math.max(0, it.qty - it.refunded_qty);
      if (restorableQty <= 0) continue;

      await db.runAsync(
        `INSERT INTO inventory_movements(
          product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          it.product_id,
          "VOID_RETURN",
          restorableQty,
          params.transactionId,
          params.reason ?? null,
          now,
          now,
        ]
      );

      await db.runAsync(
        `UPDATE products
         SET current_stock = CASE
               WHEN track_stock = 1 THEN current_stock + ?
               ELSE current_stock
             END,
             updated_at = ?
         WHERE id = ?`,
        [restorableQty, now, it.product_id]
      );
    }

    // Reverse utang balance if applicable
    if (tx.payment_type === "UTANG" && tx.customer_id !== null) {
      const outstandingCents = tx.total_cents - tx.utang_paid_cents;
      if (outstandingCents > 0) {
        await syncCustomerBalance(db, tx.customer_id);
      } else if (outstandingCents < 0) {
        // Data corruption detected - throw error instead of silently logging
        throw new Error(
          `Cannot void transaction: payment records exceed transaction total. ` +
          `Paid: ₱${(tx.utang_paid_cents / 100).toFixed(2)}, ` +
          `Total: ₱${(tx.total_cents / 100).toFixed(2)}. ` +
          `This indicates data corruption. Please contact support.`
        );
      }

      await db.runAsync(
        `UPDATE utang_payments
         SET note = COALESCE(note, '') || ' [VOIDED SALE]'
         WHERE transaction_id = ?`,
        [params.transactionId]
      );

      await db.runAsync(
        `UPDATE transactions
         SET utang_paid_cents = 0, utang_paid_at = NULL, updated_at = ?
         WHERE id = ?`,
        [now, params.transactionId]
      );
    }

    // Record cash drawer payout when voiding an unclosed prior-day CASH sale today
    if (tx.payment_type === "CASH" && tx.sale_date && tx.sale_date !== today && tx.total_cents > 0) {
      await db.runAsync(
        `INSERT INTO expenses(amount_cents, category, description, expense_date, from_drawer, created_at)
         VALUES (?, 'REFUND_PAYOUT', ?, ?, 1, ?)`,
        [
          tx.total_cents,
          `Cash payout for cross-day void of receipt #${params.transactionId}`,
          today,
          now,
        ]
      );
    }

    return {
      voided: true,
      paymentType: tx.payment_type,
      totalCents: tx.total_cents,
    };
  });

  if (txOut.voided) {
    await runSerialized(() =>
      logAuditEvent(
        "VOID_COMPLETED",
        `tx_id=${params.transactionId} payment_type=${txOut.paymentType} total_cents=${txOut.totalCents} reason=${params.reason ?? "none"}`,
        "cashier",
        db
      )
    );
  }
}

export async function refundTransactionItem(
  db: DB,
  params: {
    transactionId: number;
    itemId: number;
    refundQty: number;
    reason?: string | null;
  }
): Promise<void> {
  if (!Number.isFinite(params.refundQty) || params.refundQty <= 0) {
    throw new Error("Refund quantity must be greater than 0");
  }

  const auditEvents = await runInTx(db, async () => {
    const auditQueue: { eventType: string; details: string }[] = [];
    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    if (await isDayClosed(db, today)) {
      throw new Error("Cannot refund an item after today has been closed.");
    }

    // 1. Validate transaction
    const tx = await db.getFirstAsync<{
      status: "COMPLETED" | "VOIDED";
      payment_type: "CASH" | "CASHLESS" | "UTANG";
      total_cents: number;
      subtotal_cents: number;
      vat_exempt_cents: number;
      vat_amount_cents: number;
      discount_total_cents: number;
      sc_pwd_id: string | null;
      customer_id: number | null;
      cash_received_cents: number | null;
      utang_paid_cents: number;
      sale_date: string;
    }>(
      `SELECT status, payment_type, total_cents, subtotal_cents, vat_exempt_cents, vat_amount_cents, discount_total_cents, sc_pwd_id, customer_id,
              cash_received_cents, sale_date,
              COALESCE(utang_paid_cents, 0) AS utang_paid_cents
       FROM transactions WHERE id = ?`,
      [params.transactionId]
    );

    if (!tx) throw new Error("Transaction not found");
    if (tx.status === "VOIDED") throw new Error("Cannot partially refund a completely voided transaction");

    // Block if the sale's own day has already been closed
    if (tx.sale_date && tx.sale_date !== today && (await isDayClosed(db, tx.sale_date))) {
      throw new Error("Cannot refund an item after the day has been closed.");
    }

    // 2. Validate item
    const item = await db.getFirstAsync<{
      id: number;
      product_id: number;
      qty: number;
      unit_price_cents: number;
      line_total_cents: number;
      refunded_qty: number;
    }>(
      `SELECT id, product_id, qty, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
       FROM transaction_items WHERE id = ? AND transaction_id = ?`,
      [params.itemId, params.transactionId]
    );

    if (!item) throw new Error("Item not found in transaction");

    const availableToRefund = Math.max(0, item.qty - item.refunded_qty);
    if (availableToRefund <= 0) {
      throw new Error("Item has already been fully refunded");
    }
    // Allow a tiny float tolerance for weighed items, then clamp to availableToRefund
    if (params.refundQty > availableToRefund + 0.001) {
      throw new Error(`Cannot refund more than available quantity (${availableToRefund})`);
    }

    let effectiveQty = Math.min(params.refundQty, availableToRefund);
    let newItemRefundedQty: number;
    if (Math.abs(availableToRefund - effectiveQty) < 1e-6) {
      effectiveQty = availableToRefund;
      newItemRefundedQty = item.qty;
    } else {
      newItemRefundedQty = Math.min(item.qty, item.refunded_qty + effectiveQty);
    }

    // 3. Recompute subtotal from remaining unrefunded item quantities so multi-step weighed
    // refunds converge cleanly to 0 without rounding drift.
    const allItems = await db.getAllAsync<{
      id: number;
      qty: number;
      unit_price_cents: number;
      line_total_cents: number;
      refunded_qty: number;
    }>(
      `SELECT id, qty, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
       FROM transaction_items
       WHERE transaction_id = ?`,
      [params.transactionId]
    );

    let newSubtotalCents = 0;
    for (const it of allItems) {
      const nextRefunded = it.id === params.itemId ? newItemRefundedQty : it.refunded_qty;
      const remQty = Math.max(0, it.qty - nextRefunded);
      if (remQty <= 1e-6) continue;
      if (nextRefunded <= 1e-6) {
        newSubtotalCents += it.line_total_cents;
      } else {
        newSubtotalCents += Math.min(it.line_total_cents, Math.round(remQty * it.unit_price_cents));
      }
    }

    // Determine historical VAT mode from persisted columns, not current toggle state
    const historicalVatStatus: "VAT" | "NON-VAT" =
      tx.vat_exempt_cents > 0 || tx.vat_amount_cents > 0 ? "VAT" : "NON-VAT";
    const oldBreakdown = deriveStoredScPwdBreakdown({
      subtotalCents: tx.subtotal_cents,
      vatExemptCents: tx.vat_exempt_cents,
      discountTotalCents: tx.discount_total_cents,
      scPwdId: tx.sc_pwd_id,
    });
    const maxBaseAllowance = tx.sc_pwd_id
      ? (historicalVatStatus === "VAT"
          ? Math.round(newSubtotalCents / 1.12) - Math.round(Math.round(newSubtotalCents / 1.12) * 0.20)
          : newSubtotalCents - Math.round(newSubtotalCents * 0.20))
      : newSubtotalCents;
    const clampedBaseDiscount = Math.min(oldBreakdown.baseDiscountCents, Math.max(0, maxBaseAllowance));

    const recomputed = computeScPwdTotals({
      subtotalCents: newSubtotalCents,
      vatStatus: historicalVatStatus,
      applyScPwd: Boolean(tx.sc_pwd_id),
      baseDiscountCents: clampedBaseDiscount,
    });
    const newVatExemptCents = recomputed.vatExemptCents;
    const newVatAmountCents = recomputed.vatAmountCents;
    const newDiscountTotalCents = recomputed.discountTotalCents;
    const newTotalCents = Math.max(0, recomputed.totalCents);
    const totalDiffCents = Math.max(0, tx.total_cents - newTotalCents);

    const newCashReceivedCents = tx.payment_type === "CASH"
      ? Math.max(0, (tx.cash_received_cents ?? tx.total_cents) - totalDiffCents)
      : tx.cash_received_cents;

    await db.runAsync(
      `UPDATE transactions
       SET subtotal_cents = ?, total_cents = ?, vat_exempt_cents = ?, vat_amount_cents = ?, discount_total_cents = ?,
           cash_received_cents = ?, updated_at = ?
       WHERE id = ?`,
      [newSubtotalCents, newTotalCents, newVatExemptCents, newVatAmountCents, newDiscountTotalCents, newCashReceivedCents, now, params.transactionId]
    );

    if (totalDiffCents > 0 && tx.sale_date) {
      const refundMetaKey = `daily_refunded_cents_${tx.sale_date}`;
      const prevRef = Number((await metaGet(db, refundMetaKey)) ?? "0");
      const nextRef = (Number.isFinite(prevRef) ? prevRef : 0) + totalDiffCents;
      await metaSet(db, refundMetaKey, String(nextRef));
    }

    if (tx.payment_type === "CASH" && tx.sale_date && tx.sale_date !== today && totalDiffCents > 0) {
      await db.runAsync(
        `INSERT INTO expenses(amount_cents, category, description, expense_date, from_drawer, created_at)
         VALUES (?, 'REFUND_PAYOUT', ?, ?, 1, ?)`,
        [
          totalDiffCents,
          `Cash payout for cross-day refund on receipt #${params.transactionId} item #${params.itemId}`,
          today,
          now,
        ]
      );
    }

    auditQueue.push({
      eventType: "REFUND",
      details: `tx_id=${params.transactionId} item_id=${params.itemId} refund_qty=${effectiveQty} refund_cents=${totalDiffCents} payment_type=${tx.payment_type}`,
    });

    // Update item refunded_qty
    await db.runAsync(
      `UPDATE transaction_items
       SET refunded_qty = ?
       WHERE id = ?`,
      [newItemRefundedQty, params.itemId]
    );

    // 4. Restore stock
    await db.runAsync(
      `INSERT INTO inventory_movements(
        product_id, type, qty_delta, ref_transaction_id, note, datetime, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        item.product_id,
        "VOID_RETURN",
        effectiveQty,
        params.transactionId,
        params.reason ?? "Partial item refund",
        now,
        now,
      ]
    );

    await db.runAsync(
      `UPDATE products
       SET current_stock = CASE
             WHEN track_stock = 1 THEN current_stock + ?
             ELSE current_stock
           END,
           updated_at = ?
       WHERE id = ?`,
      [effectiveQty, now, item.product_id]
    );

    // 5. Adjust Utang balance if applicable
    if (tx.payment_type === "UTANG" && tx.customer_id !== null) {
      if (tx.utang_paid_cents > newTotalCents) {
        const overpaymentCents = tx.utang_paid_cents - newTotalCents;
        // Clamp the receipt's utang_paid_cents to new total
        await db.runAsync(
          `UPDATE transactions
           SET utang_paid_cents = ?, utang_paid_at = ?, updated_at = ?
           WHERE id = ?`,
          [newTotalCents, now, now, params.transactionId]
        );

        // Check if customer has other unpaid UTANG transactions to absorb this overpayment
        const otherUnpaid = await db.getAllAsync<{ id: number; total_cents: number; utang_paid_cents: number | null }>(
          `SELECT id, total_cents, utang_paid_cents FROM transactions
           WHERE customer_id = ? AND payment_type = 'UTANG' AND status = 'COMPLETED'
             AND id != ? AND (total_cents - IFNULL(utang_paid_cents, 0)) > 0
           ORDER BY datetime ASC, id ASC`,
          [tx.customer_id, params.transactionId]
        );

        let rem = overpaymentCents;
        for (const other of otherUnpaid) {
          if (rem <= 0) break;
          const remainingDue = other.total_cents - (other.utang_paid_cents ?? 0);
          const applyHere = Math.min(rem, remainingDue);
          const nextPaid = (other.utang_paid_cents ?? 0) + applyHere;
          await db.runAsync(
            `UPDATE transactions
             SET utang_paid_cents = ?,
                 utang_paid_at = CASE WHEN ? >= total_cents THEN ? ELSE utang_paid_at END,
                 updated_at = ?
             WHERE id = ?`,
            [nextPaid, nextPaid, now, now, other.id]
          );
          await db.runAsync(
            `INSERT INTO utang_payments(customer_id, transaction_id, amount_cents, payment_type, cashless_ref, datetime, note, created_at)
             VALUES (?, ?, ?, 'CREDIT_TRANSFER', NULL, ?, ?, ?)`,
            [
              tx.customer_id,
              other.id,
              applyHere,
              now,
              `Refund credit transfer from receipt #${params.transactionId} item #${params.itemId}`,
              now,
            ]
          );
          rem -= applyHere;
        }

        // If no more debt exists to absorb the overpayment, record drawer refund for cash payout on local today
        if (rem > 0) {
          await db.runAsync(
            `INSERT INTO expenses(amount_cents, category, description, expense_date, from_drawer, created_at)
             VALUES (?, 'REFUND_PAYOUT', ?, ?, 1, ?)`,
            [rem, `Refund cash payout for returned utang item #${params.itemId}`, today, now]
          );
        }

        auditQueue.push({
          eventType: "UTANG_REFUND_CREDIT",
          details: `customer_id=${tx.customer_id} tx_id=${params.transactionId} credit_cents=${overpaymentCents} reallocated_cents=${overpaymentCents - rem} cash_refund_cents=${rem}`,
        });
      }
      await syncCustomerBalance(db, tx.customer_id);
    }
    return auditQueue;
  });

  if (auditEvents.length > 0) {
    await runSerialized(async () => {
      for (const ev of auditEvents) {
        await logAuditEvent(ev.eventType, ev.details, "cashier", db);
      }
    });
  }
}