import { todayKeyLocal } from "../infra/dateGuard";
import { DB } from "../infra/db";
import { isTodayClosed } from "./dailyClosingService";
import {
  addExpense,
  deleteExpense,
  ExpenseCategory,
  ExpenseGroup,
  getTotalExpensesCents,
  getDrawerExpensesCents,
  listExpensesByDate,
  listPastExpenseGroups,
  updateExpense,
} from "../infra/expenseRepo";

function parseAmountPesosToCents(
  raw: string
): { ok: true; cents: number } | { ok: false; error: string } {
  const cleaned = String(raw ?? "").trim().replace(/,/g, "");
  if (!cleaned) {
    return { ok: false, error: "Amount is required." };
  }
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) {
    return { ok: false, error: "Amount must be a valid positive number." };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ok: false, error: "Amount must be greater than zero." };
  }
  if (parsed > 1_000_000) {
    return { ok: false, error: "Amount seems too large. Please check." };
  }
  const cents = Math.round(parsed * 100);
  if (!Number.isFinite(cents) || cents <= 0) {
    return { ok: false, error: "Amount must be at least ₱0.01." };
  }
  return { ok: true, cents };
}

function formatDomainExpenseError(e: unknown, fallback: string): string {
  const msg = (e as any)?.message ? String((e as any).message) : "";
  if (
    msg.includes("Z-Reading") ||
    msg.includes("closed") ||
    msg.includes("not found") ||
    msg.includes("date appears incorrect") ||
    msg.includes("Amount must be") ||
    msg.includes("Cannot update expense") ||
    msg.includes("Cannot delete expense")
  ) {
    return msg;
  }
  return fallback;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type AddExpenseInput = {
  amountPesos: string;        // raw string from input field e.g. "12.50"
  category: ExpenseCategory;
  description: string;        // empty string is fine, will be stored as null
  fromDrawer?: boolean;       // whether paid from cash drawer
  clientId?: string | null;
};

export type EditExpenseInput = {
  id: number;
  amountPesos: string;
  category: ExpenseCategory;
  description: string;
  fromDrawer?: boolean;
};

export type AddExpenseResult =
  | { ok: true; id: number }
  | { ok: false; error: string };

// ─── Service Functions ────────────────────────────────────────────────────────

export async function addExpenseToday(
  db: DB,
  input: AddExpenseInput
): Promise<AddExpenseResult> {
  const cleanClientId = input.clientId?.trim() || null;
  if (!cleanClientId && (await isTodayClosed(db))) {
    return { ok: false, error: "Hindi na maaaring magdagdag ng gastusin dahil naka-Z-Reading na ang araw." };
  }

  const parsedAmount = parseAmountPesosToCents(input.amountPesos);
  if (!parsedAmount.ok) {
    return parsedAmount;
  }

  // ── Validate category ──
  if (!input.category) {
    return { ok: false, error: "Please select a category." };
  }

  const amount_cents = parsedAmount.cents;
  const description = input.description.trim() || null;
  const expense_date = todayKeyLocal();
  const from_drawer = input.fromDrawer !== false ? 1 : 0;

  try {
    const id = await addExpense(db, {
      amount_cents,
      category: input.category,
      description,
      expense_date,
      from_drawer,
      clientId: cleanClientId,
    });
    return { ok: true, id };
  } catch (e) {
    console.error("addExpenseToday error:", e);
    return { ok: false, error: formatDomainExpenseError(e, "Failed to save expense. Please try again.") };
  }
}

export async function editExpenseToday(
  db: DB,
  input: EditExpenseInput
): Promise<AddExpenseResult> {
  if (await isTodayClosed(db)) {
    return { ok: false, error: "Hindi na maaaring baguhin ang gastusin dahil naka-Z-Reading na ang araw." };
  }

  const parsedAmount = parseAmountPesosToCents(input.amountPesos);
  if (!parsedAmount.ok) {
    return parsedAmount;
  }

  if (!input.category) {
    return { ok: false, error: "Category is required." };
  }

  const amount_cents = parsedAmount.cents;
  const description = input.description.trim() || null;
  const from_drawer = input.fromDrawer !== false ? 1 : 0;

  try {
    await updateExpense(db, input.id, {
      amount_cents,
      category: input.category,
      description,
      from_drawer,
    });
    return { ok: true, id: input.id };
  } catch (e) {
    console.error("editExpenseToday error:", e);
    return { ok: false, error: formatDomainExpenseError(e, "Failed to update expense. Please try again.") };
  }
}

export async function removeExpense(
  db: DB,
  id: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await deleteExpense(db, id);
    return { ok: true };
  } catch (e) {
    console.error("removeExpense error:", e);
    return { ok: false, error: formatDomainExpenseError(e, "Failed to delete expense. Please try again.") };
  }
}

export async function getTodayExpenses(db: DB) {
  const today = todayKeyLocal();
  const [items, totalCents] = await Promise.all([
    listExpensesByDate(db, today),
    getTotalExpensesCents(db, today),
  ]);
  return { items, totalCents };
}

export async function getTodayExpensesTotalCents(db: DB): Promise<number> {
  return getTotalExpensesCents(db, todayKeyLocal());
}

export async function getTodayDrawerExpensesTotalCents(db: DB): Promise<number> {
  return getDrawerExpensesCents(db, todayKeyLocal());
}

export async function getPastExpenseGroups(db: DB): Promise<ExpenseGroup[]> {
  return listPastExpenseGroups(db, 7);
}