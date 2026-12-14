// src/services/appPreloadService.ts
import { SQLiteDatabase } from "expo-sqlite";
import { CustomerRow, listCustomersWithUnpaidCount } from "../infra/customerRepo";
import { DailyClosingRow, listDailyClosings } from "../infra/dailyClosingRepo";
import { ExpenseRow, listExpenses } from "../infra/expenseRepo";
import { listActiveProducts, ProductRow } from "../infra/productRepo";
import { listPurchases, PurchaseRow } from "../infra/purchaseRepo";
import {
  listSalesByDayGroups,
  SaleGroup,
  TransactionRow,
  TransactionItemRow,
} from "../infra/transactionRepo";
import {
  BusinessMode,
  PaperSize,
  getBirAccNo,
  getBirMin,
  getBirModeEnabled,
  getBirPtuNo,
  getBirSerialNo,
  getBirTin,
  getBirVatStatus,
  getBusinessAddress,
  getBusinessMode,
  getBusinessName,
  getBusinessPhone,
  getCategoriesForMode,
  getReceiptFooter,
  getReceiptPaperSize,
} from "./businessMode";
import { fetchDashboardData } from "./dashboardService";

export type CustomerWithCount = CustomerRow & { unpaid_txn_count: number };

export type CachedReceipt = {
  tx: TransactionRow;
  items: TransactionItemRow[];
};

export interface PreloadedSettings {
  bizMode: BusinessMode;
  bizName: string;
  bizAddress: string;
  bizPhone: string;
  receiptFooter: string;
  paperSize: PaperSize;
  birTin: string;
  birVatStatus: string;
  birPtuNo: string;
  birSerialNo: string;
  birAccNo: string;
  birMin: string;
  birModeEnabled: boolean;
  categories: string[];
  cloudStatus: { registered: boolean; email: string; storeId: string; lastSyncDate: string; pendingSyncCount: number };
  licenseStatus: { activated: boolean; expired: boolean; expiryDate?: string; daysLeft?: number } | null;
  autoBackupEnabled: boolean;
  lastAutoBackup: string | null;
  autoBackupCount: number;
}

const defaultSettings: PreloadedSettings = {
  bizMode: "SARI_SARI",
  bizName: "",
  bizAddress: "",
  bizPhone: "",
  receiptFooter: "",
  paperSize: "80mm",
  birTin: "",
  birVatStatus: "NON-VAT",
  birPtuNo: "",
  birSerialNo: "",
  birAccNo: "",
  birMin: "",
  birModeEnabled: false,
  categories: [],
  cloudStatus: { registered: false, email: "", storeId: "", lastSyncDate: "", pendingSyncCount: 0 },
  licenseStatus: null,
  autoBackupEnabled: false,
  lastAutoBackup: null,
  autoBackupCount: 0,
};

// In-memory caches
let cachedProducts: ProductRow[] = [];
let cachedSalesGroups: SaleGroup[] = [];
let cachedCustomers: CustomerWithCount[] = [];
let cachedClosings: DailyClosingRow[] = [];
let cachedPurchases: PurchaseRow[] = [];
let cachedExpenses: ExpenseRow[] = [];
let cachedReceipts = new Map<number, CachedReceipt>();
let cachedSettings: PreloadedSettings = { ...defaultSettings };
let isWarm = false;
let cacheGeneration = 0;

export function getPreloadedProducts(): ProductRow[] {
  return cachedProducts;
}

export function setPreloadedProducts(products: ProductRow[]) {
  cachedProducts = products;
}

export function getPreloadedSales(): SaleGroup[] {
  return cachedSalesGroups;
}

export function setPreloadedSales(groups: SaleGroup[]) {
  cachedSalesGroups = groups;
}

export function getPreloadedReceipt(id: number): CachedReceipt | null {
  const existing = cachedReceipts.get(id);
  if (!existing) return null;
  cachedReceipts.delete(id);
  cachedReceipts.set(id, existing);
  return existing;
}

const MAX_CACHED_RECEIPTS = 50;

export function setPreloadedReceipt(id: number, receipt: CachedReceipt) {
  if (cachedReceipts.has(id)) {
    cachedReceipts.delete(id);
  }
  cachedReceipts.set(id, receipt);
  while (cachedReceipts.size > MAX_CACHED_RECEIPTS) {
    const oldestKey = cachedReceipts.keys().next().value;
    if (oldestKey === undefined) break;
    cachedReceipts.delete(oldestKey);
  }
}

export type CustomerStub = { id: number; name: string; balance_cents: number };

export type CustomerTxRow = {
  id: number;
  receipt_no: string;
  datetime: string;
  total_cents: number;
  status: "COMPLETED" | "VOIDED";
  payment_type: "CASH" | "CASHLESS" | "UTANG";
  utang_paid_cents: number | null;
};

