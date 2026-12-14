// app/(tabs)/sales.tsx
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDb } from "../../src/infra/db";
import {
  listSalesByDayGroups,
  SaleGroup,
  TransactionRow,
} from "../../src/infra/transactionRepo";

import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportSalesPdf } from "../../src/services/pdfReport";
import { printXReading } from "../../src/services/receiptService";
import { exportEJournal } from "../../src/services/eJournalService";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

type Filter = "ALL" | "CASH" | "CASHLESS" | "UTANG";
type PickerTarget = "FROM" | "TO" | null;

function areSaleGroupsEqual(a: SaleGroup[], b: SaleGroup[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const g1 = a[i];
    const g2 = b[i];
    if (
      g1.sale_date !== g2.sale_date ||
      g1.total_cents !== g2.total_cents ||
      g1.count !== g2.count ||
      g1.items.length !== g2.items.length
    ) {
      return false;
    }
    for (let j = 0; j < g1.items.length; j++) {
      const it1 = g1.items[j];
      const it2 = g2.items[j];
      if (
        it1.id !== it2.id ||
        it1.receipt_no !== it2.receipt_no ||
        it1.total_cents !== it2.total_cents ||
        it1.status !== it2.status ||
        it1.payment_type !== it2.payment_type ||
        it1.utang_paid_cents !== it2.utang_paid_cents
      ) {
        return false;
      }
    }
  }
  return true;
}

function money(cents: number) {
  const val = cents / 100;
  const fixed = Math.abs(val).toFixed(2);
  const parts = fixed.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (val < 0 ? "-₱" : "₱") + parts.join(".");
}

function localDateFromISO(dt: string): Date {
  return new Date(dt);
}

