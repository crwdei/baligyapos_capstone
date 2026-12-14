// app/customer/[id]/pay-utang.tsx
import { useFocusEffect } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { getCustomer } from "../../../src/infra/customerRepo";
import { getDb } from "../../../src/infra/db";
import { getPreloadedCustomers, setPreloadedCustomers } from "../../../src/services/appPreloadService";
import { isTodayClosed } from "../../../src/services/dailyClosingService";
import { payCustomerUtangOldestFirstAtomic } from "../../../src/services/payCustomerUtangService";
import { ThemedAlert, useAlert } from "../../../src/ui/components";
import { useTheme } from "../../../src/ui/ThemeContext";

function pesosToCents(raw: string): number {
  const s = (raw ?? "").trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

// FIX 1: Manual formatter — toLocaleString("en-PH") fails on older Android
function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

export default function CustomerPayUtang() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  // FIX 2: NaN guard — invalid route param shows error instead of silent DB crash
  const customerId = Number(id);
  const isValidId = Boolean(id && Number.isInteger(customerId) && customerId > 0);

  const [cust, setCust] = useState<Awaited<ReturnType<typeof getCustomer>>>(() => {
    if (!isValidId) return null;
    return getPreloadedCustomers().find((c) => c.id === customerId) ?? null;
  });
  const [loaded, setLoaded] = useState(() => !isValidId);
  const [amountText, setAmountText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [todayClosed, setTodayClosed] = useState(false);
  const [paymentType, setPaymentType] = useState<"CASH" | "CASHLESS">("CASH");
  const [cashlessRef, setCashlessRef] = useState("");
  const clientIdRef = useRef<string>(Crypto.randomUUID());
  const busyRef = useRef(false);

  // FIX 3: refresh() wrapped in try/catch — no more infinite "Loading…" on error
  async function refresh() {
    if (!isValidId) {
      setLoaded(true);
      return;
    }
    try {
      const db = await getDb();
      const [c, closed] = await Promise.all([
        getCustomer(db, customerId),
        isTodayClosed(db),
      ]);
      setCust(c);
      setTodayClosed(closed);
    } catch (e) {
      console.warn("[CustomerPayUtang] refresh failed:", e);
    } finally {
      setLoaded(true);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        refresh();
      }, 350);
      return () => clearTimeout(timer);
    }, [customerId])
  );

  const balance = cust?.balance_cents ?? 0;
  const amountCents = pesosToCents(amountText);
  const tooMuch = Number.isFinite(amountCents) && amountCents > balance;
  const canPay = !busy && !todayClosed && balance > 0 && Number.isFinite(amountCents) && amountCents > 0 && !tooMuch;

  // Quick preset amounts
  const presets = useMemo(() => {
    const raw = [20, 50, 100, 200, 500].filter((a) => a * 100 < balance);
    const full = Math.floor(balance / 100);
    if (full > 0 && full * 100 < balance && !raw.includes(full)) raw.push(full);
    return raw.sort((a, b) => a - b).slice(0, 6);
  }, [balance]);

  if (!isValidId) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.danger, fontWeight: "700" }}>Invalid customer ID.</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Feather name="arrow-left" size={20} color={theme.primary} />
        </Pressable>
      </View>
    );
  }

  async function confirm() {
    if (busyRef.current || !canPay) return;
    Keyboard.dismiss();

    // FIX 4: busyRef + setBusy(true) before validation — closes double-submit gap
    busyRef.current = true;
    setBusy(true);
    let didNavigate = false;
    try {
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        showAlert("Invalid amount", "Enter a valid amount.", "warn");
        return;
      }
      if (amountCents > balance) {
        showAlert("Too much", `Max is ${money(balance)}.`, "warn");
        return;
      }
      const db = await getDb();
      await payCustomerUtangOldestFirstAtomic(db, {
        customerId,
        amountCents,
        paymentType,
        cashlessRef: paymentType === "CASHLESS" ? cashlessRef.trim() : null,
        note: note.trim() || null,
        clientId: clientIdRef.current,
      });
      try {
        const [updated, unpaidRow] = await Promise.all([
          getCustomer(db, customerId),
          db.getFirstAsync<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM transactions
             WHERE customer_id = ? AND payment_type = 'UTANG' AND status != 'VOIDED'
               AND (total_cents - COALESCE(utang_paid_cents, 0)) > 0`,
            [customerId]
          ),
        ]);
        if (updated) {
          const entry = { ...updated, unpaid_txn_count: unpaidRow?.cnt ?? 0 };
          const cachedCusts = getPreloadedCustomers();
          const idx = cachedCusts.findIndex((c) => c.id === updated.id);
          setPreloadedCustomers(
            idx >= 0 ? cachedCusts.map((c, i) => (i === idx ? entry : c)) : [entry, ...cachedCusts]
          );
        }
      } catch (cacheErr) {
        console.warn("[PayUtang] failed to update preloaded customers cache:", cacheErr);
      }
      clientIdRef.current = Crypto.randomUUID();
      didNavigate = true;
      router.back();
    } catch (e: any) {
      showAlert("Payment failed", e?.message ?? String(e), "danger");
    } finally {
      // FIX 5: finally block — busy always resets when staying on screen
      if (!didNavigate) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  if (!cust) {
    if (loaded) {
      return (
        <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800", marginBottom: 14 }}>
            Customer not found.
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

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Pay Utang</Text>
        <View style={{ width: 60 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >

          {/* ── Customer + balance banner ── */}
          <View style={styles.balanceBanner}>
            <View style={styles.balanceBannerAvatar}>
              <Text style={styles.balanceBannerInitials}>
                {cust.name.trim().split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
              </Text>
            </View>
            <Text style={styles.balanceBannerName}>{cust.name}</Text>
            <Text style={styles.balanceBannerLabel}>Outstanding Balance</Text>
            <Text style={styles.balanceBannerAmount}>{money(balance)}</Text>
            <Text style={styles.balanceBannerNote}>Oldest receipts will be paid first</Text>
          </View>

          {/* ── Quick presets ── */}
          {balance > 0 && (
            <>
              <Text style={styles.fieldLabel}>QUICK AMOUNTS</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, marginBottom: 16 }}
                contentContainerStyle={{ gap: 8 }}
              >
                {presets.map((amt) => {
                  const isSelected = amountText === String(amt);
                  return (
                    <Pressable
                      key={amt}
                      onPress={() => setAmountText(String(amt))}
                      style={[
                        styles.presetBtn,
                        isSelected && styles.presetBtnActive,
                      ]}
                    >
                      <Text style={[
                        styles.presetText,
                        isSelected && { color: theme.primary },
                      ]}>
                        ₱{amt}
                      </Text>
                    </Pressable>
                  );
                })}
                {(() => {
                  const fullText = (balance / 100).toFixed(2);
                  const isFullSelected = pesosToCents(amountText) === balance;
                  return (
                    <Pressable
                      onPress={() => setAmountText(fullText)}
                      style={[
                        styles.presetBtn,
                        styles.presetBtnFull,
                        isFullSelected && styles.presetBtnActive,
                      ]}
                    >
                      <Text style={[
                        styles.presetText,
                        { color: theme.primary },
                      ]}>
                        Full {money(balance)}
                      </Text>
                    </Pressable>
                  );
                })()}
              </ScrollView>
            </>
          )}

          {/* ── Amount input ── */}
          <Text style={styles.fieldLabel}>AMOUNT (₱)</Text>
          <View style={[styles.amountBox, tooMuch && styles.amountBoxError]}>
            <Text style={[styles.pesoSign, tooMuch && { color: theme.danger }]}>₱</Text>
            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              placeholder="0.00"
              placeholderTextColor={theme.muted}
              keyboardType="decimal-pad"
              style={[styles.amountInput, tooMuch && { color: theme.danger }]}
              returnKeyType="done"
              onSubmitEditing={confirm}
            />
          </View>

          {tooMuch && (
            <Text style={styles.errorText}>Exceeds balance of {money(balance)}</Text>
          )}

          {todayClosed && (
            <View style={styles.closedBanner}>
              <Text style={styles.closedText}>Day is closed. Utang payments are blocked until tomorrow.</Text>
            </View>
          )}

          {/* ── Payment Type ── */}
          <Text style={[styles.fieldLabel, { marginTop: 16 }]}>PAYMENT TYPE</Text>
          <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
            {(["CASH", "CASHLESS"] as const).map((type) => (
              <Pressable
                key={type}
                onPress={() => setPaymentType(type)}
                style={[
                  styles.presetBtn,
                  { flex: 1, alignItems: "center" },
                  paymentType === type && styles.presetBtnActive,
                ]}
              >
                <Text style={[styles.presetText, paymentType === type && { color: theme.primary }]}>
                  {type === "CASH" ? "CASH" : "GCASH / MAYA"}
                </Text>
              </Pressable>
            ))}
          </View>

          {paymentType === "CASHLESS" && (
            <>
              <Text style={styles.fieldLabel}>REFERENCE NO. (OPTIONAL)</Text>
              <View style={[styles.amountBox, { marginBottom: 6 }]}>
                <TextInput
                  value={cashlessRef}
                  onChangeText={setCashlessRef}
                  placeholder="Ref no."
                  placeholderTextColor={theme.muted}
                  style={[styles.amountInput, { fontSize: 16, fontWeight: "600" }]}
                />
              </View>
            </>
          )}

          {/* ── Note ── */}
          <Text style={[styles.fieldLabel, { marginTop: 10 }]}>NOTE (OPTIONAL)</Text>
          <View style={styles.noteBox}>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="e.g. partial payment, week 1"
              placeholderTextColor={theme.muted}
              style={styles.noteInput}
              multiline
            />
          </View>

          {/* ── Confirm button ── */}
          <Pressable
            onPress={confirm}
            disabled={!canPay}
            style={({ pressed }) => [
              styles.confirmBtn,
              !canPay && styles.confirmBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.confirmBtnText, !canPay && { opacity: 0.5 }]}>
              {busy ? "Saving…" : "Confirm Payment"}
            </Text>
          </Pressable>

          {balance <= 0 && (
            <Text style={styles.clearedText}>This customer has no outstanding balance.</Text>
          )}

        </ScrollView>
      </KeyboardAvoidingView>

      {/* ══ THEMED ALERT ══ */}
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

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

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
    headerTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 17,
      fontWeight: "900",
      textAlign: "center",
    },

    form: { padding: theme.pad, paddingBottom: 48 },

    // Balance banner
    balanceBanner: {
      backgroundColor: "#F87171" + "11",
      borderRadius: 20,
      borderWidth: 1,
      borderColor: "#F87171" + "44",
      padding: 20,
      alignItems: "center",
      marginBottom: 20,
    },
    balanceBannerAvatar: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: "#F87171" + "22",
      borderWidth: 2,
      borderColor: "#F87171" + "55",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 10,
    },
    balanceBannerInitials: { color: "#F87171", fontSize: 20, fontWeight: "900" },
    balanceBannerName: { color: theme.text, fontSize: 17, fontWeight: "900" },
    balanceBannerLabel: { color: theme.muted, fontSize: 11, marginTop: 8, letterSpacing: 0.5 },
    balanceBannerAmount: { color: "#F87171", fontSize: 34, fontWeight: "900", marginTop: 4 },
    balanceBannerNote: { color: theme.muted, fontSize: 11, marginTop: 6 },

    fieldLabel: {
      color: theme.sub,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      marginBottom: 8,
    },

    // Presets
    presetBtn: {
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: theme.panel,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    presetBtnActive: {
      backgroundColor: theme.tabActiveBg,
      borderColor: theme.primary,
    },
    presetBtnFull: {
      borderColor: theme.primary + "55",
      backgroundColor: theme.primary + "11",
    },
    presetText: { color: theme.text, fontWeight: "800", fontSize: 13 },

    // Amount input
    amountBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 2,
      borderColor: theme.primary + "66",
      paddingHorizontal: 16,
      paddingVertical: 14,
      marginBottom: 6,
    },
    amountBoxError: { borderColor: theme.danger + "66" },
    pesoSign: { color: theme.primary, fontSize: 24, fontWeight: "900", marginRight: 8 },
    amountInput: {
      flex: 1,
      color: theme.primary,
      fontSize: 32,
      fontWeight: "900",
    },
    errorText: { color: theme.danger, fontSize: 12, fontWeight: "700", marginBottom: 8 },

    closedBanner: {
      backgroundColor: theme.danger + "18",
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.danger + "44",
      padding: 12,
      marginBottom: 12,
    },
    closedText: { color: theme.danger, fontSize: 13, fontWeight: "700", lineHeight: 18 },

    // Note
    noteBox: {
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 4,
    },
    noteInput: { color: theme.text, fontSize: 14, minHeight: 48 },

    // Confirm
    confirmBtn: {
      marginTop: 24,
      backgroundColor: theme.primary,
      borderRadius: 16,
      paddingVertical: 18,
      alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 10,
      elevation: 5,
    },
    confirmBtnDisabled: {
      backgroundColor: theme.border,
      shadowOpacity: 0,
      elevation: 0,
    },
    confirmBtnText: { color: "#fff", fontWeight: "900", fontSize: 17 },

    clearedText: {
      color: "#22C55E",
      fontSize: 14,
      fontWeight: "700",
      textAlign: "center",
      marginTop: 16,
    },
  });
};