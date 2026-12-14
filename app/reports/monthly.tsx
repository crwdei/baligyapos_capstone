import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportMonthlyReportPdf } from "../../src/services/monthlyReportPdf";
import { exportMonthlyReportCsv } from "../../src/services/monthlyReportCsv";
import {
  currentMonth,
  formatMonthLabel,
  getMonthlyReport,
  MonthlyReport,
  stepMonth,
} from "../../src/services/monthlyReportService";
import { useAlert, ThemedAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Helpers ─────────────────────────────────────────────────

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${c}`;
}

function fmtQty(qty: number, unit: string) {
  return `${Math.round(qty * 100) / 100} ${unit}`;
}

// ─── Sub-components ───────────────────────────────────────────

function SummaryCard({
  label,
  value,
  valueColor,
  sub,
  styles: propStyles,
}: {
  label: string;
  value: string;
  valueColor?: string;
  sub?: string;
  styles?: any;
}) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, valueColor ? { color: valueColor } : {}]}>
        {value}
      </Text>
      {sub ? <Text style={styles.summarySub}>{sub}</Text> : null}
    </View>
  );
}

function SectionHeader({ title, styles: propStyles }: { title: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <Text style={styles.sectionHeader}>{title}</Text>;
}

function EmptySection({ label, styles: propStyles }: { label: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <Text style={styles.emptySection}>{label}</Text>;
}

// ─── Main Screen ──────────────────────────────────────────────

export default function MonthlyReportScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const [month, setMonth] = useState(currentMonth());
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);
  const reqIdRef = useRef(0);
  const exportingRef = useRef(false);

  const reportReady = !loading && Boolean(report) && report?.month === month;

  useEffect(() => {
    let cancelled = false;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setLoadError(null);

    const timer = setTimeout(() => {
      getDb()
        .then((db) => getMonthlyReport(db, month))
        .then((r) => {
          if (!cancelled && reqId === reqIdRef.current) {
            setLoadError(null);
            setReport(r);
          }
        })
        .catch((e: any) => {
          console.warn("[MonthlyReport] load failed:", e);
          if (!cancelled && reqId === reqIdRef.current) {
            setReport(null);
            setLoadError(e?.message ?? "Failed to load monthly report.");
          }
        })
        .finally(() => {
          if (!cancelled && reqId === reqIdRef.current) setLoading(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      reqIdRef.current += 1;
      clearTimeout(timer);
    };
  }, [month, retryKey]);

  function handleExportClick() {
    if (!reportReady || exporting || exportingRef.current) return;
    setExportConfirmVisible(true);
  }

  async function handleExport(format: "csv" | "pdf") {
    if (exportingRef.current || !report || report.month !== month || loading || exporting) return;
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
    } catch (e: any) {
      showAlert("Export Failed", e?.message ?? "Something went wrong.", "danger");
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  const netColor =
    report && report.net_profit_cents >= 0 ? "#22C55E" : "#F87171";
  const grossColor =
    report && report.gross_profit_cents >= 0 ? theme.primary : "#F87171";

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
        >
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Monthly Report</Text>
        {/* Export button — only shown when report is loaded */}
        {report ? (
          <Pressable
            onPress={handleExportClick}
            disabled={exporting || !reportReady}
            style={({ pressed }) => [
              styles.exportBtn,
              { flexDirection: "row", alignItems: "center", gap: 5 },
              (pressed || exporting || !reportReady) && { opacity: 0.5 },
            ]}
          >
            <Feather name="upload" size={13} color={theme.primary} />
            <Text style={styles.exportBtnText}>{exporting ? "…" : "Export"}</Text>
          </Pressable>
        ) : (
          <View style={{ width: 80 }} />
        )}
      </View>

      {/* ── Month picker ── */}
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

      {/* ── Content ── */}
{!report && loading ? (
        <View style={styles.loadingState}>
          <ActivityIndicator color={theme.primary} size="large" />
          <Text style={styles.loadingText}>Loading report…</Text>
        </View>
      ) : loadError && !report ? (
        <View style={styles.loadingState}>
          <Feather name="alert-circle" size={32} color={theme.danger ?? "#F87171"} />
          <Text style={[styles.loadingText, { color: theme.text, marginTop: 10, textAlign: "center", paddingHorizontal: 24 }]}>
            {loadError}
          </Text>
          <Pressable
            onPress={() => setRetryKey((k) => k + 1)}
            style={({ pressed }) => [
              { marginTop: 14, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: theme.primary },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "800" }}>Retry</Text>
          </Pressable>
        </View>
      ) : !report ? null : (
        <ScrollView
          style={{ opacity: loading ? 0.5 : 1 }}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >

          {/* ── Money Flow ── */}
          <SectionHeader title="MONEY FLOW" />
          <View style={styles.cardRow}>
            <SummaryCard
              label="Total Sales"
              value={money(report.total_sales_cents)}
              valueColor={theme.primary}
              sub={`${report.transaction_count} transactions`}
            />
            <SummaryCard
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
          <View style={styles.cardRow}>
            <SummaryCard
              label="Total Expenses"
              value={money(report.total_expenses_cents)}
              valueColor="#F87171"
            />
            <SummaryCard
              label="Shrinkage Loss"
              value={money(report.total_shrinkage_cents)}
              valueColor="#F87171"
            />
          </View>
          <View style={styles.cardRow}>
            <SummaryCard
              label="New Credit (Utang Issued)"
              value={money(report.total_utang_cents)}
              valueColor={report.total_utang_cents > 0 ? "#F87171" : theme.muted}
            />
            <SummaryCard
              label="Utang Collected"
              value={money(report.utang_collected_cents)}
              valueColor={report.utang_collected_cents > 0 ? "#22C55E" : theme.muted}
              sub="payments received"
            />
          </View>
          <View style={styles.cardRow}>
            <SummaryCard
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
                <SectionHeader title="PAYMENT BREAKDOWN" />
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
          <SectionHeader title="PROFIT" />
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
          <SectionHeader title="TOP PRODUCTS SOLD" />
          {report.top_products.length === 0 ? (
            <EmptySection label="No sales recorded this month." />
          ) : (
            report.top_products.map((p, i) => (
              <View key={`${p.product_name}-${i}`} style={styles.listRow}>
                <Text style={styles.listRank}>#{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listName}>{p.product_name}</Text>
                  <Text style={styles.listMeta}>{fmtQty(p.total_qty, p.unit)} sold</Text>
                </View>
                <Text style={styles.listValue}>{money(p.total_sales_cents)}</Text>
              </View>
            ))
          )}

          {/* ── Kompra Breakdown ── */}
          <SectionHeader title="KOMPRA BREAKDOWN" />
          {report.kompra_breakdown.length === 0 ? (
            <EmptySection label="No kompra recorded this month." />
          ) : (
            report.kompra_breakdown.map((k, i) => (
              <View key={`${k.product_name}-${i}`} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listName}>{k.product_name}</Text>
                  <Text style={styles.listMeta}>{fmtQty(k.total_qty, k.unit)}</Text>
                </View>
                <Text style={[styles.listValue, { color: theme.warn }]}>
                  {money(k.grand_total_cents)}
                </Text>
              </View>
            ))
          )}

          {/* ── Shrinkage Breakdown ── */}
          <SectionHeader title="SHRINKAGE BREAKDOWN (BAD STOCK)" />
          {report.shrinkage_items.length === 0 ? (
            <EmptySection label="No bad stock recorded this month." />
          ) : (
            report.shrinkage_items.map((s, i) => (
              <View key={`${s.id}-${i}`} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listName}>{s.product_name}</Text>
                  <Text style={styles.listMeta}>
                    {s.reason === "DAMAGE" ? "Damaged" : "Expired"} • {fmtQty(s.qty, s.unit)}
                    {s.note ? `\nNote: ${s.note}` : ""}
                  </Text>
                </View>
                <Text style={[styles.listValue, { color: "#F87171" }]}>
                  {money(s.total_loss_cents)}
                </Text>
              </View>
            ))
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      )}

      {/* ── Export Format Selection ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Monthly Report</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {formatMonthLabel(month)} report?</Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    handleExport("pdf");
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: theme.primary,
                    borderRadius: 12,
                    paddingVertical: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Feather name="file-text" size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>PDF</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    handleExport("csv");
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: theme.primary,
                    borderRadius: 12,
                    paddingVertical: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Feather name="grid" size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>CSV</Text>
                </Pressable>
                <Pressable
                  onPress={() => setExportConfirmVisible(false)}
                  style={({ pressed }) => ({
                    backgroundColor: theme.tabInactiveBg,
                    borderRadius: 12,
                    paddingVertical: 14,
                    alignItems: "center",
                    borderWidth: 1,
                    borderColor: theme.border,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 15 }}>Cancel</Text>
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

// ─── Styles ──────────────────────────────────────────────────

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    header: {
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
    },
    backBtn: { width: 60 },
    backBtnText: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    headerTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 17,
      fontWeight: "900",
      textAlign: "center",
    },
    exportBtn: {
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: theme.primary + "22",
      borderWidth: 1,
      borderColor: theme.primary + "55",
    },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },

    // ── Month picker ──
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

    // ── Loading ──
    loadingState: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
    loadingText: { color: theme.sub, fontSize: 14, fontWeight: "600" },
    // changingBar: {
    //   flexDirection: "row", alignItems: "center", justifyContent: "center",
    //   gap: 8, paddingVertical: 8, backgroundColor: theme.panel,
    //   borderBottomWidth: 1, borderBottomColor: theme.border,
    // },
    // changingText: { color: theme.sub, fontSize: 13, fontWeight: "700" },

    scroll: { padding: theme.pad },

    sectionHeader: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginTop: 20,
      marginBottom: 10,
    },
    emptySection: {
      color: theme.sub,
      fontSize: 13,
      fontStyle: "italic",
      marginBottom: 8,
      paddingHorizontal: 4,
    },

    // ── Summary cards ──
    cardRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
    summaryCard: {
      flex: 1,
      minWidth: 0,
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    summaryLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    summaryValue: { color: theme.text, fontSize: 18, fontWeight: "900" },
    summarySub: { color: theme.muted, fontSize: 11, marginTop: 4 },

    // ── Profit card ──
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

    // ── List rows ──
    listRow: {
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
    listRank: {
      color: theme.muted,
      fontSize: 13,
      fontWeight: "900",
      width: 28,
      textAlign: "center",
    },
    listName: { color: theme.text, fontSize: 14, fontWeight: "800" },
    listMeta: { color: theme.sub, fontSize: 12, marginTop: 2 },
    listValue: { color: theme.primary, fontSize: 15, fontWeight: "900" },

    // ── Payment breakdown ──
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
  });
};