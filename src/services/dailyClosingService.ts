// src/services/dailyClosingService.ts
import { isDayClosed, sumUtangPaymentsForDate } from "../infra/dailyClosingRepo";
import { assertDateNotRolledBack, formatDateKeyLocal, todayKeyLocal } from "../infra/dateGuard";
import { DB, runInTx, runSerialized } from "../infra/db";
import { getTotalExpensesCents, getDrawerExpensesCents, linkExpensesToClosing } from "../infra/expenseRepo";
import { logAuditEvent } from "../utils/auditLog";

export { isDayClosed };

async function sumInt(db: DB, sql: string, params: any[] = []) {
  const row = await db.getFirstAsync<{ s: number }>(sql, params);
  return row?.s ?? 0;
}

async function countInt(db: DB, sql: string, params: any[] = []) {
  const row = await db.getFirstAsync<{ c: number }>(sql, params);
  return row?.c ?? 0;
}

export async function closeToday(
  db: DB,
  params: {
    actualCashCents: number;
    openingFloatCents: number;
    closedBy: string;
  }
) {
  if (!Number.isFinite(params.actualCashCents) || params.actualCashCents < 0) {
    throw new Error("Invalid actual cash amount");
  }
  if (!Number.isFinite(params.openingFloatCents) || params.openingFloatCents < 0) {
    throw new Error("Invalid opening float amount");
  }
  const actualCashCents = Math.round(params.actualCashCents);
  const openingFloatCents = Math.round(params.openingFloatCents);

  const closingResult = await runInTx(db, async () => {
    const txDate = new Date();
    const now = txDate.toISOString();
    const closingDate = formatDateKeyLocal(txDate);

    await assertDateNotRolledBack(db, txDate);

    // 🚫 Block double close
    const existing = await db.getFirstAsync<{ id: number }>(
      "SELECT id FROM daily_closings WHERE closing_date = ?",
      [closingDate]
    );
    if (existing) {
      throw new Error("Already closed today.");
    }

    // 🚫 Block chronological rollback closing (preserves monotonic BIR AGT continuity)
    const laterClosing = await db.getFirstAsync<{ closing_date: string }>(
      "SELECT closing_date FROM daily_closings WHERE closing_date > ? ORDER BY closing_date DESC LIMIT 1",
      [closingDate]
    );
    if (laterClosing) {
      throw new Error(
        `Cannot close ${closingDate}: a later day (${laterClosing.closing_date}) is already closed. Please check your phone's date & time.`
      );
    }

    // 🚫 Block closing if a checkout is in progress (race condition guard)
    const tenSecondsAgo = new Date(txDate.getTime() - 10000).toISOString();
    const recentTx = await db.getFirstAsync<{ id: number; datetime: string }>(
      `SELECT id, datetime FROM transactions
       WHERE sale_date = ?
       AND datetime > ?
       ORDER BY datetime DESC LIMIT 1`,
      [closingDate, tenSecondsAgo]
    );
    if (recentTx) {
      throw new Error(
        "A sale was just completed. Please wait 10 seconds and try closing again."
      );
    }

    // 📊 Totals (sales)
    const totalSalesCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(total_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED' AND sale_date = ?`,
      [closingDate]
    );

    const totalDiscountCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(discount_total_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED' AND sale_date = ?`,
      [closingDate]
    );

    const totalVatExemptCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(vat_exempt_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED' AND sale_date = ?`,
      [closingDate]
    );

    const grossSalesCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(subtotal_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED' AND sale_date = ?`,
      [closingDate]
    );

    const totalCashCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(total_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED'
       AND payment_type='CASH'
       AND sale_date = ?`,
      [closingDate]
    );

    const totalCashlessCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(total_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED'
       AND payment_type='CASHLESS'
       AND sale_date = ?`,
      [closingDate]
    );

    const totalUtangCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(total_cents),0) AS s
       FROM transactions
       WHERE status='COMPLETED'
       AND payment_type='UTANG'
       AND sale_date = ?`,
      [closingDate]
    );

    const transactionCount = await countInt(
      db,
      `SELECT COUNT(*) AS c
       FROM transactions
       WHERE status='COMPLETED' AND sale_date = ?`,
      [closingDate]
    );

    const voidCount = await countInt(
      db,
      `SELECT COUNT(*) AS c
       FROM transactions
       WHERE status='VOIDED' AND sale_date = ?`,
      [closingDate]
    );

    // ✅ Uses fixed version from dailyClosingRepo — joins through
    // transactions.sale_date to avoid UTC timezone mismatch at UTC+8
    const utangPaymentsCents = await sumUtangPaymentsForDate(db, closingDate, "CASH");
    const utangPaymentsCashlessCents = await sumUtangPaymentsForDate(db, closingDate, "CASHLESS");

    // 💸 Today's expenses
    const totalExpensesCents = await getTotalExpensesCents(db, closingDate);
    const drawerExpensesCents = await getDrawerExpensesCents(db, closingDate);

    // 📉 Today's shrinkage (loss from damaged/expired products)
    const [y, m, d] = closingDate.split("-").map(Number);
    const startLocal = new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
    const endLocal = new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();

    const totalShrinkageCents = await sumInt(
      db,
      `SELECT COALESCE(SUM(total_loss_cents),0) AS s
       FROM shrinkage_logs
       WHERE datetime >= ? AND datetime <= ?`,
      [startLocal, endLocal]
    );

    // Expected cash = opening float + cash sales + utang payments - drawer expenses
    const expectedCashCents =
      openingFloatCents + totalCashCents + utangPaymentsCents - drawerExpensesCents;

    const differenceCents = actualCashCents - expectedCashCents;

    // Fetch and calculate AGT snapshots for the Z-Reading record
    const agtRow = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='accumulated_grand_total_cents'"
    );
    const newAgt = Number(agtRow?.value ?? "0");

    // To ensure strict BIR continuity, opening AGT must equal the previous day's closing AGT.
    const lastClosing = await db.getFirstAsync<{ new_agt_cents: number }>(
      "SELECT new_agt_cents FROM daily_closings WHERE closing_date < ? ORDER BY closing_date DESC, id DESC LIMIT 1",
      [closingDate]
    );

    let oldAgt = 0;
    if (lastClosing) {
      oldAgt = lastClosing.new_agt_cents;
    } else {
      // First day of POS operation: include same-day item refunds tracked in daily_refunded_cents
      // because refundTransactionItem lowers transactions.total_cents without lowering non-resettable AGT.
      const totalGrossSalesCents = await sumInt(
        db,
        `SELECT COALESCE(SUM(total_cents),0) AS s
         FROM transactions
         WHERE sale_date = ?`,
        [closingDate]
      );
      const refundRow = await db.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key = ?",
        [`daily_refunded_cents_${closingDate}`]
      );
      const parsedRef = Number(refundRow?.value ?? "0");
      const safeTodayRefundedCents = Number.isFinite(parsedRef) ? Math.max(0, parsedRef) : 0;
      oldAgt = Math.max(newAgt - (totalGrossSalesCents + safeTodayRefundedCents), 0);
    }

    // Increment Z-counter (non-resettable BIR requirement)
    const zCounterRaw = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='z_reading_counter'"
    );
    const zCounter = Number(zCounterRaw?.value ?? "0") + 1;
    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ["z_reading_counter", String(zCounter)]
    );

    const res = await db.runAsync(
      `INSERT INTO daily_closings(
        closing_date,
        total_sales_cents,
        total_cash_cents,
        total_cashless_cents,
        total_utang_cents,
        total_discount_cents,
        transaction_count,
        void_count,
        opening_float_cents,
        expected_cash_cents,
        actual_cash_cents,
        difference_cents,
        closed_by,
        closed_at,
        utang_payments_cents,
        utang_payments_cashless_cents,
        total_expenses_cents,
        total_shrinkage_cents,
        old_agt_cents,
        new_agt_cents,
        total_vat_exempt_cents,
        z_counter,
        drawer_expenses_cents,
        gross_sales_cents
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        closingDate,
        totalSalesCents,
        totalCashCents,
        totalCashlessCents,
        totalUtangCents,
        totalDiscountCents,
        transactionCount,
        voidCount,
        openingFloatCents,
        expectedCashCents,
        actualCashCents,
        differenceCents,
        params.closedBy || "OWNER",
        now,
        utangPaymentsCents,
        utangPaymentsCashlessCents,
        totalExpensesCents,
        totalShrinkageCents,
        oldAgt,
        newAgt,
        totalVatExemptCents,
        zCounter,
        drawerExpensesCents,
        grossSalesCents,
      ]
    );

    const closingId = res.lastInsertRowId;

    // 🔗 Link today's expenses to this closing record
    await linkExpensesToClosing(db, closingDate, closingId);

    return {
      closingId,
      closingDate,
      zeroSalesWarning: transactionCount === 0,
      totals: {
        totalSalesCents,
        grossSalesCents,
        totalCashCents,
        totalCashlessCents,
        totalUtangCents,
        totalDiscountCents,
        totalVatExemptCents,
        transactionCount,
        voidCount,
        openingFloatCents,
        utangPaymentsCents,
        utangPaymentsCashlessCents,
        totalExpensesCents,
        drawerExpensesCents,
        totalShrinkageCents,
        expectedCashCents,
        actualCashCents,
        differenceCents,
        zCounter,
      },
    };
  });

  // ✅ BIR: log Z-reading completion post-commit (never spoils if SAVEPOINT rolls back)
  await runSerialized(() =>
    logAuditEvent(
      "Z_CLOSE",
      `date=${closingResult.closingDate} closingId=${closingResult.closingId} transactions=${closingResult.totals.transactionCount} gross=${closingResult.totals.grossSalesCents} net=${closingResult.totals.totalSalesCents}`,
      "cashier",
      db
    )
  );

  // Fire-and-forget cloud sync post-commit (never inside runInTx savepoint)
  (async () => {
    try {
      const autoSync = await db.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key='cloud_auto_sync'"
      );
      if (autoSync?.value === "1") {
        const { syncClosingData, syncGlobalData } = await import("./cloudSyncService");
        const { uploadBackupToCloud } = await import("./cloudBackupService");

        syncClosingData(db, closingResult.closingDate)
          .then(() => syncGlobalData(db).catch(e => console.warn("[cloudSync] Global data sync failed:", e)))
          .then(() => uploadBackupToCloud(db).catch(e => console.warn("[cloudSync] Auto-backup failed:", e)))
          .catch(async (e) => {
            console.warn("[cloudSync] Auto-sync failed (non-blocking):", e);
            try {
              await runSerialized(async () => {
                const existing = await db.getFirstAsync<{ value: string }>(
                  "SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'"
                );
                const dates = existing?.value ? existing.value.split(",").filter(Boolean) : [];
                if (!dates.includes(closingResult.closingDate)) {
                  dates.push(closingResult.closingDate);
                  await db.runAsync(
                    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    ["cloud_pending_sync_dates", dates.join(",")]
                  );
                }
              });
            } catch { /* meta write failure is non-critical */ }
          });
      }
    } catch { /* sync failure never affects closing */ }
  })();

  return closingResult;
}

// Check if today is already closed
export async function isTodayClosed(db: DB): Promise<boolean> {
  return isDayClosed(db, todayKeyLocal());
}

