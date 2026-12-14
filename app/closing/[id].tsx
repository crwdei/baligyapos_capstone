import * as FileSystem from "expo-file-system/legacy";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { InteractionManager, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDailyClosingById, sumUtangPaymentsForDate, DailyClosingRow } from "../../src/infra/dailyClosingRepo";
import { getDb } from "../../src/infra/db";
import { getPreloadedClosings, getPreloadedSettings } from "../../src/services/appPreloadService";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportClosingPdf } from "../../src/services/closingPdf";
import { printZReading } from "../../src/services/receiptService";
import { exportEJournalByClosing } from "../../src/services/eJournalService";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function areClosingsEqual(a: DailyClosingRow | null, b: DailyClosingRow | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.closing_date === b.closing_date &&
    a.total_sales_cents === b.total_sales_cents &&
    a.total_cash_cents === b.total_cash_cents &&
    a.total_cashless_cents === b.total_cashless_cents &&
    a.total_utang_cents === b.total_utang_cents &&
    a.total_discount_cents === b.total_discount_cents &&
    a.actual_cash_cents === b.actual_cash_cents &&
    a.difference_cents === b.difference_cents &&
    a.expected_cash_cents === b.expected_cash_cents &&
    a.opening_float_cents === b.opening_float_cents &&
    a.total_expenses_cents === b.total_expenses_cents &&
    a.total_shrinkage_cents === b.total_shrinkage_cents &&
    a.drawer_expenses_cents === b.drawer_expenses_cents &&
    a.utang_payments_cents === b.utang_payments_cents &&
    a.utang_payments_cashless_cents === b.utang_payments_cashless_cents &&
    a.total_vat_exempt_cents === b.total_vat_exempt_cents &&
    a.transaction_count === b.transaction_count &&
    a.void_count === b.void_count
  );
}

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

function prettyClosedAt(iso: string) {
  try {
    return new Date(iso).toLocaleString("en-PH");
  } catch {
    return iso;
  }
}

function toInt(n: any, fallback = 0) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

function formatDate(ymd: string) {
  try {
    const d = new Date(ymd + "T00:00:00");
    return d.toLocaleDateString("en-PH", {
      weekday: "long", month: "long", day: "numeric", year: "numeric",
    });
  } catch {
    return ymd;
  }
}

