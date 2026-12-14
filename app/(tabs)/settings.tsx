// app/(tabs)/settings.tsx
import { useFocusEffect } from "@react-navigation/native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  Alert
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import appJson from "../../app.json";

import { getDb } from "../../src/infra/db";
import { getPreloadedSettings, setPreloadedSettings } from "../../src/services/appPreloadService";
import { cancelAutoBackup, scheduleAutoBackup } from "../../src/services/autoBackupScheduler";
import { getLastAutoBackupDate, isAutoBackupEnabled, listAutoBackups, setAutoBackupEnabled } from "../../src/services/autoBackupService";
import { createBackup, listBackups } from "../../src/services/backupService";
import {
  BusinessMode,
  PaperSize,
  getBirAccNo,
  getBirMin,
  getBirModeEnabled,
  getBirPtuNo,
  getBirSerialNo,
  getBirTin,
  getBirVatStatus,
  getBusinessAddress,
  getBusinessMode,
  getBusinessName,
  getBusinessPhone,
  getCategoriesForMode,
  getReceiptFooter,
  getReceiptPaperSize,
  setBirAccNo,
  setBirMin,
  setBirModeEnabled,
  setBirPtuNo,
  setBirSerialNo,
  setBirTin,
  setBirVatStatus,
  setBusinessAddress,
  setBusinessMode,
  setBusinessName,
  setBusinessPhone,
  setCategoriesForMode,
  setReceiptFooter,
  setReceiptPaperSize,
} from "../../src/services/businessMode";
import { closeToday } from "../../src/services/dailyClosingService";
import { checkLicense } from "../../src/services/licenseService";
import {
  areRemindersScheduled,
  cancelReminderNotifications,
  getNotificationsEnabled,
  requestNotificationPermissions,
  scheduleDailyCloseReminder,
  scheduleMorningGreeting,
  scheduleStockCheckNotifications,
  setNotificationsEnabled,
} from "../../src/services/notifications";
import { PAPER_SIZES } from "../../src/services/receiptService";
import { safeRestore } from "../../src/services/restoreService";
import { setOwnerPin, validateNewPin, verifyOwnerPin, getOwnerPinLockRemainingSeconds } from "../../src/services/voidService";
import { Screen, ThemedAlert, ThemedConfirm, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function pesosToCents(raw: string): number {
  const s = (raw ?? "").trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

function fmt(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

// ─── Shared sub-components ────────────────────────────────────
function SettingsRow({
  iconName, label, sub, onPress, tone = "default", disabled,
}: {
  iconName: keyof typeof Feather.glyphMap;
  label: string;
  sub?: string;
  onPress: () => void;
  tone?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  const labelColor =
    tone === "primary" ? theme.primary :
      tone === "danger" ? theme.danger :
        theme.text;
  const iconColor =
    tone === "primary" ? theme.primary :
      tone === "danger" ? theme.danger :
        theme.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.settingsRow,
        pressed && { opacity: 0.75 },
        disabled && { opacity: 0.4 },
      ]}
    >
      <View style={styles.settingsRowIcon}>
        <Feather name={iconName} size={18} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.settingsRowLabel, { color: labelColor }]}>{label}</Text>
        {sub ? <Text style={styles.settingsRowSub}>{sub}</Text> : null}
      </View>
      <Feather name="chevron-right" size={18} color={theme.muted} />
    </Pressable>
  );
}

function SectionLabel({ title }: { title: string }) {
  const {
    theme: theme
  } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  return <Text style={styles.sectionLabel}>{title}</Text>;
}