function formatTime(dt: string) {
  return localDateFromISO(dt).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(dt: string) {
  return localDateFromISO(dt).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function ymdLocal(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function prettyShort(d: Date) {
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function rangeLabel(from: Date | null, to: Date | null) {
  if (!from && !to) return "All dates";
  if (from && !to) return `From ${prettyShort(from)}`;
  if (!from && to) return `Up to ${prettyShort(to)}`;
  return `${prettyShort(from!)} – ${prettyShort(to!)}`;
}

const PAGE_SIZE = 120;

// ─── Sale Card ────────────────────────────────────────────────
const SaleCard = React.memo(function SaleCard({
  item,
  onPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: TransactionRow;
  onPress: (item: TransactionRow) => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const isVoided = item.status === "VOIDED";
  const paidCents = item.utang_paid_cents ?? 0;
  const remainingCents = item.payment_type === "UTANG"
    ? Math.max((item.total_cents ?? 0) - paidCents, 0)
    : 0;
  const isUtangPaid = item.payment_type === "UTANG" && remainingCents <= 0 && (item.total_cents ?? 0) > 0;
  const isUtangPartial = item.payment_type === "UTANG" && paidCents > 0 && !isUtangPaid;

  const handlePress = React.useCallback(() => onPress(item), [onPress, item]);

  let badgeLabel = "";
  let badgeColor = theme.muted;
  if (isVoided) { badgeLabel = "VOIDED"; badgeColor = theme.danger; }
  else if (isUtangPaid) { badgeLabel = "PAID"; badgeColor = "#22C55E"; }
  else if (isUtangPartial) { badgeLabel = "PARTIAL"; badgeColor = theme.warn; }
  else if (item.payment_type === "UTANG") { badgeLabel = "UTANG"; badgeColor = "#F87171"; }

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.saleCard,
        isVoided && styles.saleCardVoided,
        pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={styles.saleCardLeft}>
        <View style={[styles.paymentIconBox, { borderColor: isVoided ? theme.border : theme.primary + "33" }]}>
          {item.payment_type === "CASH" ? (
            <Feather name="dollar-sign" size={19} color={isVoided ? theme.muted : theme.primary} />
          ) : item.payment_type === "CASHLESS" ? (
            <Feather name="smartphone" size={19} color={isVoided ? theme.muted : theme.primary} />
          ) : (
            <Feather name="file-text" size={19} color={isVoided ? theme.muted : "#F87171"} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.saleCardPrimary, isVoided && { color: theme.muted }]} numberOfLines={1}>
            {item.payment_type === "UTANG" && item.customer_name
              ? item.customer_name
              : item.payment_type === "CASHLESS" && item.cashless_ref
                ? item.cashless_ref
                : item.payment_type}
          </Text>
          <Text style={styles.saleCardDate}>
            {formatDate(item.datetime)}{"  "}{formatTime(item.datetime)}
          </Text>
          <Text style={styles.saleCardReceipt} numberOfLines={1}>{item.receipt_no}</Text>
        </View>
      </View>
      <View style={styles.saleCardRight}>
        <Text style={[styles.saleCardAmount, isVoided && { color: theme.muted, textDecorationLine: "line-through" }]}>
          {money(item.total_cents)}
        </Text>
        {badgeLabel ? (
          <View style={[styles.badge, { borderColor: badgeColor + "55", backgroundColor: badgeColor + "18" }]}>
            <Text style={[styles.badgeText, { color: badgeColor }]}>{badgeLabel}</Text>
          </View>
        ) : (
          <Text style={styles.tapHint}>tap →</Text>
        )}
        {item.payment_type === "UTANG" && !isVoided && remainingCents > 0 && (
          <Text style={styles.remainingText}>{money(remainingCents)} left</Text>
        )}
        {item.sc_pwd_id ? (
          <View style={[styles.badge, { borderColor: theme.primary + "55", backgroundColor: theme.primary + "18", marginTop: 4 }]}>
            <Text style={[styles.badgeText, { color: theme.primary }]}>SC/PWD</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

// ─── Main Screen ──────────────────────────────────────────────
import { getPreloadedSales, setPreloadedSales } from "../../src/services/appPreloadService";

export default function SalesScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { alert, showAlert, hideAlert } = useAlert();
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const [groups, setGroups] = useState<SaleGroup[]>(() => getPreloadedSales());
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const [sales, setSales] = useState<TransactionRow[]>(() => getPreloadedSales().flatMap((g) => g.items));
  const [filter, setFilter] = useState<Filter>("ALL");
  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<Date | null>(null);
  const [draftTo, setDraftTo] = useState<Date | null>(null);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState("");
  const deferredSearchText = useDeferredValue(searchText);
  const [loading, setLoading] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [tempPickerDate, setTempPickerDate] = useState(new Date());
  const [appliedKey, setAppliedKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [printingX, setPrintingX] = useState(false);

  async function handlePrintX() {
    if (printingX) return;
    setPrintingX(true);
    try {
      await printXReading();
    } catch (e: any) {
      showAlert("Print Failed", e?.message ?? String(e), "danger");
    } finally {
      setPrintingX(false);
    }
  }
  const [businessName, setBusinessName] = useState("Tindahan");
  const includeItems = true;
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const fromDateRef = useRef<Date | null>(null);
  const toDateRef = useRef<Date | null>(null);

  const filtered = useMemo(() => {
    let list = filter === "ALL" ? sales : sales.filter((s) => s.payment_type === filter);
    if (deferredSearchText.trim()) {
      const q = deferredSearchText.trim().toLowerCase();
      list = list.filter((s) =>
        s.receipt_no?.toLowerCase().includes(q) ||
        s.customer_name?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [sales, filter, deferredSearchText]);

  const isLimitHit = sales.length >= PAGE_SIZE && !hasMore;

  async function refresh() {
    try {
      const db = await getDb();
      const name = await getBusinessDisplayName(db);
      setBusinessName(name);
      const allGroups = await listSalesByDayGroups(db, {
        fromDate: fromDateRef.current ? ymdLocal(fromDateRef.current) : null,
        toDate: toDateRef.current ? ymdLocal(toDateRef.current) : null,
        pageSize: PAGE_SIZE,
      });
      if (!areSaleGroupsEqual(groupsRef.current, allGroups)) {
        setGroups(allGroups);
        setSales(allGroups.flatMap((g) => g.items));
      }
      if (!fromDateRef.current && !toDateRef.current) {
        setPreloadedSales(allGroups);
      }
      setHasMore(allGroups.flatMap((g) => g.items).length >= PAGE_SIZE);
    } catch (e) {
      console.warn("[SalesScreen] refresh failed:", e);
    }
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const db = await getDb();
      const oldestDatetime = sales.length > 0 ? sales[sales.length - 1].datetime : null;
      if (!oldestDatetime) {
        setHasMore(false);
        return;
      }
      const moreGroups = await listSalesByDayGroups(db, {
        fromDate: fromDateRef.current ? ymdLocal(fromDateRef.current) : null,
        toDate: toDateRef.current ? ymdLocal(toDateRef.current) : null,
        cursorDatetime: oldestDatetime,
        pageSize: PAGE_SIZE,
      });
      const moreItems = moreGroups.flatMap((g) => g.items);
      if (moreItems.length === 0) {
        setHasMore(false);
        return;
      }
      // Merge new groups with existing ones without mutating React state or preload cache arrays
      const mergedMap = new Map<string, TransactionRow[]>();
      for (const g of groups) {
        mergedMap.set(g.sale_date, [...g.items]);
      }
      for (const g of moreGroups) {
        const existingList = mergedMap.get(g.sale_date);
        if (existingList) {
          const seenIds = new Set(existingList.map((r) => r.id));
          for (const item of g.items) {
            if (!seenIds.has(item.id)) {
              seenIds.add(item.id);
              existingList.push(item);
            }
          }
        } else {
          mergedMap.set(g.sale_date, [...g.items]);
        }
      }
      const mergedGroups: SaleGroup[] = [];
      for (const [sale_date, items] of mergedMap.entries()) {
        const nonVoided = items.filter((r) => r.status !== "VOIDED");
        mergedGroups.push({
          sale_date,
          total_cents: nonVoided.reduce((s, r) => s + (r.total_cents ?? 0), 0),
          count: nonVoided.length,
          items,
        });
      }
      mergedGroups.sort((a, b) => b.sale_date.localeCompare(a.sale_date));
      setGroups(mergedGroups);
      setSales(mergedGroups.flatMap((g) => g.items));
      setHasMore(moreItems.length >= PAGE_SIZE);
    } catch (e) {
      console.warn("[SalesScreen] loadMore failed:", e);
    } finally {
      setLoadingMore(false);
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

  function applyDates() {
    let nf = draftFrom, nt = draftTo;
    if (nf && nt && nf > nt) { const t = nf; nf = nt; nt = t; }
    fromDateRef.current = nf;
    toDateRef.current = nt;
    setFromDate(nf);
    setToDate(nt);
    setDateModalOpen(false);
    setHasMore(true);
    setAppliedKey((x) => x + 1);
  }

  function clearDates() {
    setDraftFrom(null); setDraftTo(null);
    fromDateRef.current = null; toDateRef.current = null;
    setFromDate(null); setToDate(null);
    setDateModalOpen(false);
    setHasMore(true);
    setAppliedKey((x) => x + 1);
  }

  const toggleExpand = useCallback((date: string) => {
    setExpandedDates((prev) => {
      const next = new Set(prev);
      next.has(date) ? next.delete(date) : next.add(date);
      return next;
    });
  }, []);

  function onPicked(event: any, selected?: Date) {
    if (event?.type === "dismissed") { setPickerTarget(null); return; }
    const d = selected ?? tempPickerDate;
    if (pickerTarget === "FROM") setDraftFrom(d);
    if (pickerTarget === "TO") setDraftTo(d);
    setPickerTarget(null);
  }

  async function onExport(type: "pdf" | "csv" | "ej") {
    if (exporting) return;
    try {
      setExporting(true);
      const db = await getDb();

      if (type === "ej") {
        let startYmd: string;
        if (fromDate) {
          startYmd = ymdLocal(fromDate);
        } else {
          const minRow = await db.getFirstAsync<{ min_date: string | null }>(
            "SELECT MIN(sale_date) AS min_date FROM transactions WHERE sale_date IS NOT NULL"
          );
          startYmd = minRow?.min_date ?? ymdLocal(new Date());
        }
        const endYmd = toDate ? ymdLocal(toDate) : ymdLocal(new Date());
        await exportEJournal(startYmd, endYmd);
        return;
      }

      // Build filters matching the UI filters to fetch all records from DB
      const whereParts: string[] = [];
      const args: any[] = [];

      if (fromDateRef.current) {
        whereParts.push("sale_date >= ?");
        args.push(ymdLocal(fromDateRef.current));
      }
      if (toDateRef.current) {
        whereParts.push("sale_date <= ?");
        args.push(ymdLocal(toDateRef.current));
      }
      if (filter !== "ALL") {
        whereParts.push("payment_type = ?");
        args.push(filter);
      }

      const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

      let allRows = await db.getAllAsync<TransactionRow>(
        `SELECT id, receipt_no, datetime, total_cents, payment_type, status,
                cashless_ref, customer_name,
                COALESCE(utang_paid_cents, 0) AS utang_paid_cents,
                utang_paid_at
         FROM transactions
         ${whereSql}
         ORDER BY datetime DESC`,
        args
      );

      // Apply search text filter if present
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        allRows = allRows.filter((s) =>
          s.receipt_no?.toLowerCase().includes(q) ||
          s.customer_name?.toLowerCase().includes(q)
        );
      }

      let rows: any[] = allRows;

      if (type === "pdf") {
        if (includeItems && rows.length > 0) {
          const ids = rows.map((r) => r.id);
          if (ids.length > 100) console.warn(`[SalesScreen] exportPdf: fetching items for ${ids.length} transactions`);
          const itemMap = new Map<number, {
            transaction_id: number; product_name_snapshot: string;
            qty: number; unit: string; unit_price_cents: number; line_total_cents: number; refunded_qty: number;
          }[]>();
          const CHUNK_SIZE = 500;
          for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
            const chunk = ids.slice(i, i + CHUNK_SIZE);
            const placeholders = chunk.map(() => "?").join(",");
            const itemRows = await db.getAllAsync<{
              transaction_id: number; product_name_snapshot: string;
              qty: number; unit: string; unit_price_cents: number; line_total_cents: number; refunded_qty: number;
            }>(
              `SELECT transaction_id, product_name_snapshot, qty, unit, unit_price_cents, line_total_cents, COALESCE(refunded_qty, 0) AS refunded_qty
               FROM transaction_items WHERE transaction_id IN (${placeholders}) ORDER BY transaction_id, id`,
              chunk
            );
            for (const item of itemRows) {
              if (!itemMap.has(item.transaction_id)) itemMap.set(item.transaction_id, []);
              itemMap.get(item.transaction_id)!.push(item);
            }
          }
          rows = rows.map((r) => ({ ...r, items: itemMap.get(r.id) ?? [] }));
        }
        await exportSalesPdf({ businessName, rows, filterLabel: filter, fromDate, toDate, includeItems });
      } else {
        const header = "Receipt No,Date,Time,Payment Type,Customer/Ref,Total,Status,Utang Paid,Remaining";
        const csvRows = rows.map((r) => {
          const dt = localDateFromISO(r.datetime);
          const paidCents = r.utang_paid_cents ?? 0;
          const remainingCents = r.payment_type === "UTANG" ? Math.max((r.total_cents ?? 0) - paidCents, 0) : 0;
          const customerRef = r.payment_type === "UTANG" && r.customer_name ? r.customer_name
            : r.payment_type === "CASHLESS" && r.cashless_ref ? r.cashless_ref : "";
          return [
            `"${r.receipt_no.replace(/"/g, '""')}"`,
            `"${dt.toLocaleDateString("en-PH").replace(/"/g, '""')}"`,
            `"${dt.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" }).replace(/"/g, '""')}"`,
            r.payment_type,
            `"${customerRef.replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
            (r.total_cents / 100).toFixed(2), r.status,
            (paidCents / 100).toFixed(2), (remainingCents / 100).toFixed(2),
          ].join(",");
        });
        const csv = "\uFEFF" + [header, ...csvRows].join("\n");
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const filename = `${businessName.replace(/[^a-zA-Z0-9]/g, "_")}_Sales_${dateStr}.csv`;
        const csvUri = `${FileSystem.cacheDirectory}${filename}`;
        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) { console.warn("[salesCsv] could not delete old file:", e); }
        await FileSystem.writeAsStringAsync(csvUri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, { mimeType: "text/csv", dialogTitle: `${businessName} — Sales Export`, UTI: "public.comma-separated-values-text" });
          } catch (e) {
            showAlert("CSV Saved", `File saved to ${filename}\n\nCouldn't open share dialog.`);
          }
        } else {
          showAlert("CSV Saved", `File saved to ${filename}\n\nSharing is not available on this device.`);
        }
      }
    } catch (e: any) {
      showAlert("Export failed", e?.message ?? String(e), "danger");
    } finally {
      setExporting(false);
    }
  }

  const promptExport = useCallback(() => {
    setExportConfirmVisible(true);
  }, []);

  const handlePressSaleCard = useCallback((item: TransactionRow) => {
    router.push(`/sale/${item.id}`);
  }, [router]);

  const renderSaleItem = useCallback(({ item }: { item: TransactionRow }) => (
    <SaleCard item={item} onPress={handlePressSaleCard} theme={theme} styles={styles} />
  ), [handlePressSaleCard, theme, styles]);

  const renderSectionHeader = useCallback(({ section }: { section: any }) => {
    const today = ymdLocal(new Date());
    const isToday = section.sale_date === today;
    return (
      <View style={{ marginBottom: 6 }}>
        <Pressable
          onPress={() => !isToday && toggleExpand(section.sale_date)}
          style={({ pressed }) => [{
            flexDirection: "row", alignItems: "center",
            backgroundColor: isToday ? theme.primary + "22" : theme.panel,
            borderRadius: 12, borderWidth: 1,
            borderColor: isToday ? theme.primary + "55" : theme.border,
            padding: 12, marginBottom: 6, opacity: pressed ? 0.8 : 1,
          }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: isToday ? theme.primary : theme.sub, fontSize: 12, fontWeight: "700" }}>
              {section.title}
            </Text>
            <Text style={{ color: theme.text, fontSize: 16, fontWeight: "900", marginTop: 2 }}>
              {money(section.total_cents)}
              <Text style={{ color: theme.muted, fontSize: 12, fontWeight: "600" }}>
                {"  "}{section.count} sale{section.count !== 1 ? "s" : ""}
              </Text>
            </Text>
          </View>
          {!isToday && (
            <Text style={{ color: theme.muted, fontSize: 13 }}>{section.expanded ? "▲" : "▼"}</Text>
          )}
        </Pressable>
      </View>
    );
  }, [toggleExpand, theme]);

  const hasDateFilter = fromDate !== null || toDate !== null;

  const renderFooter = useCallback(() => {
    if (!hasMore || sales.length === 0) return null;
    return (
      <View style={{ paddingHorizontal: theme.pad, paddingTop: 8, paddingBottom: 16 }}>
        <Pressable
          onPress={loadMore}
          disabled={loadingMore}
          style={({ pressed }) => ({
            backgroundColor: theme.panel,
            borderRadius: 12,
            borderWidth: 1.5,
            borderColor: theme.primary + "55",
            paddingVertical: 14,
            alignItems: "center",
            opacity: pressed || loadingMore ? 0.7 : 1,
          })}
        >
          {loadingMore ? (
            <ActivityIndicator color={theme.primary} size="small" />
          ) : (
            <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 14 }}>
              Load More
            </Text>
          )}
        </Pressable>
      </View>
    );
  }, [hasMore, sales.length, loadMore, loadingMore, theme]);

  const renderEmpty = useCallback(() => {
    return (
      <View style={styles.emptyState}>
        <Feather name="file-text" size={40} color={theme.muted} />
        <Text style={styles.emptyTitle}>No sales yet</Text>
        <Text style={styles.emptySub}>
          {hasDateFilter
            ? "Try a different date range or clear the filter"
            : "Complete a checkout in POS and it will appear here"}
        </Text>
      </View>
    );
  }, [hasDateFilter, styles, theme]);

  const sections = useMemo(() => {
    const list: {
      title: string;
      sale_date: string;
      total_cents: number;
      count: number;
      isToday: boolean;
      expanded: boolean;
      data: TransactionRow[];
    }[] = [];

    for (const group of groups) {
      let visibleItems = filter === "ALL"
        ? group.items
        : group.items.filter((s) => s.payment_type === filter);

      if (deferredSearchText.trim()) {
        const q = deferredSearchText.trim().toLowerCase();
        visibleItems = visibleItems.filter((s) =>
          s.receipt_no?.toLowerCase().includes(q) ||
          s.customer_name?.toLowerCase().includes(q)
        );
      }
      if (visibleItems.length === 0) continue;

      const today = ymdLocal(new Date());
      const isToday = group.sale_date === today;
      const expanded = isToday || expandedDates.has(group.sale_date);

      const dateLabel = isToday
        ? "Today"
        : new Date(group.sale_date + "T00:00:00").toLocaleDateString("en-PH", {
          weekday: "short", month: "short", day: "numeric", year: "numeric",
        });

      const groupNonVoided = visibleItems.filter((s) => s.status !== "VOIDED");
      const groupTotal = groupNonVoided.reduce((s, r) => s + (r.total_cents ?? 0), 0);

      list.push({
        title: dateLabel,
        sale_date: group.sale_date,
        total_cents: groupTotal,
        count: groupNonVoided.length,
        isToday,
        expanded,
        data: expanded ? visibleItems : [],
      });
    }
    return list;
  }, [groups, filter, deferredSearchText, expandedDates]);

  return (
    <View style={styles.root}>

      {/* ── Header (fixed, outside ScrollView) ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View>
          <Text style={styles.headerTitle}>Sales</Text>
          <Text style={[styles.headerSub, isLimitHit && { color: theme.warn }]}>
            {isLimitHit
              ? `Loaded ${sales.length} — use date filter to narrow`
              : `${filtered.length} result${filtered.length !== 1 ? "s" : ""}`}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginLeft: "auto", flexShrink: 1 }}>
          <Pressable
            onPress={handlePrintX}
            disabled={printingX}
            style={({ pressed }) => [
              styles.exportBtn,
              { borderColor: theme.primary + "55", backgroundColor: theme.tabActiveBg },
              (pressed || printingX) && { opacity: 0.7 }
            ]}
          >
            <Feather name="printer" size={13} color={theme.primary} />
            <Text style={[styles.exportBtnText, { color: theme.primary }]} numberOfLines={1}>
              {printingX ? "…" : "X-Read"}
            </Text>
          </Pressable>
          <Pressable onPress={promptExport} disabled={exporting} style={({ pressed }) => [styles.exportBtn, pressed && { opacity: 0.7 }]}>
            <Feather name="upload" size={13} color={theme.primary} />
            <Text style={styles.exportBtnText} numberOfLines={1}>{exporting ? "…" : "Export"}</Text>
          </Pressable>
        </View>
      </View>

      {/* ── ScrollView starts right below header ── */}
      <View style={{ flex: 1 }}>

          {/* ── Filter row ── */}
          <View style={[styles.filterRow, { paddingHorizontal: theme.pad }]}>
            <Pressable
              onPress={() => { setDraftFrom(fromDate); setDraftTo(toDate); setDateModalOpen(true); }}
              style={[styles.dateChip, hasDateFilter && styles.dateChipActive]}
            >
              <Feather name="calendar" size={13} color={hasDateFilter ? theme.primary : theme.sub} />
              <Text style={[styles.dateChipText, hasDateFilter && { color: theme.primary }]}>
                {hasDateFilter ? rangeLabel(fromDate, toDate) : "All dates"}
              </Text>
            </Pressable>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flex: 1, marginRight: -theme.pad }}
              contentContainerStyle={{ gap: 6, paddingVertical: 2, paddingRight: theme.pad }}
            >
              {(["ALL", "CASH", "CASHLESS", "UTANG"] as Filter[]).map((f) => {
                const active = filter === f;
                const iconColor = active ? theme.primary : theme.sub;
                const label = f === "ALL" ? "All" : f === "CASHLESS" ? "Cashless" : f === "UTANG" ? "Utang" : "Cash";
                return (
                  <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filterPill, active && styles.filterPillActive]}>
                    {f === "ALL" && <Feather name="layers" size={13} color={iconColor} />}
                    {f === "CASH" && <Feather name="dollar-sign" size={13} color={iconColor} />}
                    {f === "CASHLESS" && <Feather name="smartphone" size={13} color={iconColor} />}
                    {f === "UTANG" && <Feather name="file-text" size={13} color={iconColor} />}
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* ── Search bar ── */}
          <View style={styles.searchBar}>
            <Feather name="search" size={15} color={theme.muted} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search receipt # or customer..."
              placeholderTextColor={theme.muted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {searchText.length > 0 && (
              <Pressable onPress={() => setSearchText("")} hitSlop={10}>
                <Feather name="x" size={15} color={theme.sub} />
              </Pressable>
            )}
          </View>

          {/* ── Scrollable content ── */}
          <SectionList
            sections={sections}
            keyExtractor={(item: TransactionRow) => String(item.id)}
            renderItem={renderSaleItem}
            renderSectionHeader={renderSectionHeader}
            ListFooterComponent={renderFooter}
            ListEmptyComponent={renderEmpty}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: theme.pad, paddingBottom: navClearance + 20 }}
            removeClippedSubviews={true}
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
                    new Promise((resolve) => setTimeout(resolve, 200)),
                  ]);
                  setRefreshing(false);
                }}
                colors={[theme.primary]}
                tintColor={theme.primary}
              />
            }
          />
        </View>

      {/* ── Date Modal ── */}
      <Modal visible={dateModalOpen} transparent animationType="fade" onRequestClose={() => { setPickerTarget(null); setDateModalOpen(false); }}>
        {dateModalOpen && (
          <>
            <Pressable style={styles.modalBackdrop} onPress={() => { setPickerTarget(null); setDateModalOpen(false); }} />
            <View style={styles.modalBox}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Date Range</Text>
                <Pressable onPress={() => { setPickerTarget(null); setDateModalOpen(false); }} hitSlop={10}>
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
                      onPress={() => { setPickerTarget(t); setTempPickerDate(val ?? new Date()); }}
                      style={({ pressed }) => [styles.datePickerBtn, pressed && { opacity: 0.8 }]}
                    >
                      <Text style={styles.datePickerLabel}>{t === "FROM" ? "From" : "To"}</Text>
                      <Text style={styles.datePickerValue}>{val ? prettyShort(val) : "Any"}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {Platform.OS === "ios" && pickerTarget !== null && (
                <View style={{ marginTop: 12 }}>
                  <DateTimePicker
                    value={tempPickerDate}
                    mode="date"
                    display="inline"
                    onChange={onPicked}
                  />
                </View>
              )}
              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <Pressable onPress={() => { setPickerTarget(null); applyDates(); }} style={[styles.modalBtn, styles.modalBtnPrimary]}>
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>Apply</Text>
                </Pressable>
                <Pressable onPress={() => { setPickerTarget(null); clearDates(); }} style={styles.modalBtn}>
                  <Text style={styles.modalBtnText}>Clear</Text>
                </Pressable>
              </View>
            </View>
          </>
        )}
      </Modal>

      {Platform.OS === "android" && pickerTarget !== null && (
        <DateTimePicker
          value={tempPickerDate}
          mode="date"
          display="default"
          onChange={onPicked}
        />
      )}

      {/* ── Export Format Selection ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Sales</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {filtered.length} sale{filtered.length !== 1 ? "s" : ""}?{includeItems ? "\n\nNote: CSV export does not include line items." : ""}</Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    onExport("pdf");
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
                    onExport("csv");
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
                  onPress={() => {
                    setExportConfirmVisible(false);
                    onExport("ej");
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: theme.tabActiveBg,
                    borderWidth: 1.5,
                    borderColor: theme.primary + "55",
                    borderRadius: 12,
                    paddingVertical: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Feather name="folder" size={16} color={theme.primary} />
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 15 }}>E-Journal (.txt)</Text>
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

// ─── Styles ───────────────────────────────────────────────────
const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: theme.pad, paddingBottom: 14,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    headerTitle: { color: theme.text, fontSize: 22, fontWeight: "800" },
    headerSub: { color: theme.sub, fontSize: 12, marginTop: 2 },
    exportBtn: {
      paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10,
      backgroundColor: theme.tabActiveBg, borderWidth: 1, borderColor: theme.primary + "55",
      flexDirection: "row", alignItems: "center", gap: 5,
    },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },
    summaryBar: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: theme.pad, paddingVertical: 12,
      backgroundColor: theme.panel, borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    summaryItem: { flex: 1, alignItems: "center" },
    summaryValue: { color: theme.text, fontSize: 15, fontWeight: "900", flexShrink: 1 },
    summaryLabel: { color: theme.muted, fontSize: 11, marginTop: 2 },
    summaryDivider: { width: 1, height: 32, backgroundColor: theme.border },
    filterRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
    dateChip: {
      paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10,
      backgroundColor: theme.panel, borderWidth: 1.5, borderColor: theme.border,
      flexDirection: "row", alignItems: "center", gap: 6,
    },
    dateChipActive: { borderColor: theme.primary, backgroundColor: theme.tabActiveBg },
    dateChipText: { color: theme.sub, fontWeight: "700", fontSize: 12 },
    filterPill: {
      paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999,
      backgroundColor: theme.panel, borderWidth: 1.5, borderColor: theme.border,
      flexDirection: "row", alignItems: "center", gap: 5,
    },
    filterPillActive: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary },
    filterPillText: { color: theme.text, fontWeight: "700", fontSize: 12 },
    filterPillTextActive: { color: theme.primary, fontWeight: "900" },
    saleCard: {
      flexDirection: "row", alignItems: "center",
      backgroundColor: theme.panel, borderRadius: 16, borderWidth: 1,
      borderColor: theme.border, padding: 14, marginBottom: 8, gap: 12,
    },
    saleCardVoided: { opacity: 0.5, borderStyle: "dashed" },
    saleCardLeft: { flexDirection: "row", alignItems: "center", flex: 1, gap: 12 },
    paymentIconBox: {
      width: 42, height: 42, borderRadius: 12,
      backgroundColor: theme.tabActiveBg, borderWidth: 1,
      alignItems: "center", justifyContent: "center",
    },
    paymentIcon: { fontSize: 20 },
    saleCardPrimary: { color: theme.text, fontSize: 15, fontWeight: "800" },
    saleCardDate: { color: theme.sub, fontSize: 12, marginTop: 3 },
    saleCardReceipt: { color: theme.muted, fontSize: 10, marginTop: 2 },
    saleCardRight: { alignItems: "flex-end", gap: 4 },
    saleCardAmount: { color: theme.text, fontSize: 17, fontWeight: "900" },
    tapHint: { color: theme.muted, fontSize: 11 },
    remainingText: { color: "#F87171", fontSize: 11, fontWeight: "700" },
    badge: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1 },
    badgeText: { fontSize: 10, fontWeight: "900" },
    emptyState: { alignItems: "center", paddingTop: 60 },
    emptyTitle: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 12 },
    emptySub: { color: theme.sub, fontSize: 13, marginTop: 6, textAlign: "center", paddingHorizontal: 20 },
    modalBackdrop: {
      position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    modalBox: {
      position: "absolute", left: theme.pad, right: theme.pad, top: "25%",
      maxWidth: 500, alignSelf: "center",
      backgroundColor: theme.panel, borderRadius: 20,
      borderWidth: 1, borderColor: theme.border, padding: 16,
    },
    modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: "900" },
    modalSubtitle: { color: theme.sub, fontSize: 13, marginTop: 6 },
    datePickerBtn: {
      flex: 1, backgroundColor: theme.tabInactiveBg, borderRadius: 12,
      borderWidth: 1.5, borderColor: theme.border, padding: 12,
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
    searchBar: {
      flexDirection: "row", alignItems: "center",
      backgroundColor: theme.panel, borderRadius: 12, borderWidth: 1,
      borderColor: theme.border, paddingHorizontal: 12, paddingVertical: 8,
      marginHorizontal: theme.pad, marginBottom: 8, gap: 8,
    },
    searchInput: { flex: 1, color: theme.text, fontSize: 14, fontWeight: "600", paddingVertical: 0 },
  }), [theme]);
};