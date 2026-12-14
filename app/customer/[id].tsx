// app/customer/[id].tsx
import { useFocusEffect } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { CustomerRow, getCustomer } from "../../src/infra/customerRepo";
import { getDb } from "../../src/infra/db";
import {
  getPreloadedCustomers,
  getPreloadedCustomerTxs,
  setPreloadedCustomers,
  setPreloadedCustomerTxs,
} from "../../src/services/appPreloadService";
import { useTheme } from "../../src/ui/ThemeContext";

// FIX 1: Manual formatter — toLocaleString("en-PH") fails on older Android
function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

// FIX 2: Pinned to "en-PH" locale with try/catch — consistent rendering across devices
function prettyDate(dt: string) {
  try {
    return new Date(dt).toLocaleDateString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
    });
  } catch {
    return dt;
  }
}

function prettyTime(dt: string) {
  try {
    return new Date(dt).toLocaleTimeString("en-PH", {
      hour: "numeric", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

// TxRow — exactly the fields queried from DB
type TxRow = {
  id: number;
  receipt_no: string;
  datetime: string;
  total_cents: number;
  status: "COMPLETED" | "VOIDED";
  payment_type: "CASH" | "CASHLESS" | "UTANG";
  utang_paid_cents: number | null;
};

function areCustomersEqual(a: CustomerRow | null, b: CustomerRow | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.phone === b.phone &&
    a.balance_cents === b.balance_cents
  );
}

function areTxsEqual(a: TxRow[], b: TxRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const t1 = a[i];
    const t2 = b[i];
    if (
      t1.id !== t2.id ||
      t1.receipt_no !== t2.receipt_no ||
      t1.datetime !== t2.datetime ||
      t1.total_cents !== t2.total_cents ||
      t1.status !== t2.status ||
      t1.payment_type !== t2.payment_type ||
      t1.utang_paid_cents !== t2.utang_paid_cents
    ) {
      return false;
    }
  }
  return true;
}

// ─── Receipt Row Card ──────────────────────────────────────────
const ReceiptCard = React.memo(function ReceiptCard({
  item,
  onPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: TxRow;
  onPress: (item: TxRow) => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const paid = item.utang_paid_cents ?? 0;
  const remaining = Math.max(item.total_cents - paid, 0);
  const isVoided = item.status === "VOIDED";
  const isFullyPaid = !isVoided && remaining <= 0;
  const isPartial = !isVoided && paid > 0 && remaining > 0;

  const handlePress = React.useCallback(() => onPress(item), [onPress, item]);

  let badgeLabel = "UTANG";
  let badgeColor = "#F87171";
  if (isVoided) { badgeLabel = "VOIDED"; badgeColor = theme.muted; }
  else if (isFullyPaid) { badgeLabel = "PAID"; badgeColor = "#22C55E"; }
  else if (isPartial) { badgeLabel = "PARTIAL"; badgeColor = theme.warn; }

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.receiptCard,
        isVoided && { opacity: 0.45 },
        isFullyPaid && styles.receiptCardPaid,
        pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={{ flex: 1 }}>
        {/* Receipt no + badge */}
        <View style={styles.receiptTopRow}>
          <Text style={styles.receiptNo} numberOfLines={1}>{item.receipt_no}</Text>
          <View style={[styles.badge, { borderColor: badgeColor + "55", backgroundColor: badgeColor + "18" }]}>
            <Text style={[styles.badgeText, { color: badgeColor }]}>{badgeLabel}</Text>
          </View>
        </View>

        {/* Date */}
        <Text style={styles.receiptDate}>
          {prettyDate(item.datetime)}  {prettyTime(item.datetime)}
        </Text>

        {/* Progress bar for unpaid/partial */}
        {!isVoided && !isFullyPaid && (
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min((paid / item.total_cents) * 100, 100)}%` as any,
                  backgroundColor: isPartial ? theme.warn : "#F87171",
                },
              ]}
            />
          </View>
        )}

        {/* Amount breakdown */}
        <View style={styles.receiptBottomRow}>
          <Text style={styles.receiptTotal}>
            Total: {money(item.total_cents)}
          </Text>
          {paid > 0 && !isVoided && (
            <Text style={[styles.receiptPaid, isFullyPaid && { color: "#22C55E" }]}>
              Paid: {money(paid)}
            </Text>
          )}
          {!isFullyPaid && !isVoided && (
            <Text style={styles.receiptRemaining}>
              Owed: {money(remaining)}
            </Text>
          )}
        </View>
      </View>

      <Text style={styles.receiptArrow}>›</Text>
    </Pressable>
  );
});

// ─── Main Screen ──────────────────────────────────────────────
export default function CustomerProfileScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();

  const customerId = Number(id);
  const isValidId = Boolean(id && Number.isInteger(customerId) && customerId > 0);

  const [cust, setCust] = useState<CustomerRow | null>(() => {
    if (!isValidId) return null;
    return getPreloadedCustomers().find((c) => c.id === customerId) ?? null;
  });
  const custRef = useRef(cust);
  custRef.current = cust;
  const [loaded, setLoaded] = useState(() => !isValidId);

  const [txs, setTxs] = useState<TxRow[]>(() => {
    if (!isValidId) return [];
    return getPreloadedCustomerTxs(customerId);
  });
  const txsRef = useRef(txs);
  txsRef.current = txs;

  // FIX 4: refresh() wrapped in try/catch — errors no longer silently swallowed
  async function refresh() {
    if (!isValidId) {
      setLoaded(true);
      return;
    }
    try {
      const db = await getDb();
      const [c, rows] = await Promise.all([
        getCustomer(db, customerId),
        db.getAllAsync<TxRow>(
          `SELECT id, receipt_no, datetime, total_cents, status, payment_type, utang_paid_cents
           FROM transactions
           WHERE customer_id = ? AND payment_type = 'UTANG'
           ORDER BY
             CASE
               WHEN status='VOIDED' THEN 2
               WHEN (total_cents - IFNULL(utang_paid_cents,0)) <= 0 THEN 1
               ELSE 0
             END ASC,
             datetime ASC, id ASC
           LIMIT 200`,
          [customerId]
        ),
      ]);

      if (!areCustomersEqual(custRef.current, c)) {
        setCust(c);
      }
      const unpaidCount = rows.filter(
        (t) => t.status !== "VOIDED" && (t.total_cents - (t.utang_paid_cents ?? 0)) > 0
      ).length;
      const cachedCusts = getPreloadedCustomers();
      if (c) {
        const updatedCust = { ...c, unpaid_txn_count: unpaidCount };
        const idx = cachedCusts.findIndex((x) => x.id === c.id);
        setPreloadedCustomers(
          idx >= 0 ? cachedCusts.map((x, i) => (i === idx ? updatedCust : x)) : [updatedCust, ...cachedCusts]
        );
      } else {
        setPreloadedCustomers(cachedCusts.filter((x) => x.id !== customerId));
      }
      if (!areTxsEqual(txsRef.current, rows)) {
        setPreloadedCustomerTxs(customerId, rows);
        setTxs(rows);
      }
    } catch (e) {
      console.warn("[CustomerDetails] refresh failed:", e);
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

  const handlePressReceipt = useCallback((item: TxRow) => {
    router.push(`/sale/${item.id}`);
  }, [router]);

  const renderReceiptItem = useCallback(({ item }: { item: TxRow }) => (
    <ReceiptCard item={item} onPress={handlePressReceipt} theme={theme} styles={styles} />
  ), [handlePressReceipt, theme, styles]);

  const balance = cust?.balance_cents ?? 0;

  const { unpaidCount, totalOwed } = useMemo(() => {
    let unpaid = 0;
    let owed = 0;
    for (let i = 0; i < txs.length; i++) {
      const t = txs[i];
      if (t.status !== "VOIDED") {
        const remaining = Math.max(t.total_cents - (t.utang_paid_cents ?? 0), 0);
        if (remaining > 0) {
          unpaid++;
          owed += remaining;
        }
      }
    }
    return { unpaidCount: unpaid, totalOwed: owed };
  }, [txs]);

  if (!isValidId) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: theme.sub, fontSize: 16, fontWeight: "700", marginBottom: 14 }}>Invalid customer.</Text>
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

  if (!cust) {
    if (loaded) {
      return (
        <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800", marginBottom: 14 }}>Customer not found.</Text>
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

  const initials = cust.name
    .trim()
    .split(" ")
    .filter((w) => w.length > 0)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Customer</Text>
        <View style={{ width: 60 }} />
      </View>

      <View style={{ flex: 1 }}>
        {/* ── Profile card ── */}
        <View style={styles.profileCard}>
          <View style={[styles.profileAvatar, balance > 0 && styles.profileAvatarUtang]}>
            <Text style={[styles.profileAvatarText, balance > 0 && { color: "#F87171" }]}>
              {initials}
            </Text>
          </View>
          <Text style={styles.profileName}>{cust.name}</Text>
          {cust.phone ? (
            <Text style={styles.profilePhone}>{cust.phone}</Text>
          ) : null}

          {/* Balance stats */}
          <View style={styles.profileStats}>
            <View style={styles.profileStatItem}>
              <Text style={[styles.profileStatValue, balance > 0 && { color: "#F87171" }]}>
                {money(balance)}
              </Text>
              <Text style={styles.profileStatLabel}>Total Utang</Text>
            </View>
            <View style={styles.profileStatDivider} />
            <View style={styles.profileStatItem}>
              <Text style={[styles.profileStatValue, unpaidCount > 0 && { color: theme.warn }]}>
                {unpaidCount}
              </Text>
              <Text style={styles.profileStatLabel}>Unpaid Bills</Text>
            </View>
            <View style={styles.profileStatDivider} />
            <View style={styles.profileStatItem}>
              <Text style={styles.profileStatValue}>{txs.length}</Text>
              <Text style={styles.profileStatLabel}>Total Bills</Text>
            </View>
          </View>
        </View>

        {/* ── Pay Utang button ── */}
        {balance > 0 && (
          <View style={{ paddingHorizontal: theme.pad }}>
            <Pressable
              onPress={() => router.push(`/customer/${customerId}/pay-utang`)}
              style={({ pressed }) => [styles.payBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.payBtnText}>Pay Utang — {money(balance)}</Text>
              <Text style={styles.payBtnSub}>Pays oldest receipts first</Text>
            </Pressable>
          </View>
        )}

        {/* ── Section header ── */}
        <View style={[styles.sectionHeader, { paddingHorizontal: theme.pad }]}>
          <Text style={styles.sectionTitle}>UTANG RECEIPTS</Text>
          <Text style={styles.sectionCount}>{unpaidCount} unpaid · {txs.length} total</Text>
        </View>

        {/* ── Scrollable transaction list ── */}
        {txs.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="file-text" size={36} color={theme.muted} />
            <Text style={styles.emptyTitle}>No UTANG receipts</Text>
            <Text style={styles.emptySub}>This customer has no UTANG transactions yet.</Text>
          </View>
        ) : (
          <FlatList
            data={txs}
            keyExtractor={(x) => String(x.id)}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={Platform.OS === "android"}
            maxToRenderPerBatch={6}
            windowSize={4}
            initialNumToRender={8}
            updateCellsBatchingPeriod={50}
            contentContainerStyle={{ paddingHorizontal: theme.pad, paddingBottom: 40 }}
            renderItem={renderReceiptItem}
          />
        )}
      </View>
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
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    backBtn: { width: 60 },
    backText: { color: theme.sub, fontWeight: "700", fontSize: 14 },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },

    // Profile card
    profileCard: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
      alignItems: "center",
      marginHorizontal: theme.pad,
      marginTop: theme.pad,
      marginBottom: 12,
    },
    profileAvatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 2,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
    },
    profileAvatarUtang: {
      backgroundColor: "#F87171" + "18",
      borderColor: "#F87171" + "55",
    },
    profileAvatarText: { color: theme.sub, fontSize: 20, fontWeight: "900" },
    profileName: { color: theme.text, fontSize: 17, fontWeight: "900" },
    profilePhone: { color: theme.muted, fontSize: 12, marginTop: 2 },

    profileStats: {
      flexDirection: "row",
      width: "100%",
      marginTop: 12,
      backgroundColor: theme.bg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: "hidden",
    },
    profileStatItem: { flex: 1, alignItems: "center", paddingVertical: 10 },
    profileStatValue: { color: theme.text, fontSize: 15, fontWeight: "900" },
    profileStatLabel: { color: theme.muted, fontSize: 9, marginTop: 2 },
    profileStatDivider: { width: 1, backgroundColor: theme.border },

    // Pay button
    payBtn: {
      backgroundColor: theme.primary,
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: "center",
      marginBottom: 12,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.3,
      shadowRadius: 6,
      elevation: 4,
    },
    payBtnText: { color: "#fff", fontWeight: "900", fontSize: 15 },
    payBtnSub: { color: "#ffffff99", fontSize: 10, marginTop: 2 },

    // Section header
    sectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 10,
      marginTop: 4,
    },
    sectionTitle: { color: theme.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
    sectionCount: { color: theme.muted, fontSize: 11 },

    // Receipt card
    receiptCard: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
      marginBottom: 8,
      gap: 12,
    },
    receiptCardPaid: {
      borderColor: "#22C55E" + "33",
      backgroundColor: "#22C55E" + "06",
    },
    receiptTopRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
    receiptNo: { color: theme.text, fontSize: 13, fontWeight: "700", flex: 1 },
    receiptDate: { color: theme.muted, fontSize: 11, marginBottom: 8 },

    progressBar: {
      height: 4,
      backgroundColor: theme.border,
      borderRadius: 99,
      marginBottom: 8,
      overflow: "hidden",
    },
    progressFill: { height: "100%", borderRadius: 99 },

    receiptAmounts: { flexDirection: "row", gap: 12 },
    receiptPaid: { color: "#22C55E", fontSize: 12, fontWeight: "700" },
    receiptRemaining: { color: "#F87171", fontSize: 12, fontWeight: "700" },

    receiptTotal: { color: theme.text, fontSize: 16, fontWeight: "900" },
    tapHint: { color: theme.muted, fontSize: 11, marginTop: 4 },

    badge: {
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
    },
    badgeText: { fontSize: 10, fontWeight: "900" },

    // Empty
    emptyState: { alignItems: "center", paddingTop: 40 },
    emptyTitle: { color: theme.text, fontSize: 16, fontWeight: "800", marginTop: 12 },
    emptySub: { color: theme.sub, fontSize: 13, marginTop: 6, textAlign: "center" },
  }), [theme]);
};