// ─── Sub-components ───────────────────────────────────────────
function SectionHeader({ title, subtitle, styles: propStyles }: { title: string; subtitle?: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return (
    <View style={{ marginBottom: 8, marginTop: 4 }}>
      <Text style={styles.sectionHeader}>{title}</Text>
      {subtitle && <Text style={styles.sectionSubtitle}>{subtitle}</Text>}
    </View>
  );
}

function DataCard({ children, styles: propStyles }: { children: React.ReactNode; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <View style={styles.dataCard}>{children}</View>;
}

function DataRow({
  label,
  value,
  valueColor,
  bold,
  subtle,
  indent,
  theme: propTheme,
  styles: propStyles,
}: {
  label: string;
  value: string;
  valueColor?: string;
  bold?: boolean;
  subtle?: boolean;
  indent?: boolean;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  return (
    <View style={styles.dataRow}>
      <Text
        style={[
          styles.dataLabel,
          subtle && { color: theme.muted },
          indent && { paddingLeft: 12, color: theme.muted },
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          styles.dataValue,
          bold && { color: theme.text, fontWeight: "900", fontSize: 16 },
          valueColor ? { color: valueColor } : {},
          subtle && { color: theme.muted },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

function Divider({ styles: propStyles }: { styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <View style={styles.divider} />;
}

// A highlighted summary row — used for the most important numbers
function HeroRow({ label, value, valueColor, styles: propStyles }: { label: string; value: string; valueColor?: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return (
    <View style={[styles.heroRow, valueColor && { borderColor: valueColor + "33", backgroundColor: valueColor + "0D" }]}>
      <Text style={styles.heroLabel}>{label}</Text>
      <Text style={[styles.heroValue, valueColor && { color: valueColor }]}>{value}</Text>
    </View>
  );
}

// Payment breakdown pill row
function PayBreakdown({ cash, cashless, utang, theme: propTheme, styles: propStyles }: { cash: number; cashless: number; utang: number; theme?: any; styles?: any }) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const total = cash + cashless + utang;
  if (total === 0) return null;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  return (
    <View style={styles.payBreakdown}>
      {cash > 0 && (
        <View style={[styles.payPill, { backgroundColor: "#22C55E18", borderColor: "#22C55E44" }]}>
          <Text style={[styles.payPillText, { color: "#22C55E" }]}>
            Cash {pct(cash)}%
          </Text>
        </View>
      )}
      {cashless > 0 && (
        <View style={[styles.payPill, { backgroundColor: theme.primary + "18", borderColor: theme.primary + "44" }]}>
          <Text style={[styles.payPillText, { color: theme.primary }]}>
            Cashless {pct(cashless)}%
          </Text>
        </View>
      )}
      {utang > 0 && (
        <View style={[styles.payPill, { backgroundColor: "#F8717118", borderColor: "#F8717144" }]}>
          <Text style={[styles.payPillText, { color: "#F87171" }]}>
            Credit {pct(utang)}%
          </Text>
        </View>
      )}
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────
export default function ClosingDetails() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();

  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();
  const [confirmVisible, setConfirmVisible] = useState(false);

  const closingId = Number(id);
  const isValidId = Boolean(id && Number.isInteger(closingId) && closingId > 0);

  const settings = getPreloadedSettings();
  const [businessName, setBusinessName] = useState(() => settings.bizName || "Tindahan");
  const [row, setRow] = useState<DailyClosingRow | null>(() => {
    if (!isValidId) return null;
    return getPreloadedClosings().find((c) => c.id === closingId) ?? null;
  });
  const rowRef = useRef(row);
  rowRef.current = row;

  const [utangPaymentsCents, setUtangPaymentsCents] = useState(() => row?.utang_payments_cents ?? 0);
  const utangPaymentsCentsRef = useRef(utangPaymentsCents);
  utangPaymentsCentsRef.current = utangPaymentsCents;

  const [drawerExpensesCents, setDrawerExpensesCents] = useState(() => row?.drawer_expenses_cents ?? 0);
  const drawerExpensesCentsRef = useRef(drawerExpensesCents);
  drawerExpensesCentsRef.current = drawerExpensesCents;

  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const [notFound, setNotFound] = useState(() => !isValidId);
  const [exporting, setExporting] = useState(false);
  const [printingZ, setPrintingZ] = useState(false);
  const [exportingEJournal, setExportingEJournal] = useState(false);
  const exportingRef = useRef(false);

  async function handleExportEJournal() {
    if (exportingEJournal) return;
    setExportingEJournal(true);
    try {
      await exportEJournalByClosing(closingId);
    } catch (e: any) {
      showAlert("Export Failed", e?.message ?? String(e), "danger");
    } finally {
      setExportingEJournal(false);
    }
  }

  async function handlePrintZ() {
    if (printingZ) return;
    setPrintingZ(true);
    try {
      await printZReading(closingId);
    } catch (e: any) {
      showAlert("Print Failed", e?.message ?? String(e), "danger");
    } finally {
      setPrintingZ(false);
    }
  }

  const [topProducts, setTopProducts] = useState<{ name: string; qty: number; unit: string; sales: number }[]>([]);
  const [avgSalesCents, setAvgSalesCents] = useState<number | null>(null);

  useEffect(() => {
    if (!isValidId) {
      setNotFound(true);
      setDetailsLoaded(true);
      return;
    }
    let alive = true;

    // 450ms + InteractionManager ensures native transition has completely come to a dead stop
    const timer = setTimeout(() => {
      InteractionManager.runAfterInteractions(async () => {
        if (!alive) return;
        try {
          const db = await getDb();
          const [name, r, drawerExpRow] = await Promise.all([
            getBusinessDisplayName(db),
            getDailyClosingById(db, closingId),
            db.getFirstAsync<{ total: number }>(
              "SELECT COALESCE(SUM(amount_cents), 0) AS total FROM expenses WHERE closing_id = ? AND from_drawer = 1",
              [closingId]
            ),
          ]);
          if (!alive) return;
          if (name) setBusinessName(name);
          if (!r) {
            setRow(null);
            setNotFound(true);
            setDetailsLoaded(true);
            return;
          }
          setNotFound(false);
          if (!areClosingsEqual(rowRef.current, r)) {
            setRow(r);
          }
          const dTotal = drawerExpRow?.total ?? 0;
          if (dTotal !== drawerExpensesCentsRef.current) {
            setDrawerExpensesCents(dTotal);
          }

          if (r.closing_date) {
            const [up, tp, avgRow] = await Promise.all([
              sumUtangPaymentsForDate(db, r.closing_date),
              db.getAllAsync<{ name: string; qty: number; unit: string; sales: number }>(
                `SELECT ti.product_name_snapshot AS name,
                        SUM(ti.qty - COALESCE(ti.refunded_qty, 0)) AS qty,
                        ti.unit AS unit,
                        SUM((ti.qty - COALESCE(ti.refunded_qty, 0)) * ti.unit_price_cents) AS sales
                 FROM transaction_items ti
                 JOIN transactions t ON t.id = ti.transaction_id
                 WHERE t.sale_date = ? AND t.status = 'COMPLETED'
                 GROUP BY ti.product_name_snapshot, ti.unit
                 HAVING qty > 0
                 ORDER BY qty DESC LIMIT 5`,
                [r.closing_date]
              ),
              db.getFirstAsync<{ avg_sales: number; cnt: number }>(
                `SELECT AVG(total_sales_cents) AS avg_sales, COUNT(*) AS cnt
                 FROM (SELECT total_sales_cents FROM daily_closings
                       WHERE closing_date != ?
                       ORDER BY closing_date DESC LIMIT 7)`,
                [r.closing_date]
              ),
            ]);
            if (!alive) return;
            if (up !== utangPaymentsCentsRef.current) {
              setUtangPaymentsCents(up);
            }
            setTopProducts(tp);
            if (avgRow && avgRow.cnt > 0) setAvgSalesCents(Math.round(avgRow.avg_sales));
          } else {
            setUtangPaymentsCents(0);
          }
          if (alive) setDetailsLoaded(true);
        } catch (e) {
          console.warn("[ClosingDetails] load failed:", e);
          if (alive) setDetailsLoaded(true);
        }
      });
    }, 450);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [closingId, isValidId]);

  const openingFloatCents = useMemo(() => toInt(row?.opening_float_cents ?? 0, 0), [row]);

  // Use the expected_cash_cents stored at close time
  const expectedCashCents = useMemo(() => {
    if (!row) return 0;
    return toInt(row.expected_cash_cents);
  }, [row]);

  if (!isValidId) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: theme.sub, fontSize: 16, fontWeight: "700", marginBottom: 14 }}>Invalid closing.</Text>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [
            { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: theme.primary },
            pressed && { opacity: 0.75 },
          ]}
        >
          <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  async function handleExportClick() {
    if (!row || exporting || exportingRef.current) return;
    setConfirmVisible(true);
  }

  async function handleExport(format: "csv" | "pdf") {
    setConfirmVisible(false);
    if (!row || exporting || exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      let exportUtangPaymentsCents = utangPaymentsCents;
      let exportDrawerExpensesCents = drawerExpensesCents;
      let exportTopProducts = topProducts;
      if (!detailsLoaded && row.closing_date) {
        const db = await getDb();
        const [up, drawerExpRow, tp] = await Promise.all([
          sumUtangPaymentsForDate(db, row.closing_date),
          db.getFirstAsync<{ total: number }>(
            "SELECT COALESCE(SUM(amount_cents), 0) AS total FROM expenses WHERE closing_id = ? AND from_drawer = 1",
            [row.id]
          ),
          db.getAllAsync<{ name: string; qty: number; unit: string; sales: number }>(
            `SELECT ti.product_name_snapshot AS name,
                    SUM(ti.qty - COALESCE(ti.refunded_qty, 0)) AS qty,
                    ti.unit AS unit,
                    SUM((ti.qty - COALESCE(ti.refunded_qty, 0)) * ti.unit_price_cents) AS sales
             FROM transaction_items ti
             JOIN transactions t ON t.id = ti.transaction_id
             WHERE t.sale_date = ? AND t.status = 'COMPLETED'
             GROUP BY ti.product_name_snapshot, ti.unit
             HAVING qty > 0
             ORDER BY qty DESC LIMIT 5`,
            [row.closing_date]
          ),
        ]);
        exportUtangPaymentsCents = up;
        exportDrawerExpensesCents = drawerExpRow?.total ?? 0;
        exportTopProducts = tp;
        setUtangPaymentsCents(exportUtangPaymentsCents);
        setDrawerExpensesCents(exportDrawerExpensesCents);
        setTopProducts(exportTopProducts);
        setDetailsLoaded(true);
      }

      const payload: any = {
        ...row,
        opening_float_cents: openingFloatCents,
        utang_payments_cents: exportUtangPaymentsCents,
        drawer_expenses_cents: exportDrawerExpensesCents
      };

      if (format === "csv") {
        // Build CSV
        const diff = row.difference_cents;
        const status = diff === 0 ? "Balanced" : diff > 0 ? "Over" : "Short";
        const netProfit = row.total_sales_cents - toInt(row.total_expenses_cents) - toInt(row.total_shrinkage_cents);

        // Helper to escape CSV values + neutralize Excel formulas
        const escapeCsv = (s: string | number) => {
          let str = String(s);
          if (typeof s === "string" && /^[=+\-@\t\r]/.test(str)) {
            str = `'${str}`;
          }
          if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
            return `"${str.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
          }
          return str;
        };

        let csv = "";
        csv += `${escapeCsv(`${businessName} - Daily Closing Report`)}\n`;
        csv += `Date,${row.closing_date}\n`;
        csv += `Closed By,${escapeCsv(row.closed_by)}\n`;
        csv += `Closed At,${escapeCsv(row.closed_at)}\n`;
        csv += "\n";

        csv += "SALES SUMMARY\n";
        csv += "Metric,Amount (PHP)\n";
        csv += `Total Sales,${(row.total_sales_cents / 100).toFixed(2)}\n`;
        csv += `Cash Sales,${(row.total_cash_cents / 100).toFixed(2)}\n`;
        csv += `Cashless Sales,${(row.total_cashless_cents / 100).toFixed(2)}\n`;
        csv += `Credit (Utang),${(row.total_utang_cents / 100).toFixed(2)}\n`;
        csv += `Discounts Given,${(row.total_discount_cents / 100).toFixed(2)}\n`;
        if (row.total_vat_exempt_cents > 0) {
          csv += `VAT Exempt Sales,${(row.total_vat_exempt_cents / 100).toFixed(2)}\n`;
        }
        csv += `Transactions Completed,${row.transaction_count}\n`;
        csv += `Transactions Voided,${row.void_count}\n`;
        csv += "\n";

        csv += "CASH DRAWER CHECK\n";
        csv += "Item,Amount (PHP)\n";
        csv += `Opening Float,${(openingFloatCents / 100).toFixed(2)}\n`;
        csv += `Cash Collected,${(row.total_cash_cents / 100).toFixed(2)}\n`;
        csv += `Utang Payments Received (Cash),${(exportUtangPaymentsCents / 100).toFixed(2)}\n`;
        csv += `− Expenses Paid from Drawer,${(exportDrawerExpensesCents / 100).toFixed(2)}\n`;
        csv += `Expected in Drawer,${(expectedCashCents / 100).toFixed(2)}\n`;
        csv += `Actual Counted,${(row.actual_cash_cents / 100).toFixed(2)}\n`;
        csv += `Difference,${(row.difference_cents / 100).toFixed(2)}\n`;
        csv += `Status,${escapeCsv(status)}\n`;
        csv += "\n";

        csv += "CASHLESS PAYMENTS (DIGITAL)\n";
        csv += "Item,Amount (PHP)\n";
        csv += `Cashless Sales,${(row.total_cashless_cents / 100).toFixed(2)}\n`;
        csv += `Cashless Utang Payments,${(toInt(row.utang_payments_cashless_cents) / 100).toFixed(2)}\n`;
        csv += "\n";

        csv += "PROFITABILITY\n";
        csv += "Metric,Amount (PHP)\n";
        csv += `Total Sales,${(row.total_sales_cents / 100).toFixed(2)}\n`;
        csv += `Total Expenses,${(toInt(row.total_expenses_cents) / 100).toFixed(2)}\n`;
        csv += `Shrinkage Loss,${(toInt(row.total_shrinkage_cents) / 100).toFixed(2)}\n`;
        csv += `Net Profit,${(netProfit / 100).toFixed(2)}\n`;
        csv += "\n";

        if (exportTopProducts.length > 0) {
          csv += "TOP PRODUCTS\n";
          csv += "Rank,Product,Quantity,Unit,Sales (PHP)\n";
          exportTopProducts.forEach((p, i) => {
            csv += `${i + 1},${escapeCsv(p.name)},${p.qty},${escapeCsv(p.unit)},${(p.sales / 100).toFixed(2)}\n`;
          });
        }

        const csvWithBom = "\uFEFF" + csv;
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
        const filename = `${safeName}_Closing_${row.closing_date}_${dateStr}.csv`;
        const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
        if (!baseDir) throw new Error("No writable directory available on this device.");
        const csvUri = `${baseDir}${filename}`;

        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) {
          console.warn("[closingCsv] could not delete old file:", e);
        }

        await FileSystem.writeAsStringAsync(csvUri, csvWithBom, {
          encoding: FileSystem.EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, {
              mimeType: "text/csv",
              dialogTitle: filename,
            });
          } catch (e) {
            console.warn("[closingCsv] Share failed:", e);
          }
        }
      } else {
        await exportClosingPdf({ businessName, row: payload });
      }
    } catch (e: any) {
      showAlert("Export Failed", e?.message ?? "Something went wrong.", "danger");
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  if (!row) {
    if (notFound || detailsLoaded) {
      return (
        <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800", marginBottom: 14 }}>
            Closing report not found.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [
              { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: theme.primary },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>Go Back</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.sub }}>Loading…</Text>
      </View>
    );
  }

  const diff = row.difference_cents;
  const isOver = diff > 0;
  const isShort = diff < 0;
  const diffColor = isOver ? theme.primary : isShort ? "#F87171" : "#22C55E";
  const diffLabel = isOver
    ? `Over by ${money(diff)}`
    : isShort
    ? `Short by ${money(Math.abs(diff))}`
    : "Drawer Balanced";
  const diffExplainer = isOver
    ? "More cash than expected — may be a counting error or unrecorded income."
    : isShort
      ? "Less cash than expected — check for change errors or missing entries."
      : "Actual cash matches what was expected. Great job!";

  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Daily Closing</Text>
        <Pressable
          onPress={handleExportClick}
          disabled={exporting}
          style={({ pressed }) => [styles.exportBtn, { flexDirection: "row", alignItems: "center", gap: 5 }, (pressed || exporting) && { opacity: 0.5 }]}
        >
          <Feather name="upload" size={13} color={theme.primary} />
          <Text style={styles.exportBtnText}>{exporting ? "…" : "Export"}</Text>
        </Pressable>
      </View>

      {/* ── Reopen banner is removed (BIR compliant) ── */}

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* ── Date banner ── */}
        <View style={styles.dateBanner}>
          <Text style={styles.dateBannerDate}>{formatDate(row.closing_date)}</Text>
          <Text style={styles.dateBannerSub}>Closed by {row.closed_by} · {prettyClosedAt(row.closed_at)}</Text>
        </View>


        {/* ── #1: The result — most important thing owner wants to know ── */}
        <View style={[styles.diffBanner, { borderColor: diffColor + "44", backgroundColor: diffColor + "14" }]}>
          <Text style={[styles.diffBannerText, { color: diffColor }]}>{diffLabel}</Text>
          <Text style={[styles.diffBannerSub, { color: diffColor + "cc" }]}>{diffExplainer}</Text>
        </View>

        {/* ── #2: Sales at a glance ── */}
        <SectionHeader
          title="SALES SUMMARY"
          subtitle="What was sold today"
        />
        <DataCard>
          <HeroRow label="Total Sales" value={money(row.total_sales_cents)} />

          <View style={{ height: 10 }} />

          <DataRow label="Cash sales" value={money(row.total_cash_cents)} indent />
          <DataRow label="Cashless sales" value={money(row.total_cashless_cents)} indent />
          <DataRow label="Credit (utang)" value={money(row.total_utang_cents)} indent />
          {row.total_vat_exempt_cents > 0 && (
            <DataRow label="VAT-Exempt sales" value={money(row.total_vat_exempt_cents)} indent />
          )}

          {row.total_discount_cents > 0 && (
            <>
              <Divider />
              <DataRow
                label="Discounts given"
                value={money(row.total_discount_cents)}
                subtle
              />
            </>
          )}

          <Divider />
          <DataRow label="Transactions completed" value={String(row.transaction_count)} />
          {row.void_count > 0 && (
            <DataRow
              label="Transactions voided"
              value={String(row.void_count)}
              valueColor="#F87171"
              subtle
            />
          )}
        </DataCard>

        {/* Payment mix */}
        <PayBreakdown
          cash={row.total_cash_cents}
          cashless={row.total_cashless_cents}
          utang={row.total_utang_cents}
        />
        <View style={{ height: 16 }} />



        {/* ── #3: Cash drawer check — simplified for owner ── */}
        <SectionHeader
          title="CASH DRAWER CHECK"
          subtitle="Was the money right?"
        />
        <DataCard>
          {/* Show the simple story: what went in, what should be there, what was counted */}
          <DataRow label="Opening float (panukli)" value={money(openingFloatCents)} subtle />
          <DataRow label="+ Cash collected" value={money(row.total_cash_cents)} subtle indent />
          {utangPaymentsCents > 0 && (
            <DataRow label="+ Utang payments received" value={money(utangPaymentsCents)} subtle indent />
          )}
          {drawerExpensesCents > 0 && (
            <DataRow label="− Expenses paid from drawer" value={money(drawerExpensesCents)} valueColor="#F87171" indent />
          )}
          <Divider />
          <DataRow label="Expected in drawer" value={money(expectedCashCents)} bold />
          <DataRow label="Actual counted" value={money(row.actual_cash_cents)} bold />
          <Divider />
          <HeroRow
            label={isOver ? "Over" : isShort ? "Short" : "Difference"}
            value={diff === 0 ? "None" : money(Math.abs(diff))}
            valueColor={diffColor}
          />
        </DataCard>



        {/* ── #4: Collections from credit customers ── */}
        {(utangPaymentsCents > 0 || toInt(row.utang_payments_cashless_cents) > 0) && (
          <>
            <SectionHeader
              title="CREDIT COLLECTIONS"
              subtitle="Utang payments received today"
            />
            <DataCard>
              {utangPaymentsCents > 0 && (
                <HeroRow label="Cash Payments" value={money(utangPaymentsCents)} valueColor="#22C55E" />
              )}
              {toInt(row.utang_payments_cashless_cents) > 0 && (
                <>
                  {utangPaymentsCents > 0 && <Divider />}
                  <HeroRow label="Cashless Payments (GCash/Maya)" value={money(toInt(row.utang_payments_cashless_cents))} valueColor={theme.primary} />
                </>
              )}
              <Text style={styles.note}>
                {"These collections are NOT part of today's sales — they are payments for existing credit."}
              </Text>
            </DataCard>
          </>
        )}

        {/* ── Profitability ── */}
        <SectionHeader
          title="PROFITABILITY"
          subtitle="Sales minus today's costs and losses"
        />
        <DataCard>
          <DataRow label="Total Sales" value={money(row.total_sales_cents)} />
          <DataRow label="− Total Expenses" value={money(toInt(row.total_expenses_cents))} valueColor={toInt(row.total_expenses_cents) > 0 ? theme.warn : undefined} />
          {toInt(row.total_shrinkage_cents) > 0 && (
            <DataRow label="− Shrinkage Loss" value={money(toInt(row.total_shrinkage_cents))} valueColor="#F87171" />
          )}
          <Divider />
          <HeroRow
            label="Net Profit"
            value={money(row.total_sales_cents - toInt(row.total_expenses_cents) - toInt(row.total_shrinkage_cents))}
            valueColor={
              row.total_sales_cents - toInt(row.total_expenses_cents) - toInt(row.total_shrinkage_cents) >= 0
                ? "#22C55E"
                : "#F87171"
            }
          />
        </DataCard>

        {/* ── #5: Day vs Average comparison ── */}
        {avgSalesCents !== null && avgSalesCents > 0 && (
          <>
            <SectionHeader title="DAY VS AVERAGE" subtitle="How did this day compare?" />
            <DataCard>
              {(() => {
                const diff2 = row.total_sales_cents - avgSalesCents;
                const pct = Math.round((diff2 / avgSalesCents) * 100);
                const isUp = diff2 >= 0;
                const color = isUp ? "#22C55E" : "#F87171";
                return (
                  <>
                    <DataRow label="This day's sales" value={money(row.total_sales_cents)} bold />
                    <DataRow label="7-day average" value={money(avgSalesCents)} subtle />
                    <Divider />
                    <HeroRow
                      label={isUp ? "Above average" : "Below average"}
                      value={`${isUp ? "↑" : "↓"} ${Math.abs(pct)}% (${money(Math.abs(diff2))})`}
                      valueColor={color}
                    />
                  </>
                );
              })()}
            </DataCard>
          </>
        )}

        {/* ── #6: Top products sold this day ── */}
        {topProducts.length > 0 && (
          <>
            <SectionHeader title="TOP PRODUCTS" subtitle="Best sellers this day" />
            <DataCard>
              {topProducts.map((p, i) => (
                <View key={`${p.name}-${i}`} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: i < topProducts.length - 1 ? 1 : 0, borderBottomColor: theme.border }}>
                  <Text style={{ color: theme.muted, fontSize: 13, fontWeight: "900", width: 28, textAlign: "center" }}>#{i + 1}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 14, fontWeight: "800" }}>{p.name}</Text>
                    <Text style={{ color: theme.sub, fontSize: 12, marginTop: 2 }}>{Math.round(p.qty * 100) / 100} {p.unit} sold</Text>
                  </View>
                  <Text style={{ color: theme.primary, fontSize: 15, fontWeight: "900" }}>{money(p.sales)}</Text>
                </View>
              ))}
            </DataCard>
          </>
        )}

        {/* ── Print Z-Reading Button ── */}
        <Pressable
          onPress={handlePrintZ}
          disabled={printingZ}
          style={({ pressed }) => [
            {
              backgroundColor: theme.primary,
              borderRadius: 14,
              paddingVertical: 16,
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "row",
              gap: 8,
              marginBottom: 12,
              opacity: (pressed || printingZ) ? 0.8 : 1,
            }
          ]}
        >
          <Feather name="printer" size={16} color="#fff" />
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "900" }}>
            {printingZ ? "Printing Z-Reading Report…" : "Print Z-Reading Receipt"}
          </Text>
        </Pressable>

        {/* ── Export e-Journal Button ── */}
        <Pressable
          onPress={handleExportEJournal}
          disabled={exportingEJournal}
          style={({ pressed }) => [
            {
              backgroundColor: theme.bg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 14,
              paddingVertical: 14,
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "row",
              gap: 8,
              marginBottom: 24,
              opacity: (pressed || exportingEJournal) ? 0.8 : 1,
            }
          ]}
        >
          <Feather name="download" size={16} color={theme.text} />
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: "700" }}>
            {exportingEJournal ? "Generating file…" : "Export e-Journal (.txt)"}
          </Text>
        </Pressable>

      </ScrollView>

      <Modal
        visible={confirmVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setConfirmVisible(false)}
      >
        {confirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 380, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 6 }}>Export Format</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 18 }}>Choose export format:</Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => handleExport("pdf")}
                  style={({ pressed }) => [
                    { backgroundColor: theme.primary, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "800" }}>PDF Report</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleExport("csv")}
                  style={({ pressed }) => [
                    { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 15, fontWeight: "800" }}>CSV Spreadsheet</Text>
                </Pressable>
                <Pressable
                  onPress={() => setConfirmVisible(false)}
                  style={({ pressed }) => [
                    { paddingVertical: 12, alignItems: "center", marginTop: 4 },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <Text style={{ color: theme.sub, fontSize: 14, fontWeight: "700" }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        onConfirm={hideAlert}
      />
    </View>
  );
}

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

    // ── Header ────────────────────────────────────────────────────
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    backBtn: { width: 60 },
    backText: { color: theme.sub, fontWeight: "700", fontSize: 14 },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    exportBtn: {
      paddingVertical: 8, paddingHorizontal: 12,
      borderRadius: 10, backgroundColor: theme.tabActiveBg,
      borderWidth: 1, borderColor: theme.primary + "55",
    },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },

    scroll: { padding: theme.pad, paddingBottom: 48 },

    // ── Date banner ───────────────────────────────────────────────
    dateBanner: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      alignItems: "center",
      marginBottom: 10,
    },
    dateBannerDate: { color: theme.text, fontSize: 18, fontWeight: "900" },
    dateBannerSub: { color: theme.muted, fontSize: 11, marginTop: 5 },

    // ── Diff banner ───────────────────────────────────────────────
    diffBanner: {
      borderRadius: 14,
      borderWidth: 1,
      padding: 16,
      alignItems: "center",
      marginBottom: 20,
    },
    diffBannerText: { fontSize: 20, fontWeight: "900" },
    diffBannerSub: { fontSize: 12, marginTop: 6, textAlign: "center", lineHeight: 18 },

    // ── Section headers ───────────────────────────────────────────
    sectionHeader: {
      color: theme.sub,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      marginBottom: 2,
    },
    sectionSubtitle: {
      color: theme.muted,
      fontSize: 12,
      marginBottom: 8,
    },

    // ── Data card ─────────────────────────────────────────────────
    dataCard: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
      marginBottom: 8,
    },
    dataRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 7,
      gap: 8,
    },
    dataLabel: { color: theme.sub, fontSize: 13, flex: 1, flexShrink: 1 },
    dataValue: { color: theme.sub, fontSize: 13, fontWeight: "700", flexShrink: 0 },

    divider: { height: 1, backgroundColor: theme.border, marginVertical: 6 },

    // ── Hero row (highlighted) ────────────────────────────────────
    heroRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.tabActiveBg,
      gap: 8,
    },
    heroLabel: { color: theme.text, fontSize: 14, fontWeight: "700", flex: 1, flexShrink: 1 },
    heroValue: { color: theme.text, fontSize: 16, fontWeight: "900", flexShrink: 0 },

    // ── Payment breakdown pills ───────────────────────────────────
    payBreakdown: {
      flexDirection: "row",
      gap: 8,
      flexWrap: "wrap",
    },
    payPill: {
      paddingVertical: 5,
      paddingHorizontal: 12,
      borderRadius: 20,
      borderWidth: 1,
    },
    payPillText: { fontSize: 12, fontWeight: "700" },

    // ── Notes ─────────────────────────────────────────────────────
    note: {
      color: theme.muted,
      fontSize: 11,
      marginTop: 10,
      lineHeight: 17,
    },
  }), [theme]);
};