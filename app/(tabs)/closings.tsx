// app/(tabs)/closings.tsx
import { useFocusEffect } from "@react-navigation/native";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DailyClosingRow, listDailyClosings } from "../../src/infra/dailyClosingRepo";
import { getPreloadedClosings, setPreloadedClosings } from "../../src/services/appPreloadService";
import { getDb } from "../../src/infra/db";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportMonthlyReportCsv } from "../../src/services/monthlyReportCsv";
import { exportMonthlyReportPdf } from "../../src/services/monthlyReportPdf";
import {
  currentMonth,
  formatMonthLabel,
  getMonthlyReport,
  MonthlyReport,
  stepMonth,
} from "../../src/services/monthlyReportService";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

function formatDate(ymd: string) {
  try {
    const d = new Date(ymd + "T00:00:00");
    return d.toLocaleDateString("en-PH", {
      weekday: "short", month: "short", day: "numeric", year: "numeric",
    });
  } catch {
    return ymd;
  }
}

function relativeDay(ymd: string): string {
  try {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (ymd === today) return "Today";
    const diff = Math.round(
      (new Date(today + "T00:00:00").getTime() - new Date(ymd + "T00:00:00").getTime()) /
        86_400_000
    );
    if (diff === 1) return "Yesterday";
    if (diff <= 6) return `${diff} days ago`;
    return "";
  } catch {
    return "";
  }
}

function fmtQty(qty: number, unit: string) {
  return `${Math.round(qty * 100) / 100} ${unit}`;
}

// ─── Monthly Report Components ────────────────────────────────
function MonthlySummaryCard({
  label,
  value,
  valueColor,
  sub,
}: {
  label: string;
  value: string;
  valueColor?: string;
  sub?: string;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <View style={styles.monthlySummaryCard}>
      <Text style={styles.monthlySummaryLabel}>{label}</Text>
      <Text style={[styles.monthlySummaryValue, valueColor ? { color: valueColor } : {}]}>
        {value}
      </Text>
      {sub ? <Text style={styles.monthlySummarySub}>{sub}</Text> : null}
    </View>
  );
}

function MonthlySectionHeader({ title }: { title: string }) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return <Text style={styles.monthlySectionHeader}>{title}</Text>;
}

function MonthlyEmptySection({ label }: { label: string }) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return <Text style={styles.monthlyEmptySection}>{label}</Text>;
}

