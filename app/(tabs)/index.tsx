// app/(tabs)/index.tsx
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AppState,
  Animated,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  ActivityIndicator,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDb } from "../../src/infra/db";
import { createNlpSession } from "../../src/services/nlp";
import {
  BusinessMode,
  getBusinessDisplayName,
  getBusinessMode,
} from "../../src/services/businessMode";
import { closeToday } from "../../src/services/dailyClosingService";
import { getTodayDrawerExpensesTotalCents } from "../../src/services/expenseService";
import { getOwnerPinMustChange, verifyOwnerPin, getOwnerPinLockRemainingSeconds, setOwnerPin, validateNewPin } from "../../src/services/voidService";
import { useTheme } from "../../src/ui/ThemeContext";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { DraggableFloatingButton } from "../../components/DraggableFloatingButton";
import { prewarmPosCache } from "../pos";

// ─── Helpers ─────────────────────────────────
function formatPeso(cents: number): string {
  if (isNaN(cents) || !isFinite(cents)) return "₱0.00";
  const abs = Math.round(Math.abs(cents));
  const whole = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, "0");
  const formatted = whole.toLocaleString("en-US");
  return (cents < 0 ? "-" : "") + "₱" + formatted + "." + dec;
}
function pesosToCents(raw: string): number {
  const s = (raw ?? "").trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

function getGreetingText(): string {
  const h = new Date().getHours();
  if (h < 12) return "Maayong buntag!";
  if (h < 18) return "Maayong hapon!";
  return "Maayong gabii!";
}

function getGreetingIcon(): keyof typeof Feather.glyphMap {
  const h = new Date().getHours();
  if (h < 12) return "sun";
  if (h < 18) return "sun";
  return "moon";
}

function ThinkingIndicator() {
  const { theme } = useTheme();
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;
  const dot3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animate = (dot: Animated.Value, delay: number) => {
      return Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(dot, {
            toValue: -6,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(dot, {
            toValue: 0,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.delay(300),
        ])
      );
    };

    const anim1 = animate(dot1, 0);
    const anim2 = animate(dot2, 150);
    const anim3 = animate(dot3, 300);

    anim1.start();
    anim2.start();
    anim3.start();

    return () => {
      anim1.stop();
      anim2.stop();
      anim3.stop();
    };
  }, [dot1, dot2, dot3]);

  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center", height: 16, paddingHorizontal: 4 }}>
      <Animated.View
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: theme.primary,
          transform: [{ translateY: dot1 }],
        }}
      />
      <Animated.View
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: theme.primary,
          transform: [{ translateY: dot2 }],
        }}
      />
      <Animated.View
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: theme.primary,
          transform: [{ translateY: dot3 }],
        }}
      />
    </View>
  );
}

// ─── Stat Card ───────────────────────────────
function StatCard({
  label, value, sub, accent, onPress, iconName, wide,
}: {
  label: string; value: string; sub?: string;
  accent?: string; onPress?: () => void; iconName: keyof typeof Feather.glyphMap; wide?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.statCard, wide && { width: "24%" }, pressed && { opacity: 0.75 }]}
    >
      <Feather name={iconName} size={18} color={accent || theme.primary} style={{ marginBottom: 6 }} />
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent ? { color: accent } : {}]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      {sub ? <Text style={styles.statSub}>{sub}</Text> : null}
    </Pressable>
  );
}

// ─── Quick Action Button ──────────────────────
function QuickAction({
  iconName, label, onPress, highlight, wide,
}: {
  iconName: keyof typeof Feather.glyphMap; label: string; onPress: () => void; highlight?: boolean; wide?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickAction,
        wide && { width: "23%" },
        highlight && styles.quickActionHighlight,
        pressed && { opacity: 0.7 },
      ]}
    >
      <Feather name={iconName} size={18} color={highlight ? theme.primary : theme.text} />
      <Text style={[styles.quickActionLabel, highlight && { color: theme.primary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ─── Alert Banner ────────────────────────────
function AlertBanner({
  iconName, message, onPress, color,
}: {
  iconName: keyof typeof Feather.glyphMap; message: string; onPress?: () => void; color: string;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.alertBanner, { borderLeftColor: color }]}
    >
      <Feather name={iconName} size={16} color={color} style={{ marginRight: 8 }} />
      <Text style={[styles.alertMessage, { color }]}>{message}</Text>
      {onPress && <Feather name="chevron-right" size={16} color={color} />}
    </Pressable>
  );
}

function formatCalcNumber(numStr: string) {
  const parts = numStr.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.join('.');
}

function formatCalcExpr(expr: string) {
  return expr.replace(/[0-9.]+/g, match => formatCalcNumber(match));
}

function evaluateExpression(expr: string): string {
  if (!expr) return "";
  let sanitized = expr.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/%/g, "/100");

  // Strip trailing operators to allow intermediate evaluation (e.g. "120+" evaluates as "120")
  while (["+", "-", "*", "/"].includes(sanitized.slice(-1))) {
    sanitized = sanitized.slice(0, -1);
  }

  // Safe evaluation check: only numbers, operators, decimals, and parens
  sanitized = sanitized.replace(/[^0-9+\-*/().]/g, "");
  if (!sanitized) return "";

  // Normalize leading zeros in integer parts so JS doesn't parse "050" as octal
  sanitized = sanitized.replace(/(?:\d*\.)?\d+/g, (tok) => {
    if (tok.startsWith(".")) return tok;
    const dot = tok.indexOf(".");
    const intPart = dot === -1 ? tok : tok.slice(0, dot);
    const normInt = intPart.replace(/^0+(?=\d)/, "") || "0";
    return dot === -1 ? normInt : normInt + tok.slice(dot);
  });

  try {
    const res = new Function(`"use strict"; return (${sanitized});`)();
    if (res === undefined || Number.isNaN(res) || !Number.isFinite(res)) {
      return "Error";
    }
    // Limit decimal precision and strip trailing zeroes
    return parseFloat(Number(res).toFixed(8)).toString();
  } catch {
    return "Error";
  }
}

function areDashStatsEqual(a: DashStats, b: DashStats): boolean {
  return (
    a.todaySalesCents === b.todaySalesCents &&
    a.todayTxCount === b.todayTxCount &&
    a.todayPhysicalCashInCents === b.todayPhysicalCashInCents &&
    a.todayCashlessInCents === b.todayCashlessInCents &&
    a.totalUtangCents === b.totalUtangCents &&
    a.utangCustomerCount === b.utangCustomerCount &&
    a.lowStockCount === b.lowStockCount &&
    a.totalProducts === b.totalProducts &&
    a.todayExpensesCents === b.todayExpensesCents
  );
}

