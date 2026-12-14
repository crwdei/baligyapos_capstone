import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { ExpenseRow, getExpenseById } from "../../src/infra/expenseRepo";
import { getPreloadedExpenses, setPreloadedExpenses } from "../../src/services/appPreloadService";
import { removeExpense } from "../../src/services/expenseService";
import { useAlert, ThemedAlert, ThemedConfirm } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function money(cents: number) {
  const pesos = Math.floor(cents / 100);
  const c = String(cents % 100).padStart(2, "0");
  return `₱${pesos.toLocaleString("en-US")}.${c}`;
}

export default function ExpenseDetailScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { alert, showAlert, hideAlert } = useAlert();
  const expenseId = Number(id);
  const isValidId = Boolean(id && Number.isInteger(expenseId) && expenseId > 0);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [expense, setExpense] = useState<ExpenseRow | null>(() => {
    if (!isValidId) return null;
    return getPreloadedExpenses().find((e) => e.id === expenseId) ?? null;
  });
  const [loaded, setLoaded] = useState(() => !isValidId);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const insets = useSafeAreaInsets();
  useFocusEffect(
    useCallback(() => {
      if (!isValidId) {
        setLoaded(true);
        return;
      }
      let alive = true;
      const timer = setTimeout(async () => {
        try {
          const db = await getDb();
          const row = await getExpenseById(db, expenseId);
          if (!alive) return;
          setExpense(row ?? null);
          const cached = getPreloadedExpenses();
          if (row) {
            const idx = cached.findIndex((e) => e.id === row.id);
            setPreloadedExpenses(
              idx >= 0 ? cached.map((e, i) => (i === idx ? row : e)) : [row, ...cached]
            );
          } else {
            setPreloadedExpenses(cached.filter((e) => e.id !== expenseId));
          }
          setLoaded(true);
        } catch (e) {
          console.warn("[ExpenseDetail] load failed:", e);
          if (alive) setLoaded(true);
        }
      }, 350);
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [expenseId, isValidId])
  );

  function confirmDelete() {
    if (deletingRef.current) return;
    setConfirmVisible(true);
  }

  async function handleDelete() {
    if (deletingRef.current || !expense) return;
    setConfirmVisible(false);
    deletingRef.current = true;
    setDeleting(true);
    let didNavigate = false;
    try {
      const db = await getDb();
      const result = await removeExpense(db, expense.id);
      if (!result.ok) {
        showAlert("Error", result.error, "danger");
        return;
      }
      setPreloadedExpenses(getPreloadedExpenses().filter((e) => e.id !== expense.id));
      didNavigate = true;
      router.back();
    } catch (e) {
      console.error("[ExpenseDetail] delete failed:", e);
      showAlert("Error", "Failed to delete expense.", "danger");
    } finally {
      if (!didNavigate) {
        deletingRef.current = false;
        setDeleting(false);
      }
    }
  }

  if (!expense) {
    if (loaded || !isValidId) {
      return (
        <View style={[styles.root, { justifyContent: "center", alignItems: "center", padding: 24 }]}>
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800", marginBottom: 12 }}>
            Expense not found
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
      <View style={[styles.root, { justifyContent: "center", alignItems: "center" }]}>
        <Text style={{ color: theme.muted }}>Loading…</Text>
      </View>
    );
  }

  const isClosed = expense.closing_id !== null;

  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
        >
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Expense</Text>
        <View style={{ width: 60 }} />
      </View>

      <View style={styles.content}>
        {/* ── Amount ── */}
        <View style={styles.amountCard}>
          <Text style={styles.amountLabel}>AMOUNT</Text>
          <Text style={styles.amountValue}>{money(expense.amount_cents)}</Text>
        </View>

        {/* ── Details ── */}
        <View style={styles.detailCard}>
          <Row label="Category" value={expense.category} />
          <Row label="Paid from Drawer?" value={expense.from_drawer === 0 ? "No" : "Yes"} />
          {expense.description ? (
            <Row label="Description" value={expense.description} />
          ) : null}
          <Row
            label="Date"
            value={new Date(expense.expense_date + "T00:00:00").toLocaleDateString("en-PH", {
              weekday: "short", month: "short", day: "numeric", year: "numeric",
            })}
          />
          <Row
            label="Recorded at"
            value={new Date(expense.created_at).toLocaleTimeString("en-PH", {
              hour: "numeric", minute: "2-digit",
            })}
          />
          <Row label="Status" value={isClosed ? "Included in closing" : "Open"} last />
        </View>

        {/* ── Edit & Delete (only if not yet closed) ── */}
        {!isClosed && (
          <View style={{ gap: 12 }}>
            <Pressable
              onPress={() => router.push(`/expense/edit?id=${expense.id}` as any)}
              style={({ pressed }) => [
                styles.editBtn,
                { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Feather name="edit-2" size={15} color="#fff" />
              <Text style={styles.editBtnText}>Edit Expense</Text>
            </Pressable>

            <Pressable
              onPress={confirmDelete}
              disabled={deleting}
              style={({ pressed }) => [
                styles.deleteBtn,
                { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
                (pressed || deleting) && { opacity: 0.7 },
              ]}
            >
              <Feather name="trash-2" size={15} color="#F87171" />
              <Text style={styles.deleteBtnText}>
                {deleting ? "Deleting…" : "Delete Expense"}
              </Text>
            </Pressable>
          </View>
        )}

        {isClosed && (
          <View style={[styles.closedBanner, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
            <Feather name="lock" size={14} color={theme.sub} />
            <Text style={[styles.closedBannerText, { flex: 1 }]}>
              This expense is part of a closed day and cannot be deleted.
            </Text>
          </View>
        )}
      </View>
      
      <ThemedConfirm
        visible={confirmVisible}
        title="Delete Expense"
        message="Are you sure you want to delete this expense? This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={handleDelete}
        onCancel={() => setConfirmVisible(false)}
        tone="danger"
      />
      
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

function Row({
  label, value, last,
}: {
  label: string; value: string; last?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

    header: {
      paddingHorizontal: theme.pad,
    
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    backBtn: { width: 60 },
    backBtnText: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },

    content: { padding: theme.pad },

    amountCard: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 20,
      alignItems: "center",
      marginBottom: 12,
    },
    amountLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 8,
    },
    amountValue: { color: theme.warn, fontSize: 36, fontWeight: "900" },

    detailCard: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 20,
      overflow: "hidden",
    },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 14 },
    rowBorder: { borderBottomWidth: 1, borderBottomColor: theme.border },
    rowLabel: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    rowValue: { color: theme.text, fontSize: 14, fontWeight: "700", maxWidth: "60%", textAlign: "right" },

    editBtn: {
      backgroundColor: theme.primary,
      borderRadius: theme.radius,
      paddingVertical: 16,
      alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 5,
    },
    editBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },

    deleteBtn: {
      backgroundColor: "#EF444418",
      borderWidth: 1,
      borderColor: "#EF444444",
      borderRadius: theme.radius,
      paddingVertical: 16,
      alignItems: "center",
    },
    deleteBtnText: { color: theme.danger, fontSize: 15, fontWeight: "800" },

    closedBanner: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    closedBannerText: { color: theme.muted, fontSize: 13, fontWeight: "600", textAlign: "center" },
  });
};