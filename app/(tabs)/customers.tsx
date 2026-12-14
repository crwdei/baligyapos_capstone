// app/(tabs)/customers.tsx
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import { Href, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Feather } from "@expo/vector-icons";
import { CustomerRow, listCustomersWithUnpaidCount, listCustomersWithUnpaidCountFiltered } from "../../src/infra/customerRepo";
import { getDb } from "../../src/infra/db";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { useAlert, ThemedAlert } from "../../src/ui/components";
import {
  CustomerUtangData,
  exportUtangPdf,
  UtangItem,
  UtangTransaction,
} from "../../src/services/utangReport";
import { CustomerWithCount, getPreloadedCustomers, setPreloadedCustomers } from "../../src/services/appPreloadService";
import { useTheme } from "../../src/ui/ThemeContext";

type PickerTarget = "FROM" | "TO" | null;

// ─── Helpers ──────────────────────────────────────────────────

function areCustomersWithCountEqual(a: CustomerWithCount[], b: CustomerWithCount[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const c1 = a[i];
    const c2 = b[i];
    if (
      c1.id !== c2.id ||
      c1.name !== c2.name ||
      c1.phone !== c2.phone ||
      c1.balance_cents !== c2.balance_cents ||
      c1.unpaid_txn_count !== c2.unpaid_txn_count
    ) {
      return false;
    }
  }
  return true;
}

// FIX 1: Manual formatter — toLocaleString("en-PH") fails on older Android
function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

function ymdLocal(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// FIX 4: Locale pinned to "en-PH" with try/catch — undefined locale is inconsistent
function prettyShort(d: Date) {
  try {
    return d.toLocaleDateString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
    });
  } catch {
    return ymdLocal(d);
  }
}

function rangeLabel(from: Date | null, to: Date | null) {
  if (!from && !to) return "All dates";
  if (from && !to) return `From ${prettyShort(from)}`;
  if (!from && to) return `Up to ${prettyShort(to)}`;
  return `${prettyShort(from!)} – ${prettyShort(to!)}`;
}

// ─── Customer Card ─────────────────────────────────────────────
const CustomerCard = memo(function CustomerCard({
  item,
  onPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: CustomerWithCount;
  onPress: () => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const balance = item.balance_cents ?? 0;
  const hasUtang = balance > 0;
  const txnCount = item.unpaid_txn_count ?? 0;

  const initials = item.name
    .trim()
    .split(" ")
    .filter((w) => w.length > 0)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        hasUtang && styles.cardUtang,
        pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={[styles.avatar, hasUtang && styles.avatarUtang]}>
        <Text style={[styles.avatarText, hasUtang && { color: "#F87171" }]}>
          {initials}
        </Text>
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.customerName} numberOfLines={1}>{item.name}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
          {item.phone ? (
            <Text style={styles.customerPhone}>{item.phone}</Text>
          ) : null}
          {hasUtang && txnCount > 0 && (
            <View style={styles.txnBadge}>
              <Text style={styles.txnBadgeText}>{txnCount} txn{txnCount !== 1 ? "s" : ""}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.balanceCol}>
        <Text style={[styles.balanceAmount, hasUtang ? styles.balanceUtang : styles.balanceClear]}>
          {money(balance)}
        </Text>
        <Text style={[styles.balanceLabel, hasUtang && { color: "#F87171" }]}>
          {hasUtang ? "utang" : "clear"}
        </Text>
      </View>
    </Pressable>
  );
});