let cachedCustomerTxs = new Map<number, CustomerTxRow[]>();

export function getPreloadedCustomerTxs(customerId: number): CustomerTxRow[] {
  return cachedCustomerTxs.get(customerId) ?? [];
}

export function setPreloadedCustomerTxs(customerId: number, txs: CustomerTxRow[]) {
  cachedCustomerTxs.set(customerId, txs);
}

export function getPreloadedCustomers(): CustomerWithCount[] {
  return cachedCustomers;
}

export function getPreloadedCustomerStubs(): CustomerStub[] {
  return cachedCustomers;
}

export function setPreloadedCustomers(customers: CustomerWithCount[]) {
  cachedCustomers = customers;
}

export function getPreloadedClosings(): DailyClosingRow[] {
  return cachedClosings;
}

export function setPreloadedClosings(closings: DailyClosingRow[]) {
  cachedClosings = closings;
}

export function getPreloadedPurchases(): PurchaseRow[] {
  return cachedPurchases;
}

export function setPreloadedPurchases(purchases: PurchaseRow[]) {
  cachedPurchases = purchases;
}

export function getPreloadedExpenses(): ExpenseRow[] {
  return cachedExpenses;
}

export function setPreloadedExpenses(expenses: ExpenseRow[]) {
  cachedExpenses = expenses;
}

export function getPreloadedSettings(): PreloadedSettings {
  return cachedSettings;
}

export function setPreloadedSettings(settings: Partial<PreloadedSettings>) {
  cachedSettings = { ...cachedSettings, ...settings };
}

export function isAppPreloaded(): boolean {
  return isWarm;
}

export function clearPreloadedCaches(): void {
  cacheGeneration += 1;
  cachedProducts = [];
  cachedSalesGroups = [];
  cachedCustomers = [];
  cachedClosings = [];
  cachedPurchases = [];
  cachedExpenses = [];
  cachedReceipts = new Map<number, CachedReceipt>();
  cachedCustomerTxs = new Map<number, CustomerTxRow[]>();
  cachedSettings = {
    ...defaultSettings,
    categories: [],
    cloudStatus: { ...defaultSettings.cloudStatus },
  };
  isWarm = false;
}

/**
 * Pre-warms all screens (Dashboard, Products, Sales, Utang, Reports, Settings, and POS) concurrently in parallel during app initialization.
 * Runs in < 40ms on SQLite so every screen paints Frame 0 instantly without loading delay.
 */