import { DashStats, fetchDashboardData, getDashboardCache } from "../../src/services/dashboardService";

// ─── Main Screen ─────────────────────────────
export default function HomeScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const initialCache = getDashboardCache();
  const [stats, setStats] = useState<DashStats>(initialCache.stats);
  const statsRef = useRef(stats);
  statsRef.current = stats;

  const [loading, setLoading] = useState(false);
  const [bizMode, setBizMode] = useState<BusinessMode>(initialCache.bizMode);
  const bizModeRef = useRef(bizMode);
  bizModeRef.current = bizMode;

  const [displayName, setDisplayName] = useState(initialCache.displayName);
  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;

  const { alert, showAlert, hideAlert } = useAlert();

  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const scrollRef = useRef<any>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const nlpSession = useRef(createNlpSession());
  const chatRequestRef = useRef(0);
  const clearChat = useCallback(() => {
    chatRequestRef.current++;
    nlpSession.current.reset();
    setMessages([]);
    setChatInput("");
    setChatLoading(false);
    setStreamingText(null);
  }, []);
  const closeChat = useCallback(() => { clearChat(); setChatOpen(false); }, [clearChat]);
  useEffect(() => {
    const requestRef = chatRequestRef;
    const session = nlpSession.current;
    const subscription = AppState.addEventListener("change", state => {
      if (state !== "active") closeChat();
    });
    return () => {
      subscription.remove();
      requestRef.current++;
      session.reset();
    };
  }, [closeChat]);
  // Live token preview while the AI is answering (null = not streaming).
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // ── Close Day state ──
  const [closeOpen, setCloseOpen] = useState(false);
  const [closePin, setClosePin] = useState("");
  const [actualCashText, setActualCashText] = useState("");
  const [openingFloatText, setOpeningFloatText] = useState("");
  const [closeBusy, setCloseBusy] = useState(false);
  const closeBusyRef = useRef(false);
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [summaryData, setSummaryData] = useState<{
    date: string; zeroSalesWarning?: boolean; totalSalesCents: number; totalExpensesCents: number;
    netProfitCents: number; differenceCents: number;
    transactionCount: number; closingId: number;
  } | null>(null);

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [zeroCashConfirmVisible, setZeroCashConfirmVisible] = useState(false);
  const [hideAmounts, setHideAmounts] = useState(false);

  // ── PIN Reset Easter Egg ──
  const [eyeClicks, setEyeClicks] = useState(0);
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [resetStep, setResetStep] = useState<1 | 2>(1);
  const [resetKey, setResetKey] = useState("");
  const [newPin, setNewPin] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

  // Track keyboard height while the reset modal is open so its content
  // shifts above the keyboard (same mechanism as settings' ModalBox).
  const [resetKbHeight, setResetKbHeight] = useState(0);
  useEffect(() => {
    if (!resetModalVisible) {
      setResetKbHeight(0);
      return;
    }
    const show = Keyboard.addListener("keyboardDidShow", (e) => setResetKbHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener("keyboardDidHide", () => setResetKbHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, [resetModalVisible]);

  const handleEyeClick = () => {
    setHideAmounts(!hideAmounts);
    const newClicks = eyeClicks + 1;
    setEyeClicks(newClicks);
    if (newClicks >= 20) {
      setEyeClicks(0);
      setResetModalVisible(true);
    }
  };

  async function handleVerifyResetKey() {
    try {
      const db = await getDb();
      const inputKey = resetKey.trim();
      
      const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='license_token'");
      const storedToken = row?.value;
      
      const historyRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='license_extension_history'");
      let historyTokens: string[] = [];
      if (historyRow?.value) {
        try {
          const history = JSON.parse(historyRow.value);
          if (Array.isArray(history)) {
            historyTokens = history.map((entry: any) => entry.token);
          }
        } catch (e) {}
      }

      if (!storedToken && historyTokens.length === 0) {
        showAlert("Error", "No license key found on this device to verify against.", "danger");
        return;
      }

      const isValid = inputKey === storedToken || historyTokens.includes(inputKey);

      if (!isValid) {
         showAlert("Error", "Invalid License Key. Please enter a valid past or present license key for this device.", "danger");
         return;
      }
      setResetStep(2);
    } catch (e) {
      showAlert("Error", String(e), "danger");
    }
  }

  async function handleResetPin() {
    const weak = validateNewPin(newPin);
    if (weak) {
      showAlert("Weak PIN", weak, "warn");
      return;
    }
    setResetBusy(true);
    try {
       const db = await getDb();
       await setOwnerPin(db, newPin);
       showAlert("Success", "Owner PIN has been reset successfully.", "success");
       setResetModalVisible(false);
       setResetStep(1);
       setResetKey("");
       setNewPin("");
    } catch (e) {
       showAlert("Error", String(e), "danger");
    } finally {
       setResetBusy(false);
    }
  }

  // Calculator States
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcExpr, setCalcExpr] = useState("");
  const [calcResult, setCalcResult] = useState("");
  const [calcCopied, setCalcCopied] = useState(false);

  const handleCalcPress = (char: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCalcCopied(false);

    if (char === "C") {
      setCalcExpr("");
      setCalcResult("");
    } else if (char === "⌫") {
      const next = calcExpr.slice(0, -1);
      setCalcExpr(next);
      if (next.trim()) {
        const res = evaluateExpression(next);
        setCalcResult(res === "Error" ? "" : res);
      } else {
        setCalcResult("");
      }
    } else if (char === "=") {
      if (calcExpr.trim()) {
        const res = evaluateExpression(calcExpr);
        if (res !== "Error") {
          setCalcExpr(res);
          setCalcResult("");
        }
      }
    } else {
      const next = calcExpr + char;
      setCalcExpr(next);
      const res = evaluateExpression(next);
      setCalcResult(res === "Error" ? "" : res);
    }
  };

  const copyCalcResult = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const toCopy = calcResult || calcExpr || "0";
    await Clipboard.setStringAsync(toCopy);
    setCalcCopied(true);
    setTimeout(() => setCalcCopied(false), 2000);
  };

  function formatAmount(cents: number) {
    if (hideAmounts) return "₱***.**";
    return formatPeso(cents);
  }

  async function openChat() {
    setChatOpen(true);
  }

  async function sendChat() {
    if (!chatInput.trim() || chatLoading) return;
    const text = chatInput.trim();
    const requestId = ++chatRequestRef.current;
    Keyboard.dismiss();
    setChatInput("");
    setMessages((prev) => [...prev, { role: "user", text }]);
    setChatLoading(true);
    setStreamingText(null);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    try {
      const db = await getDb();
      if (requestId !== chatRequestRef.current) return;
      const result = await nlpSession.current.ask(db, text);
      if (requestId === chatRequestRef.current) {
        setMessages((prev) => [...prev, { role: "ai", text: result.text }]);
      }
    } catch {
      if (requestId !== chatRequestRef.current) return;
      setMessages((prev) => [
        ...prev,
        { role: "ai", text: "May error. Subukan ulit." },
      ]);
    } finally {
      if (requestId === chatRequestRef.current) {
        setStreamingText(null);
        setChatLoading(false);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
      }
    }
  }

  // ── Close Day helpers ──
  function fmt(cents: number) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.round(Math.abs(cents));
    const pesos = Math.floor(abs / 100);
    const centsPart = String(abs % 100).padStart(2, "0");
    return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
  }

  async function doCloseDay() {
    if (closeBusy) return;
    const openingFloatCents = pesosToCents(openingFloatText);
    const actualCashCents = pesosToCents(actualCashText);
    if (!Number.isFinite(openingFloatCents) || openingFloatCents < 0) {
      showAlert("Invalid opening float", "Enter a valid peso amount (e.g. 500).", "warn"); return;
    }
    if (!Number.isFinite(actualCashCents) || actualCashCents < 0) {
      showAlert("Invalid cash count", "Enter the actual amount counted in the drawer.", "warn"); return;
    }
    if (actualCashCents === 0) {
      setZeroCashConfirmVisible(true);
      return;
    }
    await confirmClose(openingFloatCents, actualCashCents);
  }

  async function confirmClose(openingFloatCents: number, actualCashCents: number) {
    if (closeBusyRef.current) return;
    closeBusyRef.current = true;
    setCloseBusy(true);
    try {
      const db = await getDb();
      const ok = await verifyOwnerPin(db, closePin);
      if (!ok) {
        const lockSec = await getOwnerPinLockRemainingSeconds(db);
        if (lockSec > 0) {
          showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
        } else {
          showAlert("Wrong PIN", "Owner PIN is incorrect.", "danger");
        }
        return;
      }
      const res = await closeToday(db, { openingFloatCents, actualCashCents, closedBy: "OWNER" });
      setCloseOpen(false);
      const t = res.totals;
      setSummaryData({
        date: res.closingDate,
        zeroSalesWarning: Boolean(res.zeroSalesWarning),
        totalSalesCents: t.totalSalesCents,
        totalExpensesCents: t.totalExpensesCents,
        netProfitCents: t.totalSalesCents - t.totalExpensesCents - (t.totalShrinkageCents ?? 0),
        differenceCents: t.differenceCents,
        transactionCount: t.transactionCount ?? 0,
        closingId: res.closingId,
      });
      setSummaryVisible(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      showAlert("Close day failed", e?.message ?? String(e), "danger");
    } finally {
      closeBusyRef.current = false;
      setCloseBusy(false);
    }
  }

  // On Android with pan mode, Modal doesn't get panned — track keyboard manually
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardHeight(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Reset keyboard height when modal closes to avoid stale offset
  useEffect(() => {
    if (!chatOpen) setKeyboardHeight(0);
    if (!closeOpen) setKeyboardHeight(0);
  }, [chatOpen, closeOpen]);

  async function refreshDashboard() {
    try {
      const db = await getDb();
      const data = await fetchDashboardData(db);
      if (!areDashStatsEqual(statsRef.current, data.stats)) {
        setStats(data.stats);
      }
      if (bizModeRef.current !== data.bizMode) {
        setBizMode(data.bizMode);
      }
      if (displayNameRef.current !== data.displayName) {
        setDisplayName(data.displayName);
      }
    } catch (e) {
      console.error("Dashboard stats error:", e);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        // Force-set flow: if the owner PIN has never been set (fresh install or
        // legacy upgrade), block the dashboard until a PIN is created.
        (async () => {
          try {
            const db = await getDb();
            if (await getOwnerPinMustChange(db)) {
              router.replace("/set-owner-pin" as any);
            }
          } catch (e) {
            console.error("Owner PIN gate check failed:", e);
          }
        })();
        refreshDashboard();
        prewarmPosCache().catch(() => {});
      }, 350);
      return () => { clearTimeout(timer); closeChat(); };
    }, [router, closeChat])
  );



  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 2 }}>
            <Feather name={getGreetingIcon()} size={12} color={theme.sub} />
            <Text style={styles.greeting}>{getGreetingText()}</Text>
          </View>
          <Text style={styles.headerTitle}>Dashboard</Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <Pressable
            onPress={() => router.push("/(tabs)/settings")}
            style={({ pressed }) => [styles.bizBadge, pressed && { opacity: 0.7 }]}
          >
            <Feather name={bizMode === "HARDWARE" ? "tool" : "shopping-bag"} size={12} color={theme.primary} />
            <Text style={styles.bizBadgeLabel} numberOfLines={1}>{displayName}</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: navClearance + 20 }
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([
                refreshDashboard(),
                new Promise(resolve => setTimeout(resolve, 200))
              ]);
              setRefreshing(false);
            }}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        {/* ── OPEN POS ── */}
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            router.push("/pos");
          }}
          style={({ pressed }) => [styles.openPosBtn, pressed && { opacity: 0.85 }]}
        >
          <Feather name="shopping-cart" size={24} color="#fff" style={{ marginRight: 14 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.openPosBtnLabel}>OPEN POS</Text>
            <Text style={styles.openPosBtnSub}>Tap to start selling</Text>
          </View>
          <Feather name="chevron-right" size={24} color="rgba(255,255,255,0.8)" />
        </Pressable>

        {/* ── Alerts ── */}
        {stats.lowStockCount > 0 && (
          <AlertBanner
            iconName="alert-triangle"
            message={`${stats.lowStockCount} product${stats.lowStockCount > 1 ? "s are" : " is"} low on stock`}
            onPress={() => router.push("/products")}
            color={theme.warn}
          />
        )}
        {stats.totalUtangCents > 0 && (
          <AlertBanner
            iconName="file-text"
            message={`${stats.utangCustomerCount} customer${stats.utangCustomerCount > 1 ? "s have" : " has"} unpaid utang`}
            onPress={() => router.push("/customers")}
            color="#60A5FA"
          />
        )}

        {/* ── Today's Stats ── */}
        <View style={styles.todayHeader}>
          <Text style={styles.sectionLabel}>TODAY</Text>
          <Text style={styles.dateTextPlain}>
            {new Date().toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}
          </Text>
        </View>

        <View style={[styles.statsGrid, isWide && { justifyContent: "flex-start" }]}>
          <StatCard
            iconName="trending-up"
            label="Sales"
            value={formatAmount(stats.todaySalesCents)}
            sub={`${stats.todayTxCount} transaction${stats.todayTxCount !== 1 ? "s" : ""}`}
            accent={theme.primary}
            onPress={() => router.push("/sales")}
            wide={isWide}
          />
          <StatCard
            iconName="file-text"
            label="Total Utang"
            value={formatAmount(stats.totalUtangCents)}
            sub={`${stats.utangCustomerCount} customer${stats.utangCustomerCount !== 1 ? "s" : ""}`}
            accent={stats.totalUtangCents > 0 ? "#F87171" : theme.sub}
            onPress={() => router.push("/customers")}
            wide={isWide}
          />
        </View>

        {/* ── Cash Flow Widget ── */}
        <View style={styles.cashFlowCard}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Feather name="dollar-sign" size={13} color={theme.primary} />
              <Text style={styles.cashFlowTitle}>CASH SA KAHA</Text>
            </View>
            <Pressable onPress={handleEyeClick} style={{ padding: 4 }} hitSlop={8}>
              <Feather name={hideAmounts ? "eye-off" : "eye"} size={16} color={theme.sub} />
            </Pressable>
          </View>
          <Text style={{ color: theme.sub, fontSize: 12, marginBottom: 12 }}>
            Physical Cash Only (Expected Drawer Balance)
          </Text>
          <View style={styles.cashFlowRow}>
            <View style={styles.cashFlowCol}>
              <Text style={styles.cashFlowLabel}>Cash In</Text>
              <Text style={[styles.cashFlowValue, { color: theme.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {formatAmount(stats.todayPhysicalCashInCents)}
              </Text>
            </View>
            <Text style={styles.cashFlowOp}>−</Text>
            <View style={styles.cashFlowCol}>
              <Text style={styles.cashFlowLabel}>Expenses</Text>
              <Text style={[styles.cashFlowValue, { color: stats.todayExpensesCents > 0 ? theme.warn : theme.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {formatAmount(stats.todayExpensesCents)}
              </Text>
            </View>
            <Text style={styles.cashFlowOp}>=</Text>
            <View style={[styles.cashFlowCol, { flex: 1.2 }]}>
              <Text style={styles.cashFlowLabel}>Kaha Status</Text>
              <Text style={[styles.cashFlowValue, { color: (stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "#22C55E" : "#F87171" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                {formatAmount(stats.todayPhysicalCashInCents - stats.todayExpensesCents)}
              </Text>
            </View>
          </View>

          {/* Cashless Indicator */}
          {stats.todayCashlessInCents > 0 && (
            <View style={[styles.cashFlowBar, { backgroundColor: theme.primary + "11", marginTop: 8, flexDirection: "row", alignItems: "center", gap: 6 }]}>
              <Feather name="smartphone" size={13} color={theme.primary} />
              <Text style={[styles.cashFlowBarText, { color: theme.primary, flex: 1 }]}>
                + {formatAmount(stats.todayCashlessInCents)} from GCash/Maya/Digital Payments
              </Text>
            </View>
          )}

          <View style={[styles.cashFlowBar, { backgroundColor: ((stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "#22C55E" : "#F87171") + "22", marginTop: 8, flexDirection: "row", alignItems: "center", gap: 6 }]}>
            <Feather
              name={(stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "trending-up" : "trending-down"}
              size={13}
              color={(stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "#22C55E" : "#F87171"}
            />
            <Text style={[styles.cashFlowBarText, { color: (stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "#22C55E" : "#F87171", flex: 1 }]}>
              {(stats.todayPhysicalCashInCents - stats.todayExpensesCents) >= 0 ? "Positive" : "Negative"} physical cash flow
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/expense" as any)}
            style={({ pressed }) => [
              styles.expenseButton,
              pressed && { opacity: 0.75 },
            ]}
          >
            <Feather name="minus-circle" size={15} color={theme.warn} style={{ marginRight: 8 }} />
            <Text style={styles.expenseButtonText}>Tap to add/view expenses</Text>
            <Feather name="chevron-right" size={16} color={theme.muted} />
          </Pressable>
        </View>

        {/* ── Quick Actions ── */}
        <Text style={styles.sectionLabel}>QUICK ACTIONS</Text>
        <View style={styles.quickGrid}>
          <QuickAction iconName="box" label="Products" onPress={() => router.push("/products")} wide={isWide} />
          <QuickAction iconName="users" label="Customers" onPress={() => router.push("/customers")} wide={isWide} />
          <QuickAction iconName="bar-chart-2" label="Sales" onPress={() => router.push("/sales")} wide={isWide} />
          <QuickAction iconName="lock" label="Close Day" onPress={() => {
            setClosePin(""); setActualCashText(""); setOpeningFloatText(""); setCloseOpen(true);
          }} highlight wide={isWide} />
        </View>

        {/* ── Inventory Summary ── */}
        <Text style={styles.sectionLabel}>INVENTORY</Text>
        <Pressable
          onPress={() => router.push("/products")}
          style={({ pressed }) => [styles.inventoryBar, pressed && { opacity: 0.75 }]}
        >
          <View style={styles.inventoryLeft}>
            <Feather name="box" size={22} color={theme.primary} />
            <View>
              <Text style={styles.inventoryTitle}>
                {stats.totalProducts} active product{stats.totalProducts !== 1 ? "s" : ""}
              </Text>
              {stats.lowStockCount > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                  <Feather name="alert-triangle" size={12} color={theme.warn} />
                  <Text style={[styles.inventorySub, { color: theme.warn }]}>
                    {stats.lowStockCount} low stock
                  </Text>
                </View>
              ) : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                  <Feather name="check" size={12} color={theme.primary} />
                  <Text style={[styles.inventorySub, { color: theme.primary }]}>
                    All stocked
                  </Text>
                </View>
              )}
            </View>
          </View>
          <Feather name="chevron-right" size={20} color={theme.muted} />
        </Pressable>
      </ScrollView>

      {/* ── Floating Utility Buttons Stack (Draggable & Edge Snapping) ── */}
      <DraggableFloatingButton
        onPress={openChat}
        initialBottomOffset={(insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64 + 14 + 56 + 10}
        initialSide="right"
        style={{
          backgroundColor: theme.primary,
          shadowColor: theme.primary,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.4,
          shadowRadius: 8,
        }}
      >
        <Feather name="message-square" size={22} color="#fff" />
      </DraggableFloatingButton>

      <DraggableFloatingButton
        onPress={() => {
          setCalcExpr("");
          setCalcResult("");
          setCalcOpen(true);
        }}
        initialBottomOffset={(insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64 + 14}
        initialSide="right"
        style={{
          backgroundColor: theme.panel,
          borderWidth: 1.5,
          borderColor: theme.primary + "66",
          shadowColor: theme.primary,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.25,
          shadowRadius: 8,
        }}
      >
        <Feather name="percent" size={20} color={theme.primary} />
      </DraggableFloatingButton>

      {/* ── AI Chat Modal ──
          pan mode doesnt move Modals on Android, so we use a keyboard
          listener and apply paddingBottom to the sheet directly. */}
      <Modal visible={chatOpen} onRequestClose={closeChat} animationType="slide" transparent statusBarTranslucent>
        {chatOpen && (
          <>
            {/* Full-screen backdrop — tapping outside closes modal */}
            <Pressable
              style={{ position: "absolute", top: 0, left: 0, right: 0, height: "25%", backgroundColor: "rgba(0,0,0,0.5)" }}
              onPress={closeChat}
            />
            {/* Sheet pinned to bottom — not affected by flex reflow when keyboard opens */}
            <View
              style={{
                position: "absolute",
                bottom: keyboardHeight > 0 ? keyboardHeight : 0,
                left: 0,
                right: 0,
                height: "75%",
                maxHeight: "90%",
                backgroundColor: theme.panel,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                borderWidth: 1,
                borderColor: theme.border,
                overflow: "hidden",
              }}
            >
              {/* Header */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  padding: 16,
                  borderBottomWidth: 1,
                  borderBottomColor: theme.border,
                }}
              >
                <View style={{ marginRight: 10 }}>
                  <Feather name="message-square" size={20} color={theme.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800" }}>
                    Baligya AI
                  </Text>
                  <Text style={{ color: theme.muted, fontSize: 12 }}>Offline store assistant</Text>
                </View>
                <Pressable
                  onPress={clearChat}
                  hitSlop={10}
                  style={{ marginRight: 12 }}
                >
                  <Text style={{ color: theme.muted, fontSize: 13, fontWeight: "600" }}>Clear</Text>
                </Pressable>
                <Pressable onPress={closeChat} hitSlop={10}>
                  <Feather name="x" size={20} color={theme.muted} />
                </Pressable>
              </View>

              {/* Messages */}
              <ScrollView
                ref={scrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 16, gap: 10 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {messages.length === 0 && (
                  <View style={{ alignItems: "center", paddingTop: 40 }}>
                    <Feather name="message-square" size={40} color={theme.primary} />
                    <Text style={{ color: theme.text, fontSize: 15, fontWeight: "700", marginTop: 12 }}>
                      Baligya AI
                    </Text>
                    <Text
                      style={{
                        color: theme.muted,
                        fontSize: 13,
                        textAlign: "center",
                        lineHeight: 20,
                        marginTop: 8,
                      }}
                    >
                      {"Magtanong tungkol sa iyong tindahan.\nSales, stocks, utang — alam ko lahat."}
                    </Text>
                  </View>
                )}

                {messages.map((msg, i) => (
                  <View
                    key={i}
                    style={{
                      alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                      maxWidth: "80%",
                      backgroundColor: msg.role === "user" ? theme.primary : theme.bg,
                      borderRadius: 16,
                      borderWidth: msg.role === "ai" ? 1 : 0,
                      borderColor: theme.border,
                      padding: 12,
                      marginBottom: 8,
                    }}
                  >
                    <Text
                      style={{
                        color: msg.role === "user" ? "#fff" : theme.text,
                        fontSize: 14,
                        lineHeight: 20,
                      }}
                    >
                      {msg.text}
                    </Text>
                  </View>
                ))}

                {chatLoading && (
                  <View
                    style={{
                      alignSelf: "flex-start",
                      backgroundColor: theme.bg,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: theme.border,
                      paddingHorizontal: 16,
                      paddingVertical: 12,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      maxWidth: "80%",
                    }}
                  >
                    {streamingText !== null && streamingText.length > 0 ? (
                      <>
                        <Text style={{ color: theme.text, fontSize: 14, lineHeight: 20, flexShrink: 1 }}>
                          {streamingText}
                        </Text>
                        <ThinkingIndicator />
                      </>
                    ) : (
                      <ThinkingIndicator />
                    )}
                  </View>
                )}
              </ScrollView>

              {/* Input */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  padding: 12,
                  gap: 10,
                  borderTopWidth: 1,
                  borderTopColor: theme.border,
                  paddingBottom: keyboardHeight > 0 ? Math.max(4, insets.bottom) : (insets.bottom || 12),
                }}
              >
                  <TextInput
                    value={chatInput}
                    onChangeText={setChatInput}
                    placeholder="Magtanong..."
                    placeholderTextColor={theme.muted}
                    style={{
                      flex: 1,
                      backgroundColor: theme.bg,
                      borderRadius: 20,
                      borderWidth: 1,
                      borderColor: theme.border,
                      paddingHorizontal: 16,
                      paddingVertical: 10,
                      color: theme.text,
                      fontSize: 14,
                    }}
                    onSubmitEditing={sendChat}
                    returnKeyType="send"
                  />
                  {chatLoading ? (
                    // While generating, the send button becomes a STOP button.
                    <Pressable
                      onPress={() => {
                        chatRequestRef.current++;
                        setChatLoading(false);
                      }}
                      style={({ pressed }) => [
                        {
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: "#ef4444",
                          alignItems: "center",
                          justifyContent: "center",
                        },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Text style={{ fontSize: 15, color: "#fff", fontWeight: "700" }}>■</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={sendChat}
                      disabled={!chatInput.trim()}
                      style={({ pressed }) => [
                        {
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: chatInput.trim() ? theme.primary : theme.border,
                          alignItems: "center",
                          justifyContent: "center",
                        },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Text style={{ fontSize: 18, color: "#fff" }}>↑</Text>
                    </Pressable>
                  )}
                </View>
            </View>
          </>
        )}
      </Modal>

      {/* ── Calculator Modal ── */}
      <Modal visible={calcOpen} animationType="slide" transparent statusBarTranslucent onRequestClose={() => setCalcOpen(false)}>
        {calcOpen && (
          <>
            <Pressable
              style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }}
              onPress={() => setCalcOpen(false)}
            />
            <View
              style={{
                position: "absolute",
                bottom: 0,
                left: 0,
                right: 0,
                backgroundColor: theme.panel,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                borderWidth: 1,
                borderColor: theme.border,
                paddingBottom: Math.max(32, insets.bottom + 16),
                paddingHorizontal: 20,
                paddingTop: 16,
              }}
            >
              {/* Header */}
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Feather name="grid" size={20} color={theme.primary} />
                  <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800" }}>Tally Calculator</Text>
                </View>
                <Pressable onPress={() => setCalcOpen(false)} hitSlop={10}>
                  <Feather name="x" size={20} color={theme.muted} />
                </Pressable>
              </View>

              {/* Screen Display */}
              <View
                style={{
                  backgroundColor: theme.bg,
                  borderRadius: 16,
                  padding: 16,
                  minHeight: 88,
                  justifyContent: "flex-end",
                  alignItems: "flex-end",
                  borderWidth: 1,
                  borderColor: theme.border,
                  marginBottom: 16,
                }}
              >
                <Text style={{ color: theme.muted, fontSize: 16, marginBottom: 4, letterSpacing: 0.5 }} numberOfLines={1} adjustsFontSizeToFit>
                  {calcExpr ? formatCalcExpr(calcExpr) : "0"}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                  <Pressable
                    onPress={copyCalcResult}
                    style={({ pressed }) => [
                      {
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingVertical: 6,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        backgroundColor: calcCopied ? "#22C55E22" : theme.tabActiveBg,
                        borderWidth: 1,
                        borderColor: calcCopied ? "#22C55E44" : theme.border,
                      },
                      pressed && { opacity: 0.7 }
                    ]}
                  >
                    <Feather name={calcCopied ? "check" : "copy"} size={12} color={calcCopied ? "#22C55E" : theme.primary} />
                    <Text style={{ fontSize: 12, color: calcCopied ? "#22C55E" : theme.primary, fontWeight: "800" }}>
                      {calcCopied ? "Copied" : "Copy"}
                    </Text>
                  </Pressable>
                  <Text style={{ color: theme.text, fontSize: 32, fontWeight: "900" }} numberOfLines={1} adjustsFontSizeToFit>
                    {calcResult ? formatCalcExpr(calcResult) : "0"}
                  </Text>
                </View>
              </View>

              {/* Keypad Grid */}
              <View style={{ gap: 10 }}>
                {[
                  ["C", "⌫", "%", "÷"],
                  ["7", "8", "9", "×"],
                  ["4", "5", "6", "−"],
                  ["1", "2", "3", "+"],
                  ["0", "00", ".", "="]
                ].map((row, rIdx) => (
                  <View key={`calc-row-${rIdx}`} style={{ flexDirection: "row", gap: 10 }}>
                    {row.map((btn) => {
                      const isOperator = ["÷", "×", "−", "+", "="].includes(btn);
                      const isClear = ["C", "⌫"].includes(btn);

                      let bg = theme.tabInactiveBg;
                      let color = theme.text;

                      if (isOperator) {
                        bg = btn === "=" ? theme.primary : theme.tabActiveBg;
                        color = btn === "=" ? "#fff" : theme.primary;
                      } else if (isClear) {
                        bg = theme.border + "44";
                        color = theme.warn;
                      }

                      return (
                        <Pressable
                          key={`calc-btn-${btn}`}
                          onPress={() => handleCalcPress(btn)}
                          style={({ pressed }) => [
                            {
                              flex: 1,
                              height: 52,
                              borderRadius: 12,
                              backgroundColor: bg,
                              alignItems: "center",
                              justifyContent: "center",
                              borderWidth: 1,
                              borderColor: theme.border + "33",
                            },
                            pressed && { opacity: 0.7 }
                          ]}
                        >
                          <Text style={{ fontSize: 20, fontWeight: "700", color }}>
                            {btn}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          </>
        )}
      </Modal>



      {/* ══ CLOSE DAY MODAL ══ */}
      <Modal visible={closeOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => !closeBusy && setCloseOpen(false)}>
        {closeOpen && (
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end", alignItems: "center" }} onPress={() => !closeBusy && setCloseOpen(false)}>
            <Pressable style={{ width: "100%", maxWidth: 520, backgroundColor: theme.panel, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: theme.border, padding: 20, paddingBottom: insets.bottom + 20, marginBottom: keyboardHeight }} onPress={(e) => e.stopPropagation()}>
              <View style={{ width: 36, height: 4, backgroundColor: theme.border, borderRadius: 2, alignSelf: "center", marginBottom: 16 }} />
              <Text style={{ color: theme.text, fontSize: 20, fontWeight: "900", marginBottom: 4 }}>Close Day</Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 20 }}>{"Count the cash drawer and confirm today's closing."}</Text>

              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 6 }}>OPENING FLOAT — PANUKLI (₱)</Text>
              <TextInput value={openingFloatText} onChangeText={setOpeningFloatText} placeholder="e.g. 500" placeholderTextColor={theme.muted} keyboardType="decimal-pad" style={styles.closeInput} />

              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 6, marginTop: 12 }}>ACTUAL CASH COUNTED (₱)</Text>
              <TextInput value={actualCashText} onChangeText={setActualCashText} placeholder="e.g. 1500" placeholderTextColor={theme.muted} keyboardType="decimal-pad" style={styles.closeInput} />

              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 6, marginTop: 12 }}>OWNER PIN</Text>
              <TextInput value={closePin} onChangeText={setClosePin} placeholder="4-digit PIN" placeholderTextColor={theme.muted} keyboardType="number-pad" secureTextEntry style={styles.closeInput} />
              <Text style={{ color: theme.sub, fontSize: 11, marginTop: 4 }}>Enter your Owner PIN to close the day</Text>

              <View style={{ gap: 10, marginTop: 16 }}>
                <Pressable onPress={doCloseDay} disabled={closeBusy || closePin.length === 0 || actualCashText.trim() === ""} style={({ pressed }) => [{ backgroundColor: theme.primary, borderRadius: 14, paddingVertical: 15, alignItems: "center", opacity: (closeBusy || closePin.length === 0 || actualCashText.trim() === "") ? 0.4 : pressed ? 0.85 : 1 }]}>
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>{closeBusy ? "Closing…" : "Confirm Close Day"}</Text>
                </Pressable>
                <Pressable onPress={() => !closeBusy && setCloseOpen(false)} style={({ pressed }) => [{ backgroundColor: theme.tabInactiveBg, borderRadius: 14, paddingVertical: 13, alignItems: "center", borderWidth: 1, borderColor: theme.border, opacity: pressed ? 0.75 : 1 }]}>
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 14 }}>Cancel</Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        )}
      </Modal>

      {/* ══ CLOSE SUMMARY MODAL ══ */}
      {summaryData && (
        <Modal visible={summaryVisible} transparent animationType="fade" statusBarTranslucent>
          {summaryVisible && (
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", padding: 20 }}>
              <View style={{ backgroundColor: theme.panel, borderRadius: 24, borderWidth: 1, borderColor: theme.border, overflow: "hidden" }}>
                <View style={{ backgroundColor: theme.primary + "22", padding: 20, alignItems: "center" }}>
                  <Feather name="check-circle" size={40} color={theme.primary} />
                  <Text style={{ color: theme.text, fontSize: 22, fontWeight: "900", marginTop: 8 }}>Day Closed!</Text>
                  <Text style={{ color: theme.sub, fontSize: 12, marginTop: 4 }}>
                    {new Date(summaryData.date + "T00:00:00").toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                  </Text>
                </View>
                {summaryData.zeroSalesWarning && (
                  <View style={{ backgroundColor: (theme.warn ?? "#F59E0B") + "22", borderBottomWidth: 1, borderBottomColor: (theme.warn ?? "#F59E0B") + "55", paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Feather name="alert-triangle" size={16} color={theme.warn ?? "#F59E0B"} />
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: "700", flex: 1 }}>
                      Day closed with 0 sales. Double-check your device date settings.
                    </Text>
                  </View>
                )}
                <View style={{ padding: 20 }}>
                  {[
                    { label: "Total Sales", value: fmt(summaryData.totalSalesCents), color: theme.primary, icon: "trending-up" as const },
                    { label: "Expenses", value: fmt(summaryData.totalExpensesCents), color: summaryData.totalExpensesCents > 0 ? theme.warn : theme.muted, icon: "minus-circle" as const },
                    { label: "Net Profit", value: fmt(summaryData.netProfitCents), color: summaryData.netProfitCents >= 0 ? "#22C55E" : "#F87171", icon: "dollar-sign" as const },
                  ].map((item, i) => (
                    <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10, borderBottomWidth: i < 2 ? 1 : 0, borderBottomColor: theme.border }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Feather name={item.icon} size={14} color={item.color} />
                        <Text style={{ color: theme.sub, fontSize: 14, fontWeight: "700" }}>{item.label}</Text>
                      </View>
                      <Text style={{ color: item.color, fontSize: 16, fontWeight: "900" }}>{item.value}</Text>
                    </View>
                  ))}
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 10 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Feather name="file-text" size={14} color={theme.sub} />
                      <Text style={{ color: theme.sub, fontSize: 14, fontWeight: "700" }}>Transactions</Text>
                    </View>
                    <Text style={{ color: theme.text, fontSize: 16, fontWeight: "900" }}>{summaryData.transactionCount}</Text>
                  </View>
                </View>
                <View style={{ padding: 20, paddingTop: 0, gap: 10 }}>
                  <Pressable onPress={() => { setSummaryVisible(false); router.push(`/closing/${summaryData.closingId}` as any); }} style={({ pressed }) => [{ backgroundColor: theme.primary, borderRadius: 14, paddingVertical: 14, alignItems: "center", opacity: pressed ? 0.85 : 1 }]}>
                    <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>View Full Report</Text>
                  </Pressable>
                  <Pressable onPress={() => setSummaryVisible(false)} style={({ pressed }) => [{ borderRadius: 14, paddingVertical: 12, alignItems: "center", borderWidth: 1, borderColor: theme.border, opacity: pressed ? 0.75 : 1 }]}>
                    <Text style={{ color: theme.sub, fontWeight: "700", fontSize: 14 }}>Done</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}
        </Modal>
      )}

      {/* ══ ZERO CASH CONFIRMATION MODAL ══ */}
      <Modal
        visible={zeroCashConfirmVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => !closeBusy && setZeroCashConfirmVisible(false)}
      >
        {zeroCashConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ backgroundColor: theme.panel, borderRadius: 20, borderWidth: 1, borderColor: theme.border, padding: 24, maxWidth: 340, width: "100%" }}>
              <View style={{ alignItems: "center", marginBottom: 12 }}>
                <Feather name="alert-triangle" size={40} color={theme.warn} />
              </View>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", textAlign: "center", marginBottom: 8 }}>Cash count is ₱0</Text>
              <Text style={{ color: theme.sub, fontSize: 14, textAlign: "center", lineHeight: 20, marginBottom: 24 }}>Are you sure the drawer is empty?</Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  disabled={closeBusy || closeBusyRef.current}
                  onPress={() => {
                    if (closeBusy || closeBusyRef.current) return;
                    setZeroCashConfirmVisible(false);
                    const openingFloatCents = pesosToCents(openingFloatText);
                    const actualCashCents = pesosToCents(actualCashText);
                    confirmClose(openingFloatCents, actualCashCents);
                  }}
                  style={({ pressed }) => [{
                    backgroundColor: theme.warn,
                    borderRadius: 14,
                    paddingVertical: 14,
                    alignItems: "center",
                    opacity: closeBusy ? 0.5 : pressed ? 0.85 : 1
                  }]}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>{"Yes, it's ₱0"}</Text>
                </Pressable>
                <Pressable
                  onPress={() => setZeroCashConfirmVisible(false)}
                  style={({ pressed }) => [{
                    backgroundColor: theme.tabInactiveBg,
                    borderRadius: 14,
                    paddingVertical: 14,
                    alignItems: "center",
                    borderWidth: 1,
                    borderColor: theme.border,
                    opacity: pressed ? 0.75 : 1
                  }]}
                >
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 15 }}>No, go back</Text>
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

      {/* ── PIN Reset Modal ── */}
      <Modal visible={resetModalVisible} transparent animationType="fade" statusBarTranslucent>
        {resetModalVisible && (
          <ScrollView
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)" }}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              alignItems: "center",
              padding: 20,
              paddingBottom: resetKbHeight > 0 ? resetKbHeight + 24 : 20
            }}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 16, padding: 24, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ fontSize: 20, fontWeight: "bold", color: theme.text, marginBottom: 8 }}>
                {resetStep === 1 ? "Reset Owner PIN" : "Set New PIN"}
              </Text>
              <Text style={{ fontSize: 14, color: theme.sub, marginBottom: 20, lineHeight: 20 }}>
                {resetStep === 1 
                  ? "Enter your Baligya POS License Key to prove ownership." 
                  : "Enter your new 4-8 digit Owner PIN."}
              </Text>

              {resetStep === 1 ? (
                <TextInput
                  value={resetKey}
                  onChangeText={setResetKey}
                  placeholder="License Key"
                  placeholderTextColor={theme.muted}
                  style={{ backgroundColor: theme.bg, borderRadius: 10, borderWidth: 1, borderColor: theme.border, padding: 14, color: theme.text, fontSize: 16, marginBottom: 16 }}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              ) : (
                <TextInput
                  value={newPin}
                  onChangeText={(t) => setNewPin(t.replace(/[^0-9]/g, "").slice(0, 8))}
                  placeholder="New PIN"
                  placeholderTextColor={theme.muted}
                  keyboardType="number-pad"
                  secureTextEntry
                  style={{ backgroundColor: theme.bg, borderRadius: 10, borderWidth: 1, borderColor: theme.border, padding: 14, color: theme.text, fontSize: 24, marginBottom: 16, textAlign: "center", letterSpacing: 4 }}
                  maxLength={8}
                />
              )}

              <View style={{ flexDirection: "row", gap: 12 }}>
                <Pressable
                  onPress={() => {
                    setResetModalVisible(false);
                    setResetStep(1);
                    setResetKey("");
                    setNewPin("");
                  }}
                  style={({ pressed }) => [{ flex: 1, padding: 14, borderRadius: 10, backgroundColor: theme.tabInactiveBg, borderWidth: 1, borderColor: theme.border, alignItems: "center" }, pressed && { opacity: 0.8 }]}
                >
                  <Text style={{ color: theme.text, fontWeight: "600" }}>Cancel</Text>
                </Pressable>
                
                <Pressable
                  onPress={resetStep === 1 ? handleVerifyResetKey : handleResetPin}
                  disabled={resetBusy}
                  style={({ pressed }) => [{ flex: 1, padding: 14, borderRadius: 10, backgroundColor: theme.primary, alignItems: "center" }, (pressed || resetBusy) && { opacity: 0.8 }]}
                >
                  <Text style={{ color: "#fff", fontWeight: "600" }}>{resetBusy ? "..." : (resetStep === 1 ? "Verify" : "Save PIN")}</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        )}
      </Modal>

    </View>
  );
}

// ─── Styles ──────────────────────────────────
const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

    header: {
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    greeting: { color: theme.sub, fontSize: 12 },
    headerTitle: { color: theme.text, fontSize: 22, fontWeight: "800" },

    bizBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      backgroundColor: theme.tabActiveBg,
      borderWidth: 1,
      borderColor: theme.primary + "55",
      borderRadius: 20,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    bizBadgeIcon: { fontSize: 13 },
    bizBadgeLabel: {
      color: theme.primary,
      fontSize: 11,
      fontWeight: "800",
      maxWidth: 100,
    },

    dateChip: {
      backgroundColor: theme.panel,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 20,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    dateText: { color: theme.sub, fontSize: 12, fontWeight: "600" },

    scroll: { padding: theme.pad },

    openPosBtn: {
      backgroundColor: theme.primary,
      borderRadius: theme.radius,
      paddingVertical: 18,
      paddingHorizontal: 20,
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 12,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 8,
      elevation: 6,
    },
    openPosBtnIcon: { fontSize: 26, marginRight: 14 },
    openPosBtnLabel: { color: "#fff", fontSize: 18, fontWeight: "900", letterSpacing: 1 },
    openPosBtnSub: { color: "rgba(255,255,255,0.75)", fontSize: 12, marginTop: 2 },
    openPosBtnArrow: { color: "rgba(255,255,255,0.8)", fontSize: 28, fontWeight: "300" },

    alertBanner: {
      backgroundColor: theme.panel,
      borderRadius: 10,
      borderLeftWidth: 4,
      paddingVertical: 10,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    alertIcon: { fontSize: 16, marginRight: 8 },
    alertMessage: { flex: 1, fontSize: 13, fontWeight: "600" },
    alertArrow: { fontSize: 20, fontWeight: "300", marginLeft: 4 },

    sectionLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginTop: 20,
      marginBottom: 10,
    },

    todayHeader: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 10,
      marginTop: 0,
      marginBottom: 10,
    },

    dateTextPlain: {
      color: theme.text,
      fontSize: 13,
      fontWeight: "700",
      letterSpacing: 0.5,
    },

    statsGrid: { flexDirection: "row", gap: 10, justifyContent: "space-between" },
    statCard: {
      flex: 1,
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
      minHeight: 100,
    },
    statIcon: { fontSize: 22, marginBottom: 6 },
    statLabel: { color: theme.sub, fontSize: 11, fontWeight: "600", letterSpacing: 0.5, marginBottom: 4 },
    statValue: { color: theme.text, fontSize: 17, fontWeight: "800", flexShrink: 1 },
    statSub: { color: theme.muted, fontSize: 11, marginTop: 4 },

    loadingBox: { height: 100, justifyContent: "center", alignItems: "center" },

    quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    quickAction: {
      width: "47%", // overridden inline on wide screens
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 16,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    quickActionHighlight: {
      borderColor: theme.primary + "55",
      backgroundColor: theme.tabActiveBg,
    },
    quickActionIcon: { fontSize: 20 },
    quickActionLabel: { color: theme.text, fontSize: 14, fontWeight: "700" },

    inventoryBar: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      flexDirection: "row",
      alignItems: "center",
    },
    inventoryLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
    inventoryIcon: { fontSize: 24 },
    inventoryTitle: { color: theme.text, fontSize: 14, fontWeight: "700" },
    inventorySub: { fontSize: 12, marginTop: 2 },
    inventoryArrow: { color: theme.muted, fontSize: 24, fontWeight: "300" },

    cashFlowCard: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      marginTop: 14,
      marginBottom: 6,
    },
    cashFlowTitle: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
    },
    cashFlowRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    cashFlowCol: { flex: 1, alignItems: "center", minWidth: 0 },
    cashFlowLabel: { color: theme.muted, fontSize: 11, fontWeight: "600", marginBottom: 4 },
    cashFlowValue: { color: theme.text, fontSize: 14, fontWeight: "900", flexShrink: 1 },
    cashFlowOp: { color: theme.muted, fontSize: 18, fontWeight: "300", marginHorizontal: 2, flexShrink: 0 },
    cashFlowBar: {
      marginTop: 12,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 12,
      alignItems: "center",
    },
    cashFlowBarText: { fontSize: 12, fontWeight: "700" },

    expenseButton: {
      marginTop: 12,
      backgroundColor: theme.bg,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 12,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
    },
    expenseButtonIcon: { fontSize: 18, marginRight: 10 },
    expenseButtonText: {
      flex: 1,
      color: theme.text,
      fontSize: 13,
      fontWeight: "600",
    },
    expenseButtonArrow: {
      color: theme.muted,
      fontSize: 20,
      fontWeight: "300",
    },

    closeInput: {
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: theme.text,
      fontSize: 15,
      fontWeight: "600",
    },
  }), [theme]);
};