// ─── Summary Bar ───────────────────────────────────────────────
function SummaryBar({ rows }: { rows: DailyClosingRow[] }) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const totalSales = rows.reduce((s, r) => s + r.total_sales_cents, 0);
  const avgSales = rows.length > 0 ? Math.round(totalSales / rows.length) : 0;
  const shortCount = rows.filter((r) => r.difference_cents < 0).length;
  const overCount = rows.filter((r) => r.difference_cents > 0).length;
  const balancedCount = rows.length - shortCount - overCount;

  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryTitle}>Last {rows.length} {rows.length === 1 ? "day" : "days"}</Text>
      <View style={styles.summaryRow}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{money(totalSales)}</Text>
          <Text style={styles.summaryLabel}>Total Sales</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{money(avgSales)}</Text>
          <Text style={styles.summaryLabel}>Avg per Day</Text>
        </View>
      </View>
      <View style={styles.healthRow}>
        {balancedCount > 0 && (
          <View style={[styles.healthPill, { backgroundColor: "#22C55E18", borderColor: "#22C55E44", flexDirection: "row", alignItems: "center", gap: 4 }]}>
            <Feather name="check" size={12} color="#22C55E" />
            <Text style={[styles.healthPillText, { color: "#22C55E" }]}>
              {balancedCount} balanced
            </Text>
          </View>
        )}
        {overCount > 0 && (
          <View style={[styles.healthPill, { backgroundColor: theme.primary + "18", borderColor: theme.primary + "44" }]}>
            <Text style={[styles.healthPillText, { color: theme.primary }]}>
              ↑ {overCount} over
            </Text>
          </View>
        )}
        {shortCount > 0 && (
          <View style={[styles.healthPill, { backgroundColor: "#F8717118", borderColor: "#F8717144" }]}>
            <Text style={[styles.healthPillText, { color: "#F87171" }]}>
              ↓ {shortCount} short
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

// ─── Closing Card ──────────────────────────────────────────────
const ClosingCard = React.memo(function ClosingCard({
  item,
  onPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: DailyClosingRow;
  onPress: () => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const diff = item.difference_cents;
  const isOver = diff > 0;
  const isShort = diff < 0;
  const diffColor = isOver ? theme.primary : isShort ? "#F87171" : "#22C55E";
  const diffLabel = isOver
    ? `Over ${money(diff)}`
    : isShort
    ? `Short ${money(Math.abs(diff))}`
    : "Balanced";

  const rel = relativeDay(item.closing_date);
  const accentColor = isShort ? "#F87171" : isOver ? theme.primary : "#22C55E";

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={[styles.cardAccent, { backgroundColor: accentColor }]} />

      <View style={styles.cardLeft}>
        <Text style={styles.cardDate} numberOfLines={1}>
          {formatDate(item.closing_date)}
        </Text>

        <View style={styles.cardBadgesRow}>
          <View style={[styles.diffBadge, { borderColor: diffColor + "44", backgroundColor: diffColor + "14" }]}>
            <Text style={[styles.diffBadgeText, { color: diffColor }]}>{diffLabel}</Text>
          </View>

          {rel !== "" && (
            <View style={styles.relBadge}>
              <Text style={styles.relBadgeText}>{rel}</Text>
            </View>
          )}

          {item.total_discount_cents > 0 && (
            <View style={styles.discountBadge}>
              <Text style={styles.discountText}>
                -{money(item.total_discount_cents)} disc.
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.cardRight}>
        <Text style={styles.cardSales}>{money(item.total_sales_cents)}</Text>
        <Text style={[styles.cardTxCount, { color: theme.warn }]}>
          -{money(item.total_expenses_cents ?? 0)} exp
        </Text>
        <Text style={[styles.cardTxCount, {
          color: (item.total_sales_cents - (item.total_expenses_cents ?? 0) - (item.total_shrinkage_cents ?? 0)) >= 0
            ? theme.primary : "#F87171"
        }]}>
          {money(item.total_sales_cents - (item.total_expenses_cents ?? 0) - (item.total_shrinkage_cents ?? 0))} net
        </Text>
        <Text style={styles.cardTxCount}>{item.transaction_count} txn</Text>
      </View>
    </Pressable>
  );
});

function areClosingsEqual(a: DailyClosingRow[], b: DailyClosingRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i];
    const bi = b[i];
    if (
      ai.id !== bi.id ||
      ai.closing_date !== bi.closing_date ||
      ai.total_sales_cents !== bi.total_sales_cents ||
      ai.total_expenses_cents !== bi.total_expenses_cents ||
      ai.total_shrinkage_cents !== bi.total_shrinkage_cents ||
      ai.difference_cents !== bi.difference_cents ||
      ai.transaction_count !== bi.transaction_count ||
      ai.actual_cash_cents !== bi.actual_cash_cents
    ) {
      return false;
    }
  }
  return true;
}

// ─── Main Screen ──────────────────────────────────────────────
export default function ClosingsScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const { alert, showAlert, hideAlert } = useAlert();

  const [activeTab, setActiveTab] = useState<"daily" | "monthly">("daily");

  const [rows, setRows] = useState<DailyClosingRow[]>(() => getPreloadedClosings());
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);

  const [month, setMonth] = useState(currentMonth());
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyRefreshing, setMonthlyRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const monthRef = useRef(month);
  monthRef.current = month;
  const monthlyReqIdRef = useRef(0);
  const exportingRef = useRef(false);

  const loadMonthlyReport = useCallback(async (targetMonth: string, showLoading: boolean) => {
    const reqId = ++monthlyReqIdRef.current;
    if (showLoading) setMonthlyLoading(true);
    try {
      const db = await getDb();
      const r = await getMonthlyReport(db, targetMonth);
      if (reqId === monthlyReqIdRef.current) {
        setReport(r);
      }
    } catch (e) {
      console.warn("[ReportsScreen] monthly load failed:", String(e));
    } finally {
      if (reqId === monthlyReqIdRef.current) {
        setMonthlyLoading(false);
      }
    }
  }, []);

  async function refresh() {
    try {
      const db = await getDb();
      const r = await listDailyClosings(db, 90);
      if (!areClosingsEqual(rowsRef.current, r)) {
        setRows(r);
        setPreloadedClosings(r);
      }
    } catch (e) {
      console.warn("[ClosingsScreen] refresh failed:", String(e));
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        refresh();
        if (activeTabRef.current === "monthly") {
          loadMonthlyReport(monthRef.current, false);
        }
      }, 350);
      return () => clearTimeout(timer);
    }, [loadMonthlyReport])
  );

  useEffect(() => {
    if (activeTab !== "monthly") {
      setMonthlyLoading(false);
      return;
    }
    loadMonthlyReport(month, true);
    return () => {
      monthlyReqIdRef.current += 1;
    };
  }, [month, activeTab, loadMonthlyReport]);

  async function refreshMonthlyReport() {
    await loadMonthlyReport(month, false);
  }

  const reportReady = !monthlyLoading && Boolean(report) && report?.month === month;

  async function handleExport(format: "csv" | "pdf") {
    if (exportingRef.current || !report || report.month !== month || monthlyLoading || exporting) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const db = await getDb();
      const businessName = await getBusinessDisplayName(db);
      if (format === "csv") {
        await exportMonthlyReportCsv({ businessName, report });
      } else {
        await exportMonthlyReportPdf({ businessName, report });
      }
      showAlert("Success", "Report exported successfully", "success");
    } catch (e: any) {
      showAlert("Export Failed", e?.message ?? "Something went wrong.", "danger");
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const todayClosed = rows.some((r) => r.closing_date === today);

  const netColor = report && report.net_profit_cents >= 0 ? "#22C55E" : "#F87171";
  const grossColor = report && report.gross_profit_cents >= 0 ? theme.primary : "#F87171";

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Reports</Text>
          <Text style={styles.headerSub}>
            {activeTab === "daily" 
              ? `${rows.length} closing${rows.length !== 1 ? "s" : ""}`
              : formatMonthLabel(month)
            }
          </Text>
        </View>
        {activeTab === "monthly" && report && (
          <Pressable
            onPress={() => {
              if (reportReady && !exporting) setExportConfirmVisible(true);
            }}
            disabled={exporting || !reportReady}
            style={({ pressed }) => [
              styles.monthlyBtn,
              { flexDirection: "row", alignItems: "center", gap: 5 },
              (pressed || exporting || !reportReady) && { opacity: 0.5 },
            ]}
          >
            <Feather name="upload" size={13} color={theme.primary} />
            <Text style={styles.monthlyBtnText}>{exporting ? "…" : "Export"}</Text>
          </Pressable>
        )}
      </View>

      {/* ── Segmented Control ── */}
      <View style={styles.segmentedControl}>
        <Pressable
          onPress={() => setActiveTab("daily")}
          style={[styles.segment, activeTab === "daily" && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, activeTab === "daily" && styles.segmentTextActive]}>
            Daily Closings
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setActiveTab("monthly")}
          style={[styles.segment, activeTab === "monthly" && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, activeTab === "monthly" && styles.segmentTextActive]}>
            Monthly
          </Text>
        </Pressable>
      </View>

      {activeTab === "daily" ? (
        <FlatList
          data={rows}
          keyExtractor={(x) => String(x.id)}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.list, { paddingBottom: navClearance + 20 }]}
            removeClippedSubviews={Platform.OS === "android"}
            maxToRenderPerBatch={6}
            windowSize={4}
            initialNumToRender={8}
            updateCellsBatchingPeriod={50}
            ListHeaderComponent={
              <>
                {!todayClosed && (
                  <Pressable
                    onPress={() => router.navigate("/")}
                    style={({ pressed }) => [styles.closeTodayCta, pressed && { opacity: 0.85 }]}
                  >
                    <Feather name="lock" size={18} color="#fff" />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>Today not closed yet</Text>
                      <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 11 }}>Go to Dashboard to close today</Text>
                    </View>
                    <Feather name="chevron-right" size={18} color="#fff" />
                  </Pressable>
                )}
                {rows.length > 0 && <SummaryBar rows={rows} />}
              </>
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await Promise.all([
                    refresh(),
                    new Promise(resolve => setTimeout(resolve, 200)),
                  ]);
                  setRefreshing(false);
                }}
                colors={[theme.primary]}
                tintColor={theme.primary}
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Feather name="calendar" size={40} color={theme.muted} style={{ marginBottom: 10 }} />
                <Text style={styles.emptyTitle}>No closings yet</Text>
                <Text style={styles.emptySub}>
                  Use Close Day on the Dashboard at the end of each day
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <ClosingCard
                item={item}
                onPress={() => router.push(`/closing/${item.id}`)}
                theme={theme}
                styles={styles}
              />
            )}
          />
      ) : (
        <>
          {/* ── Month Picker ── */}
          <View style={styles.monthPicker}>
            <Pressable
              onPress={() => setMonth((m) => stepMonth(m, -1))}
              style={({ pressed }) => [styles.monthArrow, pressed && { opacity: 0.6 }]}
              hitSlop={12}
            >
              <Feather name="chevron-left" size={18} color={theme.text} />
            </Pressable>

            <Text style={styles.monthLabel}>{formatMonthLabel(month)}</Text>

            <Pressable
              onPress={() => setMonth((m) => stepMonth(m, 1))}
              disabled={month >= currentMonth()}
              style={({ pressed }) => [
                styles.monthArrow,
                pressed && { opacity: 0.6 },
                month >= currentMonth() && { opacity: 0.3 },
              ]}
              hitSlop={12}
            >
              <Feather name="chevron-right" size={18} color={theme.text} />
            </Pressable>
          </View>

          {/* ── Monthly Content ── */}
          {!report && monthlyLoading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={theme.primary} size="large" />
              <Text style={styles.loadingText}>Loading report…</Text>
            </View>
          ) : !report ? null : (
            <ScrollView
              style={{ opacity: monthlyLoading ? 0.5 : 1 }}
              contentContainerStyle={[styles.monthlyScroll, { paddingBottom: navClearance + 20 }]}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={monthlyRefreshing}
                  onRefresh={async () => {
                    setMonthlyRefreshing(true);
                    await Promise.all([
                      refreshMonthlyReport(),
                      new Promise(resolve => setTimeout(resolve, 200)),
                    ]);
                    setMonthlyRefreshing(false);
                  }}
                  colors={[theme.primary]}
                  tintColor={theme.primary}
                />
              }
            >
              {/* ── Money Flow ── */}
              <MonthlySectionHeader title="MONEY FLOW" />
              <View style={styles.monthlyCardRow}>
                <MonthlySummaryCard
                  label="Total Sales"
                  value={money(report.total_sales_cents)}
                  valueColor={theme.primary}
                  sub={`${report.transaction_count} transactions`}
                />
                <MonthlySummaryCard
                  label="Total Kompra"
                  value={money(report.total_kompra_cents)}
                  valueColor={theme.warn}
                  sub={
                    report.total_kompra_other_cents > 0
                      ? `+${money(report.total_kompra_other_cents)} other costs`
                      : undefined
                  }
                />
              </View>
              <View style={styles.monthlyCardRow}>
                <MonthlySummaryCard
                  label="Total Expenses"
                  value={money(report.total_expenses_cents)}
                  valueColor="#F87171"
                />
                <MonthlySummaryCard
                  label="Shrinkage Loss"
                  value={money(report.total_shrinkage_cents)}
                  valueColor="#F87171"
                />
              </View>
              <View style={styles.monthlyCardRow}>
                <MonthlySummaryCard
                  label="New Credit (Utang Issued)"
                  value={money(report.total_utang_cents)}
                  valueColor={report.total_utang_cents > 0 ? "#F87171" : theme.muted}
                />
                <MonthlySummaryCard
                  label="Utang Collected"
                  value={money(report.utang_collected_cents)}
                  valueColor={report.utang_collected_cents > 0 ? "#22C55E" : theme.muted}
                  sub="payments received"
                />
              </View>
              <View style={styles.monthlyCardRow}>
                <MonthlySummaryCard
                  label="Total Collectable"
                  value={money(report.total_collectable_cents)}
                  valueColor={theme.warn}
                  sub="all-time unpaid"
                />
              </View>

              {/* ── Payment Breakdown ── */}
              {(() => {
                const cash = report.total_cash_cents;
                const cashless = report.total_cashless_cents;
                const utang = report.total_utang_cents;
                const total = cash + cashless + utang;
                if (total === 0) return null;
                const pct = (n: number) => Math.round((n / total) * 100);
                return (
                  <>
                    <MonthlySectionHeader title="PAYMENT BREAKDOWN" />
                    <View style={styles.payRow}>
                      {cash > 0 && (
                        <View style={[styles.payPill, { backgroundColor: "#22C55E18", borderColor: "#22C55E44" }]}>
                          <Text style={[styles.payPillText, { color: "#22C55E" }]}>Cash {pct(cash)}%</Text>
                          <Text style={[styles.payPillSub, { color: "#22C55E" }]}>{money(cash)}</Text>
                        </View>
                      )}
                      {cashless > 0 && (
                        <View style={[styles.payPill, { backgroundColor: theme.primary + "18", borderColor: theme.primary + "44" }]}>
                          <Text style={[styles.payPillText, { color: theme.primary }]}>Cashless {pct(cashless)}%</Text>
                          <Text style={[styles.payPillSub, { color: theme.primary }]}>{money(cashless)}</Text>
                        </View>
                      )}
                      {utang > 0 && (
                        <View style={[styles.payPill, { backgroundColor: "#F8717118", borderColor: "#F8717144" }]}>
                          <Text style={[styles.payPillText, { color: "#F87171" }]}>Credit {pct(utang)}%</Text>
                          <Text style={[styles.payPillSub, { color: "#F87171" }]}>{money(utang)}</Text>
                        </View>
                      )}
                    </View>
                  </>
                );
              })()}

              {/* ── Profit ── */}
              <MonthlySectionHeader title="PROFIT" />
              <View style={styles.profitCard}>
                <View style={styles.profitRow}>
                  <Text style={styles.profitLabel}>Gross Profit</Text>
                  <Text style={[styles.profitValue, { color: grossColor }]}>
                    {money(report.gross_profit_cents)}
                  </Text>
                </View>
                <Text style={styles.profitFormula}>Sales − Kompra</Text>

                <View style={styles.profitDivider} />

                <View style={styles.profitRow}>
                  <Text style={styles.profitLabel}>− Total Expenses</Text>
                  <Text style={[styles.profitValue, { color: "#F87171" }]}>
                    {money(report.total_expenses_cents)}
                  </Text>
                </View>


                <View style={styles.profitDivider} />

                <View style={styles.profitRow}>
                  <Text style={[styles.profitLabel, { fontWeight: "900", color: theme.text }]}>
                    Net Profit
                  </Text>
                  <Text style={[styles.profitValue, { color: netColor, fontSize: 22 }]}>
                    {money(report.net_profit_cents)}
                  </Text>
                </View>
                <Text style={styles.profitFormula}>Gross Profit − Expenses</Text>
              </View>

              {/* ── Top Products ── */}
              <MonthlySectionHeader title="TOP PRODUCTS SOLD" />
              {report.top_products.length === 0 ? (
                <MonthlyEmptySection label="No sales recorded this month." />
              ) : (
                report.top_products.map((p, i) => (
                  <View key={`${p.product_name}-${i}`} style={styles.monthlyListRow}>
                    <Text style={styles.monthlyListRank}>#{i + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.monthlyListName}>{p.product_name}</Text>
                      <Text style={styles.monthlyListMeta}>{fmtQty(p.total_qty, p.unit)} sold</Text>
                    </View>
                    <Text style={styles.monthlyListValue}>{money(p.total_sales_cents)}</Text>
                  </View>
                ))
              )}

              {/* ── Kompra Breakdown ── */}
              <MonthlySectionHeader title="KOMPRA BREAKDOWN" />
              {report.kompra_breakdown.length === 0 ? (
                <MonthlyEmptySection label="No kompra recorded this month." />
              ) : (
                report.kompra_breakdown.map((k, i) => (
                  <View key={`${k.product_name}-${i}`} style={styles.monthlyListRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.monthlyListName}>{k.product_name}</Text>
                      <Text style={styles.monthlyListMeta}>{fmtQty(k.total_qty, k.unit)}</Text>
                    </View>
                    <Text style={[styles.monthlyListValue, { color: theme.warn }]}>
                      {money(k.grand_total_cents)}
                    </Text>
                  </View>
                ))
              )}

              {/* ── Shrinkage Breakdown ── */}
              <MonthlySectionHeader title="SHRINKAGE BREAKDOWN (BAD STOCK)" />
              {report.shrinkage_items.length === 0 ? (
                <MonthlyEmptySection label="No bad stock recorded this month." />
              ) : (
                report.shrinkage_items.map((s, i) => (
                  <View key={`${s.id}-${i}`} style={styles.monthlyListRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.monthlyListName}>{s.product_name}</Text>
                      <Text style={styles.monthlyListMeta}>
                        {s.reason === "DAMAGE" ? "Damaged" : "Expired"} • {fmtQty(s.qty, s.unit)}
                        {s.note ? `\nNote: ${s.note}` : ""}
                      </Text>
                    </View>
                    <Text style={[styles.monthlyListValue, { color: "#F87171" }]}>
                      {money(s.total_loss_cents)}
                    </Text>
                  </View>
                ))
              )}

              <View style={{ height: 40 }} />
            </ScrollView>
          )}
        </>
      )}

      {/* ── Export Modal ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Export Monthly Report</Text>
              <Text style={styles.modalMessage}>Export {formatMonthLabel(month)} report?</Text>
              <View style={styles.modalButtons}>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    handleExport("pdf");
                  }}
                  style={({ pressed }) => [styles.modalButton, styles.modalButtonPrimary, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }, pressed && { opacity: 0.8 }]}
                >
                  <Feather name="file-text" size={16} color="#fff" />
                  <Text style={styles.modalButtonText}>PDF</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    handleExport("csv");
                  }}
                  style={({ pressed }) => [styles.modalButton, styles.modalButtonPrimary, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }, pressed && { opacity: 0.8 }]}
                >
                  <Feather name="grid" size={16} color="#fff" />
                  <Text style={styles.modalButtonText}>CSV</Text>
                </Pressable>
                <Pressable
                  onPress={() => setExportConfirmVisible(false)}
                  style={({ pressed }) => [styles.modalButton, styles.modalButtonSecondary, pressed && { opacity: 0.8 }]}
                >
                  <Text style={styles.modalButtonSecondaryText}>Cancel</Text>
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

    header: {
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    headerTitle: {
      color: theme.text,
      fontSize: 22,
      fontWeight: "800",
    },
    headerSub: { color: theme.sub, fontSize: 12, marginTop: 2 },
    monthlyBtn: {
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: theme.primary + "22",
      borderWidth: 1,
      borderColor: theme.primary + "55",
    },
    monthlyBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },

    // ── Segmented Control ──────────────────────────────────────────
    segmentedControl: {
      flexDirection: "row",
      backgroundColor: theme.panel,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingHorizontal: theme.pad,
      paddingTop: 8,
    },
    segment: {
      flex: 1,
      paddingVertical: 10,
      alignItems: "center",
      borderBottomWidth: 2,
      borderBottomColor: "transparent",
    },
    segmentActive: {
      borderBottomColor: theme.primary,
    },
    segmentText: {
      color: theme.sub,
      fontSize: 14,
      fontWeight: "700",
    },
    segmentTextActive: {
      color: theme.primary,
      fontWeight: "900",
    },

    list: { padding: theme.pad },

    // ── Summary card ──────────────────────────────────────────────
    summaryCard: {
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      marginBottom: 14,
    },
    summaryTitle: {
      color: theme.muted,
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 0.6,
      textTransform: "uppercase",
      marginBottom: 8,
    },
    summaryRow: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 8,
    },
    summaryItem: { flex: 1, alignItems: "center" },
    summaryValue: { color: theme.text, fontSize: 16, fontWeight: "900" },
    summaryLabel: { color: theme.muted, fontSize: 10, marginTop: 2 },
    summaryDivider: { width: 1, height: 32, backgroundColor: theme.border },

    healthRow: { flexDirection: "row", gap: 8 },
    healthPill: {
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
    },
    healthPillText: { fontSize: 12, fontWeight: "700" },

    // ── Cards ─────────────────────────────────────────────────────
    card: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 8,
      overflow: "hidden",
      gap: 12,
    },
    cardAccent: { width: 4, alignSelf: "stretch" },

    cardLeft: {
      flex: 1,
      paddingVertical: 12,
      paddingLeft: 10,
      paddingRight: 4,
      gap: 6,
      justifyContent: "center",
    },
    cardDate: { color: theme.text, fontSize: 15, fontWeight: "800" },
    cardBadgesRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flexWrap: "wrap",
    },
    relBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: theme.border,
    },
    relBadgeText: { color: theme.muted, fontSize: 11, fontWeight: "600" },
    diffBadge: {
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 7,
      borderWidth: 1,
    },
    diffBadgeText: { fontSize: 11, fontWeight: "900" },
    discountBadge: { paddingVertical: 3, paddingHorizontal: 6 },
    discountText: { color: theme.muted, fontSize: 11, fontWeight: "600" },

    cardRight: {
      alignItems: "flex-end",
      justifyContent: "center",
      paddingVertical: 12,
      paddingRight: 14,
      paddingLeft: 4,
    },
    cardSales: { color: theme.text, fontSize: 18, fontWeight: "900" },
    cardTxCount: { color: theme.muted, fontSize: 11, marginTop: 2 },
    cardTap: { color: theme.muted, fontSize: 11, marginTop: 6 },

    // ── Empty state ───────────────────────────────────────────────
    emptyState: { alignItems: "center", paddingTop: 60 },
    emptyTitle: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 12 },
    emptySub: {
      color: theme.sub, fontSize: 13, marginTop: 6,
      textAlign: "center", paddingHorizontal: 20,
    },

    closeTodayCta: {
      backgroundColor: "#22C55E",
      borderRadius: 14,
      padding: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginBottom: 14,
      elevation: 4,
      shadowColor: "#22C55E",
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
    },
    loadingBox: { paddingTop: 60, alignItems: "center" },
    loadingText: { color: theme.sub, fontSize: 14, fontWeight: "600", marginTop: 12 },

    // ── Month Picker ────────────────────────────────────────────────
    monthPicker: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: theme.pad,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.panel,
    },
    monthArrow: { padding: 8 },
    monthArrowText: { color: theme.primary, fontSize: 28, fontWeight: "900" },
    monthLabel: { color: theme.text, fontSize: 18, fontWeight: "900" },

    // ── Monthly Report Styles ──────────────────────────────────────────
    monthlyScroll: { padding: theme.pad },

    monthlySectionHeader: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginTop: 20,
      marginBottom: 10,
    },
    monthlyEmptySection: {
      color: theme.sub,
      fontSize: 13,
      fontStyle: "italic",
      marginBottom: 8,
      paddingHorizontal: 4,
    },

    monthlyCardRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
    monthlySummaryCard: {
      flex: 1,
      minWidth: 0,
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    monthlySummaryLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    monthlySummaryValue: { color: theme.text, fontSize: 18, fontWeight: "900" },
    monthlySummarySub: { color: theme.muted, fontSize: 11, marginTop: 4 },

    payRow: { flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: 4 },
    payPill: {
      flex: 1,
      minWidth: 100,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
      alignItems: "center",
    },
    payPillText: { fontSize: 12, fontWeight: "700" },
    payPillSub: { fontSize: 15, fontWeight: "900", marginTop: 4 },

    profitCard: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      marginBottom: 4,
    },
    profitRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    profitLabel: { color: theme.sub, fontSize: 15, fontWeight: "700" },
    profitValue: { fontSize: 18, fontWeight: "900" },
    profitFormula: { color: theme.muted, fontSize: 11, marginTop: 2, marginBottom: 12 },
    profitDivider: { height: 1, backgroundColor: theme.border, marginBottom: 12 },

    monthlyListRow: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      marginBottom: 8,
      gap: 10,
    },
    monthlyListRank: {
      color: theme.muted,
      fontSize: 13,
      fontWeight: "900",
      width: 28,
      textAlign: "center",
    },
    monthlyListName: { color: theme.text, fontSize: 14, fontWeight: "800" },
    monthlyListMeta: { color: theme.sub, fontSize: 12, marginTop: 2 },
    monthlyListValue: { color: theme.primary, fontSize: 15, fontWeight: "900" },

    // ── Export Modal ──────────────────────────────────────────────────
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.7)",
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    modalContent: {
      width: "100%",
      maxWidth: 400,
      backgroundColor: theme.panel,
      borderRadius: 20,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: {
      color: theme.text,
      fontSize: 18,
      fontWeight: "900",
      marginBottom: 8,
    },
    modalMessage: {
      color: theme.sub,
      fontSize: 14,
      marginBottom: 20,
    },
    modalButtons: { gap: 10 },
    modalButton: {
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: "center",
    },
    modalButtonPrimary: {
      backgroundColor: theme.primary,
    },
    modalButtonSecondary: {
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalButtonText: {
      color: "#fff",
      fontWeight: "800",
      fontSize: 15,
    },
    modalButtonSecondaryText: {
      color: theme.text,
      fontWeight: "800",
      fontSize: 15,
    },
  }), [theme]);
};