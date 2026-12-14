// app/expense/index.tsx

import DateTimePicker from "@react-native-community/datetimepicker";
import * as FileSystem from "expo-file-system/legacy";
import { useFocusEffect, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionSheetIOS,
  FlatList,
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
import { Swipeable } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { listExpenses, deleteExpense, ExpenseRow } from "../../src/infra/expenseRepo";
import { getPreloadedExpenses, setPreloadedExpenses } from "../../src/services/appPreloadService";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportExpensePdf } from "../../src/services/expensePdf";
import { ThemedAlert, ThemedConfirm, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Types ────────────────────────────────────────────────────

type FilterKey = "today" | "week" | "month" | "all" | "custom";

function areExpensesEqual(a: ExpenseRow[], b: ExpenseRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i];
    const bi = b[i];
    if (
      ai.id !== bi.id ||
      ai.category !== bi.category ||
      ai.amount_cents !== bi.amount_cents ||
      ai.expense_date !== bi.expense_date ||
      ai.description !== bi.description ||
      ai.from_drawer !== bi.from_drawer ||
      ai.closing_id !== bi.closing_id
    ) {
      return false;
    }
  }
  return true;
}

// ─── Helpers ──────────────────────────────────────────────────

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

function buildCsv(rows: ExpenseRow[]): string {
  const header = "Date,Category,Description,From Drawer,Amount";
  const lines = rows.map((r) => [
    r.expense_date,
    `"${r.category.replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
    `"${(r.description ?? "").replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
    r.from_drawer === 1 ? "Yes" : "No",
    (r.amount_cents / 100).toFixed(2),
  ].join(","));
  // Add UTF-8 BOM for Excel compatibility
  return "\uFEFF" + [header, ...lines].join("\n");
}

function FilterPill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { theme } = useTheme();
  const styles = useStyles();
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

