// app/purchase/index.tsx

import DateTimePicker from "@react-native-community/datetimepicker";
import * as FileSystem from "expo-file-system/legacy";
import { useFocusEffect, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionSheetIOS,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { deletePurchase, listPurchases, PurchaseRow } from "../../src/infra/purchaseRepo";
import { getPreloadedPurchases, setPreloadedPurchases } from "../../src/services/appPreloadService";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportPurchasePdf } from "../../src/services/purchasePdf";
import { ThemedAlert, ThemedConfirm, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Types ────────────────────────────────────────────────────

type FilterKey = "today" | "week" | "month" | "all" | "custom";

// ─── Helpers ──────────────────────────────────────────────────

function arePurchasesEqual(a: PurchaseRow[], b: PurchaseRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = b[i];
    if (
      p1.id !== p2.id ||
      p1.product_id !== p2.product_id ||
      p1.product_name !== p2.product_name ||
      p1.qty !== p2.qty ||
      p1.unit !== p2.unit ||
      p1.cost_per_unit_cents !== p2.cost_per_unit_cents ||
      p1.total_cost_cents !== p2.total_cost_cents ||
      p1.other_costs_cents !== p2.other_costs_cents ||
      p1.grand_total_cents !== p2.grand_total_cents ||
      p1.supplier !== p2.supplier ||
      p1.notes !== p2.notes ||
      p1.purchase_date !== p2.purchase_date
    ) {
      return false;
    }
  }
  return true;
}

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${c}`;
}

function formatDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${months[parseInt(m) - 1]} ${parseInt(d)}, ${y}`;
}

function formatMonth(dateStr: string): string {
  const [y, m] = dateStr.split("-");
  const months = ["January","February","March","April","May","June",
    "July","August","September","October","November","December"];
  return `${months[parseInt(m) - 1]} ${y}`;
}

function getDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getFilterRange(filter: FilterKey, customFrom?: string, customTo?: string): { from?: string; to?: string } {
  const today = new Date();
  const todayStr = getDateString(today);
  if (filter === "today") return { from: todayStr, to: todayStr };
  if (filter === "week") {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return { from: getDateString(start), to: todayStr };
  }
  if (filter === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: getDateString(start), to: todayStr };
  }
  if (filter === "custom") return { from: customFrom, to: customTo };
  return {};
}

