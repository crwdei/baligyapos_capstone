import { DB, runInTx } from "./db";
import { assertDateNotRolledBack, formatDateKeyLocal } from "./dateGuard";
import { isDayClosed } from "./dailyClosingRepo";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ExpenseCategory =
  | "Utilities"
  | "Supplies"
  | "Salaries"
  | "Maintenance"
  | "Other"
  | "REFUND_PAYOUT";

export const SYSTEM_REFUND_PAYOUT_CATEGORY = "REFUND_PAYOUT";

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "Utilities",
  "Supplies",
  "Salaries",
  "Maintenance",
  "Other",
];

async function enqueueExpensePendingSyncDate(db: DB, date: string): Promise<void> {
  const storeRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='store_id'"
  );
  if (!storeRow?.value) return;
  const existing = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'"
  );
  const dates = existing?.value ? existing.value.split(",").filter(Boolean) : [];
  if (!dates.includes(date)) {
    dates.push(date);
    await db.runAsync(
      "INSERT INTO app_meta(key,value) VALUES('cloud_pending_sync_dates', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [dates.join(",")]
    );
  }
}

export type ExpenseRow = {
  id: number;
  amount_cents: number;
  category: ExpenseCategory;
  description: string | null;
  expense_date: string; // 'YYYY-MM-DD'
  closing_id: number | null;
  created_at: string;
  from_drawer: number; // 0 or 1
  client_id?: string | null;
};

// ─── Queries ─────────────────────────────────────────────────────────────────

export async function listExpensesByDate(
  db: DB,
  date: string // 'YYYY-MM-DD'
): Promise<ExpenseRow[]> {
  return db.getAllAsync<ExpenseRow>(
    `SELECT id, amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id
     FROM expenses
     WHERE expense_date = ? AND COALESCE(category, '') != ?
     ORDER BY created_at DESC`,
    [date, SYSTEM_REFUND_PAYOUT_CATEGORY]
  );
}

export async function getTotalExpensesCents(
  db: DB,
  date: string // 'YYYY-MM-DD'
): Promise<number> {
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total
     FROM expenses
     WHERE expense_date = ? AND COALESCE(category, '') != ?`,
    [date, SYSTEM_REFUND_PAYOUT_CATEGORY]
  );
  return row?.total ?? 0;
}

export async function getDrawerExpensesCents(
  db: DB,
  date: string // 'YYYY-MM-DD'
): Promise<number> {
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total
     FROM expenses
     WHERE expense_date = ? AND from_drawer = 1`,
    [date]
  );
  return row?.total ?? 0;
}

export async function getExpenseById(
  db: DB,
  id: number
): Promise<ExpenseRow | null> {
  return db.getFirstAsync<ExpenseRow>(
    `SELECT id, amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id
     FROM expenses
     WHERE id = ?`,
    [id]
  );
}