const ExpenseCard = React.memo(function ExpenseCard({
  item,
  onLongPress,
  onTap,
  onDelete,
  theme: propTheme,
  styles: propStyles,
}: {
  item: ExpenseRow;
  onLongPress: (item: ExpenseRow) => void;
  onTap: (item: ExpenseRow) => void;
  onDelete: (item: ExpenseRow) => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;

  const handleTap = React.useCallback(() => onTap(item), [onTap, item]);
  const handleLongPress = React.useCallback(() => onLongPress(item), [onLongPress, item]);
  const handleDelete = React.useCallback(() => onDelete(item), [onDelete, item]);

  const isClosed = item.closing_id !== null;

  const renderRightActions = () => {
    if (isClosed) return null; // cannot delete closed expense
    return (
      <Pressable
        onPress={handleDelete}
        style={({ pressed }) => [styles.swipeDelete, pressed && { opacity: 0.7 }, { flexDirection: "row", alignItems: "center", gap: 6 }]}
      >
        <Feather name="trash-2" size={16} color="#fff" />
        <Text style={styles.swipeDeleteText}>Delete</Text>
      </Pressable>
    );
  };

  const renderLeftActions = () => {
    if (isClosed) return null; // cannot edit closed expense
    return (
      <Pressable
        onPress={handleTap}
        style={({ pressed }) => [styles.swipeEdit, pressed && { opacity: 0.7 }, { flexDirection: "row", alignItems: "center", gap: 6 }]}
      >
        <Feather name="edit-2" size={16} color="#fff" />
        <Text style={styles.swipeEditText}>Edit</Text>
      </Pressable>
    );
  };

  return (
    <View style={{ marginBottom: 8 }}>
      <Swipeable
        renderRightActions={renderRightActions}
        renderLeftActions={renderLeftActions}
        overshootRight={false}
        overshootLeft={false}
        activeOffsetX={[-10, 10]}
        failOffsetY={[-10, 10]}
      >
        <Pressable
          onPress={handleTap}
          onLongPress={handleLongPress}
          delayLongPress={400}
          style={({ pressed }) => [styles.card, pressed && { opacity: 0.75 }]}
        >
          <View style={styles.cardTop}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <View style={[styles.categoryBadge, isClosed && { opacity: 0.5 }]}>
                  <Text style={styles.categoryText}>{item.category}</Text>
                </View>
                {item.from_drawer === 0 ? (
                  <View style={[styles.nonDrawerBadge, { marginLeft: 6, flexDirection: "row", alignItems: "center", gap: 4 }, isClosed && { opacity: 0.5 }]}>
                    <Feather name="tag" size={11} color={theme.sub} />
                    <Text style={styles.nonDrawerText}>Not Drawer</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.cardName, isClosed && { color: theme.sub }]} numberOfLines={1}>
                {item.description || "No description"}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 4 }}>
              <Text style={[styles.cardTotal, isClosed && { color: theme.sub }]}>{money(item.amount_cents)}</Text>
              <Text style={styles.cardDate}>{formatDate(item.expense_date)}</Text>
              {isClosed ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <Feather name="lock" size={11} color="#EF4444" />
                  <Text style={styles.cardClosedTag}>closed</Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
      </Swipeable>
    </View>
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

export default function ExpensesScreen() {
  const { theme } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();
  const [allExpenses, setAllExpenses] = useState<ExpenseRow[]>(() => getPreloadedExpenses());
  const allExpensesRef = useRef(allExpenses);
  const deletingRef = useRef(false);
  const exportingRef = useRef(false);
  allExpensesRef.current = allExpenses;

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
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [refreshing, setRefreshing] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRow | null>(null);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        loadExpenses();
      }, 350);
      return () => clearTimeout(timer);
    }, [])
  );

  async function loadExpenses() {
    try {
      const db = await getDb();
      const data = await listExpenses(db);
      setPreloadedExpenses(data);
      if (!areExpensesEqual(allExpensesRef.current, data)) {
        setAllExpenses(data);
      }
    } catch (e) {
      console.warn("[ExpensesScreen] load failed:", e);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([
      loadExpenses(),
      new Promise(resolve => setTimeout(resolve, 200)),
    ]);
    setRefreshing(false);
  }

  const expenses = useMemo(() => {
    const { from, to } = getFilterRange(activeFilter, customFrom, customTo);
    let filtered = !from ? allExpenses : allExpenses.filter((p) => {
      if (from && p.expense_date < from) return false;
      if (to && p.expense_date > to) return false;
      return true;
    });
    
    // Apply search filter
    if (deferredSearchQuery.trim()) {
      const q = deferredSearchQuery.trim().toLowerCase();
      filtered = filtered.filter((p) => 
        p.category.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
      );
    }
    
    return filtered;
  }, [allExpenses, activeFilter, customFrom, customTo, deferredSearchQuery]);

  // Group by month
  const grouped = useMemo(() => {
    const map = new Map<string, ExpenseRow[]>();
    for (const p of expenses) {
      const monthKey = p.expense_date.slice(0, 7); // 'YYYY-MM'
      if (!map.has(monthKey)) map.set(monthKey, []);
      map.get(monthKey)!.push(p);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, items]) => ({
        month,
        items,
        monthTotal: items.reduce((s, i) => s + i.amount_cents, 0),
        count: items.length,
      }));
  }, [expenses]);

  const sections = useMemo(() => {
    return grouped.map((g) => ({
      title: formatMonth(g.month + "-01"),
      count: g.count,
      monthTotal: g.monthTotal,
      data: g.items,
    }));
  }, [grouped]);

  const grandTotal = useMemo(
    () => expenses.reduce((s, p) => s + p.amount_cents, 0),
    [expenses]
  );

  const filterLabel = FILTERS.find((f) => f.key === activeFilter)?.label ?? "All";

  // ── Long press action sheet ──
  const navigateToEdit = useCallback((item: ExpenseRow) => {
    if (item.closing_id !== null) {
        showAlert("Cannot Edit", "This expense is part of a closed shift and cannot be edited.", "warn");
        return;
    }
    // We navigate to /expense/[id] (which acts as a view/edit screen)
    router.push(`/expense/${item.id}` as any);
  }, [router, showAlert]);

  const confirmDelete = useCallback((item: ExpenseRow) => {
    if (item.closing_id !== null) {
        showAlert("Cannot Delete", "This expense is part of a closed shift and cannot be deleted.", "warn");
        return;
    }
    setDeleteTarget(item);
    setDeleteConfirmVisible(true);
  }, [showAlert]);

  const handleLongPress = useCallback((item: ExpenseRow) => {
    if (item.closing_id !== null) return;
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "Edit", "Delete"],
          destructiveButtonIndex: 2,
          cancelButtonIndex: 0,
          title: item.category,
        },
        (idx) => {
          if (idx === 1) navigateToEdit(item);
          if (idx === 2) confirmDelete(item);
        }
      );
    } else {
      navigateToEdit(item);
    }
  }, [navigateToEdit, confirmDelete]);

  async function handleDelete(item: ExpenseRow) {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const db = await getDb();
      await deleteExpense(db, item.id);
      setAllExpenses((prev) => {
        const next = prev.filter((p) => p.id !== item.id);
        setPreloadedExpenses(next);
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
    if (expenses.length === 0) {
      showAlert("Nothing to export", "No records in the selected period.", "warn");
      return;
    }
    exportingRef.current = true;
    setExporting(true);
    try {
      const db = await getDb();
      const businessName = await getBusinessDisplayName(db);

      if (type === "pdf") {
        await exportExpensePdf({ businessName, expenses, filterLabel });
      } else {
        const csv = buildCsv(expenses);
        const now = new Date();
        const dateStr = getDateString(now);
        const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
        const filename = `${safeName}_Expenses_${dateStr}.csv`;
        const csvUri = `${FileSystem.cacheDirectory}${filename}`;

        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) {
          console.warn("[expenseCsv] could not delete old file:", e);
        }

        await FileSystem.writeAsStringAsync(csvUri, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, {
              mimeType: "text/csv",
              dialogTitle: `${businessName} — Expenses Export`,
              UTI: "public.comma-separated-values-text",
            });
          } catch (e) {
            console.warn("[expenseCsv] Share failed:", e);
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

  const handleTapExpenseCard = useCallback((item: ExpenseRow) => {
    navigateToEdit(item);
  }, [navigateToEdit]);

  const handleLongPressExpenseCard = useCallback((item: ExpenseRow) => {
    handleLongPress(item);
  }, [handleLongPress]);

  const handleDeleteExpenseCard = useCallback((item: ExpenseRow) => {
    confirmDelete(item);
  }, [confirmDelete]);

  const renderExpenseItem = useCallback(({ item }: { item: ExpenseRow }) => (
    <ExpenseCard
      item={item}
      onTap={handleTapExpenseCard}
      onLongPress={handleLongPressExpenseCard}
      onDelete={handleDeleteExpenseCard}
      theme={theme}
      styles={styles}
    />
  ), [handleTapExpenseCard, handleLongPressExpenseCard, handleDeleteExpenseCard, theme, styles]);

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
        <Text style={styles.headerTitle}>Expenses</Text>
        <Pressable
          onPress={promptExport}
          disabled={exporting || expenses.length === 0}
          style={({ pressed }) => [
            styles.exportBtn,
            { flexDirection: "row", alignItems: "center", gap: 5 },
            (pressed || exporting || expenses.length === 0) && { opacity: 0.4 },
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
          placeholder="category or description"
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
      {expenses.length > 0 && (
        <View style={styles.summaryBar}>
          <Text style={styles.summaryLabel}>
            {expenses.length} record{expenses.length !== 1 ? "s" : ""}
          </Text>
          <Text style={styles.summaryTotal}>{money(grandTotal)} total</Text>
        </View>
      )}

      {/* ── List ── */}
      {grouped.length === 0 ? (
        <View style={styles.emptyState}>
          <Feather name="minus-circle" size={40} color={theme.muted} style={{ marginBottom: 10 }} />
          <Text style={styles.emptyTitle}>No expenses recorded</Text>
          <Text style={styles.emptySub}>
            {activeFilter === "all"
              ? "Tap + Expense below to add your first record"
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
          removeClippedSubviews={true}
          maxToRenderPerBatch={6}
          windowSize={4}
          initialNumToRender={8}
          updateCellsBatchingPeriod={50}
          renderItem={renderExpenseItem}
          renderSectionHeader={({ section }) => (
            <View style={styles.monthHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.monthLabel}>{section.title}</Text>
                <Text style={styles.monthCount}>{section.count} expense{section.count !== 1 ? "s" : ""}</Text>
              </View>
              <Text style={styles.monthTotal}>{money(section.monthTotal)}</Text>
            </View>
          )}
        />
      )}

      {/* ── FAB ── */}
      <Pressable
        onPress={() => router.push("/expense/add")}
        style={({ pressed }) => [
          styles.fab,
          { bottom: theme.pad + insets.bottom },
          pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
        ]}
      >
        <Feather name="plus" size={18} color="#fff" style={{ marginRight: 4 }} />
        <Text style={styles.fabLabel}>Expense</Text>
      </Pressable>

      {/* ── Delete Confirmation ── */}
      <ThemedConfirm
        visible={deleteConfirmVisible}
        title="Delete Expense?"
        message={deleteTarget ? `Remove "${deleteTarget.category}" expense (${money(deleteTarget.amount_cents)}) on ${formatDate(deleteTarget.expense_date)}?` : ""}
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

      {/* ── Export Format Selection ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Expenses</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {expenses.length} record{expenses.length !== 1 ? "s" : ""} ({filterLabel})?</Text>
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

// ─── Styles ───────────────────────────────────────────────────

const useStyles = () => {
  const { theme } = useTheme();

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
    summaryTotal: { color: theme.warn, fontSize: 15, fontWeight: "900" },

    // Month group
    monthHeader: {
      flexDirection: "row", alignItems: "center",
      marginTop: 18, marginBottom: 10, paddingBottom: 8,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    monthLabel: { color: theme.text, fontSize: 15, fontWeight: "900" },
    monthCount: { color: theme.muted, fontSize: 11, fontWeight: "600", marginTop: 2 },
    monthTotal: { color: theme.warn, fontSize: 16, fontWeight: "900" },

    // Card
    card: {
      backgroundColor: theme.panel, borderRadius: theme.radius,
      padding: 14, borderWidth: 1, borderColor: theme.border,
    },
    cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
    cardName: { color: theme.text, fontSize: 14, fontWeight: "700" },
    cardDate: { color: theme.muted, fontSize: 11, marginTop: 4 },
    cardTotal: { color: theme.warn, fontSize: 16, fontWeight: "900" },
    cardClosedTag: { color: theme.muted, fontSize: 10, marginTop: 4, fontStyle: "italic" },
    
    categoryBadge: {
      backgroundColor: theme.warn + "18",
      borderWidth: 1,
      borderColor: theme.warn + "44",
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    categoryText: { color: theme.warn, fontSize: 11, fontWeight: "800" },
    nonDrawerBadge: {
      backgroundColor: theme.border + "44",
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    nonDrawerText: { color: theme.sub, fontSize: 11, fontWeight: "700" },

    // Swipe Actions
    swipeDelete: {
      backgroundColor: "#ffe4e6", justifyContent: "center", alignItems: "center",
      width: 80, height: "100%", borderRadius: theme.radius,
      marginLeft: 8,
    },
    swipeDeleteText: { color: "#e11d48", fontWeight: "800", fontSize: 12 },
    swipeEdit: {
      backgroundColor: "#e0f2fe", justifyContent: "center", alignItems: "center",
      width: 80, height: "100%", borderRadius: theme.radius,
      marginRight: 8,
    },
    swipeEditText: { color: "#0284c7", fontWeight: "800", fontSize: 12 },

    // Empty state
    emptyState: { alignItems: "center", paddingTop: 80, paddingHorizontal: 40 },
    emptyTitle: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 12, textAlign: "center" },
    emptySub: { color: theme.sub, fontSize: 13, marginTop: 6, textAlign: "center", lineHeight: 20 },

    // FAB
    fab: {
      position: "absolute", right: theme.pad,
      backgroundColor: theme.warn,
      borderRadius: 999, paddingVertical: 14, paddingHorizontal: 20,
      flexDirection: "row", alignItems: "center", gap: 8,
      shadowColor: theme.warn, shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35, shadowRadius: 10, elevation: 6,
    },
    fabIcon: { color: "#fff", fontSize: 20, fontWeight: "900", marginTop: -2 },
    fabLabel: { color: "#fff", fontSize: 15, fontWeight: "800" },
  });
};