// ─── ModalBox ─────────────────────────────────────────────────
function ModalBox({ visible, onClose, busy, children }: {
  visible: boolean;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
}) {
  const {
    theme: theme
  } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardHeight(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => !busy && onClose()}
    >
      <Pressable
        style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" }}
        onPress={() => { if (!busy) { Keyboard.dismiss(); onClose(); } }}
      >
        <Pressable
          style={[
            styles.modalSheet,
            {
              paddingBottom: keyboardHeight > 0 ? keyboardHeight + 8 : insets.bottom + 8,
            }
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.modalHandle} />
          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ModalTitle({ children, styles: propStyles }: { children: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <Text style={styles.modalTitle}>{children}</Text>;
}

function ModalSub({ children, styles: propStyles }: { children: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <Text style={styles.modalSub}>{children}</Text>;
}

function FieldLabel({ children, styles: propStyles }: { children: string; styles?: any }) {
  const defaultStyles = useStyles();
  const styles = propStyles ?? defaultStyles;
  return <Text style={styles.fieldLabel}>{children}</Text>;
}

function InputBox({
  value, onChangeText, placeholder, keyboardType, secureTextEntry, multiline, styles: propStyles, theme: propTheme,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  keyboardType?: any;
  secureTextEntry?: boolean;
  multiline?: boolean;
  styles?: any;
  theme?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  return (
    <View style={styles.inputBox}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        style={styles.inputText}
      />
    </View>
  );
}

function ActionBtn({
  label, onPress, tone = "default", disabled,
}: {
  label: string;
  onPress: () => void;
  tone?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  const bg =
    tone === "primary" ? theme.primary :
      tone === "danger" ? theme.danger + "18" :
        theme.tabInactiveBg;
  const border =
    tone === "primary" ? theme.primary :
      tone === "danger" ? theme.danger + "55" :
        theme.border;
  const color =
    tone === "primary" ? "#fff" :
      tone === "danger" ? theme.danger :
        theme.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionBtn,
        { backgroundColor: bg, borderColor: border },
        disabled && { opacity: 0.4 },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Text style={[styles.actionBtnText, { color }]}>{label}</Text>
    </Pressable>
  );
}

// ─── Summary data type ────────────────────────────────────────
type CloseSummaryData = {
  date: string;
  totalSalesCents: number;
  totalExpensesCents: number;
  netProfitCents: number;
  differenceCents: number;
  transactionCount: number;
  closingId: number;
};

// ─── Close Summary Modal ──────────────────────────────────────
function CloseSummaryModal({
  visible,
  data,
  onClose,
  onViewReport,
}: {
  visible: boolean;
  data: CloseSummaryData | null;
  onClose: () => void;
  onViewReport: (closingId: number) => void;
}) {
  const {
    theme: theme
  } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  if (!data) return null;
  const d = data;
  const diff = d.differenceCents;
  const isOver = diff > 0;
  const isShort = diff < 0;
  const diffColor = isOver ? theme.primary : isShort ? "#F87171" : "#22C55E";
  const diffLabel = isOver
    ? `Over by ${fmt(diff)}`
    : isShort
      ? `Short by ${fmt(Math.abs(diff))}`
      : "Drawer Balanced";
  const netColor = d.netProfitCents >= 0 ? "#22C55E" : "#F87171";
  const dateLabel = new Date(d.date + "T00:00:00").toLocaleDateString("en-PH", {
    weekday: "long", month: "long", day: "numeric", year: "numeric",
  });

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={sumStyles.overlay}>
        <View style={sumStyles.sheet}>

          {/* ── Top banner ── */}
          <View style={sumStyles.topBanner}>
            <Feather name="check-circle" size={38} color={theme.primary} />
            <Text style={sumStyles.topTitle}>Day Closed!</Text>
            <Text style={sumStyles.topDate}>{dateLabel}</Text>
          </View>

          {/* ── Drawer status ── */}
          <View style={[sumStyles.diffBanner, { borderColor: diffColor + "44", backgroundColor: diffColor + "14" }]}>
            <Text style={[sumStyles.diffText, { color: diffColor }]}>{diffLabel}</Text>
          </View>

          {/* ── Numbers ── */}
          <View style={sumStyles.card}>
            <View style={sumStyles.heroRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="trending-up" size={14} color={theme.primary} />
                <Text style={sumStyles.heroLabel}>Total Sales</Text>
              </View>
              <Text style={[sumStyles.heroValue, { color: theme.primary }]}>
                {fmt(d.totalSalesCents)}
              </Text>
            </View>

            <View style={sumStyles.divider} />

            <View style={sumStyles.heroRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="minus-circle" size={14} color={d.totalExpensesCents > 0 ? theme.warn : theme.muted} />
                <Text style={sumStyles.heroLabel}>Expenses</Text>
              </View>
              <Text style={[sumStyles.heroValue, { color: d.totalExpensesCents > 0 ? theme.warn : theme.muted }]}>
                {fmt(d.totalExpensesCents)}
              </Text>
            </View>

            <View style={sumStyles.divider} />

            <View style={[sumStyles.heroRow, { backgroundColor: netColor + "0D" }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="dollar-sign" size={14} color={netColor} />
                <Text style={[sumStyles.heroLabel, { color: netColor, fontWeight: "900" }]}>Net Profit</Text>
              </View>
              <Text style={[sumStyles.heroValue, { color: netColor, fontSize: 22 }]}>
                {fmt(d.netProfitCents)}
              </Text>
            </View>

            <View style={sumStyles.divider} />

            <View style={sumStyles.dataRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="file-text" size={14} color={theme.sub} />
                <Text style={sumStyles.dataLabel}>Transactions</Text>
              </View>
              <Text style={sumStyles.dataValue}>{d.transactionCount}</Text>
            </View>
          </View>

          {/* ── Actions ── */}
          <View style={{ gap: 10, marginTop: 16 }}>
            <Pressable
              onPress={() => {
                onClose();
                onViewReport(d.closingId);
              }}
              style={({ pressed }) => [sumStyles.primaryBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={sumStyles.primaryBtnText}>View Full Report</Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [sumStyles.secondaryBtn, pressed && { opacity: 0.75 }]}
            >
              <Text style={sumStyles.secondaryBtnText}>Done</Text>
            </Pressable>
          </View>

        </View>
      </View>
    </Modal>
  );
}

function AiSettingsSection() {
  const { theme } = useTheme();
  const styles = useStyles();

  return (
    <View style={styles.settingsRow}>
      <View style={styles.settingsRowIcon}>
        <Feather name="cpu" size={18} color={theme.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingsRowLabel}>Offline Assistant</Text>
        <Text style={styles.settingsRowSub}>
          Built-in TypeScript NLP engine · Local & instant · No download required
        </Text>
      </View>
      <View
        style={{
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 8,
          backgroundColor: theme.primary + "22",
        }}
      >
        <Text style={{ color: theme.primary, fontSize: 12, fontWeight: "700" }}>
          Active
        </Text>
      </View>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────
export default function SettingsScreen() {
  const [activeCategory, setActiveCategory] = useState("General");
  const { theme, themeMode, setThemeMode } = useTheme();

  const sumStyles = useSumStyles();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const { alert, showAlert, hideAlert } = useAlert();

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restorePin, setRestorePin] = useState("");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [availableBackups, setAvailableBackups] = useState<string[]>([]);
  const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);
  const [selectedBackupName, setSelectedBackupName] = useState<string | null>(null);

  const [pinOpen, setPinOpen] = useState(false);
  const [pinCurrent, setPinCurrent] = useState("");
  const [pinNew, setPinNew] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinBusy, setPinBusy] = useState(false);

  const [closeOpen, setCloseOpen] = useState(false);
  const [closePin, setClosePin] = useState("");
  const [actualCashText, setActualCashText] = useState("");
  const [openingFloatText, setOpeningFloatText] = useState("");
  const [closeBusy, setCloseBusy] = useState(false);
  const closeBusyRef = useRef(false);

  const [lastBackupUri, setLastBackupUri] = useState<string | null>(null);
  const init = getPreloadedSettings();

  const [backupOpen, setBackupOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const [licenseOpen, setLicenseOpen] = useState(false);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<{
    activated: boolean;
    expired: boolean;
    expiryDate?: string;
    daysLeft?: number;
  } | null>(init.licenseStatus);

  const [bizMode, setBizMode] = useState<BusinessMode>(init.bizMode);
  const [bizName, setBizName] = useState(init.bizName);
  const [bizNameDraft, setBizNameDraft] = useState(init.bizName);
  const [bizNameEditing, setBizNameEditing] = useState(false);
  const [bizNameBusy, setBizNameBusy] = useState(false);

  const [bizAddress, setBizAddress] = useState(init.bizAddress);
  const [bizAddressDraft, setBizAddressDraft] = useState(init.bizAddress);
  const [bizAddressEditing, setBizAddressEditing] = useState(false);
  const [bizAddressBusy, setBizAddressBusy] = useState(false);

  const [bizPhone, setBizPhone] = useState(init.bizPhone);
  const [bizPhoneDraft, setBizPhoneDraft] = useState(init.bizPhone);
  const [bizPhoneEditing, setBizPhoneEditing] = useState(false);
  const [bizPhoneBusy, setBizPhoneBusy] = useState(false);

  const [receiptFooter, setReceiptFooterState] = useState(init.receiptFooter);
  const [receiptFooterDraft, setReceiptFooterDraft] = useState(init.receiptFooter);
  const [receiptFooterEditing, setReceiptFooterEditing] = useState(false);
  const [receiptFooterBusy, setReceiptFooterBusy] = useState(false);

  // BIR Accreditation states
  const [birTin, setBirTinState] = useState(init.birTin);
  const [birTinDraft, setBirTinDraft] = useState(init.birTin);
  const [birTinEditing, setBirTinEditing] = useState(false);
  const [birTinBusy, setBirTinBusy] = useState(false);

  const [birVatStatus, setBirVatStatusState] = useState(init.birVatStatus);
  const [birVatStatusBusy, setBirVatStatusBusy] = useState(false);

  const [birPtuNo, setBirPtuNoState] = useState(init.birPtuNo);
  const [birPtuNoDraft, setBirPtuNoDraft] = useState(init.birPtuNo);
  const [birPtuNoEditing, setBirPtuNoEditing] = useState(false);
  const [birPtuNoBusy, setBirPtuNoBusy] = useState(false);

  const [birSerialNo, setBirSerialNoState] = useState(init.birSerialNo);
  const [birSerialNoDraft, setBirSerialNoDraft] = useState(init.birSerialNo);
  const [birSerialNoEditing, setBirSerialNoEditing] = useState(false);
  const [birSerialNoBusy, setBirSerialNoBusy] = useState(false);

  const [birAccNo, setBirAccNoState] = useState(init.birAccNo);
  const [birAccNoDraft, setBirAccNoDraft] = useState(init.birAccNo);
  const [birAccNoEditing, setBirAccNoEditing] = useState(false);
  const [birAccNoBusy, setBirAccNoBusy] = useState(false);

  const [birMin, setBirMinState] = useState(init.birMin ?? "");
  const [birMinDraft, setBirMinDraft] = useState(init.birMin ?? "");
  const [birMinEditing, setBirMinEditing] = useState(false);
  const [birMinBusy, setBirMinBusy] = useState(false);

  const [birModeEnabled, setBirModeEnabledState] = useState(init.birModeEnabled ?? false);
  const [birModeBusy, setBirModeBusy] = useState(false);

  const [paperSize, setPaperSize] = useState<PaperSize>(init.paperSize);
  const [notificationsOn, setNotificationsOn] = useState(false);
  const notifBusyRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [zeroCashConfirmVisible, setZeroCashConfirmVisible] = useState(false);
  const [notifSuccessVisible, setNotifSuccessVisible] = useState(false);
  const [notifSuccessMessage, setNotifSuccessMessage] = useState("");

  // Categories state
  const [categories, setCategories] = useState<string[]>(init.categories);
  const [newCategoryText, setNewCategoryText] = useState("");
  const [categoryConfirmVisible, setCategoryConfirmVisible] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);

  // Auto backup state
  const [autoBackupEnabled, setAutoBackupEnabledState] = useState(init.autoBackupEnabled);
  const [lastAutoBackup, setLastAutoBackup] = useState<string | null>(init.lastAutoBackup);
  const [autoBackupCount, setAutoBackupCount] = useState(init.autoBackupCount);

  // Cloud sync state
  const [cloudStatus, setCloudStatus] = useState(init.cloudStatus);
  const [cloudAutoSync, setCloudAutoSync] = useState(false);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [syncProgressRatio, setSyncProgressRatio] = useState(0);
  const [cloudLoginEmail, setCloudLoginEmail] = useState("");
  const [cloudLoginPass, setCloudLoginPass] = useState("");
  const [cloudConfirmPass, setCloudConfirmPass] = useState("");
  const [cloudLoginOpen, setCloudLoginOpen] = useState(false);
  const [cloudLoginMode, setCloudLoginMode] = useState<"login" | "register">("login");
  const [cloudLoginBusy, setCloudLoginBusy] = useState(false);
  const [cloudStatusBusy, setCloudStatusBusy] = useState(false);

  const [cloudPassOpen, setCloudPassOpen] = useState(false);
  const [cloudPassNew, setCloudPassNew] = useState("");
  const [cloudPassConfirm, setCloudPassConfirm] = useState("");
  const [cloudPassBusy, setCloudPassBusy] = useState(false);

  const [cloudBackupOpen, setCloudBackupOpen] = useState(false);
  const [cloudBackupBusy, setCloudBackupBusy] = useState(false);
  const cloudBackupBusyRef = useRef(false);
  const [cloudBackupsList, setCloudBackupsList] = useState<any[]>([]);
  // FIX (C3): Owner PIN gate for cloud backup restores
  const [cloudRestorePin, setCloudRestorePin] = useState("");

  const closeCloudBackupModal = () => {
    if (cloudBackupBusyRef.current) return;
    setCloudRestorePin("");
    setCloudBackupOpen(false);
  };

  async function refreshSettings() {
    try {
      const db = await getDb();
      const [
        m, n, addr, ph, ft, ps,
        tinVal, vatVal, ptuVal, serialVal, accVal, minVal,
        birModeVal
      ] = await Promise.all([
        getBusinessMode(db),
        getBusinessName(db),
        getBusinessAddress(db),
        getBusinessPhone(db),
        getReceiptFooter(db),
        getReceiptPaperSize(db),
        getBirTin(db),
        getBirVatStatus(db),
        getBirPtuNo(db),
        getBirSerialNo(db),
        getBirAccNo(db),
        getBirMin(db),
        getBirModeEnabled(db),
      ]);
      setBizMode(m);
      setBizName(n);
      setBizNameDraft(n);
      setBizAddress(addr);
      setBizAddressDraft(addr);
      setBizPhone(ph);
      setBizPhoneDraft(ph);
      setReceiptFooterState(ft);
      setReceiptFooterDraft(ft);
      setPaperSize(ps);

      setBirTinState(tinVal);
      setBirTinDraft(tinVal);
      setBirVatStatusState(vatVal);
      setBirPtuNoState(ptuVal);
      setBirPtuNoDraft(ptuVal);
      setBirSerialNoState(serialVal);
      setBirSerialNoDraft(serialVal);
      setBirAccNoState(accVal);
      setBirAccNoDraft(accVal);
      setBirMinState(minVal);
      setBirMinDraft(minVal);
      setBirModeEnabledState(birModeVal);

      const isOn = await getNotificationsEnabled(db);
      setNotificationsOn(isOn);

      // Load auto backup settings (with error handling)
      let loadedAutoBackupEnabled = false;
      let loadedLastAutoBackup: string | null = null;
      let loadedAutoBackupCount = 0;
      try {
        const autoEnabled = await isAutoBackupEnabled(db);
        loadedAutoBackupEnabled = autoEnabled;
        setAutoBackupEnabledState(autoEnabled);

        const lastBackupDate = await getLastAutoBackupDate(db);
        loadedLastAutoBackup = lastBackupDate;
        setLastAutoBackup(lastBackupDate);

        const backups = await listAutoBackups();
        loadedAutoBackupCount = backups.length;
        setAutoBackupCount(backups.length);
      } catch (autoBackupError) {
        console.warn("[SettingsScreen] Failed to load auto backup settings:", autoBackupError);
        // Set defaults if auto backup loading fails
        setAutoBackupEnabledState(false);
        setLastAutoBackup(null);
        setAutoBackupCount(0);
      }

      let loadedCloudStat: typeof cloudStatus | null = null;
      try {
        const { getCloudStatus } = await import("../../src/services/cloudSyncService");
        const cloudStat = await getCloudStatus(db);
        loadedCloudStat = cloudStat;
        setCloudStatus(cloudStat);
        const autoSync = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_auto_sync'");
        setCloudAutoSync(autoSync?.value === "1");
      } catch (e) {
        console.warn("Failed to load cloud status:", e);
      }

      const cats = await getCategoriesForMode(db, m);
      setCategories(cats);

      setPreloadedSettings({
        bizMode: m,
        bizName: n,
        bizAddress: addr,
        bizPhone: ph,
        receiptFooter: ft,
        paperSize: ps,
        birTin: tinVal,
        birVatStatus: vatVal,
        birPtuNo: ptuVal,
        birSerialNo: serialVal,
        birAccNo: accVal,
        birMin: minVal,
        birModeEnabled: birModeVal,
        categories: cats,
        autoBackupEnabled: loadedAutoBackupEnabled,
        lastAutoBackup: loadedLastAutoBackup,
        autoBackupCount: loadedAutoBackupCount,
        ...(loadedCloudStat ? { cloudStatus: loadedCloudStat } : {}),
      });

      await refreshLicense();
    } catch (e) {
      console.warn("[SettingsScreen] failed to load settings:", e);
    }
  }

  async function handleAddCategory() {
    const term = newCategoryText.trim();
    if (!term) return;
    if (categories.some(c => c.toLowerCase() === term.toLowerCase())) {
      showAlert("Duplicate Category", "This category already exists.", "warn");
      return;
    }
    setCategoryBusy(true);
    try {
      const db = await getDb();
      const updated = [...categories, term];
      await setCategoriesForMode(db, bizMode, updated);
      setCategories(updated);
      setPreloadedSettings({ categories: updated });
      setNewCategoryText("");
    } catch (e: any) {
      showAlert("Failed to add", e?.message ?? String(e), "danger");
    } finally {
      setCategoryBusy(false);
    }
  }

  async function confirmDeleteCategory() {
    if (!categoryToDelete) return;
    setCategoryConfirmVisible(false);
    setCategoryBusy(true);
    try {
      const db = await getDb();
      const updated = categories.filter(c => c !== categoryToDelete);
      await setCategoriesForMode(db, bizMode, updated);

      // Ensure products under the deleted category become uncategorized (case-insensitive)
      await db.runAsync("UPDATE products SET category = NULL WHERE LOWER(category) = LOWER(?)", [categoryToDelete]);

      setCategories(updated);
      setPreloadedSettings({ categories: updated });
    } catch (e: any) {
      showAlert("Failed to delete", e?.message ?? String(e), "danger");
    } finally {
      setCategoryBusy(false);
      setCategoryToDelete(null);
    }
  }

  // ── Close Summary Modal state ──
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [summaryData, setSummaryData] = useState<CloseSummaryData | null>(null);

  async function doBackup() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const db = await getDb();
      const uri = await createBackup(db);

      setLastBackupUri(uri);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, { mimeType: "application/octet-stream", dialogTitle: "Save/Send Backup" });
      } else {
        showAlert("Backup saved", uri, "success");
      }
    } catch (e: any) {
      showAlert("Backup failed", e?.message ?? String(e), "danger");
    } finally {
      setBackupBusy(false);
    }
  }

  async function refreshLicense() {
    if (licenseBusy) return;
    setLicenseBusy(true);
    try {
      const db = await getDb();
      const res = await checkLicense(db);
      const daysLeft = res.expiryDate && !res.expired
        ? Math.ceil((new Date(res.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        : undefined;
      setLicenseStatus({ activated: res.activated, expired: res.expired, expiryDate: res.expiryDate, daysLeft });
    } catch {
      setLicenseStatus(null);
    } finally {
      setLicenseBusy(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        refreshSettings();
      }, 350);
      return () => clearTimeout(timer);
    }, [])
  );

  function licenseSummaryLine() {
    if (!licenseStatus) return "Tap to check";
    if (!licenseStatus.activated) return "Not activated";
    if (licenseStatus.expired) return "Expired — tap to renew";
    if (licenseStatus.daysLeft !== undefined) return `Active · ${licenseStatus.daysLeft} day(s) left`;
    return "Active";
  }

  function licenseColor() {
    if (!licenseStatus || !licenseStatus.activated) return theme.muted;
    if (licenseStatus.expired) return "#F87171";
    if (licenseStatus.daysLeft !== undefined && licenseStatus.daysLeft <= 7) return theme.warn;
    return "#22C55E";
  }

  async function openRestoreModal() {
    setRestorePin(""); setSelectedBackupUri(null); setSelectedBackupName(null); setAvailableBackups([]);
    setRestoreOpen(true);
    try { setAvailableBackups(await listBackups()); } catch { setAvailableBackups([]); }
  }

  async function pickBackupFile() {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset?.uri) return;
      setSelectedBackupUri(asset.uri);
      setSelectedBackupName(asset.name ?? asset.uri.split("/").pop() ?? "backup.db");
    } catch (e: any) { showAlert("Pick failed", e?.message ?? String(e), "danger"); }
  }

  function useLatestBackup() {
    if (availableBackups.length === 0) return;
    const uri = availableBackups[0];
    setSelectedBackupUri(uri);
    setSelectedBackupName(uri.split("/").pop() ?? "latest backup");
  }

  async function doRestore() {
    if (restoreBusy) return;
    if (!selectedBackupUri) { showAlert("Select a backup", "Pick a backup file first.", "warn"); return; }
    setRestoreBusy(true);
    try {
      const db = await getDb();
      const ok = await verifyOwnerPin(db, restorePin);
      if (!ok) {
        const lockSec = await getOwnerPinLockRemainingSeconds(db);
        if (lockSec > 0) {
          showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
        } else {
          showAlert("Wrong PIN", "Owner PIN is incorrect.", "danger");
        }
        return;
      }

      const result = await safeRestore(db, selectedBackupUri);
      setRestorePin("");
      setRestoreOpen(false);

      const currentBackupName = result.currentBackupUri.split("/").pop() ?? "backup.json";

      // FIX (C2): the old `db` handle was closed inside a .db restore —
      // always re-open a fresh connection before querying post-restore state.
      const freshDb = await getDb();
      const storeRow = await freshDb.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key='store_id'"
      );
      if (storeRow?.value) {
        await freshDb.runAsync(
          "INSERT INTO app_meta(key, value) VALUES('cloud_auto_sync', '0') ON CONFLICT(key) DO UPDATE SET value=excluded.value"
        );
        setCloudAutoSync(false);
        await refreshSettings();
        showAlert(
          "Cloud Sync Warning",
          "You restored a backup while connected to Cloud Sync. " +
          "Please verify restored data matches your store BEFORE syncing. " +
          "Auto-sync has been temporarily disabled.",
          "warn"
        );
      } else {
        await refreshSettings();
        showAlert(
          "Restore complete",
          `Data has been restored.\n\nYour current data was backed up to:\n${currentBackupName}\n\nYou can restore this backup to undo if needed.`,
          "success"
        );
      }
    } catch (e: any) {
      showAlert("Restore failed", e?.message ?? String(e), "danger");
    } finally {
      setRestoreBusy(false);
    }
  }

  function openChangePinModal() {
    setPinCurrent(""); setPinNew(""); setPinConfirm("");
    setPinOpen(true);
  }

  async function doChangePin() {
    if (pinBusy) return;
    const next = (pinNew ?? "").trim();
    const confirm = (pinConfirm ?? "").trim();
    const weak = validateNewPin(next);
    if (weak) { showAlert("Weak PIN", weak, "warn"); return; }
    if (next !== confirm) { showAlert("Mismatch", "New PIN and Confirm PIN do not match.", "warn"); return; }
    setPinBusy(true);
    try {
      const db = await getDb();
      const ok = await verifyOwnerPin(db, (pinCurrent ?? "").trim());
      if (!ok) {
        const lockSec = await getOwnerPinLockRemainingSeconds(db);
        if (lockSec > 0) {
          showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
        } else {
          showAlert("Wrong PIN", "Current PIN is incorrect.", "danger");
        }
        return;
      }
      await setOwnerPin(db, next);
      setPinOpen(false);
      showAlert("Saved", "Owner PIN updated.", "success");
    } catch (e: any) {
      showAlert("Error", e?.message ?? String(e), "danger");
    } finally {
      setPinBusy(false);
    }
  }

  async function doCloseDay() {
    if (closeBusy) return;
    const openingFloatCents = pesosToCents(openingFloatText);
    const actualCashCents = pesosToCents(actualCashText);

    if (!Number.isFinite(openingFloatCents) || openingFloatCents < 0) {
      showAlert("Invalid opening float", "Enter a valid peso amount (e.g. 500).", "warn");
      return;
    }
    if (!Number.isFinite(actualCashCents) || actualCashCents < 0) {
      showAlert("Invalid cash count", "Enter the actual amount counted in the drawer.", "warn");
      return;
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

      if (res.zeroSalesWarning) {
        showAlert("Warning", "Day closed with 0 sales. Double-check your date settings.", "warn");
      }

      const t = res.totals;
      setSummaryData({
        date: (() => {
          const d = new Date();
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const day = String(d.getDate()).padStart(2, "0");
          return `${y}-${m}-${day}`;
        })(),
        totalSalesCents: t.totalSalesCents,
        totalExpensesCents: t.totalExpensesCents,
        netProfitCents: t.totalSalesCents - t.totalExpensesCents - (t.totalShrinkageCents ?? 0),
        differenceCents: t.differenceCents,
        transactionCount: t.transactionCount ?? 0,
        closingId: res.closingId,
      });
      setSummaryVisible(true);
    } catch (e: any) {
      showAlert("Close day failed", e?.message ?? String(e), "danger");
    } finally {
      closeBusyRef.current = false;
      setCloseBusy(false);
    }
  }

  return (
    <Screen title="Settings">
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: navClearance + 20 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([
                refreshSettings(),
                new Promise(resolve => setTimeout(resolve, 1500)),
              ]);
              setRefreshing(false);
            }}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        <View
          style={{
            marginTop: 16,
            marginBottom: 16,
            paddingHorizontal: 16,
          }}>
          <View
            style={{
              flexDirection: "row",
              gap: 6,
            }}>
            {(["General", "Operations", "Safety"] as const).map(cat => (
              <Pressable
                key={cat}
                onPress={() => setActiveCategory(cat)}
                style={{
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingVertical: 10,
                  paddingHorizontal: 2,
                  borderRadius: 20,
                  backgroundColor: activeCategory === cat ? theme.primary : theme.tabInactiveBg,
                  borderWidth: 1,
                  borderColor: activeCategory === cat ? theme.primary : theme.border
                }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: activeCategory === cat ? "#fff" : theme.sub,
                    fontWeight: "800",
                    fontSize: 12.5,
                    letterSpacing: -0.2
                  }}>{cat}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View
          style={{
            display: activeCategory === "Operations" ? "flex" : "none"
          }}>{/* ── OPERATIONS ── */}
          <SectionLabel title="OPERATIONS" />
          <View style={styles.group}>
            <SettingsRow
              iconName="lock"
              label="Close Day"
              sub="End-of-day cash reconciliation"
              tone="primary"
              onPress={() => { setClosePin(""); setActualCashText(""); setOpeningFloatText(""); setCloseOpen(true); }}
            />
            <View style={styles.groupDivider} />
            <SettingsRow
              iconName="key"
              label="Change Owner PIN"
              sub="Update your 4-digit security PIN"
              onPress={openChangePinModal}
            />
          </View></View>
        <View
          style={{
            display: activeCategory === "Safety" ? "flex" : "none"
          }}>{/* ── DATA & BACKUP ── */}
          <SectionLabel title="PHONE STORAGE (NO INTERNET NEEDED)" />
          <View style={styles.group}>
            <SettingsRow
              iconName="save"
              label={backupBusy ? "Creating backup…" : "Backup Now"}
              sub={lastBackupUri ? `Last: ${lastBackupUri.split("/").pop()}` : "Save to Drive, WhatsApp, or other apps"}
              tone="primary"
              onPress={doBackup}
              disabled={backupBusy}
            />
            <View style={styles.groupDivider} />
            <SettingsRow
              iconName="download"
              label="Restore Old Data (DANGER)"
              sub="This will replace current store data"
              tone="danger"
              onPress={openRestoreModal}
            />
          </View></View>
        <View
          style={{
            display: activeCategory === "Safety" ? "flex" : "none"
          }}>{/* ── AUTOMATIC BACKUPS ── */}
          <SectionLabel title="AUTOMATIC PHONE BACKUPS" />
          <View style={styles.group}>
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="refresh-cw" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Auto Backup</Text>
                <Text style={styles.settingsRowSub}>
                  {autoBackupEnabled
                    ? "Daily at 2:00 AM"
                    : "Disabled — tap to enable"}
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  try {
                    const db = await getDb();
                    if (autoBackupEnabled) {
                      await setAutoBackupEnabled(db, false);
                      await cancelAutoBackup();
                      setAutoBackupEnabledState(false);
                      setPreloadedSettings({ autoBackupEnabled: false });
                      showAlert("Auto Backup Disabled", "Daily automatic backups have been turned off.", "info");
                    } else {
                      const granted = await requestNotificationPermissions();
                      if (!granted) {
                        showAlert("Permission Denied", "Enable notifications to use auto backup.", "warn");
                        return;
                      }
                      await scheduleAutoBackup();
                      await setAutoBackupEnabled(db, true);
                      setAutoBackupEnabledState(true);
                      setPreloadedSettings({ autoBackupEnabled: true });
                      showAlert(
                        "Auto Backup Enabled",
                        "Your data will be backed up automatically every day at 2:00 AM.\n\nLast 7 backups are kept, older ones are auto-deleted.",
                        "success"
                      );
                    }
                  } catch (e: any) {
                    showAlert("Error", e?.message ?? String(e), "danger");
                  }
                }}
                style={({ pressed }) => [{
                  width: 44,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: autoBackupEnabled ? "#4f8ef7" : "#2a3240",
                  justifyContent: "center",
                  paddingHorizontal: 3,
                  opacity: pressed ? 0.8 : 1,
                }]}
              >
                <View style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: "#fff",
                  alignSelf: autoBackupEnabled ? "flex-end" : "flex-start",
                }} />
              </Pressable>
            </View>

            {autoBackupEnabled && (
              <>
                <View style={styles.groupDivider} />
                <View style={styles.settingsRow}>
                  <View style={styles.settingsRowIcon}>
                    <Feather name="calendar" size={18} color={theme.sub} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingsRowLabel}>Keep Last 7 Days</Text>
                    <Text style={styles.settingsRowSub}>
                      Older backups auto-deleted
                    </Text>
                  </View>
                </View>

                <View style={styles.groupDivider} />
                <View style={styles.settingsRow}>
                  <View style={styles.settingsRowIcon}>
                    <Feather name="clock" size={18} color={theme.sub} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingsRowLabel}>Last Auto Backup</Text>
                    <Text style={styles.settingsRowSub}>
                      {lastAutoBackup
                        ? new Date(lastAutoBackup).toLocaleString("en-PH", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                        : "Never"}
                    </Text>
                  </View>
                </View>

                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="folder"
                  label="View Auto Backups"
                  sub={`${autoBackupCount} backup${autoBackupCount !== 1 ? "s" : ""} available`}
                  onPress={() => router.push("/auto-backups" as any)}
                />
              </>
            )}
          </View></View>
        <View
          style={{
            display: activeCategory === "Operations" ? "flex" : "none"
          }}>{/* ── LICENSE ── */}
          <SectionLabel title="LICENSE" />
          <View style={styles.group}>
            <SettingsRow
              iconName="shield"
              label="License Status"
              sub={licenseBusy ? "Checking…" : licenseSummaryLine()}
              onPress={() => { setLicenseOpen(true); refreshLicense(); }}
            />
          </View></View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── STORE INFO ── */}
          <SectionLabel title="STORE INFO" />
          <View style={styles.group}>
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="tag" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Business Name</Text>
                {bizNameEditing ? (
                  <TextInput
                    value={bizNameDraft}
                    onChangeText={setBizNameDraft}
                    placeholder="e.g. Baligya Hardware"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {bizName.length > 0 ? bizName : "Not set — using default"}
                  </Text>
                )}
              </View>
              {bizNameEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBizNameEditing(false); setBizNameDraft(bizName); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={bizNameBusy}
                    onPress={async () => {
                      if (bizNameBusy) return;
                      setBizNameBusy(true);
                      try {
                        const db = await getDb();
                        await setBusinessName(db, bizNameDraft);
                        const trimmed = bizNameDraft.trim();
                        setBizName(trimmed);
                        setPreloadedSettings({ bizName: trimmed });
                        setBizNameEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBizNameBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {bizNameBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBizNameDraft(bizName); setBizNameEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="map-pin" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Store Address</Text>
                {bizAddressEditing ? (
                  <TextInput
                    value={bizAddressDraft}
                    onChangeText={setBizAddressDraft}
                    placeholder="e.g. 123 Mabini St., Cebu City"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {bizAddress.length > 0 ? bizAddress : "Not set — no address printed"}
                  </Text>
                )}
              </View>
              {bizAddressEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBizAddressEditing(false); setBizAddressDraft(bizAddress); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={bizAddressBusy}
                    onPress={async () => {
                      if (bizAddressBusy) return;
                      setBizAddressBusy(true);
                      try {
                        const db = await getDb();
                        await setBusinessAddress(db, bizAddressDraft);
                        const trimmed = bizAddressDraft.trim();
                        setBizAddress(trimmed);
                        setPreloadedSettings({ bizAddress: trimmed });
                        setBizAddressEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBizAddressBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {bizAddressBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBizAddressDraft(bizAddress); setBizAddressEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="phone" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Contact Number</Text>
                {bizPhoneEditing ? (
                  <TextInput
                    value={bizPhoneDraft}
                    onChangeText={setBizPhoneDraft}
                    placeholder="e.g. 0917-123-4567"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {bizPhone.length > 0 ? bizPhone : "Not set — no phone printed"}
                  </Text>
                )}
              </View>
              {bizPhoneEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBizPhoneEditing(false); setBizPhoneDraft(bizPhone); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={bizPhoneBusy}
                    onPress={async () => {
                      if (bizPhoneBusy) return;
                      setBizPhoneBusy(true);
                      try {
                        const db = await getDb();
                        await setBusinessPhone(db, bizPhoneDraft);
                        const trimmed = bizPhoneDraft.trim();
                        setBizPhone(trimmed);
                        setPreloadedSettings({ bizPhone: trimmed });
                        setBizPhoneEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBizPhoneBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {bizPhoneBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBizPhoneDraft(bizPhone); setBizPhoneEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="message-square" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Receipt Footer</Text>
                {receiptFooterEditing ? (
                  <TextInput
                    value={receiptFooterDraft}
                    onChangeText={setReceiptFooterDraft}
                    placeholder="e.g. Salamat sa inyong pagtangkilik!"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {receiptFooter.length > 0 ? receiptFooter : "Not set — using default"}
                  </Text>
                )}
              </View>
              {receiptFooterEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setReceiptFooterEditing(false); setReceiptFooterDraft(receiptFooter); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={receiptFooterBusy}
                    onPress={async () => {
                      if (receiptFooterBusy) return;
                      setReceiptFooterBusy(true);
                      try {
                        const db = await getDb();
                        await setReceiptFooter(db, receiptFooterDraft);
                        const trimmed = receiptFooterDraft.trim();
                        setReceiptFooterState(trimmed);
                        setPreloadedSettings({ receiptFooter: trimmed });
                        setReceiptFooterEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setReceiptFooterBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {receiptFooterBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setReceiptFooterDraft(receiptFooter); setReceiptFooterEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            <View style={[styles.settingsRow, { flexWrap: "wrap" }]}>
              <View style={styles.settingsRowIcon}>
                <Feather name="printer" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Receipt Paper Size</Text>
                <Text style={styles.settingsRowSub}>
                  {PAPER_SIZES.find(p => p.key === paperSize)?.label ?? "80mm Thermal"}
                </Text>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, width: "100%", paddingLeft: 48, paddingBottom: 4 }}>
                {PAPER_SIZES.map((p) => {
                  const active = paperSize === p.key;
                  return (
                    <Pressable
                      key={p.key}
                      onPress={async () => {
                        try {
                          const db = await getDb();
                          await setReceiptPaperSize(db, p.key);
                          setPaperSize(p.key);
                          setPreloadedSettings({ paperSize: p.key });
                        } catch (e) {
                          console.warn("[SettingsScreen] setReceiptPaperSize failed:", e);
                        }
                      }}
                      style={({ pressed }) => ({
                        paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
                        borderWidth: 1.5,
                        borderColor: active ? theme.primary : theme.border,
                        backgroundColor: active ? theme.tabActiveBg : "transparent",
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "800", color: active ? theme.primary : theme.sub }}>
                        {p.key}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          {/* ── BIR TAX SETTINGS ── */}
          <SectionLabel title="BIR ACCREDITATION SETTINGS" />
          <View style={styles.group}>
            {/* BIR MODE TOGGLE */}
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="shield" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.settingsRowLabel}>BIR Official Invoicing</Text>
                <Text style={styles.settingsRowSub}>
                  {birModeEnabled
                    ? "Active: Prints 'SALES INVOICE' with BIR details"
                    : "Deactivated: Prints non-official 'TRANSACTION SLIP' for internal store records"}
                </Text>
              </View>
              <Switch
                value={birModeEnabled}
                disabled={birModeBusy}
                onValueChange={async (next) => {
                  if (birModeBusy) return;
                  setBirModeBusy(true);
                  try {
                    const db = await getDb();
                    await setBirModeEnabled(db, next);
                    setBirModeEnabledState(next);
                    setPreloadedSettings({ birModeEnabled: next });
                  } catch (e: any) {
                    showAlert("Error", e?.message ?? String(e), "danger");
                  } finally {
                    setBirModeBusy(false);
                  }
                }}
                trackColor={{ false: theme.border, true: theme.primary }}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.groupDivider} />

            {/* VAT STATUS TOGGLE (always visible so tax pricing & SC/PWD calculation stay transparent) */}
            <View style={[styles.settingsRow, { flexWrap: "wrap" }]}>
              <View style={styles.settingsRowIcon}>
                <Feather name="percent" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>VAT Status</Text>
                <Text style={styles.settingsRowSub}>
                  {birVatStatus === "VAT"
                    ? "VAT — SC/PWD removes 12% VAT then applies 20%"
                    : "NON-VAT — SC/PWD applies 20% off shelf price"}
                </Text>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, width: "100%", paddingLeft: 48, paddingBottom: 4 }}>
                {["NON-VAT", "VAT"].map((status) => {
                  const active = birVatStatus === status;
                  return (
                    <Pressable
                      key={status}
                      disabled={birVatStatusBusy}
                      onPress={async () => {
                        if (birVatStatusBusy) return;
                        setBirVatStatusBusy(true);
                        try {
                          const db = await getDb();
                          await setBirVatStatus(db, status);
                          setBirVatStatusState(status);
                          setPreloadedSettings({
                            birVatStatus: status === "VAT" ? "VAT" : "NON-VAT",
                          });
                        } catch (e: any) {
                          showAlert("Failed", e?.message ?? String(e), "danger");
                        } finally {
                          setBirVatStatusBusy(false);
                        }
                      }}
                      style={({ pressed }) => ({
                        paddingHorizontal: 14,
                        paddingVertical: 7,
                        borderRadius: 20,
                        borderWidth: 1.5,
                        borderColor: active ? theme.primary : theme.border,
                        backgroundColor: active ? theme.tabActiveBg : "transparent",
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "800", color: active ? theme.primary : theme.sub }}>
                        {status}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {!birModeEnabled ? (
              <View style={{ padding: 14, backgroundColor: theme.tabActiveBg ?? theme.card, borderRadius: 10, margin: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <Feather name="info" size={15} color={theme.primary} />
                  <Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }}>
                    Store Record Mode Active
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: theme.muted, lineHeight: 18 }}>
                  Receipts are labeled as &quot;TRANSACTION SLIP&quot; and marked not valid for tax claims. No BIR permit or accreditation is required. Official tax receipts should be issued using your registered BIR manual paper booklet.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.groupDivider} />

                {/* BIR TIN */}
                <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="file-text" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>TIN (Taxpayer Identification No.)</Text>
                {birTinEditing ? (
                  <TextInput
                    value={birTinDraft}
                    onChangeText={setBirTinDraft}
                    placeholder="e.g. 123-456-789-00000"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {birTin.length > 0 ? birTin : "Not set"}
                  </Text>
                )}
              </View>
              {birTinEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBirTinEditing(false); setBirTinDraft(birTin); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={birTinBusy}
                    onPress={async () => {
                      if (birTinBusy) return;
                      setBirTinBusy(true);
                      try {
                        const db = await getDb();
                        await setBirTin(db, birTinDraft);
                        const trimmed = birTinDraft.trim();
                        setBirTinState(trimmed);
                        setPreloadedSettings({ birTin: trimmed });
                        setBirTinEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBirTinBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {birTinBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBirTinDraft(birTin); setBirTinEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            {/* Permit to Use (PTU) */}
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="file-text" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>PTU Number</Text>
                {birPtuNoEditing ? (
                  <TextInput
                    value={birPtuNoDraft}
                    onChangeText={setBirPtuNoDraft}
                    placeholder="e.g. PTU-123456"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {birPtuNo.length > 0 ? birPtuNo : "Not set"}
                  </Text>
                )}
              </View>
              {birPtuNoEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBirPtuNoEditing(false); setBirPtuNoDraft(birPtuNo); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={birPtuNoBusy}
                    onPress={async () => {
                      if (birPtuNoBusy) return;
                      setBirPtuNoBusy(true);
                      try {
                        const db = await getDb();
                        await setBirPtuNo(db, birPtuNoDraft);
                        const trimmed = birPtuNoDraft.trim();
                        setBirPtuNoState(trimmed);
                        setPreloadedSettings({ birPtuNo: trimmed });
                        setBirPtuNoEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBirPtuNoBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {birPtuNoBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBirPtuNoDraft(birPtuNo); setBirPtuNoEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            {/* Serial / IMEI */}
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="smartphone" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Device Serial / IMEI</Text>
                {birSerialNoEditing ? (
                  <TextInput
                    value={birSerialNoDraft}
                    onChangeText={setBirSerialNoDraft}
                    placeholder="e.g. SN-987654321"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {birSerialNo.length > 0 ? birSerialNo : "Not set"}
                  </Text>
                )}
              </View>
              {birSerialNoEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBirSerialNoEditing(false); setBirSerialNoDraft(birSerialNo); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={birSerialNoBusy}
                    onPress={async () => {
                      if (birSerialNoBusy) return;
                      setBirSerialNoBusy(true);
                      try {
                        const db = await getDb();
                        await setBirSerialNo(db, birSerialNoDraft);
                        const trimmed = birSerialNoDraft.trim();
                        setBirSerialNoState(trimmed);
                        setPreloadedSettings({ birSerialNo: trimmed });
                        setBirSerialNoEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBirSerialNoBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {birSerialNoBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBirSerialNoDraft(birSerialNo); setBirSerialNoEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            {/* Developer Accreditation Number */}
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="tool" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Developer Accreditation No.</Text>
                {birAccNoEditing ? (
                  <TextInput
                    value={birAccNoDraft}
                    onChangeText={setBirAccNoDraft}
                    placeholder="e.g. ACC-2026-12345"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {birAccNo.length > 0 ? birAccNo : "Not set"}
                  </Text>
                )}
              </View>
              {birAccNoEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBirAccNoEditing(false); setBirAccNoDraft(birAccNo); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={birAccNoBusy}
                    onPress={async () => {
                      if (birAccNoBusy) return;
                      setBirAccNoBusy(true);
                      try {
                        const db = await getDb();
                        await setBirAccNo(db, birAccNoDraft);
                        const trimmed = birAccNoDraft.trim();
                        setBirAccNoState(trimmed);
                        setPreloadedSettings({ birAccNo: trimmed });
                        setBirAccNoEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBirAccNoBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {birAccNoBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBirAccNoDraft(birAccNo); setBirAccNoEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            {/* Machine Identification Number (MIN) */}
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="cpu" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Machine Identification No. (MIN)</Text>
                {birMinEditing ? (
                  <TextInput
                    value={birMinDraft}
                    onChangeText={setBirMinDraft}
                    placeholder="e.g. MIN-123456789"
                    placeholderTextColor={theme.muted}
                    autoFocus
                    style={[styles.inputText, {
                      marginTop: 6,
                      borderBottomWidth: 1.5,
                      borderBottomColor: theme.primary,
                      paddingBottom: 4,
                    }]}
                  />
                ) : (
                  <Text style={styles.settingsRowSub} numberOfLines={1}>
                    {birMin.length > 0 ? birMin : "Not set"}
                  </Text>
                )}
              </View>
              {birMinEditing ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable onPress={() => { setBirMinEditing(false); setBirMinDraft(birMin); }} hitSlop={10}>
                    <Text style={{ color: theme.muted, fontWeight: "800", fontSize: 13 }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={birMinBusy}
                    onPress={async () => {
                      if (birMinBusy) return;
                      setBirMinBusy(true);
                      try {
                        const db = await getDb();
                        await setBirMin(db, birMinDraft);
                        const trimmed = birMinDraft.trim();
                        setBirMinState(trimmed);
                        setPreloadedSettings({ birMin: trimmed });
                        setBirMinEditing(false);
                      } catch (e: any) {
                        showAlert("Failed", e?.message ?? String(e), "danger");
                      } finally {
                        setBirMinBusy(false);
                      }
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 13 }}>
                      {birMinBusy ? "…" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => { setBirMinDraft(birMin); setBirMinEditing(true); }} hitSlop={10}>
                  <Text style={{ color: theme.primary, fontWeight: "800", fontSize: 13 }}>Edit</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.groupDivider} />

            {/* VIEW PERMIT TO USE — read-only compliance display */}
            <Pressable
              onPress={() => router.push("/bir-permit")}
              style={({ pressed }) => [
                styles.settingsRow,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={styles.settingsRowIcon}>
                <Feather name="shield" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>View Permit to Use</Text>
                <Text style={styles.settingsRowSub}>
                  Read-only BIR accreditation display
                </Text>
              </View>
              <Feather name="chevron-right" size={18} color={theme.muted} />
            </Pressable>
          </>
        )}
      </View>

        </View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── PRODUCT CATEGORIES ── */}
          <SectionLabel title="PRODUCT CATEGORIES" />
          <View style={styles.group}>
            <View style={{ padding: 14 }}>
              <Text style={{ color: theme.sub, fontSize: 12, marginBottom: 12, lineHeight: 18 }}>
                Manage categories for {bizMode === "HARDWARE" ? "Hardware Store" : "Sari-sari Store"} mode. Tap to delete.
              </Text>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                {categories.map((cat) => (
                  <View
                    key={cat}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      backgroundColor: theme.tabInactiveBg,
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 18,
                      paddingLeft: 12,
                      paddingRight: 6,
                      paddingVertical: 6,
                      gap: 6,
                    }}
                  >
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{cat}</Text>
                    <Pressable
                      onPress={() => {
                        setCategoryToDelete(cat);
                        setCategoryConfirmVisible(true);
                      }}
                      hitSlop={8}
                      style={({ pressed }) => ({
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: theme.border,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Feather name="x" size={10} color={theme.sub} />
                    </Pressable>
                  </View>
                ))}
                {categories.length === 0 && (
                  <Text style={{ color: theme.muted, fontSize: 13, fontStyle: "italic" }}>No categories defined.</Text>
                )}
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={[styles.inputBox, { flex: 1, paddingVertical: 10, paddingHorizontal: 12 }]}>
                  <TextInput
                    value={newCategoryText}
                    onChangeText={setNewCategoryText}
                    placeholder="Add new category..."
                    placeholderTextColor={theme.muted}
                    style={[styles.inputText, { fontSize: 14 }]}
                    onSubmitEditing={handleAddCategory}
                    returnKeyType="done"
                  />
                </View>
                <Pressable
                  onPress={handleAddCategory}
                  disabled={!newCategoryText.trim() || categoryBusy}
                  style={({ pressed }) => ({
                    backgroundColor: newCategoryText.trim() ? theme.primary : theme.border,
                    borderRadius: 12,
                    paddingHorizontal: 16,
                    justifyContent: "center",
                    alignItems: "center",
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>Add</Text>
                </Pressable>
              </View>
            </View>
          </View></View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── APPEARANCE ── */}
          <SectionLabel title="APPEARANCE" />
          <View style={styles.group}>
            <View style={[styles.settingsRow, { flexWrap: "wrap" }]}>
              <View style={styles.settingsRowIcon}>
                <Feather name="moon" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Theme Mode</Text>
                <Text style={styles.settingsRowSub}>
                  {themeMode === "system" ? "System Default" : themeMode === "light" ? "Light Mode" : "Dark Mode"}
                </Text>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, width: "100%", paddingLeft: 48, paddingBottom: 4 }}>
                {(["system", "light", "dark"] as const).map((m) => {
                  const active = themeMode === m;
                  const label = m === "system" ? "System" : m === "light" ? "Light" : "Dark";
                  return (
                    <Pressable
                      key={m}
                      onPress={() => setThemeMode(m)}
                      style={({ pressed }) => ({
                        paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
                        borderWidth: 1.5,
                        borderColor: active ? theme.primary : theme.border,
                        backgroundColor: active ? theme.tabActiveBg : "transparent",
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "800", color: active ? theme.primary : theme.sub }}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View></View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── BUSINESS MODE ── */}
          <SectionLabel title="BUSINESS MODE" />
          <View style={styles.group}>
            {(["SARI_SARI", "HARDWARE"] as BusinessMode[]).map((m, i, arr) => {
              const isActive = bizMode === m;
              const iconName: keyof typeof Feather.glyphMap = m === "HARDWARE" ? "tool" : "shopping-bag";
              const label = m === "HARDWARE" ? "Hardware Store" : "Sari-sari Store";
              const sub = m === "HARDWARE" ? "Electrical, Plumbing, Tools, etc." : "Drinks, Snacks, Rice, etc.";
              return (
                <View key={m}>
                  <Pressable
                    onPress={async () => {
                      try {
                        const db = await getDb();
                        await setBusinessMode(db, m);
                        setBizMode(m);
                        const cats = await getCategoriesForMode(db, m);
                        setCategories(cats);
                        setPreloadedSettings({ bizMode: m, categories: cats });
                      } catch (e) {
                        console.warn("[SettingsScreen] setBusinessMode failed:", e);
                      }
                    }}
                    style={({ pressed }) => [styles.settingsRow, pressed && { opacity: 0.75 }]}
                  >
                    <View style={[
                      styles.settingsRowIcon,
                      isActive && { backgroundColor: theme.tabActiveBg, borderWidth: 1, borderColor: theme.primary + "55" },
                    ]}>
                      <Feather name={iconName} size={18} color={theme.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.settingsRowLabel, isActive && { color: theme.primary }]}>{label}</Text>
                      <Text style={styles.settingsRowSub}>{sub}</Text>
                    </View>
                    {isActive && <Feather name="check" size={16} color={theme.primary} />}
                  </Pressable>
                  {i < arr.length - 1 && <View style={styles.groupDivider} />}
                </View>
              );
            })}
          </View></View>
        <View
          style={{
            display: activeCategory === "Operations" ? "flex" : "none"
          }}>{/* ── AI ASSISTANT ── */}
          <SectionLabel title="AI ASSISTANT" />
          <View style={styles.group}>
            <AiSettingsSection />
          </View></View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── NOTIFICATIONS ── */}
          <SectionLabel title="NOTIFICATIONS" />
          <View style={styles.group}>
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowIcon}>
                <Feather name="bell" size={18} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingsRowLabel}>Notifications</Text>
                <Text style={styles.settingsRowSub}>
                  Stock alerts at eating times (7AM, 12PM, 6PM)
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  if (notifBusyRef.current) return;
                  notifBusyRef.current = true;
                  try {
                    const db = await getDb();
                    const isOn = await getNotificationsEnabled(db);
                    if (isOn) {
                      await cancelReminderNotifications();
                      await setNotificationsEnabled(db, false);
                      setNotificationsOn(false);
                      setNotifSuccessMessage("Reminder notifications disabled.");
                      setNotifSuccessVisible(true);
                    } else {
                      const granted = await requestNotificationPermissions();
                      if (granted) {
                        await scheduleDailyCloseReminder();
                        await scheduleMorningGreeting();
                        await scheduleStockCheckNotifications();
                        await setNotificationsEnabled(db, true);
                        setNotificationsOn(true);
                        setNotifSuccessMessage("Notifications enabled.\n\nStock alerts at:\n7:00 AM (Breakfast)\n12:00 PM (Lunch)\n6:00 PM (Dinner)");
                        setNotifSuccessVisible(true);
                      } else {
                        showAlert("Permission Denied", "Enable notifications in device settings.", "warn");
                      }
                    }
                  } catch (e: any) {
                    showAlert("Error", e?.message ?? String(e), "danger");
                  } finally {
                    notifBusyRef.current = false;
                  }
                }}
                style={({ pressed }) => [{
                  width: 44,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: notificationsOn ? "#4f8ef7" : "#2a3240",
                  justifyContent: "center",
                  paddingHorizontal: 3,
                  opacity: pressed ? 0.8 : 1,
                }]}
              >
                <View style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: "#fff",
                  alignSelf: notificationsOn ? "flex-end" : "flex-start",
                }} />
              </Pressable>
            </View>
          </View></View>
        <View
          style={{
            display: activeCategory === "General" ? "flex" : "none"
          }}>{/* ── APP INFO ── */}
          <SectionLabel title="APP" />
          <View style={styles.group}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Baligya POS</Text>
              <Text style={styles.infoValue}>v{appJson.expo.version}</Text>
            </View>
            <View style={styles.groupDivider} />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Developer</Text>
              <Text style={styles.infoValue}>Tonyo</Text>
            </View>
          </View></View>
        <View
          style={{
            display: activeCategory === "Safety" ? "flex" : "none"
          }}>{/* ── CLOUD SYNC ── */}
          <SectionLabel title="INTERNET DASHBOARD & BACKUP" />
          <View style={styles.group}>
            {cloudStatus.registered ? (
              <>
                <View style={styles.settingsRow}>
                  <View style={styles.settingsRowIcon}><Feather name="cloud" size={18} color={theme.primary} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingsRowLabel}>Dashboard Account</Text>
                    <Text style={styles.settingsRowSub}>{cloudStatus.email}</Text>
                  </View>
                </View>
                <View style={styles.groupDivider} />
                <View style={styles.settingsRow}>
                  <View style={styles.settingsRowIcon}><Feather name="hash" size={18} color={theme.primary} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingsRowLabel}>Store ID</Text>
                    <Text style={styles.settingsRowSub} selectable>{cloudStatus.storeId}</Text>
                  </View>
                </View>
                <View style={styles.groupDivider} />
                <View style={styles.settingsRow}>
                  <View style={styles.settingsRowIcon}><Feather name="refresh-cw" size={18} color={theme.primary} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingsRowLabel}>Auto Sync on Close</Text>
                    <Text style={styles.settingsRowSub}>{cloudAutoSync ? "Enabled" : "Disabled"}</Text>
                  </View>
                  <Pressable
                    onPress={async () => {
                      try {
                        const db = await getDb();
                        const next = !cloudAutoSync;
                        await db.runAsync(
                          "INSERT INTO app_meta(key, value) VALUES('cloud_auto_sync', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                          [next ? "1" : "0"]
                        );
                        setCloudAutoSync(next);
                      } catch (e: any) { showAlert("Error", e?.message, "danger"); }
                    }}
                    style={({ pressed }) => [{
                      width: 44, height: 26, borderRadius: 13,
                      backgroundColor: cloudAutoSync ? "#4f8ef7" : "#2a3240",
                      justifyContent: "center", paddingHorizontal: 3,
                      opacity: pressed ? 0.8 : 1,
                    }]}
                  >
                    <View style={{
                      width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff",
                      alignSelf: cloudAutoSync ? "flex-end" : "flex-start",
                    }} />
                  </Pressable>
                </View>
                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="radio"
                  label={cloudSyncBusy ? (syncProgress || "Syncing Data...") : "Sync Now"}
                  sub={
                    cloudStatus.pendingSyncCount > 0
                      ? `${cloudStatus.pendingSyncCount} day(s) pending sync`
                      : cloudStatus.lastSyncDate ? `Last: ${new Date(cloudStatus.lastSyncDate).toLocaleString()}` : "Never synced"
                  }
                  tone={cloudStatus.pendingSyncCount > 0 ? "danger" : "primary"}
                  disabled={cloudSyncBusy}
                  onPress={async () => {
                    if (cloudSyncBusy) return;
                    setCloudSyncBusy(true);
                    setSyncProgress("Checking updates...");
                    setSyncProgressRatio(0);
                    try {
                      const { syncClosingData, syncGlobalData, getDirtyOrPendingDates, CloudAuthError, markCloudSyncCompleted } = await import("../../src/services/cloudSyncService");
                      const db = await getDb();

                      // Phase 1: Sync global data first (Products, BIR Counters, Today Utang Snapshot)
                      setSyncProgress("Syncing global catalog & counters...");
                      setSyncProgressRatio(0.1);
                      await syncGlobalData(db, { throwOnAuthError: true });

                      // Phase 2: Extract only dirty, pending, or unclosed dates for high-speed sync
                      const targetDates = await getDirtyOrPendingDates(db);

                      let completed = 0;
                      let failedDates: string[] = [];
                      for (const ds of targetDates) {
                        setSyncProgress(`Syncing daily records (${completed + 1} of ${targetDates.length})...`);
                        setSyncProgressRatio(0.1 + (completed / targetDates.length) * 0.85);
                        try {
                          await syncClosingData(db, ds, { deferLastSync: true });
                        } catch (err: any) {
                          if (err instanceof CloudAuthError || /Only the store owner/i.test(err?.message ?? "")) {
                            throw err;
                          }
                          console.warn(`[cloudSync] Failed to sync date ${ds}:`, err);
                          failedDates.push(ds);
                        }
                        completed++;
                        setSyncProgressRatio(0.1 + (completed / targetDates.length) * 0.85);
                      }

                      setSyncProgress("Finishing sync...");
                      setSyncProgressRatio(1);

                      if (failedDates.length === 0) {
                        await markCloudSyncCompleted(db);
                        await refreshSettings();
                        showAlert("Sync complete", `Synced ${targetDates.length} active/updated day(s)`, "success");
                      } else {
                        await refreshSettings();
                        showAlert(
                          "Partial Sync",
                          `Synced ${targetDates.length - failedDates.length} days. Failed on ${failedDates.length} days due to unstable connection. Will automatically retry.`,
                          "warn"
                        );
                      }
                    } catch (e: any) {
                      await refreshSettings();
                      showAlert("Sync failed", e?.message, "danger");
                    } finally {
                      setSyncProgress("");
                      setSyncProgressRatio(0);
                      setCloudSyncBusy(false);
                    }
                  }}
                />
                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="refresh-cw"
                  label="Force All-Time Historical Sync"
                  sub="Re-push all past records to cloud"
                  disabled={cloudSyncBusy}
                  onPress={async () => {
                    if (cloudSyncBusy) return;
                    setCloudSyncBusy(true);
                    setSyncProgress("Preparing all-time sync...");
                    setSyncProgressRatio(0);
                    try {
                      const { syncClosingData, syncGlobalData, getAllActiveDates, CloudAuthError, markCloudSyncCompleted } = await import("../../src/services/cloudSyncService");
                      const db = await getDb();

                      setSyncProgress("Syncing global catalog & counters...");
                      setSyncProgressRatio(0.1);
                      await syncGlobalData(db, { throwOnAuthError: true });

                      const allDates = await getAllActiveDates(db);

                      let completed = 0;
                      let failedDates: string[] = [];
                      for (const ds of allDates) {
                        setSyncProgress(`Syncing historical records (${completed + 1} of ${allDates.length})...`);
                        setSyncProgressRatio(0.1 + (completed / allDates.length) * 0.85);
                        try {
                          await syncClosingData(db, ds, { deferLastSync: true });
                        } catch (err: any) {
                          if (err instanceof CloudAuthError || /Only the store owner/i.test(err?.message ?? "")) {
                            throw err;
                          }
                          console.warn(`[cloudSync] Failed to sync date ${ds}:`, err);
                          failedDates.push(ds);
                        }
                        completed++;
                        setSyncProgressRatio(0.1 + (completed / allDates.length) * 0.85);
                      }

                      setSyncProgress("Finishing all-time sync...");
                      setSyncProgressRatio(1);

                      if (failedDates.length === 0) {
                        await markCloudSyncCompleted(db);
                        await refreshSettings();
                        showAlert("Sync complete", `All-time historical data pushed (${allDates.length} active days)`, "success");
                      } else {
                        await refreshSettings();
                        showAlert(
                          "Partial Sync",
                          `Synced ${allDates.length - failedDates.length} days. Failed on ${failedDates.length} days due to unstable connection. Please tap 'Sync Now' again later.`,
                          "warn"
                        );
                      }
                    } catch (e: any) {
                      await refreshSettings();
                      showAlert("Sync failed", e?.message, "danger");
                    } finally {
                      setSyncProgress("");
                      setSyncProgressRatio(0);
                      setCloudSyncBusy(false);
                    }
                  }}
                />
                {cloudSyncBusy && (
                  <View style={{ height: 6, backgroundColor: theme.border, marginHorizontal: 16, borderRadius: 3, overflow: "hidden", marginBottom: 12, marginTop: -4 }}>
                    <View style={{ height: "100%", backgroundColor: theme.primary, width: `${syncProgressRatio * 100}%` }} />
                  </View>
                )}
                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="cloud"
                  label="Save to Internet (Cloud Backup)"
                  sub="Protect data if phone breaks"
                  onPress={async () => {
                    if (cloudBackupBusyRef.current) return;
                    cloudBackupBusyRef.current = true;
                    setCloudRestorePin("");
                    setCloudBackupOpen(true);
                    setCloudBackupBusy(true);
                    try {
                      const db = await getDb();
                      const { listCloudBackups } = await import("../../src/services/cloudBackupService");
                      const list = await listCloudBackups(db);
                      setCloudBackupsList(
                        (Array.isArray(list) ? list : []).filter(
                          (f: any) => f && typeof f.name === "string" && !f.name.startsWith(".")
                        )
                      );
                    } catch (e: any) {
                      showAlert("Error", e?.message, "danger");
                    } finally {
                      cloudBackupBusyRef.current = false;
                      setCloudBackupBusy(false);
                    }
                  }}
                />
                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="lock"
                  label="Change Password"
                  sub="Update your cloud dashboard password"
                  onPress={() => {
                    setCloudPassNew("");
                    setCloudPassConfirm("");
                    setCloudPassOpen(true);
                  }}
                />
                <View style={styles.groupDivider} />
                <SettingsRow
                  iconName="log-out"
                  label="Sign Out"
                  sub="Disconnect from cloud dashboard"
                  tone="danger"
                  onPress={async () => {
                    const db = await getDb();
                    await db.runAsync("INSERT INTO app_meta(key, value) VALUES('store_id', '') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
                    await db.runAsync("INSERT INTO app_meta(key, value) VALUES('cloud_owner_email', '') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
                    await db.runAsync("INSERT INTO app_meta(key, value) VALUES('cloud_last_sync', '') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
                    await db.runAsync("INSERT INTO app_meta(key, value) VALUES('cloud_auto_sync', '0') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
                    await db.runAsync("INSERT INTO app_meta(key, value) VALUES('cloud_pending_sync_dates', '') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
                    setCloudAutoSync(false);
                    try {
                      const { getSupabaseClient } = await import("../../src/services/supabaseClient");
                      const sb = await getSupabaseClient();
                      if (sb) await sb.auth.signOut();
                      showAlert("Signed Out", "You have been disconnected from the cloud.", "success");
                    } catch (e) {
                      console.warn("Failed to sign out supabase", e);
                    }
                    await refreshSettings();
                  }}
                />
              </>
            ) : (
              <>
                <View style={{ padding: 14 }}>
                  <Text style={{ color: theme.sub, fontSize: 13, lineHeight: 18, marginBottom: 12 }}>
                    Connect to Baligya Cloud Dashboard to view your daily sales and reports remotely.
                  </Text>
                  <ActionBtn
                    label="Register / Login to Cloud"
                    tone="primary"
                    onPress={() => {
                      setCloudLoginEmail("");
                      setCloudLoginPass("");
                      setCloudConfirmPass("");
                      setCloudLoginMode("login");
                      setCloudLoginOpen(true);
                    }}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </ScrollView>
      {/* ══ CLOSE DAY MODAL ══ */}
      <ModalBox visible={closeOpen} onClose={() => setCloseOpen(false)} busy={closeBusy}>
        <ModalTitle>Close Day</ModalTitle>
        <ModalSub>{"Count the cash drawer and confirm today's closing."}</ModalSub>

        <FieldLabel>OPENING FLOAT — PANUKLI (₱)</FieldLabel>
        <InputBox
          value={openingFloatText}
          onChangeText={setOpeningFloatText}
          placeholder="e.g. 500"
          keyboardType="decimal-pad"
        />

        <FieldLabel>ACTUAL CASH COUNTED (₱)</FieldLabel>
        <InputBox
          value={actualCashText}
          onChangeText={setActualCashText}
          placeholder="e.g. 1500"
          keyboardType="decimal-pad"
        />

        {(() => {
          const floatCents = pesosToCents(openingFloatText);
          const actualCents = pesosToCents(actualCashText);
          if (!Number.isFinite(floatCents) || !Number.isFinite(actualCents)) return null;
          if (actualCashText.trim() === "" || openingFloatText.trim() === "") return null;
          const diff = actualCents - floatCents;
          const isPositive = diff >= 0;
          const color = isPositive ? "#22C55E" : "#F87171";
          return (
            <View style={{
              marginTop: 12, marginBottom: 2, padding: 12, borderRadius: 10,
              borderWidth: 1, borderColor: color + "44", backgroundColor: color + "0E",
            }}>
              <Text style={{ color, fontWeight: "800", fontSize: 13 }}>
                Float {fmt(floatCents)} · Counted {fmt(actualCents)}
              </Text>
              <Text style={{ color: color + "cc", fontSize: 11, marginTop: 3 }}>
                Difference from float: {isPositive ? "+" : ""}{fmt(diff)}
                {"\n"}Final difference will be calculated after sales are applied.
              </Text>
            </View>
          );
        })()}

        <FieldLabel>OWNER PIN</FieldLabel>
        <InputBox
          value={closePin}
          onChangeText={setClosePin}
          placeholder="4-digit PIN"
          keyboardType="number-pad"
          secureTextEntry
        />
        <Text style={styles.pinHint}>Use your Owner PIN to authorize restores and changes</Text>

        <View style={{ gap: 10, marginTop: 16 }}>
          <ActionBtn
            label={closeBusy ? "Closing…" : "Confirm Close Day"}
            tone="primary"
            disabled={closeBusy || closePin.length === 0 || actualCashText.trim() === ""}
            onPress={doCloseDay}
          />
          <ActionBtn label="Cancel" onPress={() => !closeBusy && setCloseOpen(false)} />
        </View>
      </ModalBox>
      {/* ══ CHANGE PIN MODAL ══ */}
      <ModalBox visible={pinOpen} onClose={() => setPinOpen(false)} busy={pinBusy}>
        <ModalTitle>Change Owner PIN</ModalTitle>
        <ModalSub>Choose a new 4–8 digit PIN. Enter current PIN first.</ModalSub>

        <FieldLabel>CURRENT PIN</FieldLabel>
        <InputBox value={pinCurrent} onChangeText={setPinCurrent} placeholder="Current PIN" keyboardType="number-pad" secureTextEntry />

        <FieldLabel>NEW PIN (4–8 DIGITS)</FieldLabel>
        <InputBox value={pinNew} onChangeText={setPinNew} placeholder="New PIN" keyboardType="number-pad" secureTextEntry />

        <FieldLabel>CONFIRM NEW PIN</FieldLabel>
        <InputBox value={pinConfirm} onChangeText={setPinConfirm} placeholder="Confirm PIN" keyboardType="number-pad" secureTextEntry />

        {pinNew.length > 0 && pinConfirm.length > 0 && pinNew !== pinConfirm && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Feather name="alert-triangle" size={12} color={theme.danger} />
            <Text style={styles.errorText}>PINs do not match</Text>
          </View>
        )}

        <View style={{ gap: 10, marginTop: 16 }}>
          <ActionBtn label={pinBusy ? "Saving…" : "Save PIN"} tone="primary" disabled={pinBusy} onPress={doChangePin} />
          <ActionBtn label="Cancel" onPress={() => !pinBusy && setPinOpen(false)} />
        </View>
      </ModalBox>
      {/* ══ CLOUD BACKUP MODAL ══ */}
      <ModalBox visible={cloudBackupOpen} onClose={closeCloudBackupModal} busy={cloudBackupBusy}>
        <ModalTitle>Cloud Backups</ModalTitle>
        <ModalSub>Secure your database in the cloud for disaster recovery.</ModalSub>

        <View style={{ gap: 10, marginTop: 8, marginBottom: 16 }}>
          <ActionBtn 
            label={cloudBackupBusy ? "Processing..." : "Backup Now"} 
            tone="primary"
            disabled={cloudBackupBusy}
            onPress={async () => {
              if (cloudBackupBusyRef.current) return;
              cloudBackupBusyRef.current = true;
              setCloudBackupBusy(true);
              try {
                const db = await getDb();
                const { uploadBackupToCloud, listCloudBackups } = await import("../../src/services/cloudBackupService");
                await uploadBackupToCloud(db);
                showAlert("Success", "Database securely backed up to the cloud.", "success");
                const list = await listCloudBackups(db);
                setCloudBackupsList(
                  (Array.isArray(list) ? list : []).filter(
                    (f: any) => f && typeof f.name === "string" && !f.name.startsWith(".")
                  )
                );
              } catch (e: any) {
                showAlert("Backup Failed", e?.message, "danger");
              } finally {
                cloudBackupBusyRef.current = false;
                setCloudBackupBusy(false);
              }
            }}
          />
        </View>
        {/* FIX (C3): Owner PIN required for cloud restores, same as local restores */}
        <FieldLabel>OWNER PIN (REQUIRED TO RESTORE)</FieldLabel>
        <InputBox
          value={cloudRestorePin}
          onChangeText={setCloudRestorePin}
          placeholder="4-digit PIN"
          keyboardType="number-pad"
          secureTextEntry
        />

        <FieldLabel>AVAILABLE BACKUPS</FieldLabel>
        {cloudBackupsList.length === 0 ? (
          <Text style={{ color: theme.muted, fontSize: 13, marginTop: 8 }}>No backups found in the cloud.</Text>
        ) : (
          cloudBackupsList.map((file, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.border }}>
              <View>
                <Text style={{ color: theme.text, fontSize: 14, fontWeight: "600" }}>
                  {file.created_at ? new Date(file.created_at).toLocaleString() : file.name}
                </Text>
                <Text style={{ color: theme.sub, fontSize: 12 }}>{Math.round((file.metadata?.size ?? 0) / 1024)} KB</Text>
              </View>
              <Pressable
                disabled={cloudBackupBusy || cloudRestorePin.length === 0}
                onPress={async () => {
                  if (cloudBackupBusyRef.current) return;
                  cloudBackupBusyRef.current = true;
                  setCloudBackupBusy(true);
                  let pinVerified = false;
                  // FIX (C3): verify Owner PIN BEFORE offering the destructive confirm
                  try {
                    const db = await getDb();
                    const ok = await verifyOwnerPin(db, cloudRestorePin);
                    if (!ok) {
                      const lockSec = await getOwnerPinLockRemainingSeconds(db);
                      if (lockSec > 0) {
                        showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
                      } else {
                        showAlert("Wrong PIN", "Owner PIN is incorrect.", "danger");
                      }
                      return;
                    }
                    pinVerified = true;
                  } catch (e: any) {
                    showAlert("Error", e?.message ?? String(e), "danger");
                    return;
                  } finally {
                    cloudBackupBusyRef.current = false;
                    setCloudBackupBusy(false);
                  }
                  if (!pinVerified) return;
                  const backupLabel = file.created_at ? new Date(file.created_at).toLocaleString() : file.name;
                  Alert.alert("Restore Backup", `Are you sure you want to restore from ${backupLabel}? This will OVERWRITE your current data.`, [
                    { text: "Cancel", style: "cancel" },
                    { text: "Restore", style: "destructive", onPress: async () => {
                      if (cloudBackupBusyRef.current) return;
                      cloudBackupBusyRef.current = true;
                      setCloudBackupBusy(true);
                      let downloadedUri: string | null = null;
                      try {
                        const { downloadCloudBackup } = await import("../../src/services/cloudBackupService");
                        const { safeRestore } = await import("../../src/services/restoreService");
                        const db = await getDb();
                        downloadedUri = await downloadCloudBackup(`${cloudStatus.storeId}/${file.name}`);
                        await safeRestore(db, downloadedUri);
                        // FIX (M2): match local-restore safety — disable auto sync so a
                        // half-restored state is never pushed to the cloud automatically.
                        const freshDb = await getDb();
                        const storeRow = await freshDb.getFirstAsync<{ value: string }>(
                          "SELECT value FROM app_meta WHERE key='store_id'"
                        );
                        if (storeRow?.value) {
                          await freshDb.runAsync(
                            "INSERT INTO app_meta(key, value) VALUES('cloud_auto_sync', '0') ON CONFLICT(key) DO UPDATE SET value=excluded.value"
                          );
                          setCloudAutoSync(false);
                        }
                        await refreshSettings();
                        const syncNote = storeRow?.value
                          ? " Auto Sync has been disabled - verify your data before re-enabling or syncing."
                          : "";
                        showAlert(
                          "Restored",
                          "Backup restored successfully. Please restart the app." + syncNote,
                          "success"
                        );
                        setCloudRestorePin("");
                        setCloudBackupOpen(false);
                      } catch (e: any) {
                        showAlert("Restore Failed", e?.message, "danger");
                      } finally {
                        if (downloadedUri) {
                          await FileSystem.deleteAsync(downloadedUri, { idempotent: true }).catch(() => {});
                        }
                        cloudBackupBusyRef.current = false;
                        setCloudBackupBusy(false);
                      }
                    }}
                  ]);
                }}
                style={({ pressed }) => [{
                  backgroundColor: theme.danger + "22",
                  paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6,
                  opacity: pressed ? 0.7 : 1
                }]}
              >
                <Text style={{ color: theme.danger, fontWeight: 'bold', fontSize: 12 }}>Restore</Text>
              </Pressable>
            </View>
          ))
        )}
        <View style={{ marginTop: 20 }}>
          <ActionBtn label="Close" onPress={closeCloudBackupModal} />
        </View>
      </ModalBox>
      {/* ══ LICENSE MODAL ══ */}
      <ModalBox visible={licenseOpen} onClose={() => setLicenseOpen(false)}>
        <ModalTitle>License Status</ModalTitle>

        <View style={[styles.licenseCard, { borderColor: licenseColor() + "44", backgroundColor: licenseColor() + "11" }]}>
          <Text style={[styles.licenseStatus, { color: licenseColor() }]}>
            {licenseBusy ? "Checking…" : licenseSummaryLine()}
          </Text>
          {licenseStatus?.expiryDate && (
            <Text style={styles.licenseExpiry}>
              {licenseStatus.expired ? "Expired" : "Expires"}: {new Date(licenseStatus.expiryDate).toLocaleDateString("en-PH")}
            </Text>
          )}
        </View>

        <View style={{ gap: 10, marginTop: 16 }}>
          <ActionBtn
            label="Renew / Extend License"
            tone="primary"
            onPress={() => { setLicenseOpen(false); router.push({ pathname: "/activate", params: { mode: "renew" } }); }}
          />
          <ActionBtn
            label={licenseBusy ? "Refreshing…" : "Refresh Status"}
            onPress={refreshLicense}
            disabled={licenseBusy}
          />
          <ActionBtn label="Close" onPress={() => setLicenseOpen(false)} />
        </View>
      </ModalBox>
      {/* ══ RESTORE MODAL ══ */}
      <ModalBox visible={restoreOpen} onClose={() => setRestoreOpen(false)} busy={restoreBusy}>
        <ModalTitle>Restore from Backup</ModalTitle>
        <ModalSub>Pick a backup JSON file, then enter Owner PIN to restore.</ModalSub>

        <View style={styles.warningBanner}>
          <Text style={styles.warningText}>
            This will replace all products, sales, and customers.{"\n"}
            Your current data will be backed up first so you can undo.
          </Text>
        </View>

        <FieldLabel>OWNER PIN</FieldLabel>
        <InputBox value={restorePin} onChangeText={setRestorePin} placeholder="PIN" keyboardType="number-pad" secureTextEntry />

        <FieldLabel>BACKUP FILE</FieldLabel>
        {selectedBackupName ? (
          <View style={styles.selectedFile}>
            <Text style={styles.selectedFileName} numberOfLines={1}>{selectedBackupName}</Text>
          </View>
        ) : (
          <Text style={styles.noFileText}>No backup selected yet</Text>
        )}

        <View style={{ gap: 10, marginTop: 12 }}>
          <ActionBtn label="Pick Backup File" onPress={pickBackupFile} />
          {availableBackups.length > 0 && (
            <ActionBtn
              label={`Use Latest: ${availableBackups[0].split("/").pop()}`}
              onPress={useLatestBackup}
            />
          )}
          <ActionBtn
            label={restoreBusy ? "Restoring…" : "Restore Now"}
            tone="danger"
            disabled={restoreBusy || !selectedBackupUri}
            onPress={doRestore}
          />
          <ActionBtn label="Cancel" onPress={() => !restoreBusy && setRestoreOpen(false)} />
        </View>
      </ModalBox>
      {/* ══ CLOSE SUMMARY MODAL ══ */}
      <CloseSummaryModal
        visible={summaryVisible}
        data={summaryData}
        onClose={() => setSummaryVisible(false)}
        onViewReport={(closingId) => router.push(`/closing/${closingId}` as any)}
      />
      {/* ══ ZERO CASH CONFIRMATION MODAL ══ */}
      <Modal
        visible={zeroCashConfirmVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => !closeBusy && setZeroCashConfirmVisible(false)}
      >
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
      </Modal>
      {/* ══ NOTIFICATION SUCCESS MODAL ══ */}
      <ThemedAlert
        visible={notifSuccessVisible}
        title={notificationsOn ? "Turned On" : "Turned Off"}
        message={notifSuccessMessage}
        confirmLabel="OK"
        tone="success"
        onConfirm={() => setNotifSuccessVisible(false)}
      />
      {/* ══ CATEGORY DELETE CONFIRMATION ══ */}
      <ThemedConfirm
        visible={categoryConfirmVisible}
        title="Delete Category"
        message={`Are you sure you want to delete "${categoryToDelete}"?\n\nProducts currently in this category won't be deleted, but they will be uncategorized.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmDeleteCategory}
        onCancel={() => setCategoryConfirmVisible(false)}
      />
      {/* ══ THEMED ALERT ══ */}
      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        onConfirm={hideAlert}
      />
      {/* ══ CLOUD LOGIN MODAL ══ */}
      <ModalBox visible={cloudLoginOpen} onClose={() => setCloudLoginOpen(false)} busy={cloudLoginBusy}>
        <ModalTitle>{cloudLoginMode === "login" ? "Login to Dashboard" : "Register Store"}</ModalTitle>
        <ModalSub>Enter your email and a strong password.</ModalSub>

        <FieldLabel>EMAIL</FieldLabel>
        <InputBox value={cloudLoginEmail} onChangeText={setCloudLoginEmail} placeholder="owner@store.com" keyboardType="email-address" />

        <FieldLabel>PASSWORD</FieldLabel>
        <InputBox value={cloudLoginPass} onChangeText={setCloudLoginPass} placeholder="At least 6 chars" secureTextEntry />
        {cloudLoginMode === "register" && cloudLoginPass.length > 0 && (() => {
          let score = 0;
          if (cloudLoginPass.length >= 6) score++;
          if (cloudLoginPass.length >= 10) score++;
          if (/[a-z]/.test(cloudLoginPass) && /[A-Z]/.test(cloudLoginPass)) score++;
          if (/\d/.test(cloudLoginPass)) score++;
          if (/[^A-Za-z0-9]/.test(cloudLoginPass)) score++;
          const { label, color } =
            score <= 1 ? { label: "Weak", color: "#ef4444" } :
            score <= 2 ? { label: "Fair", color: "#f59e0b" } :
            score <= 3 ? { label: "Good", color: "#3b82f6" } :
                         { label: "Strong", color: "#22c55e" };
          return (
            <Text style={{ color, fontSize: 11, marginTop: -4 }}>Password strength: {label}</Text>
          );
        })()}

        {cloudLoginMode === "register" && (
          <>
            <FieldLabel>CONFIRM PASSWORD</FieldLabel>
            <InputBox value={cloudConfirmPass} onChangeText={setCloudConfirmPass} placeholder="Re-enter your password" secureTextEntry />
            {cloudConfirmPass.length > 0 && cloudLoginPass !== cloudConfirmPass && (
              <Text style={{ color: "#ef4444", fontSize: 11, marginTop: -4 }}>Passwords do not match</Text>
            )}
          </>
        )}

        <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 4 }}>
          <Pressable onPress={() => setCloudLoginMode(m => m === "login" ? "register" : "login")} hitSlop={10}>
            <Text style={{ color: theme.primary, fontSize: 12, fontWeight: "600" }}>
              {cloudLoginMode === "login" ? "Create new store instead" : "Already have an account? Login"}
            </Text>
          </Pressable>
        </View>

        <View style={{ gap: 10, marginTop: 16 }}>
          <ActionBtn
            label={cloudLoginBusy ? "Connecting…" : cloudLoginMode === "login" ? "Login" : "Register"}
            tone="primary"
            disabled={
              cloudLoginBusy ||
              !cloudLoginEmail ||
              !cloudLoginPass ||
              (cloudLoginMode === "register" &&
                (cloudLoginPass.length < 6 || cloudLoginPass !== cloudConfirmPass))
            }
            onPress={async () => {
              if (cloudLoginBusy) return;
              setCloudLoginBusy(true);
              try {
                const { registerStore, loginStore } = await import("../../src/services/cloudSyncService");
                const db = await getDb();
                if (cloudLoginMode === "register") {
                  await registerStore(db, cloudLoginEmail, cloudLoginPass);
                } else {
                  await loginStore(db, cloudLoginEmail, cloudLoginPass);
                }
                setCloudLoginOpen(false);
                await refreshSettings();
                showAlert("Success", "Connected to Baligya Cloud Dashboard", "success");
              } catch (e: any) {
                showAlert("Failed", e?.message ?? String(e), "danger");
              } finally {
                setCloudLoginBusy(false);
              }
            }}
          />
          <ActionBtn label="Cancel" onPress={() => !cloudLoginBusy && setCloudLoginOpen(false)} />
        </View>
      </ModalBox>

      {/* ══ CHANGE CLOUD PASSWORD MODAL ══ */}
      <ModalBox visible={cloudPassOpen} onClose={() => setCloudPassOpen(false)} busy={cloudPassBusy}>
        <ModalTitle>Change Cloud Password</ModalTitle>
        <ModalSub>Enter a new password for your cloud dashboard account.</ModalSub>

        <FieldLabel>NEW PASSWORD</FieldLabel>
        <InputBox value={cloudPassNew} onChangeText={setCloudPassNew} placeholder="At least 6 chars" secureTextEntry />
        {cloudPassNew.length > 0 && (() => {
          let score = 0;
          if (cloudPassNew.length >= 6) score++;
          if (cloudPassNew.length >= 10) score++;
          if (/[a-z]/.test(cloudPassNew) && /[A-Z]/.test(cloudPassNew)) score++;
          if (/\d/.test(cloudPassNew)) score++;
          if (/[^A-Za-z0-9]/.test(cloudPassNew)) score++;
          const { label, color } =
            score <= 1 ? { label: "Weak", color: "#ef4444" } :
            score <= 2 ? { label: "Fair", color: "#f59e0b" } :
            score <= 3 ? { label: "Good", color: "#3b82f6" } :
                         { label: "Strong", color: "#22c55e" };
          return (
            <Text style={{ color, fontSize: 11, marginTop: -4 }}>Password strength: {label}</Text>
          );
        })()}

        <FieldLabel>CONFIRM NEW PASSWORD</FieldLabel>
        <InputBox value={cloudPassConfirm} onChangeText={setCloudPassConfirm} placeholder="Re-enter your new password" secureTextEntry />
        {cloudPassConfirm.length > 0 && cloudPassNew !== cloudPassConfirm && (
          <Text style={{ color: "#ef4444", fontSize: 11, marginTop: -4 }}>Passwords do not match</Text>
        )}

        <View style={{ gap: 10, marginTop: 16 }}>
          <ActionBtn
            label={cloudPassBusy ? "Saving…" : "Save Password"}
            tone="primary"
            disabled={cloudPassBusy || cloudPassNew.length < 6 || cloudPassNew !== cloudPassConfirm}
            onPress={async () => {
              if (cloudPassBusy) return;
              setCloudPassBusy(true);
              try {
                const { updateCloudPassword } = await import("../../src/services/cloudSyncService");
                await updateCloudPassword(cloudPassNew);
                setCloudPassOpen(false);
                showAlert("Success", "Cloud password updated successfully", "success");
              } catch (e: any) {
                showAlert("Failed", e?.message ?? String(e), "danger");
              } finally {
                setCloudPassBusy(false);
              }
            }}
          />
          <ActionBtn label="Cancel" onPress={() => !cloudPassBusy && setCloudPassOpen(false)} />
        </View>
      </ModalBox>
    </Screen>
  );
}

// ─── Styles ───────────────────────────────────────────────────
const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    scroll: {},

    sectionLabel: {
      color: theme.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1,
      paddingHorizontal: theme.pad, paddingTop: 20, paddingBottom: 8,
    },

    group: {
      backgroundColor: theme.panel, borderRadius: 16, borderWidth: 1,
      borderColor: theme.border, marginHorizontal: theme.pad, overflow: "hidden",
    },
    groupDivider: { height: 1, backgroundColor: theme.border, marginLeft: 58 },

    settingsRow: {
      flexDirection: "row", alignItems: "center",
      paddingVertical: 14, paddingHorizontal: 14, gap: 12,
    },
    settingsRowIcon: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: theme.tabInactiveBg,
      alignItems: "center", justifyContent: "center",
    },
    settingsRowLabel: { fontSize: 15, fontWeight: "700", color: theme.text },
    settingsRowSub: { color: theme.muted, fontSize: 12, marginTop: 2 },
    settingsRowArrow: { color: theme.muted, fontSize: 20, fontWeight: "300" },

    infoRow: {
      flexDirection: "row", justifyContent: "space-between",
      alignItems: "center", paddingVertical: 14, paddingHorizontal: 14,
    },
    infoLabel: { color: theme.sub, fontSize: 14 },
    infoValue: { color: theme.muted, fontSize: 14 },

    modalSheet: {
      backgroundColor: theme.panel,
      borderTopLeftRadius: 24, borderTopRightRadius: 24,
      borderWidth: 1, borderColor: theme.border,
      maxHeight: "90%",
      width: "100%",
      maxWidth: 560,
      alignSelf: "center",
    },
    modalHandle: {
      alignSelf: "center", width: 44, height: 4, borderRadius: 99,
      backgroundColor: theme.border, marginTop: 12, marginBottom: 4,
    },
    modalTitle: { color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 6 },
    modalSub: { color: theme.sub, fontSize: 13, marginBottom: 16, lineHeight: 18 },

    fieldLabel: {
      color: theme.sub, fontSize: 11, fontWeight: "700",
      letterSpacing: 1, marginTop: 14, marginBottom: 6,
    },

    inputBox: {
      backgroundColor: theme.tabInactiveBg, borderRadius: 12,
      borderWidth: 1.5, borderColor: theme.border,
      paddingHorizontal: 14, paddingVertical: 12,
    },
    inputText: { color: theme.text, fontSize: 15, fontWeight: "600" },

    actionBtn: {
      paddingVertical: 15, borderRadius: 12,
      borderWidth: 1.5, alignItems: "center",
    },
    actionBtnText: { fontWeight: "800", fontSize: 15 },

    pinHint: { color: theme.muted, fontSize: 11, marginTop: 8, marginBottom: 4 },
    errorText: { color: theme.danger, fontSize: 12, fontWeight: "700", marginTop: 6 },

    licenseCard: {
      borderRadius: 14, borderWidth: 1, padding: 16, alignItems: "center", marginTop: 8,
    },
    licenseStatus: { fontSize: 16, fontWeight: "900" },
    licenseExpiry: { color: theme.muted, fontSize: 12, marginTop: 6 },

    warningBanner: {
      backgroundColor: theme.danger + "11", borderRadius: 10,
      borderWidth: 1, borderColor: theme.danger + "33", padding: 12, marginBottom: 4,
    },
    warningText: { color: theme.danger, fontSize: 12, fontWeight: "700", lineHeight: 17 },
    selectedFile: {
      backgroundColor: theme.tabActiveBg, borderRadius: 10,
      borderWidth: 1, borderColor: theme.primary + "44", padding: 10,
    },
    selectedFileName: { color: theme.primary, fontSize: 13, fontWeight: "700" },
    noFileText: { color: theme.muted, fontSize: 13, marginBottom: 4 },
  });
};

// ─── Close Summary Styles ─────────────────────────────────────
const useSumStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.75)",
      alignItems: "center",
      justifyContent: "center",
      padding: 20,
    },
    sheet: {
      width: "100%",
      maxWidth: 420,
      backgroundColor: theme.panel,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 20,
    },
    topBanner: { alignItems: "center", marginBottom: 14 },
    topIcon: { fontSize: 40, marginBottom: 6 },
    topTitle: { color: theme.text, fontSize: 22, fontWeight: "900", marginBottom: 4 },
    topDate: { color: theme.muted, fontSize: 12, fontWeight: "600" },

    diffBanner: {
      borderRadius: 12, borderWidth: 1,
      padding: 12, alignItems: "center", marginBottom: 14,
    },
    diffText: { fontSize: 16, fontWeight: "900" },

    card: {
      backgroundColor: theme.bg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: "hidden",
    },
    heroRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    heroLabel: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    heroValue: { color: theme.text, fontSize: 18, fontWeight: "900" },
    divider: { height: 1, backgroundColor: theme.border },
    dataRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    dataLabel: { color: theme.muted, fontSize: 13 },
    dataValue: { color: theme.sub, fontSize: 13, fontWeight: "700" },

    primaryBtn: {
      backgroundColor: theme.primary,
      borderRadius: 14, paddingVertical: 16, alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
    },
    primaryBtnText: { color: "#fff", fontSize: 15, fontWeight: "900" },

    secondaryBtn: {
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 14, paddingVertical: 14, alignItems: "center",
      borderWidth: 1, borderColor: theme.border,
    },
    secondaryBtnText: { color: theme.sub, fontSize: 15, fontWeight: "700" },
  });
};