export async function addExpense(
  db: DB,
  data: {
    amount_cents: number;
    category: ExpenseCategory;
    description: string | null;
    expense_date: string;
    from_drawer: number;
    clientId?: string | null;
  }
): Promise<number> {
  const amountCents = Math.round(data.amount_cents);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error("Amount must be greater than zero.");
  }
  const cleanClientId = data.clientId?.trim() || null;

  try {
    return await runInTx(db, async () => {
      if (cleanClientId) {
        const existing = await db.getFirstAsync<{ id: number }>(
          "SELECT id FROM expenses WHERE client_id = ?",
          [cleanClientId]
        );
        if (existing) {
          return existing.id;
        }
      }

      const txDate = new Date();
      const now = txDate.toISOString();
      const today = formatDateKeyLocal(txDate);

      await assertDateNotRolledBack(db, txDate);

      if (
        (await isDayClosed(db, data.expense_date)) ||
        (data.expense_date !== today && (await isDayClosed(db, today)))
      ) {
        throw new Error(
          "Hindi na maaaring magdagdag ng gastusin dahil naka-Z-Reading na ang araw."
        );
      }

      const result = await db.runAsync(
        `INSERT INTO expenses (amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          amountCents,
          data.category,
          data.description,
          data.expense_date,
          now,
          data.from_drawer,
          cleanClientId,
        ]
      );
      return result.lastInsertRowId;
    });
  } catch (err: any) {
    if (
      cleanClientId &&
      (err?.message?.includes("UNIQUE") || err?.message?.includes("constraint failed"))
    ) {
      const existing = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM expenses WHERE client_id = ?",
        [cleanClientId]
      );
      if (existing) {
        return existing.id;
      }
    }
    throw err;
  }
}

export async function deleteExpense(
  db: DB,
  id: number
): Promise<void> {
  await runInTx(db, async () => {
    const txDate = new Date();
    const today = formatDateKeyLocal(txDate);
    await assertDateNotRolledBack(db, txDate);

    const row = await db.getFirstAsync<{ id: number; category: string; expense_date: string; closing_id: number | null }>(
      "SELECT id, category, expense_date, closing_id FROM expenses WHERE id = ?",
      [id]
    );
    if (!row) {
      throw new Error("Cannot delete expense: expense not found.");
    }
    if (row.category === SYSTEM_REFUND_PAYOUT_CATEGORY) {
      throw new Error("System refund cash payouts cannot be deleted.");
    }
    if (
      row.closing_id !== null ||
      (await isDayClosed(db, row.expense_date)) ||
      (await isDayClosed(db, today))
    ) {
      throw new Error("Cannot delete expense: the day has already been closed.");
    }

    const result = await db.runAsync(
      "DELETE FROM expenses WHERE id = ? AND closing_id IS NULL",
      [id]
    );
    if (result.changes === 0) {
      throw new Error("Cannot delete expense: either it doesn't exist or it has already been closed.");
    }
    await enqueueExpensePendingSyncDate(db, row.expense_date);
  });
}

export async function updateExpense(
  db: DB,
  id: number,
  data: {
    amount_cents: number;
    category: string;
    description: string | null;
    from_drawer: number;
  }
): Promise<void> {
  const amountCents = Math.round(data.amount_cents);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error("Amount must be greater than zero.");
  }

  await runInTx(db, async () => {
    const txDate = new Date();
    const today = formatDateKeyLocal(txDate);
    await assertDateNotRolledBack(db, txDate);

    const row = await db.getFirstAsync<{ id: number; category: string; expense_date: string; closing_id: number | null }>(
      "SELECT id, category, expense_date, closing_id FROM expenses WHERE id = ?",
      [id]
    );
    if (!row) {
      throw new Error("Cannot update expense: expense not found.");
    }
    if (row.category === SYSTEM_REFUND_PAYOUT_CATEGORY) {
      throw new Error("System refund cash payouts cannot be edited.");
    }
    if (
      row.closing_id !== null ||
      (await isDayClosed(db, row.expense_date)) ||
      (await isDayClosed(db, today))
    ) {
      throw new Error("Cannot update expense: the day has already been closed.");
    }

    const now = txDate.toISOString();
    const result = await db.runAsync(
      `UPDATE expenses
       SET amount_cents = ?, category = ?, description = ?, from_drawer = ?, updated_at = ?
       WHERE id = ? AND closing_id IS NULL`,
      [amountCents, data.category, data.description, data.from_drawer, now, id]
    );
    if (result.changes === 0) {
      throw new Error("Cannot update expense: either it doesn't exist or it has already been closed.");
    }
  });
}

export async function linkExpensesToClosing(
  db: DB,
  date: string, // 'YYYY-MM-DD'
  closingId: number
): Promise<void> {
  await db.runAsync(
    `UPDATE expenses SET closing_id = ? WHERE expense_date = ? AND closing_id IS NULL`,
    [closingId, date]
  );
}

export async function listExpensesByClosing(
  db: DB,
  closingId: number
): Promise<ExpenseRow[]> {
  return db.getAllAsync<ExpenseRow>(
    `SELECT id, amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id
     FROM expenses
     WHERE closing_id = ? AND COALESCE(category, '') != ?
     ORDER BY created_at DESC`,
    [closingId, SYSTEM_REFUND_PAYOUT_CATEGORY]
  );
  
}
export type ExpenseGroup = {
  closing_date: string;
  total_cents: number;
  items: ExpenseRow[];
};

export async function listPastExpenseGroups(
  db: DB,
  limitDays: number = 7
): Promise<ExpenseGroup[]> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - limitDays);
  const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;

  const today = new Date();
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  // Get all past expenses (not today, only closed ones)
  const rows = await db.getAllAsync<ExpenseRow>(
    `SELECT id, amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id
     FROM expenses
     WHERE expense_date >= ? AND expense_date < ? AND closing_id IS NOT NULL AND COALESCE(category, '') != ?
     ORDER BY expense_date DESC, created_at DESC`,
    [cutoffDate, todayDate, SYSTEM_REFUND_PAYOUT_CATEGORY]
  );

  // Group by date
  const map = new Map<string, ExpenseRow[]>();
  for (const row of rows) {
    const key = row.expense_date;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(row);
  }

  return Array.from(map.entries()).map(([closing_date, items]) => ({
    closing_date,
    total_cents: items.reduce((s, r) => s + r.amount_cents, 0),
    items,
  }));
}

export async function listExpenses(
  db: DB,
  opts?: { from?: string; to?: string }
): Promise<ExpenseRow[]> {
  const cols = "id, amount_cents, category, description, expense_date, closing_id, created_at, from_drawer, client_id";
  if (opts?.from && opts?.to) {
    return db.getAllAsync<ExpenseRow>(
      `SELECT ${cols} FROM expenses
       WHERE expense_date >= ? AND expense_date <= ? AND COALESCE(category, '') != ?
       ORDER BY expense_date DESC, created_at DESC`,
      [opts.from, opts.to, SYSTEM_REFUND_PAYOUT_CATEGORY]
    );
  }
  if (opts?.from) {
    return db.getAllAsync<ExpenseRow>(
      `SELECT ${cols} FROM expenses
       WHERE expense_date >= ? AND COALESCE(category, '') != ?
       ORDER BY expense_date DESC, created_at DESC`,
      [opts.from, SYSTEM_REFUND_PAYOUT_CATEGORY]
    );
  }
  return db.getAllAsync<ExpenseRow>(
    `SELECT ${cols} FROM expenses WHERE COALESCE(category, '') != ? ORDER BY expense_date DESC, created_at DESC`,
    [SYSTEM_REFUND_PAYOUT_CATEGORY]
  );
}