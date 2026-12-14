import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { EXPENSE_CATEGORIES, ExpenseCategory, getExpenseById } from "../../src/infra/expenseRepo";
import { getPreloadedExpenses, setPreloadedExpenses } from "../../src/services/appPreloadService";
import { editExpenseToday } from "../../src/services/expenseService";
import { useTheme } from "../../src/ui/ThemeContext";
import { ThemedAlert, useAlert } from "../../src/ui/components";

export default function EditExpenseScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const expenseId = Number(id);
  const isValidId = Boolean(id && Number.isInteger(expenseId) && expenseId > 0);
  const preloaded = isValidId ? getPreloadedExpenses().find((e) => e.id === expenseId) ?? null : null;

  const [amount, setAmount] = useState(() => (preloaded ? (preloaded.amount_cents / 100).toString() : ""));
  const [category, setCategory] = useState<ExpenseCategory | null>(() => (preloaded?.category as ExpenseCategory) ?? null);
  const [description, setDescription] = useState(() => preloaded?.description || "");
  const [fromDrawer, setFromDrawer] = useState(() => (preloaded ? preloaded.from_drawer === 1 : true));
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(() => (isValidId && !preloaded));
  const [notFound, setNotFound] = useState(() => !isValidId);

  const dirtyRef = useRef(false);
  const loadedIdRef = useRef<number | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!isValidId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const db = await getDb();
        const row = await getExpenseById(db, expenseId);
        if (!alive) return;
        if (!row) {
          setNotFound(true);
          return;
        }
        setNotFound(false);
        if (!dirtyRef.current && loadedIdRef.current !== expenseId) {
          setAmount((row.amount_cents / 100).toString());
          setCategory(row.category as ExpenseCategory);
          setDescription(row.description || "");
          setFromDrawer(row.from_drawer === 1);
          loadedIdRef.current = expenseId;
        }
      } catch (e) {
        console.warn("[EditExpense] load failed:", e);
      } finally {
        if (alive) setLoading(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [expenseId, isValidId]);

  async function handleSave() {
    if (!isValidId || notFound) return;
    if (savingRef.current) return;
    if (!category) {
      showAlert("Missing Category", "Please select a category.", "warn");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let didNavigate = false;
    try {
      const db = await getDb();
      const result = await editExpenseToday(db, {
        id: expenseId,
        amountPesos: amount,
        category,
        description,
        fromDrawer,
      });

      if (!result.ok) {
        showAlert("Error", result.error, "danger");
        return;
      }

      const fresh = await getExpenseById(db, expenseId);
      if (fresh) {
        const cached = getPreloadedExpenses();
        const idx = cached.findIndex((e) => e.id === fresh.id);
        setPreloadedExpenses(
          idx >= 0 ? cached.map((e, i) => (i === idx ? fresh : e)) : [fresh, ...cached]
        );
      }

      didNavigate = true;
      router.back();
    } catch (e) {
      console.error("EditExpenseScreen save error:", e);
      showAlert("Error", "Something went wrong. Please try again.", "danger");
    } finally {
      if (!didNavigate) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.sub }}>Loading…</Text>
      </View>
    );
  }

  if (notFound) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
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
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
        >
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Edit Expense</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Amount ── */}
        <Text style={styles.fieldLabel}>AMOUNT (₱)</Text>
        <View style={styles.amountRow}>
          <Text style={styles.pesoSign}>₱</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={(text) => {
              dirtyRef.current = true;
              setAmount(text);
            }}
            placeholder="0.00"
            placeholderTextColor={theme.muted}
            keyboardType="decimal-pad"
            autoFocus
          />
        </View>

        {/* ── Category ── */}
        <Text style={[styles.fieldLabel, { marginTop: 24 }]}>CATEGORY</Text>
        <View style={styles.categoryGrid}>
          {EXPENSE_CATEGORIES.map((cat) => {
            const selected = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => {
                  dirtyRef.current = true;
                  setCategory(cat);
                }}
                style={({ pressed }) => [
                  styles.categoryChip,
                  selected && styles.categoryChipSelected,
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    selected && styles.categoryChipTextSelected,
                  ]}
                >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* ── Description ── */}
        <Text style={[styles.fieldLabel, { marginTop: 24 }]}>
          DESCRIPTION{" "}
          <Text style={styles.optional}>(optional)</Text>
        </Text>
        <TextInput
          style={styles.descInput}
          value={description}
          onChangeText={(text) => {
            dirtyRef.current = true;
            setDescription(text);
          }}
          placeholder="e.g. Bought 2 cases of softdrinks"
          placeholderTextColor={theme.muted}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />

        {/* ── From Drawer ── */}
        <Text style={[styles.fieldLabel, { marginTop: 24 }]}>FROM DRAWER?</Text>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
          <Pressable
            onPress={() => {
              dirtyRef.current = true;
              setFromDrawer(true);
            }}
            style={({ pressed }) => [
              styles.toggleBtn,
              fromDrawer && styles.toggleBtnSelected,
              pressed && { opacity: 0.75 }
            ]}
          >
            <Text style={[styles.toggleBtnText, fromDrawer && styles.toggleBtnTextSelected]}>
              Yes
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              dirtyRef.current = true;
              setFromDrawer(false);
            }}
            style={({ pressed }) => [
              styles.toggleBtn,
              !fromDrawer && styles.toggleBtnSelected,
              pressed && { opacity: 0.75 }
            ]}
          >
            <Text style={[styles.toggleBtnText, !fromDrawer && styles.toggleBtnTextSelected]}>
              No
            </Text>
          </Pressable>
        </View>
        <Text style={{ color: theme.muted, fontSize: 12, marginTop: 8, fontStyle: "italic" }}>
          {fromDrawer
            ? "This expense will be deducted from your expected drawer cash"
            : "This expense won't affect your cash drawer balance"}
        </Text>

        {/* ── Save Button ── */}
        <Pressable
          onPress={handleSave}
          disabled={saving}
          style={({ pressed }) => [
            styles.saveBtn,
            (pressed || saving) && { opacity: 0.75 },
          ]}
        >
          <Text style={styles.saveBtnText}>
            {saving ? "Saving…" : "Save Expense"}
          </Text>
        </Pressable>

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* ══ THEMED ALERT ══ */}
      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        onConfirm={hideAlert}
      />
    </KeyboardAvoidingView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    header: {
      paddingHorizontal: theme.pad,
      // paddingTop: 18,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
      
    },
    backBtn: { width: 60 },
    backBtnText: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },

    scroll: { padding: theme.pad },

    fieldLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 10,
    },
    optional: { color: theme.muted, fontWeight: "400", letterSpacing: 0 },

    // ── Amount ──
    amountRow: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 16,
    },
    pesoSign: { color: theme.sub, fontSize: 24, fontWeight: "700", marginRight: 6 },
    amountInput: {
      flex: 1,
      color: theme.text,
      fontSize: 32,
      fontWeight: "900",
      paddingVertical: 16,
    },

    // ── Category ──
    categoryGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    categoryChip: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.panel,
    },
    categoryChipSelected: {
      borderColor: theme.warn + "88",
      backgroundColor: theme.warn + "18",
    },
    categoryChipText: {
      color: theme.sub,
      fontSize: 14,
      fontWeight: "700",
    },
    categoryChipTextSelected: {
      color: theme.warn,
    },

    // ── Description ──
    descInput: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
      fontSize: 14,
      padding: 14,
      minHeight: 90,
    },

    // ── Save ──
    saveBtn: {
      backgroundColor: theme.primary,
      borderRadius: theme.radius,
      paddingVertical: 18,
      alignItems: "center",
      marginTop: 28,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 5,
    },
    saveBtnText: { color: "#fff", fontSize: 16, fontWeight: "900" },

    // ── Toggle Button ──
    toggleBtn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.panel,
      alignItems: "center",
      justifyContent: "center",
    },
    toggleBtnSelected: {
      borderColor: theme.primary + "88",
      backgroundColor: theme.primary + "18",
    },
    toggleBtnText: {
      color: theme.sub,
      fontSize: 15,
      fontWeight: "700",
    },
    toggleBtnTextSelected: {
      color: theme.primary,
      fontWeight: "900",
    },
  });
};