function buildCsv(rows: PurchaseRow[]): string {
  const header = "Date,Product,Qty,Unit,Cost/Unit,Subtotal,Other Costs,Grand Total,Supplier,Notes";
  const lines = rows.map((r) => [
    r.purchase_date,
    `"${r.product_name.replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
    r.qty,
    r.unit,
    (r.cost_per_unit_cents / 100).toFixed(2),
    (r.total_cost_cents / 100).toFixed(2),
    (r.other_costs_cents / 100).toFixed(2),
    (r.grand_total_cents / 100).toFixed(2),
    `"${(r.supplier ?? "").replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
    `"${(r.notes ?? "").replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
  ].join(","));
  // Add UTF-8 BOM for Excel compatibility
  return "\uFEFF" + [header, ...lines].join("\n");
}

function FilterPill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const {
    theme: theme
  } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999,
        backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg,
        borderWidth: 1.5, borderColor: active ? theme.primary : theme.border,
        opacity: pressed ? 0.8 : 1, marginRight: 8,
      })}
    >
      <Text style={{ color: active ? theme.primary : theme.sub, fontWeight: "800", fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
  );
}

const PurchaseCard = React.memo(function PurchaseCard({
  item,
  styles,
  onLongPress,
  onTap,
  onDelete,
}: {
  item: PurchaseRow;
  styles: ReturnType<typeof useStyles>;
  onLongPress: (item: PurchaseRow) => void;
  onTap: (item: PurchaseRow) => void;
  onDelete: (item: PurchaseRow) => void;
}) {
  const handleTap = React.useCallback(() => onTap(item), [onTap, item]);
  const handleLongPress = React.useCallback(() => onLongPress(item), [onLongPress, item]);

  return (
    <Pressable
      onPress={handleTap}
      onLongPress={handleLongPress}
      delayLongPress={400}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.75 }]}
    >
      <View style={styles.cardTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardName} numberOfLines={1}>{item.product_name}</Text>
          <Text style={styles.cardMeta}>
            {item.qty} {item.unit} @ {money(item.cost_per_unit_cents)}/{item.unit}
            {item.supplier ? ` • ${item.supplier}` : ""}
          </Text>
          {item.notes ? (
            <Text style={styles.cardNotes} numberOfLines={1}>{item.notes}</Text>
          ) : null}
        </View>
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Text style={styles.cardTotal}>{money(item.grand_total_cents)}</Text>
          {item.other_costs_cents > 0 && (
            <Text style={styles.cardOther}>+{money(item.other_costs_cents)} other</Text>
          )}
          <Text style={styles.cardDate}>{formatDate(item.purchase_date)}</Text>
        </View>
      </View>
    </Pressable>
  );
});



// ─── Filters config ───────────────────────────────────────────

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week",  label: "This week" },
  { key: "month", label: "This month" },
  { key: "all",   label: "All" },
  { key: "custom", label: "Custom" },
];

// ─── Main Screen ──────────────────────────────────────────────

const PAGE_SIZE = 30;

export default function PurchaseHistoryScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();
  const [allPurchases, setAllPurchases] = useState<PurchaseRow[]>(() => getPreloadedPurchases());
  const allPurchasesRef = useRef(allPurchases);
  allPurchasesRef.current = allPurchases;

  const [activeFilter, setActiveFilter] = useState<FilterKey>("month");
  const [exporting, setExporting] = useState(false);

  // Custom date range
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return getDateString(d);
  });
  const [customTo, setCustomTo] = useState<string>(getDateString(new Date()));
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);

  const [refreshing, setRefreshing] = useState(false);
  const [actionTarget, setActionTarget] = useState<PurchaseRow | null>(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseRow | null>(null);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);
  const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);
  const deletingRef = useRef(false);
  const exportingRef = useRef(false);

  // Reset pagination when filter or search changes
  useEffect(() => {
    setDisplayLimit(PAGE_SIZE);
  }, [activeFilter, customFrom, customTo, deferredSearch]);

  useFocusEffect(
    useCallback(() => {
      // 350ms debounce: if user pops back quickly, no DB query runs
      const timer = setTimeout(() => {
        loadPurchases();
      }, 350);
      return () => clearTimeout(timer);
    }, [])
  );

  async function loadPurchases() {
    try {
      const db = await getDb();
      const data = await listPurchases(db);
      setPreloadedPurchases(data);
      if (!arePurchasesEqual(allPurchasesRef.current, data)) {
        setAllPurchases(data);
      }
    } catch (e) {
      console.warn("[PurchaseHistory] load failed:", e);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadPurchases();
    setRefreshing(false);
  }

  // Full filtered list for accurate grand totals and exports
  const purchases = useMemo(() => {
    const { from, to } = getFilterRange(activeFilter, customFrom, customTo);
    let filtered = !from ? allPurchases : allPurchases.filter((p) => {
      if (from && p.purchase_date < from) return false;
      if (to && p.purchase_date > to) return false;
      return true;
    });
    
    // Apply search filter
    const q = deferredSearch.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter((p) => 
        p.product_name.toLowerCase().includes(q) ||
        (p.supplier && p.supplier.toLowerCase().includes(q))
      );
    }
    
    return filtered;
  }, [allPurchases, activeFilter, customFrom, customTo, deferredSearch]);

  // Visible slice for fast UI rendering
  const visiblePurchases = useMemo(() => {
    return purchases.slice(0, displayLimit);
  }, [purchases, displayLimit]);

  const hasMore = purchases.length > displayLimit;

  // Group by month (single pass: build sections directly from visible slice)
  const sections = useMemo(() => {
    if (visiblePurchases.length === 0) return [];
    const map = new Map<string, PurchaseRow[]>();
    for (const p of visiblePurchases) {
      const monthKey = p.purchase_date.slice(0, 7); // 'YYYY-MM'
      if (!map.has(monthKey)) map.set(monthKey, []);
      map.get(monthKey)!.push(p);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, items]) => ({
        title: formatMonth(month + "-01"),
        count: items.length,
        monthTotal: items.reduce((s, i) => s + i.grand_total_cents, 0),
        data: items,
      }));
  }, [visiblePurchases]);

  const grandTotal = useMemo(
    () => purchases.reduce((s, p) => s + p.grand_total_cents, 0),
    [purchases]
  );

  const filterLabel = FILTERS.find((f) => f.key === activeFilter)?.label ?? "All";

  // ── Long press action sheet ──
  const navigateToEdit = useCallback((item: PurchaseRow) => {
    router.push({
      pathname: "/purchase/edit",
      params: {
        id: String(item.id),
        productName: item.product_name,
        unit: item.unit,
        qty: String(item.qty),
        costPerUnit: (item.cost_per_unit_cents / 100).toFixed(2),
        otherCosts: (item.other_costs_cents / 100).toFixed(2),
        supplier: item.supplier ?? "",
        notes: item.notes ?? "",
        purchaseDate: item.purchase_date,
        productId: item.product_id !== null ? String(item.product_id) : "",
      },
    });
  }, [router]);

  const confirmDelete = useCallback((item: PurchaseRow) => {
    setDeleteTarget(item);
    setDeleteConfirmVisible(true);
  }, []);

  const handleLongPress = useCallback((item: PurchaseRow) => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "Edit", "Delete"],
          destructiveButtonIndex: 2,
          cancelButtonIndex: 0,
          title: item.product_name,
        },
        (idx) => {
          if (idx === 1) navigateToEdit(item);
          if (idx === 2) confirmDelete(item);
        }
      );
    } else {
      setActionTarget(item);
    }
  }, [navigateToEdit, confirmDelete]);

  async function handleDelete(item: PurchaseRow) {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const db = await getDb();
      await deletePurchase(db, item.id);

      setAllPurchases((prev) => {
        const next = prev.filter((p) => p.id !== item.id);
        setPreloadedPurchases(next);
        return next;
      });
    } catch (e: any) {
      showAlert("Delete failed", e?.message ?? String(e), "danger");
    } finally {
      deletingRef.current = false;
    }
  }

  // ── Export ──
  async function handleExport(type: "pdf" | "csv") {
    if (exportingRef.current) return;
    if (purchases.length === 0) {
      showAlert("Nothing to export", "No records in the selected period.", "warn");
      return;
    }
    exportingRef.current = true;
    setExporting(true);
    try {
      const db = await getDb();
      const businessName = await getBusinessDisplayName(db);

      if (type === "pdf") {
        await exportPurchasePdf({ businessName, purchases, filterLabel });
      } else {
        const csv = buildCsv(purchases);
        const now = new Date();
        const dateStr = getDateString(now);
        const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
        const filename = `${safeName}_Kompra_${dateStr}.csv`;
        const csvUri = `${FileSystem.cacheDirectory}${filename}`;

        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) {
          console.warn("[purchaseCsv] could not delete old file:", e);
        }

        await FileSystem.writeAsStringAsync(csvUri, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, {
              mimeType: "text/csv",
              dialogTitle: `${businessName} — Kompra Export`,
              UTI: "public.comma-separated-values-text",
            });
          } catch (e) {
            console.warn("[purchaseCsv] Share failed:", e);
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
      exportingRef.current = false;
      setExporting(false);
    }
  }

  const promptExport = useCallback(() => {
    setExportConfirmVisible(true);
  }, []);

  const handleTapPurchaseCard = useCallback((item: PurchaseRow) => {
    navigateToEdit(item);
  }, [navigateToEdit]);

  const handleLongPressPurchaseCard = useCallback((item: PurchaseRow) => {
    handleLongPress(item);
  }, [handleLongPress]);

  const handleDeletePurchaseCard = useCallback((item: PurchaseRow) => {
    confirmDelete(item);
  }, [confirmDelete]);

  const renderPurchaseItem = useCallback(({ item }: { item: PurchaseRow }) => (
    <PurchaseCard
      item={item}
      styles={styles}
      onTap={handleTapPurchaseCard}
      onLongPress={handleLongPressPurchaseCard}
      onDelete={handleDeletePurchaseCard}
    />
  ), [styles, handleTapPurchaseCard, handleLongPressPurchaseCard, handleDeletePurchaseCard]);

  const renderSectionHeader = useCallback(({ section }: { section: { title: string; count: number; monthTotal: number } }) => (
    <View style={styles.monthHeader}>
      <View style={{ flex: 1 }}>
        <Text style={styles.monthLabel}>{section.title}</Text>
        <Text style={styles.monthCount}>{section.count} purchase{section.count !== 1 ? "s" : ""}</Text>
      </View>
      <Text style={styles.monthTotal}>{money(section.monthTotal)}</Text>
    </View>
  ), [styles]);

  const renderFooter = useCallback(() => {
    if (!hasMore) return null;
    return (
      <View style={{ paddingTop: 10, paddingBottom: 24 }}>
        <Pressable
          onPress={() => setDisplayLimit((prev) => prev + PAGE_SIZE)}
          style={({ pressed }) => ({
            backgroundColor: theme.panel,
            borderRadius: 12,
            borderWidth: 1.5,
            borderColor: theme.primary + "55",
            paddingVertical: 14,
            alignItems: "center",
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 14 }}>
            Load More ({visiblePurchases.length} of {purchases.length} shown)
          </Text>
        </Pressable>
      </View>
    );
  }, [hasMore, visiblePurchases.length, purchases.length, theme]);

  // ─── Render ────────────────────────────────────────────────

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
        <Text style={styles.headerTitle}>Kompra History</Text>
        <Pressable
          onPress={promptExport}
          disabled={exporting || purchases.length === 0}
          style={({ pressed }) => [
            styles.exportBtn,
            { flexDirection: "row", alignItems: "center", gap: 5 },
            (pressed || exporting || purchases.length === 0) && { opacity: 0.4 },
          ]}
        >
          <Feather name="upload" size={13} color={theme.primary} />
          <Text style={styles.exportBtnText}>{exporting ? "…" : "Export"}</Text>
        </Pressable>
      </View>

      {/* ── Filter pills ── */}
      <View style={{ flexShrink: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: theme.pad, paddingVertical: 10, alignItems: "center" }}
        >
          {FILTERS.map((f) => (
            <FilterPill
              key={f.key}
              label={f.label}
              active={f.key === activeFilter}
              onPress={() => setActiveFilter(f.key)}
            />
          ))}
        </ScrollView>
      </View>
      
      {/* ── Search bar ── */}
      <View style={styles.searchBar}>
        <Feather name="search" size={15} color={theme.muted} style={{ marginRight: 6 }} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="product or supplier"
          placeholderTextColor={theme.muted}
          style={styles.searchInput}
        />
        {searchQuery.length > 0 && (
          <Pressable onPress={() => setSearchQuery("")} hitSlop={10}>
            <Feather name="x" size={15} color={theme.sub} />
          </Pressable>
        )}
      </View>

      {/* ── Custom date range pickers ── */}
      {activeFilter === "custom" && (
        <View style={styles.customRangeRow}>
          <Pressable
            onPress={() => setShowFromPicker(true)}
            style={styles.dateRangeBtn}
          >
            <Text style={styles.dateRangeLbl}>From</Text>
            <Text style={styles.dateRangeVal}>{formatDate(customFrom)}</Text>
          </Pressable>
          <Feather name="arrow-right" size={14} color={theme.muted} />
          <Pressable
            onPress={() => setShowToPicker(true)}
            style={styles.dateRangeBtn}
          >
            <Text style={styles.dateRangeLbl}>To</Text>
            <Text style={styles.dateRangeVal}>{formatDate(customTo)}</Text>
          </Pressable>
        </View>
      )}

      {showFromPicker && (() => {
        const fromD = new Date(`${customFrom}T00:00:00`);
        const toD = new Date(`${customTo}T00:00:00`);
        const now = new Date();
        return (
          <DateTimePicker
            value={isNaN(fromD.getTime()) ? now : fromD}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            maximumDate={isNaN(toD.getTime()) ? now : toD}
            onChange={(_, date) => {
              setShowFromPicker(false);
              if (date) setCustomFrom(getDateString(date));
            }}
          />
        );
      })()}
      {showToPicker && (() => {
        const fromD = new Date(`${customFrom}T00:00:00`);
        const toD = new Date(`${customTo}T00:00:00`);
        const now = new Date();
        const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        return (
          <DateTimePicker
            value={isNaN(toD.getTime()) ? now : toD}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            minimumDate={isNaN(fromD.getTime()) ? undefined : fromD}
            maximumDate={endOfToday}
            onChange={(_, date) => {
              setShowToPicker(false);
              if (date) setCustomTo(getDateString(date));
            }}
          />
        );
      })()}

      {/* ── Summary bar ── */}
      {purchases.length > 0 && (
        <View style={styles.summaryBar}>
          <Text style={styles.summaryLabel}>
            {purchases.length} record{purchases.length !== 1 ? "s" : ""}
          </Text>
          <Text style={styles.summaryTotal}>{money(grandTotal)} total</Text>
        </View>
      )}

      {/* ── List ── */}
      {sections.length === 0 ? (
        <View style={styles.emptyState}>
          <Feather name="shopping-bag" size={40} color={theme.muted} style={{ marginBottom: 10 }} />
          <Text style={styles.emptyTitle}>No kompra recorded</Text>
          <Text style={styles.emptySub}>
            {activeFilter === "all"
               ? "Tap + Kompra below to add your first record"
               : `No records for "${filterLabel}" — try a wider filter`}
          </Text>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: theme.pad, paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          stickySectionHeadersEnabled={false}
          removeClippedSubviews={Platform.OS === "android"}
          maxToRenderPerBatch={6}
          windowSize={4}
          initialNumToRender={6}
          updateCellsBatchingPeriod={50}
          renderItem={renderPurchaseItem}
          renderSectionHeader={renderSectionHeader}
          ListFooterComponent={renderFooter}
        />
      )}

      {/* ── FAB ── */}
      <Pressable
        onPress={() => router.push("/purchase/add")}
        style={({ pressed }) => [
          styles.fab,
          { bottom: theme.pad + insets.bottom },
          pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
        ]}
      >
        <Feather name="plus" size={18} color="#fff" style={{ marginRight: 4 }} />
        <Text style={styles.fabLabel}>Kompra</Text>
      </Pressable>

      {/* ── Delete Confirmation ── */}
      <ThemedConfirm
        visible={deleteConfirmVisible}
        title="Delete Kompra?"
        message={deleteTarget ? `Remove "${deleteTarget.product_name}" (${money(deleteTarget.grand_total_cents)}) on ${formatDate(deleteTarget.purchase_date)}?\n\nStock will be reversed if this product tracks inventory.` : ""}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
          setDeleteConfirmVisible(false);
          setDeleteTarget(null);
        }}
        onCancel={() => {
          setDeleteConfirmVisible(false);
          setDeleteTarget(null);
        }}
      />

      {/* ── Android / Long-press Action Modal ── */}
      {actionTarget && (
        <Modal visible={true} transparent animationType="fade" onRequestClose={() => setActionTarget(null)}>
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 4 }} numberOfLines={1}>
                {actionTarget.product_name}
              </Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 18 }}>
                {money(actionTarget.grand_total_cents)} • {formatDate(actionTarget.purchase_date)}
              </Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => {
                    const target = actionTarget;
                    setActionTarget(null);
                    navigateToEdit(target);
                  }}
                  style={({ pressed }) => [
                    { backgroundColor: theme.primary, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "800" }}>Edit Kompra</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const target = actionTarget;
                    setActionTarget(null);
                    confirmDelete(target);
                  }}
                  style={({ pressed }) => [
                    { backgroundColor: theme.danger + "22", borderWidth: 1, borderColor: theme.danger, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text style={{ color: theme.danger, fontSize: 15, fontWeight: "800" }}>Delete Kompra</Text>
                </Pressable>
                <Pressable
                  onPress={() => setActionTarget(null)}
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
        </Modal>
      )}

      {/* ── Export Format Selection ── */}
      {exportConfirmVisible && (
        <Modal visible={true} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Kompra Records</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {purchases.length} record{purchases.length !== 1 ? "s" : ""} ({filterLabel})?</Text>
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
        </Modal>
      )}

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
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    exportBtn: {
      paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10,
      backgroundColor: theme.tabActiveBg, borderWidth: 1, borderColor: theme.primary + "55",
    },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 12 },

    // Search bar
    searchBar: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginHorizontal: theme.pad,
      marginBottom: 10,
      gap: 8,
    },
    searchInput: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600", paddingVertical: 2 },

    // Custom range
    customRangeRow: {
      flexDirection: "row", alignItems: "center", justifyContent: "center",
      gap: 12, paddingHorizontal: theme.pad, paddingVertical: 10,
      backgroundColor: theme.panel, borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    dateRangeBtn: {
      flex: 1, backgroundColor: theme.bg, borderRadius: 10,
      borderWidth: 1, borderColor: theme.primary + "55",
      paddingVertical: 8, paddingHorizontal: 12,
    },
    dateRangeLbl: { color: theme.muted, fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
    dateRangeVal: { color: theme.primary, fontSize: 13, fontWeight: "800", marginTop: 2 },

    // Summary
    summaryBar: {
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
      paddingHorizontal: theme.pad, paddingVertical: 10,
      backgroundColor: theme.panel, borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    summaryLabel: { color: theme.sub, fontSize: 13, fontWeight: "700" },
    summaryTotal: { color: theme.primary, fontSize: 15, fontWeight: "900" },

    // Month group
    monthHeader: {
      flexDirection: "row", alignItems: "center",
      marginTop: 6, marginBottom: 6, paddingBottom: 8,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    monthLabel: { color: theme.text, fontSize: 15, fontWeight: "900" },
    monthCount: { color: theme.muted, fontSize: 11, fontWeight: "600", marginTop: 2 },
    monthTotal: { color: theme.primary, fontSize: 16, fontWeight: "900" },

    // Card
    card: {
      backgroundColor: theme.panel, borderRadius: theme.radius,
      borderWidth: 1, borderColor: theme.border,
      padding: 14, marginBottom: 8,
    },
    cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    cardName: { color: theme.text, fontSize: 15, fontWeight: "800" },
    cardMeta: { color: theme.sub, fontSize: 12, marginTop: 3 },
    cardNotes: { color: theme.muted, fontSize: 11, marginTop: 3, fontStyle: "italic" },
    cardTotal: { color: theme.primary, fontSize: 16, fontWeight: "900" },
    cardOther: { color: theme.muted, fontSize: 11, fontWeight: "600" },
    cardDate: { color: theme.muted, fontSize: 10, fontWeight: "600", marginTop: 2 },
    
    // Swipe actions
    swipeDelete: {
      backgroundColor: theme.danger,
      justifyContent: "center",
      alignItems: "flex-end",
      paddingHorizontal: 20,
      marginBottom: 8,
      borderRadius: theme.radius,
    },
    swipeDeleteText: { color: "#fff", fontWeight: "900", fontSize: 14 },
    swipeEdit: {
      backgroundColor: theme.primary,
      justifyContent: "center",
      alignItems: "flex-start",
      paddingHorizontal: 20,
      marginBottom: 8,
      borderRadius: theme.radius,
    },
    swipeEditText: { color: "#fff", fontWeight: "900", fontSize: 14 },

    // Empty
    emptyState: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 60 },
    emptyTitle: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 12 },
    emptySub: { color: theme.sub, fontSize: 13, marginTop: 6, textAlign: "center", paddingHorizontal: 40 },

    // FAB
    fab: {
      position: "absolute", right: theme.pad, bottom: theme.pad,
      height: 56, paddingHorizontal: 20, borderRadius: 999,
      backgroundColor: theme.primary, flexDirection: "row", alignItems: "center", gap: 8,
      shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4, shadowRadius: 10, elevation: 8,
    },
    fabIcon: { color: "#fff", fontSize: 22, fontWeight: "900", marginTop: -1 },
    fabLabel: { color: "#fff", fontWeight: "900", fontSize: 15 },
  }), [theme]);
};