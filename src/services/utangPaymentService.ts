import { syncCustomerBalance, getCustomer } from "../infra/customerRepo";
import { DB, runInTx, runSerialized } from "../infra/db";
import { assertDateNotRolledBack, formatDateKeyLocal } from "../infra/dateGuard";
import { isDayClosed } from "../infra/dailyClosingRepo";
import { logAuditEvent } from "../utils/auditLog";

export async function payUtangForTransactionAtomic(
  db: DB,
  params: {
    transactionId: number;
    amountCents: number;
    paymentType: "CASH" | "CASHLESS";
    cashlessRef?: string | null;
    note?: string | null;
    clientId?: string | null;
  }
): Promise<{ ok: true; remainingCents: number }> {
  // FIX: use Math.round instead of Math.floor to stay consistent with
  // checkoutService. Math.floor(99.9) = 99 instead of the correct 100.
  const amount = Math.round(params.amountCents);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Amount must be > 0");
  }
  const cleanClientId = params.clientId?.trim() || null;

  const txOut = await runInTx(db, async () => {
    if (cleanClientId) {
      const existing = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM utang_payments WHERE client_id = ?",
        [cleanClientId]
      );
      if (existing) {
        const currentTx = await db.getFirstAsync<{ total_cents: number; utang_paid_cents: number | null }>(
          "SELECT total_cents, utang_paid_cents FROM transactions WHERE id = ?",
          [params.transactionId]
        );
        const rem = (currentTx?.total_cents ?? 0) - (currentTx?.utang_paid_cents ?? 0);
        return {
          wasDuplicate: true,
          customerId: 0,
          res: { ok: true as const, remainingCents: Math.max(0, rem) },
        };
      }
    }

    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    // Cash collected on a day whose Z-report is already final would be missing from
    // that day's expected-cash formula, so the close can never be reconciled.
    if (await isDayClosed(db, today)) {
      throw new Error("Hindi maaaring magbayad ng utang dahil naka-Z-Reading na ang araw.");
    }

    const tx = await db.getFirstAsync<{
      id: number;
      payment_type: "CASH" | "CASHLESS" | "UTANG";
      status: "COMPLETED" | "VOIDED";
      total_cents: number;
      customer_id: number | null;
      utang_paid_cents: number | null;
    }>(
      `SELECT id, payment_type, status, total_cents, customer_id, utang_paid_cents
       FROM transactions
       WHERE id = ?`,
      [params.transactionId]
    );

    if (!tx) throw new Error("Transaction not found");
    if (tx.status === "VOIDED") throw new Error("Cannot pay a VOIDED receipt");
    if (tx.payment_type !== "UTANG") throw new Error("This receipt is not UTANG");
    if (!tx.customer_id) throw new Error("UTANG receipt has no customer_id");

    const alreadyPaid = tx.utang_paid_cents ?? 0;
    const remaining = tx.total_cents - alreadyPaid;

    if (remaining <= 0) {
      throw new Error("This UTANG is already fully paid");
    }

    if (amount > remaining) {
      throw new Error(
        `Payment (${amount}) is greater than remaining utang for this receipt (${remaining})`
      );
    }

    const cust = await getCustomer(db, tx.customer_id);
    if (!cust) throw new Error("Customer not found");

    if (amount > cust.balance_cents) {
      console.warn(
        `[payUtangForTransactionAtomic] balance mismatch: payment amount (${amount}) ` +
        `> customer balance_cents (${cust.balance_cents}) for customer ${tx.customer_id}. ` +
        `Allowing payment — receipt-level remaining check passed.`
      );
    }

    // Insert payment record tied to this specific receipt
    await db.runAsync(
      `INSERT INTO utang_payments(customer_id, transaction_id, amount_cents, payment_type, cashless_ref, datetime, note, created_at, client_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [tx.customer_id, tx.id, amount, params.paymentType, params.cashlessRef ?? null, now, params.note ?? null, now, cleanClientId]
    );

    // Update receipt-level paid tracking
    const newPaid = alreadyPaid + amount;
    await db.runAsync(
      `UPDATE transactions
       SET utang_paid_cents = ?,
           utang_paid_at = CASE WHEN ? >= total_cents THEN ? ELSE utang_paid_at END,
           updated_at = ?
       WHERE id = ?`,
      [newPaid, newPaid, now, now, tx.id]
    );

    // Reduce the customer's overall balance
    await syncCustomerBalance(db, tx.customer_id);

    const remainingCents = Math.max(tx.total_cents - newPaid, 0);
    return {
      wasDuplicate: false,
      customerId: tx.customer_id,
      res: { ok: true as const, remainingCents },
    };
  });

  if (!txOut.wasDuplicate) {
    await runSerialized(() =>
      logAuditEvent(
        "UTANG_PAYMENT",
        `customer_id=${txOut.customerId} tx_id=${params.transactionId} amount_cents=${amount} payment_type=${params.paymentType}`,
        "cashier",
        db
      )
    );
  }

  return txOut.res;
}