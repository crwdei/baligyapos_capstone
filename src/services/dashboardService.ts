// src/services/dashboardService.ts
import { SQLiteDatabase } from "expo-sqlite";
import { BusinessMode, getBusinessDisplayName, getBusinessMode } from "./businessMode";
import { getTodayDrawerExpensesTotalCents } from "./expenseService";

export interface DashStats {
  todaySalesCents: number;
  todayTxCount: number;
  todayPhysicalCashInCents: number;
  todayCashlessInCents: number;
  totalUtangCents: number;
  utangCustomerCount: number;
  lowStockCount: number;
  totalProducts: number;
  todayExpensesCents: number;
}

export interface DashboardData {
  stats: DashStats;
  bizMode: BusinessMode;
  displayName: string;
}

export const defaultStats: DashStats = {
  todaySalesCents: 0,
  todayTxCount: 0,
  todayPhysicalCashInCents: 0,
  todayCashlessInCents: 0,
  totalUtangCents: 0,
  utangCustomerCount: 0,
  lowStockCount: 0,
  totalProducts: 0,
  todayExpensesCents: 0,
};

let memoryCache: DashboardData = {
  stats: { ...defaultStats },
  bizMode: "SARI_SARI",
  displayName: "",
};

let hasPreloaded = false;

function getTodayDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDashboardCache(): DashboardData {
  return memoryCache;
}

export function isDashboardPreloaded(): boolean {
  return hasPreloaded;
}

export function resetDashboardCache(): void {
  memoryCache = {
    stats: { ...defaultStats },
    bizMode: "SARI_SARI",
    displayName: "",
  };
  hasPreloaded = false;
}

export async function fetchDashboardData(db: SQLiteDatabase): Promise<DashboardData> {
  const today = getTodayDate();
  const [y, m, d] = today.split("-").map(Number);
  const startLocal = new Date(y, m - 1, d, 0, 0, 0, 0);
  const endLocal = new Date(y, m - 1, d, 23, 59, 59, 999);

  const [
    mode,
    name,
    todayRow,
    cashSalesRow,
    cashlessSalesRow,
    utangPaymentsRow,
    utangRow,
    stockRow,
    expensesCents
  ] = await Promise.all([
    getBusinessMode(db),
    getBusinessDisplayName(db),
    db.getFirstAsync<{ total: number; cnt: number }>(
      `SELECT COALESCE(SUM(total_cents),0) AS total, COUNT(*) AS cnt
       FROM transactions WHERE sale_date = ? AND status = 'COMPLETED'`, [today]
    ),
    db.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(total_cents),0) AS total
       FROM transactions 
       WHERE sale_date = ? AND status = 'COMPLETED' AND payment_type = 'CASH'`, [today]
    ),
    db.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(total_cents),0) AS total
       FROM transactions 
       WHERE sale_date = ? AND status = 'COMPLETED' AND payment_type = 'CASHLESS'`, [today]
    ),
    db.getFirstAsync<{ cash_total: number; cashless_total: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_type = 'CASH' THEN amount_cents ELSE 0 END), 0) AS cash_total,
         COALESCE(SUM(CASE WHEN payment_type = 'CASHLESS' THEN amount_cents ELSE 0 END), 0) AS cashless_total
       FROM utang_payments
       WHERE datetime >= ? AND datetime <= ?`, [startLocal.toISOString(), endLocal.toISOString()]
    ),
    db.getFirstAsync<{ total: number; cnt: number }>(
      `SELECT COALESCE(SUM(balance_cents),0) AS total, COUNT(*) AS cnt
       FROM customers WHERE balance_cents > 0`
    ),
    db.getFirstAsync<{ low: number; total: number }>(
      `SELECT
         SUM(CASE WHEN track_stock=1 AND current_stock <= reorder_level THEN 1 ELSE 0 END) AS low,
         COUNT(*) AS total
       FROM products WHERE is_active = 1`
    ),
    getTodayDrawerExpensesTotalCents(db),
  ]);

  const newStats: DashStats = {
    todaySalesCents: todayRow?.total ?? 0,
    todayTxCount: todayRow?.cnt ?? 0,
    todayPhysicalCashInCents: (cashSalesRow?.total ?? 0) + (utangPaymentsRow?.cash_total ?? 0),
    todayCashlessInCents: (cashlessSalesRow?.total ?? 0) + (utangPaymentsRow?.cashless_total ?? 0),
    totalUtangCents: utangRow?.total ?? 0,
    utangCustomerCount: utangRow?.cnt ?? 0,
    lowStockCount: stockRow?.low ?? 0,
    totalProducts: stockRow?.total ?? 0,
    todayExpensesCents: expensesCents,
  };

  memoryCache = {
    stats: newStats,
    bizMode: mode,
    displayName: name,
  };

  hasPreloaded = true;
  return memoryCache;
}
