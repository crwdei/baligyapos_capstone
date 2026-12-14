import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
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
import { EXPENSE_CATEGORIES, ExpenseCategory } from "../../src/infra/expenseRepo";
import { isTodayClosed } from "../../src/services/dailyClosingService";
import { addExpenseToday } from "../../src/services/expenseService";
import { useTheme } from "../../src/ui/ThemeContext";
import { ThemedAlert, useAlert } from "../../src/ui/components";

export default function AddExpenseScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseCategory | null>(null);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [fromDrawer, setFromDrawer] = useState(true);
  const [todayClosed, setTodayClosed] = useState(false);
  const clientIdRef = useRef<string>(Crypto.randomUUID());
  const savingRef = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const db = await getDb();
        const closed = await isTodayClosed(db);
        setTodayClosed(closed);
      } catch (e) {
        console.error("Check today closed error:", e);
      }
    })();
  }, []);

  async function handleSave() {
    if (savingRef.current) return;
    if (todayClosed) {
      showAlert("Day is Closed", "Cannot record expenses after daily closing.", "warn");
      return;
    }

    if (!category) {
      showAlert("Missing Category", "Please select a category.", "warn");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let didNavigate = false;
    try {
      const db = await getDb();
       const result = await addExpenseToday(db, {
        amountPesos: amount,
        category,
        description,
        fromDrawer,
        clientId: clientIdRef.current,
      });

      if (!result.ok) {
        showAlert("Error", result.error, "danger");
        return;
      }

      clientIdRef.current = Crypto.randomUUID();
      didNavigate = true;
      router.back();
    } catch (e) {
      console.error("AddExpenseScreen save error:", e);
      showAlert("Error", "Something went wrong. Please try again.", "danger");
    } finally {
      if (!didNavigate) {
        savingRef.current = false;
        setSaving(false);
      }
    }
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
        <Text style={styles.headerTitle}>Add Expense</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {todayClosed && (
          <View style={styles.closedWarningBanner}>
            <Feather name="alert-triangle" size={18} color={theme.warn} style={{ marginRight: 8 }} />
            <Text style={styles.closedWarningText}>
              The day has already been closed (Z-Reading completed). Cannot record expenses after daily closing.
            </Text>
          </View>
        )}

        {/* ── Amount ── */}
        <Text style={styles.fieldLabel}>AMOUNT (₱)</Text>
        <View style={styles.amountRow}>
          <Text style={styles.pesoSign}>₱</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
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
                onPress={() => setCategory(cat)}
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
          onChangeText={setDescription}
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
            onPress={() => setFromDrawer(true)}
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
            onPress={() => setFromDrawer(false)}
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
          disabled={saving || todayClosed}
          style={({ pressed }) => [
            styles.saveBtn,
            todayClosed && styles.saveBtnDisabled,
            (pressed || saving) && { opacity: 0.75 },
          ]}
        >
          <Text style={styles.saveBtnText}>
            {saving ? "Saving…" : todayClosed ? "Day is Closed" : "Save Expense"}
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
    saveBtnDisabled: {
      opacity: 0.5,
      backgroundColor: theme.muted,
    },
    saveBtnText: { color: "#fff", fontSize: 16, fontWeight: "900" },

    closedWarningBanner: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.warn + "18",
      borderColor: theme.warn + "66",
      borderWidth: 1,
      borderRadius: 10,
      padding: 12,
      marginBottom: 20,
    },
    closedWarningText: {
      flex: 1,
      color: theme.warn,
      fontSize: 13,
      fontWeight: "600",
      lineHeight: 18,
    },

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