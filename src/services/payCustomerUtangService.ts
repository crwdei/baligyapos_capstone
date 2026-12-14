import { syncCustomerBalance, getCustomer } from "../infra/customerRepo";
import { DB, runInTx, runSerialized } from "../infra/db";
import { assertDateNotRolledBack, formatDateKeyLocal } from "../infra/dateGuard";
import { isDayClosed } from "../infra/dailyClosingRepo";
import { logAuditEvent } from "../utils/auditLog";

export async function payCustomerUtangOldestFirstAtomic(
  db: DB,
  params: {
    customerId: number;
    amountCents: number;
    paymentType: "CASH" | "CASHLESS";
    cashlessRef?: string | null;
    note?: string | null;
    clientId?: string | null;
  }
): Promise<{
  ok: true;
  remainingCustomerBalanceCents: number;
  allocations: Array<{ transactionId: number; paidCents: number }>;
  actuallyAllocatedCents: number;
  unallocatedCents: number;
}> {
  // FIX 1: Math.floor → Math.round — consistent with checkoutService.ts
  const amount = Math.round(params.amountCents);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Amount must be > 0");
  }
  const cleanClientId = params.clientId?.trim() || null;

  const txOut = await runInTx(db, async () => {
    if (cleanClientId) {
      const prefix = `${cleanClientId}-`;
      const upperBound = `${cleanClientId}.`;
      const existingPayments = await db.getAllAsync<{
        transaction_id: number;
        amount_cents: number;
      }>(
        `SELECT transaction_id, amount_cents
         FROM utang_payments
         WHERE client_id >= ? AND client_id < ?
           AND SUBSTR(client_id, 1, LENGTH(?)) = ?
           AND LENGTH(client_id) > LENGTH(?)
           AND SUBSTR(client_id, LENGTH(?) + 1) NOT GLOB '*[^0-9]*'`,
        [prefix, upperBound, prefix, prefix, prefix, prefix]
      );
      if (existingPayments.length > 0) {
        const cust = await getCustomer(db, params.customerId);
        const totalPaid = existingPayments.reduce((s, p) => s + p.amount_cents, 0);
        return {
          wasDuplicate: true,
          res: {
            ok: true as const,
            remainingCustomerBalanceCents: cust?.balance_cents ?? 0,
            allocations: existingPayments.map((p) => ({
              transactionId: p.transaction_id,
              paidCents: p.amount_cents,
            })),
            actuallyAllocatedCents: totalPaid,
            unallocatedCents: 0,
          },
        };
      }
    }

    const txDate = new Date();
    const now = txDate.toISOString();
    const today = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    if (await isDayClosed(db, today)) {
      throw new Error("Hindi na maaaring magbayad ng utang ngayong araw dahil naka-Z-Reading na. Subukan muli bukas.");
    }

    const cust = await getCustomer(db, params.customerId);
    if (!cust) throw new Error("Customer not found");

    const balance = cust.balance_cents ?? 0;

    // FIX 2: balance <= 0 no longer hard-throws — receipts query is the real guard.
    // Balance can drift to 0 while unpaid receipts still exist.
    if (balance <= 0) {
      console.warn(
        `[payCustomerUtang] balance is ${balance} for customer ${params.customerId} — checking receipts anyway`
      );
    }

    // FIX 3: amount > balance no longer hard-throws — consistent with utangPaymentService.ts.
    // Receipt-level remaining is the correct guard; customer balance can drift out of sync.
    if (amount > balance) {
      console.warn(
        `[payCustomerUtang] amount ${amount} > balance ${balance} for customer ${params.customerId} — allowing, receipt-level remaining is the real guard`
      );
    }

    // oldest first, only UTANG, not voided, not fully paid
    const receipts = await db.getAllAsync<{
      id: number;
      total_cents: number;
      utang_paid_cents: number | null;
    }>(
      `
      SELECT id, total_cents, utang_paid_cents
      FROM transactions
      WHERE customer_id = ?
        AND payment_type = 'UTANG'
        AND status = 'COMPLETED'
        AND (total_cents - IFNULL(utang_paid_cents,0)) > 0
      ORDER BY datetime ASC, id ASC
      `,
      [params.customerId]
    );

    if (receipts.length === 0) {
      throw new Error("No unpaid UTANG receipts found for this customer");
    }

    const totalRemainingDebt = receipts.reduce(
      (sum, r) => sum + Math.max(0, r.total_cents - (r.utang_paid_cents ?? 0)),
      0
    );

    if (amount > totalRemainingDebt) {
      throw new Error(
        `Payment (₱${(amount / 100).toFixed(2)}) exceeds total unpaid utang (₱${(totalRemainingDebt / 100).toFixed(2)})`
      );
    }

    let remainingToAllocate = amount;
    const allocations: Array<{ transactionId: number; paidCents: number }> = [];

    for (const r of receipts) {
      if (remainingToAllocate <= 0) break;

      const alreadyPaid = r.utang_paid_cents ?? 0;
      const remainingReceipt = r.total_cents - alreadyPaid;
      if (remainingReceipt <= 0) continue;

      const payHere = Math.min(remainingToAllocate, remainingReceipt);
      const paymentClientId = cleanClientId ? `${cleanClientId}-${r.id}` : null;

      // insert payment row tied to THIS receipt
      await db.runAsync(
        `INSERT INTO utang_payments(customer_id, transaction_id, amount_cents, payment_type, cashless_ref, datetime, note, created_at, client_id)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [params.customerId, r.id, payHere, params.paymentType, params.cashlessRef ?? null, now, params.note ?? null, now, paymentClientId]
      );

      const newPaid = alreadyPaid + payHere;

      await db.runAsync(
        `UPDATE transactions
         SET utang_paid_cents = ?,
             utang_paid_at = CASE WHEN ? >= total_cents THEN ? ELSE utang_paid_at END,
             updated_at = ?
         WHERE id = ?`,
        [newPaid, newPaid, now, now, r.id]
      );

      allocations.push({ transactionId: r.id, paidCents: payHere });
      remainingToAllocate -= payHere;
    }

    // reduce customer balance by what was actually allocated, not the full requested amount
    const actuallyAllocated = amount - remainingToAllocate;
    if (actuallyAllocated > 0) {
      await syncCustomerBalance(db, params.customerId);
    }

    const updated = await getCustomer(db, params.customerId);
    const newBalance = updated?.balance_cents ?? 0;

    return {
      wasDuplicate: false,
      res: {
        ok: true as const,
        remainingCustomerBalanceCents: newBalance,
        allocations,
        actuallyAllocatedCents: actuallyAllocated,
        unallocatedCents: remainingToAllocate,
      },
    };
  });

  if (!txOut.wasDuplicate && txOut.res.actuallyAllocatedCents > 0) {
    await runSerialized(() =>
      logAuditEvent(
        "UTANG_PAYMENT",
        `customer_id=${params.customerId} amount_cents=${txOut.res.actuallyAllocatedCents} payment_type=${params.paymentType}`,
        "cashier",
        db
      )
    );
  }

  return txOut.res;
}