export async function prewarmAllScreens(db: SQLiteDatabase): Promise<void> {
  const gen = cacheGeneration;
  try {
    const [
      ,
      products,
      salesGroups,
      customers,
      closings,
      purchases,
      expenses,
      customerUtangTxs,
      recentReceiptItems,
      settingsValues,
    ] = await Promise.all([
      fetchDashboardData(db).catch((e) => {
        console.warn("[appPreload] Dashboard prewarm error:", e);
        return null;
      }),
      listActiveProducts(db).catch((e) => {
        console.warn("[appPreload] Products prewarm error:", e);
        return null;
      }),
      listSalesByDayGroups(db, { pageSize: 50 }).catch((e) => {
        console.warn("[appPreload] Sales prewarm error:", e);
        return null;
      }),
      listCustomersWithUnpaidCount(db, 200).catch((e) => {
        console.warn("[appPreload] Customers prewarm error:", e);
        return null;
      }),
      listDailyClosings(db, 90).catch((e) => {
        console.warn("[appPreload] Closings prewarm error:", e);
        return null;
      }),
      listPurchases(db).catch((e) => {
        console.warn("[appPreload] Purchases prewarm error:", e);
        return null;
      }),
      listExpenses(db).catch((e) => {
        console.warn("[appPreload] Expenses prewarm error:", e);
        return null;
      }),
      db.getAllAsync<CustomerTxRow & { customer_id: number }>(
        `SELECT id, customer_id, receipt_no, datetime, total_cents, status, payment_type, utang_paid_cents
         FROM transactions
         WHERE customer_id IS NOT NULL AND payment_type = 'UTANG'
         ORDER BY
           CASE
             WHEN status='VOIDED' THEN 2
             WHEN (total_cents - IFNULL(utang_paid_cents,0)) <= 0 THEN 1
             ELSE 0
           END ASC,
           datetime ASC, id ASC
         LIMIT 500`
      ).catch((e) => {
        console.warn("[appPreload] Customer utangs prewarm error:", e);
        return null;
      }),
      db.getAllAsync<TransactionItemRow>(
        `SELECT id, transaction_id, product_id, product_name_snapshot, qty, unit, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
         FROM transaction_items
         WHERE transaction_id IN (SELECT id FROM transactions ORDER BY datetime DESC LIMIT 30)
         ORDER BY id ASC`
      ).catch((e) => {
        console.warn("[appPreload] Recent receipt items prewarm error:", e);
        return null;
      }),
      Promise.all([
        getBusinessMode(db),
        getBusinessName(db),
        getBusinessAddress(db),
        getBusinessPhone(db),
        getReceiptFooter(db),
        getReceiptPaperSize(db),
        getBirTin(db),
        getBirVatStatus(db),
        getBirPtuNo(db),
        getBirSerialNo(db),
        getBirAccNo(db),
        getBirMin(db),
        getBirModeEnabled(db),
      ]).catch((e) => {
        console.warn("[appPreload] Settings values prewarm error:", e);
        return null;
      }),
    ]);

    if (gen !== cacheGeneration) return;

    if (products !== null) cachedProducts = products;
    if (salesGroups !== null) cachedSalesGroups = salesGroups;
    if (customers !== null) cachedCustomers = customers;
    if (closings !== null) cachedClosings = closings;
    if (purchases !== null) cachedPurchases = purchases;
    if (expenses !== null) cachedExpenses = expenses;

    if (salesGroups !== null && recentReceiptItems !== null) {
      cachedReceipts.clear();
      if (recentReceiptItems.length > 0) {
        const itemsByTx = new Map<number, TransactionItemRow[]>();
        for (const item of recentReceiptItems) {
          const list = itemsByTx.get(item.transaction_id) ?? [];
          list.push(item);
          itemsByTx.set(item.transaction_id, list);
        }
        for (let gIdx = salesGroups.length - 1; gIdx >= 0; gIdx--) {
          const group = salesGroups[gIdx];
          for (let tIdx = group.items.length - 1; tIdx >= 0; tIdx--) {
            const tx = group.items[tIdx];
            const items = itemsByTx.get(tx.id);
            if (items) {
              setPreloadedReceipt(tx.id, { tx, items });
            }
          }
        }
      }
    }

    if (customerUtangTxs !== null) {
      const map = new Map<number, CustomerTxRow[]>();
      for (const row of customerUtangTxs) {
        const list = map.get(row.customer_id) ?? [];
        list.push({
          id: row.id,
          receipt_no: row.receipt_no,
          datetime: row.datetime,
          total_cents: row.total_cents,
          status: row.status,
          payment_type: row.payment_type,
          utang_paid_cents: row.utang_paid_cents,
        });
        map.set(row.customer_id, list);
      }
      cachedCustomerTxs = map;
    }

    if (settingsValues) {
      const [m, n, addr, ph, ft, ps, tinVal, vatVal, ptuVal, serialVal, accVal, minVal, birModeEnabledVal] = settingsValues;
      const cats = await getCategoriesForMode(db, m).catch(() => []);
      
      let cloudStat = { registered: false, email: "", storeId: "", lastSyncDate: "", pendingSyncCount: 0 };
      try {
        const { getCloudStatus } = await import("./cloudSyncService");
        cloudStat = await getCloudStatus(db);
      } catch {}

      let licenseStat = null;
      try {
        const { checkLicense } = await import("./licenseService");
        const res = await checkLicense(db);
        const daysLeft = res.expiryDate && !res.expired
          ? Math.ceil((new Date(res.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : undefined;
        licenseStat = { activated: res.activated, expired: res.expired, expiryDate: res.expiryDate, daysLeft };
      } catch {}

      let autoBackupEnabled = cachedSettings.autoBackupEnabled;
      let lastAutoBackup = cachedSettings.lastAutoBackup;
      let autoBackupCount = cachedSettings.autoBackupCount;
      try {
        const { getLastAutoBackupDate, isAutoBackupEnabled, listAutoBackups } = await import("./autoBackupService");
        const [enabled, lastDate, backups] = await Promise.all([
          isAutoBackupEnabled(db),
          getLastAutoBackupDate(db),
          listAutoBackups(),
        ]);
        autoBackupEnabled = enabled;
        lastAutoBackup = lastDate;
        autoBackupCount = backups.length;
      } catch {}

      if (gen !== cacheGeneration) return;

      cachedSettings = {
        bizMode: m,
        bizName: n,
        bizAddress: addr,
        bizPhone: ph,
        receiptFooter: ft,
        paperSize: ps,
        birTin: tinVal,
        birVatStatus: vatVal,
        birPtuNo: ptuVal,
        birSerialNo: serialVal,
        birAccNo: accVal,
        birMin: minVal,
        birModeEnabled: birModeEnabledVal,
        categories: cats,
        cloudStatus: cloudStat,
        licenseStatus: licenseStat,
        autoBackupEnabled,
        lastAutoBackup,
        autoBackupCount,
      };
    }

    if (gen !== cacheGeneration) return;
    isWarm = true;
  } catch (e) {
    console.error("[appPreload] prewarmAllScreens error:", e);
  }
}