// ─── Main Screen ───────────────────────────────────────────────
export default function CustomersTab() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { alert, showAlert, hideAlert } = useAlert();
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const [rows, setRows] = useState<CustomerWithCount[]>(() => getPreloadedCustomers());
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);

  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<Date | null>(null);
  const [draftTo, setDraftTo] = useState<Date | null>(null);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [tempPickerDate, setTempPickerDate] = useState(new Date());
  const [appliedKey, setAppliedKey] = useState(0);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);

  const fromDateRef = useRef<Date | null>(null);
  const toDateRef = useRef<Date | null>(null);

  const hasDateFilter = fromDate !== null || toDate !== null;

  // FIX 2: refresh() wrapped in try/catch — errors no longer silently swallowed
  // FIX: Use optimized single-query function instead of N+1 queries
  async function refresh() {
    try {
      const db = await getDb();
      let res: CustomerWithCount[];

      // Use optimized query based on whether date filter is active
      if (fromDateRef.current !== null || toDateRef.current !== null) {
        const fromYmd = fromDateRef.current ? ymdLocal(fromDateRef.current) : null;
        const toYmd   = toDateRef.current   ? ymdLocal(toDateRef.current)   : null;
        
        res = await listCustomersWithUnpaidCountFiltered(db, fromYmd, toYmd, 200);
      } else {
        res = await listCustomersWithUnpaidCount(db, 200);
        setPreloadedCustomers(res);
      }

      if (!areCustomersWithCountEqual(rowsRef.current, res)) {
        setRows(res);
      }
    } catch (e) {
      console.warn("[CustomersTab] refresh failed:", e);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        refresh();
      }, 350);
      return () => clearTimeout(timer);
    }, [appliedKey])
  );

  // Pre-indexed search tokens for O(1) matching without per-keystroke allocations
  const searchIndex = useMemo(() => {
    const map = new Map<number, string>();
    for (let i = 0; i < rows.length; i++) {
      const c = rows[i];
      map.set(c.id, (c.name || "").toLowerCase());
    }
    return map;
  }, [rows]);

  // Unified single-pass computation for filtered, stats, and sorted customers
  const { sorted, withUtangCount, totalCollectableCents, filteredTotal } = useMemo(() => {
    const query = deferredQ.trim().toLowerCase();
    const list: CustomerWithCount[] = [];
    let utangCount = 0;
    let collectable = 0;

    for (let i = 0; i < rows.length; i++) {
      const c = rows[i];
      if (query) {
        const nameLower = searchIndex.get(c.id) ?? c.name.toLowerCase();
        if (!nameLower.includes(query)) continue;
      }
      list.push(c);
      const bal = c.balance_cents ?? 0;
      if (bal > 0) {
        utangCount++;
        collectable += bal;
      }
    }

    list.sort((a, b) => {
      const au = (a.balance_cents ?? 0) > 0 ? 1 : 0;
      const bu = (b.balance_cents ?? 0) > 0 ? 1 : 0;
      if (au !== bu) return bu - au;
      return a.name.localeCompare(b.name);
    });

    return {
      sorted: list,
      withUtangCount: utangCount,
      totalCollectableCents: collectable,
      filteredTotal: list.length,
    };
  }, [rows, deferredQ, searchIndex]);

  function applyDates() {
    let nf = draftFrom, nt = draftTo;
    if (nf && nt && nf > nt) {
      console.warn("[CustomersTab] from > to — swapping silently");
      const t = nf; nf = nt; nt = t;
    }
    fromDateRef.current = nf;
    toDateRef.current = nt;
    setFromDate(nf);
    setToDate(nt);
    setPickerTarget(null);
    setDateModalOpen(false);
    setAppliedKey((x) => x + 1);
  }

  function clearDates() {
    setDraftFrom(null); setDraftTo(null);
    fromDateRef.current = null;
    toDateRef.current = null;
    setFromDate(null); setToDate(null);
    setPickerTarget(null);
    setDateModalOpen(false);
    setAppliedKey((x) => x + 1);
  }

  function onPicked(event: any, selected?: Date) {
    if (event?.type === "dismissed") { setPickerTarget(null); return; }
    const d = selected ?? tempPickerDate;
    if (pickerTarget === "FROM") setDraftFrom(d);
    if (pickerTarget === "TO") setDraftTo(d);
    setPickerTarget(null);
  }

  // FIX 3: setExporting(true) moved before async work — double-submit gap closed
  async function handleExport(type: "pdf" | "csv") {
    if (exporting) return;

    const customersWithUtang = rows.filter((c) => (c.balance_cents ?? 0) > 0);
    if (customersWithUtang.length === 0) {
      showAlert("No utang", "All customers are clear — nothing to export.");
      return;
    }

    setExporting(true);
    try {
      const db = await getDb();
      const businessName = await getBusinessDisplayName(db);

      const fromYmd = fromDate ? ymdLocal(fromDate) : null;
      const toYmd   = toDate   ? ymdLocal(toDate)   : null;

      if (type === "pdf") {
        const customersData: CustomerUtangData[] = [];

        for (const c of customersWithUtang) {
          const whereParts = [
            "customer_id = ?",
            "payment_type = 'UTANG'",
            "status = 'COMPLETED'",
          ];
          const args: any[] = [c.id];

          if (fromYmd) { whereParts.push("sale_date >= ?"); args.push(fromYmd); }
          if (toYmd)   { whereParts.push("sale_date <= ?"); args.push(toYmd); }

          const txRows = await db.getAllAsync<{
            id: number;
            receipt_no: string;
            datetime: string;
            sale_date: string;
            total_cents: number;
            utang_paid_cents: number;
          }>(
            `SELECT id, receipt_no, datetime, sale_date,
                    total_cents,
                    COALESCE(utang_paid_cents, 0) AS utang_paid_cents
             FROM transactions
             WHERE ${whereParts.join(" AND ")}
             ORDER BY datetime DESC`,
            args
          );

          if (txRows.length === 0) continue;

          const transactions: UtangTransaction[] = [];

          for (const tx of txRows) {
            const itemRows = await db.getAllAsync<UtangItem>(
              `SELECT product_name_snapshot, qty, unit, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
               FROM transaction_items
               WHERE transaction_id = ?
               ORDER BY id ASC`,
              [tx.id]
            );

            transactions.push({
              id: tx.id,
              receipt_no: tx.receipt_no,
              datetime: tx.datetime,
              sale_date: tx.sale_date,
              total_cents: tx.total_cents,
              utang_paid_cents: tx.utang_paid_cents,
              items: itemRows,
            });
          }

          const filteredBalance = transactions.reduce(
            (sum, tx) => sum + Math.max(tx.total_cents - tx.utang_paid_cents, 0),
            0
          );

          customersData.push({
            id: c.id,
            name: c.name,
            phone: c.phone,
            balance_cents: filteredBalance,
            transactions,
          });
        }

        if (customersData.length === 0) {
          showAlert(
            "No data",
            hasDateFilter
              ? "No utang transactions found in the selected date range."
              : "No utang transactions found."
          );
          return;
        }

        await exportUtangPdf({
          businessName,
          customers: customersData,
          showOnlyUnpaid: true,
          dateRangeLabel: hasDateFilter ? rangeLabel(fromDate, toDate) : undefined,
        });
      } else {
        // Build CSV
        const header = hasDateFilter
          ? "Customer,Phone,Filtered Balance,Total Transactions,Total Owed,Total Paid,Remaining"
          : "Customer,Phone,Balance,Total Transactions,Total Owed,Total Paid,Remaining";
        
        // Fetch transaction details for each customer
        const enrichedRows: string[] = [];
        for (let i = 0; i < customersWithUtang.length; i++) {
          const c = customersWithUtang[i];
          const whereParts = [
            "customer_id = ?",
            "payment_type = 'UTANG'",
            "status = 'COMPLETED'",
          ];
          const args: any[] = [c.id];
          if (fromYmd) { whereParts.push("sale_date >= ?"); args.push(fromYmd); }
          if (toYmd)   { whereParts.push("sale_date <= ?"); args.push(toYmd); }
          
          const summary = await db.getFirstAsync<{
            count: number;
            total_owed: number;
            total_paid: number;
          }>(
            `SELECT COUNT(*) as count,
                    SUM(total_cents) as total_owed,
                    SUM(COALESCE(utang_paid_cents, 0)) as total_paid
             FROM transactions
             WHERE ${whereParts.join(" AND ")}`,
            args
          );
          
          const count = summary?.count ?? 0;
          const totalOwed = summary?.total_owed ?? 0;
          const totalPaid = summary?.total_paid ?? 0;
          const remaining = totalOwed - totalPaid;
          
          enrichedRows.push([
            `"${c.name.replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
            `"${(c.phone ?? "").replace(/"/g, '""')}"`,
            (((hasDateFilter ? remaining : c.balance_cents) || 0) / 100).toFixed(2),
            count,
            (totalOwed / 100).toFixed(2),
            (totalPaid / 100).toFixed(2),
            (remaining / 100).toFixed(2),
          ].join(","));
        }
        
        const csv = "\uFEFF" + [header, ...enrichedRows].join("\n");
        
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
        const filename = `${safeName}_Utang_${dateStr}.csv`;
        const csvUri = `${FileSystem.cacheDirectory}${filename}`;
        
        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) {
          console.warn("[utangCsv] could not delete old file:", e);
        }
        
        await FileSystem.writeAsStringAsync(csvUri, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        
        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, {
              mimeType: "text/csv",
              dialogTitle: `${businessName} — Utang Export`,
              UTI: "public.comma-separated-values-text",
            });
          } catch (e) {
            console.warn("[utangCsv] Share failed:", e);
            showAlert(
              "CSV Saved",
              `File saved to ${filename}\n\nCouldn't open share dialog. You can find the file in your device's cache folder.`
            );
          }
        } else {
          showAlert(
            "CSV Saved",
            `File saved to ${filename}\n\nSharing is not available on this device.`
          );
        }
      }
    } catch (e: any) {
      showAlert("Export failed", e?.message ?? String(e), "danger");
    } finally {
      setExporting(false);
    }
  }

  function promptExport() {
    setExportConfirmVisible(true);
  }

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Customers</Text>
          <Text style={styles.headerSub}>
            {withUtangCount} with utang · {filteredTotal} total
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Pressable
            onPress={() => {
              setDraftFrom(fromDate);
              setDraftTo(toDate);
              setDateModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.dateChip,
              hasDateFilter && styles.dateChipActive,
              { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 5 },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Feather name="calendar" size={13} color={hasDateFilter ? theme.primary : theme.sub} />
            {hasDateFilter && (
              <Text style={[styles.dateChipText, { color: theme.primary }]} numberOfLines={1}>
                Filtered
              </Text>
            )}
          </Pressable>

          {withUtangCount > 0 && (
            <Pressable
              onPress={promptExport}
              disabled={exporting || sorted.length === 0}
              style={({ pressed }) => [
                styles.exportBtn,
                { flexDirection: "row", alignItems: "center", gap: 5 },
                (pressed || exporting) && { opacity: 0.5 },
              ]}
            >
              <Feather name="upload" size={13} color={theme.primary} />
              <Text style={styles.exportBtnText}>
                {exporting ? "…" : "Export"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={{ flex: 1 }}>
        {/* Date Filter Banner */}
        {hasDateFilter && (
          <View style={styles.filterBanner}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <Feather name="calendar" size={13} color={theme.primary} />
              <Text style={styles.filterBannerText} numberOfLines={1}>
                {rangeLabel(fromDate, toDate)}
              </Text>
            </View>
            <Pressable onPress={clearDates} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Feather name="x" size={13} color={theme.primary} />
              <Text style={styles.filterBannerClear}>Clear</Text>
            </Pressable>
          </View>
        )}

        {/* ── Compact Total Collectable Strip ── */}
        <View style={styles.collectableStrip}>
          <View style={styles.collectableStripLeft}>
            <View style={styles.collectableBadge}>
              <Text style={styles.collectableBadgeText}>COLLECTABLE</Text>
            </View>
            <Text
              style={styles.collectableAmount}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {money(totalCollectableCents)}
            </Text>
          </View>
          <Text style={styles.collectableCountText} numberOfLines={1}>
            {withUtangCount} with utang
          </Text>
        </View>

        {/* Search Bar */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Feather name="search" size={15} color={theme.muted} style={{ marginRight: 6 }} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search customer name..."
              placeholderTextColor={theme.muted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {q.length > 0 && (
              <Pressable onPress={() => setQ("")} hitSlop={8}>
                <Feather name="x" size={15} color={theme.sub} />
              </Pressable>
            )}
          </View>
        </View>

        {/* Customer List */}
        <FlatList
          data={sorted}
          keyExtractor={(x) => String(x.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: theme.pad, paddingTop: 12, paddingBottom: navClearance + 20 }}
          showsVerticalScrollIndicator={false}
          // ✅ Performance optimizations
          removeClippedSubviews={Platform.OS === "android"}
          maxToRenderPerBatch={6}
          windowSize={4}
          initialNumToRender={8}
          updateCellsBatchingPeriod={50}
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
              progressViewOffset={0}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Feather name="users" size={44} color={theme.muted} />
              <Text style={styles.emptyTitle}>
                {q ? "No results" : "No customers yet"}
              </Text>
              <Text style={styles.emptySub}>
                {q
                  ? `No customer matches "${q}"`
                  : "Customers are added automatically when you checkout as UTANG"}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <CustomerCard
              item={item}
              onPress={() => router.push(`/customer/${item.id}` as Href)}
              theme={theme}
              styles={styles}
            />
          )}
        />
      </View>

      {/* ── Date Range Modal ── */}
      <Modal
        visible={dateModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPickerTarget(null);
          setDateModalOpen(false);
        }}
      >
        {dateModalOpen && (
          <>
            <Pressable
              style={styles.modalBackdrop}
              onPress={() => {
                setPickerTarget(null);
                setDateModalOpen(false);
              }}
            />
            <View style={styles.modalBox}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Date Range</Text>
                <Pressable
                  onPress={() => {
                    setPickerTarget(null);
                    setDateModalOpen(false);
                  }}
                  hitSlop={10}
                >
                  <Text style={{ color: theme.sub, fontWeight: "800" }}>Close</Text>
                </Pressable>
              </View>

              <Text style={styles.modalSubtitle}>{rangeLabel(draftFrom, draftTo)}</Text>

              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                {(["FROM", "TO"] as const).map((t) => {
                  const val = t === "FROM" ? draftFrom : draftTo;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => {
                        setPickerTarget(t);
                        setTempPickerDate(val ?? new Date());
                      }}
                      style={({ pressed }) => [styles.datePickerBtn, pressed && { opacity: 0.8 }]}
                    >
                      <Text style={styles.datePickerLabel}>{t === "FROM" ? "From" : "To"}</Text>
                      <Text style={styles.datePickerValue}>{val ? prettyShort(val) : "Any"}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {pickerTarget && (
                <DateTimePicker
                  value={tempPickerDate}
                  mode="date"
                  display="default"
                  onChange={onPicked}
                />
              )}

              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <Pressable onPress={applyDates} style={[styles.modalBtn, styles.modalBtnPrimary]}>
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>Apply</Text>
                </Pressable>
                <Pressable onPress={clearDates} style={styles.modalBtn}>
                  <Text style={styles.modalBtnText}>Clear</Text>
                </Pressable>
              </View>
            </View>
          </>
        )}
      </Modal>

      {/* ── Export Format Selection ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Utang Report</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {rows.filter((c) => (c.balance_cents ?? 0) > 0).length} customer{rows.filter((c) => (c.balance_cents ?? 0) > 0).length !== 1 ? "s" : ""} with utang?</Text>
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

// ─── Styles ────────────────────────────────────────────────────
const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    headerTitle: { color: theme.text, fontSize: 22, fontWeight: "800" },
    headerSub: { color: theme.sub, fontSize: 12, marginTop: 2 },

    dateChip: {
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: theme.panel,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    dateChipActive: {
      borderColor: theme.primary,
      backgroundColor: theme.tabActiveBg,
    },
    dateChipText: { color: theme.sub, fontWeight: "700", fontSize: 12 },

    exportBtn: {
      backgroundColor: theme.tabActiveBg,
      borderWidth: 1.5,
      borderColor: theme.primary + "55",
      borderRadius: 10,
      paddingVertical: 9,
      paddingHorizontal: 14,
    },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },

    filterBanner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: theme.pad,
      paddingVertical: 10,
      backgroundColor: theme.tabActiveBg,
      borderBottomWidth: 1,
      borderBottomColor: theme.primary + "33",
      gap: 8,
    },
    filterBannerText: { color: theme.primary, fontSize: 12, fontWeight: "700", flex: 1 },
    filterBannerClear: { color: theme.danger, fontSize: 12, fontWeight: "800", flexShrink: 0 },

    collectableStrip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: theme.panel,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: "#F8717133",
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginTop: 10,
      marginHorizontal: theme.pad,
    },
    collectableStripLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      flex: 1,
      marginRight: 8,
      minWidth: 0,
    },
    collectableBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 5,
      backgroundColor: "#F8717118",
      borderWidth: 1,
      borderColor: "#F8717144",
      flexShrink: 0,
    },
    collectableBadgeText: {
      color: "#F87171",
      fontSize: 9,
      fontWeight: "900",
      letterSpacing: 0.5,
    },
    collectableAmount: {
      color: "#F87171",
      fontSize: 15,
      fontWeight: "900",
      letterSpacing: -0.3,
      flexShrink: 1,
    },
    collectableCountText: {
      color: theme.sub,
      fontSize: 12,
      fontWeight: "700",
      flexShrink: 0,
    },

    searchRow: {
      paddingHorizontal: theme.pad,
      paddingTop: 8,
      paddingBottom: 8,
    },
    searchBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 8,
      gap: 10,
    },
    searchIcon: { fontSize: 16, opacity: 0.6 },
    searchInput: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600", paddingVertical: 0 },
    clearBtn: { color: theme.sub, fontSize: 16, fontWeight: "900" },

    listContent: { paddingTop: theme.pad, paddingBottom: 32 },

    card: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      marginBottom: 10,
      gap: 14,
    },
    cardUtang: {
      borderColor: "#F87171" + "44",
      backgroundColor: "#F87171" + "08",
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 2,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarUtang: {
      backgroundColor: "#F87171" + "15",
      borderColor: "#F87171" + "44",
    },
    avatarText: { color: theme.sub, fontSize: 16, fontWeight: "900" },
    customerName: { color: theme.text, fontSize: 16, fontWeight: "800", letterSpacing: -0.3 },
    customerPhone: { color: theme.muted, fontSize: 13, letterSpacing: 0.2 },
    txnBadge: {
      backgroundColor: "#F87171" + "22",
      borderRadius: 8,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderWidth: 1,
      borderColor: "#F87171" + "44",
    },
    txnBadgeText: { color: "#F87171", fontSize: 10, fontWeight: "800" },
    balanceCol: { alignItems: "flex-end" },
    balanceAmount: { fontSize: 17, fontWeight: "900", letterSpacing: -0.5 },
    balanceUtang: { color: "#F87171" },
    balanceClear: { color: theme.muted },
    balanceLabel: { color: theme.muted, fontSize: 11, marginTop: 4, textTransform: "uppercase", letterSpacing: 0.5 },

    emptyState: { alignItems: "center", paddingTop: 80, paddingHorizontal: 32 },
    emptyTitle: { color: theme.text, fontSize: 20, fontWeight: "800", marginTop: 16, letterSpacing: -0.5 },
    emptySub: {
      color: theme.sub,
      fontSize: 14,
      marginTop: 8,
      textAlign: "center",
      lineHeight: 20,
    },

    modalBackdrop: {
      position: "absolute",
      top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    modalBox: {
      position: "absolute",
      left: theme.pad, right: theme.pad, top: "25%",
      maxWidth: 500, alignSelf: "center",
      backgroundColor: theme.panel,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
    },
    modalHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: "900" },
    modalSubtitle: { color: theme.sub, fontSize: 13, marginTop: 6 },
    datePickerBtn: {
      flex: 1,
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      padding: 12,
    },
    datePickerLabel: { color: theme.muted, fontSize: 11, fontWeight: "700" },
    datePickerValue: { color: theme.text, fontSize: 14, fontWeight: "800", marginTop: 4 },
    modalBtn: {
      flex: 1, paddingVertical: 13, borderRadius: 12,
      backgroundColor: theme.tabInactiveBg, borderWidth: 1,
      borderColor: theme.border, alignItems: "center",
    },
    modalBtnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary },
    modalBtnText: { color: theme.text, fontWeight: "800", fontSize: 14 },
    loadingBox: { paddingTop: 60, alignItems: "center" },
  }), [theme]);
};