// app/activate.tsx
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { getDb } from "../src/infra/db";
import * as DeviceId from "../src/services/deviceId";
import { activateOrExtendLicense, checkLicense } from "../src/services/licenseService";
import { assistantLandingRoute } from "../src/services/assistantMode";
import { getOwnerPinMustChange } from "../src/services/voidService";
import { useTheme } from "../src/ui/ThemeContext";
import { ThemedAlert, useAlert } from "../src/ui/components";

export default function ActivateScreen() {
  const { theme } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const isRenewMode = mode === "renew";
  const { alert, showAlert, hideAlert } = useAlert();

  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [deviceId, setDeviceId] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [pendingRoute, setPendingRoute] = useState<ReturnType<typeof assistantLandingRoute> | null>(null);

  const [step, setStep] = useState<1 | 2>(1);
  const progressAnim = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    if (isRenewMode) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [isRenewMode]);

  useEffect(() => {
    (async () => {
      try {
        const id = await DeviceId.getDeviceId();
        setDeviceId(id || "");
      } catch (e) {
        console.warn("[Activate] failed to load deviceId:", e);
      }
    })();
  }, []);

  const goToStep = (nextStep: 1 | 2) => {
    setStep(nextStep);
    Animated.timing(progressAnim, {
      toValue: nextStep === 1 ? 0.5 : 1,
      duration: 250,
      useNativeDriver: false,
    }).start();
  };

  const copyDeviceId = async () => {
    if (!deviceId) return;
    try {
      await Clipboard.setStringAsync(deviceId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.warn("[Activate] copy failed:", e);
    }
  };

  const handleAlertConfirm = () => {
    const nextRoute = pendingRoute;
    setPendingRoute(null);
    hideAlert();
    if (nextRoute) {
      if (router.canDismiss()) {
        router.dismissAll();
      }
      router.replace(nextRoute);
    }
  };

  const handleActivate = async () => {
    if (busy) return;
    if (!key.trim()) {
      setPendingRoute(null);
      showAlert("Enter key", "Please enter your activation key.", "warn");
      return;
    }
    setBusy(true);
    try {
      const db = await getDb();
      const res = await activateOrExtendLicense(db, key.trim());

      try {
        const { syncStoreProfile } = await import("../src/services/cloudSyncService");
        syncStoreProfile(db).catch((e) =>
          console.warn("[Activate] post-activation cloud sync failed:", e)
        );
      } catch {}

      const destination = assistantLandingRoute(
        await checkLicense(db),
        await getOwnerPinMustChange(db)
      );

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setPendingRoute(destination);
      showAlert(
        "Activated",
        `Plan: ${res.plan}\nValid until: ${new Date(res.expiresAt).toLocaleString("en-PH", {
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}`,
        "success"
      );
    } catch (e: any) {
      setPendingRoute(null);
      showAlert("Activation failed", e?.message ?? String(e), "danger");
    } finally {
      setBusy(false);
    }
  };

  const canActivate = key.trim().length > 0 && !busy;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Logo / Hero ── */}
        <View style={styles.hero}>
          <View style={styles.logoBox}>
            <Feather name="shopping-bag" size={36} color={theme.primary} />
          </View>
          <Text style={styles.appName}>Baligya POS</Text>
          <Text style={styles.appTagline}>Activation Required</Text>
        </View>

        {/* ── Progress Indicators ── */}
        <View style={styles.stepperRow}>
          <View style={[styles.stepDot, styles.stepDotActive]}>
            <Text style={styles.stepDotText}>1</Text>
          </View>
          <View style={styles.stepTrack}>
            <Animated.View
              style={[
                styles.stepTrackFill,
                {
                  width: progressAnim.interpolate({
                    inputRange: [0.5, 1],
                    outputRange: ["0%", "100%"],
                  }),
                },
              ]}
            />
          </View>
          <View style={[styles.stepDot, step === 2 && styles.stepDotActive]}>
            <Text style={[styles.stepDotText, step !== 2 && styles.stepDotTextInactive]}>2</Text>
          </View>
        </View>

        {/* ── STEP 1: Device ID ── */}
        {step === 1 && (
          <View style={styles.stepCard}>
            <View style={styles.stepHeader}>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>1</Text>
              </View>
              <Text style={styles.stepTitle}>Get Your Device ID</Text>
            </View>
            <Text style={styles.stepDesc}>
              Share this ID with the Developer to receive your activation key.
            </Text>

            <View style={styles.deviceIdBox}>
              <Text style={styles.deviceIdText} selectable>
                {deviceId || "Loading device ID…"}
              </Text>
            </View>

            <Pressable
              onPress={copyDeviceId}
              disabled={!deviceId}
              style={({ pressed }) => [
                styles.copyBtn,
                copied && styles.copyBtnCopied,
                pressed && { opacity: 0.8 },
                !deviceId && { opacity: 0.4 },
              ]}
            >
              <View style={styles.rowCenter}>
                <Feather
                  name={copied ? "check" : "copy"}
                  size={15}
                  color={copied ? "#22C55E" : theme.primary}
                />
                <Text style={[styles.copyBtnText, copied && { color: "#22C55E" }]}>
                  {copied ? "Copied!" : "Copy Device ID"}
                </Text>
              </View>
            </Pressable>

            <Pressable
              onPress={() => goToStep(2)}
              disabled={!deviceId}
              style={({ pressed }) => [
                styles.actionBtn,
                !deviceId && styles.actionBtnDisabled,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.actionBtnText, !deviceId && { opacity: 0.5 }]}>
                Next
              </Text>
            </Pressable>
          </View>
        )}

        {/* ── STEP 2: Enter Key ── */}
        {step === 2 && (
          <View style={styles.stepCard}>
            <View style={styles.stepHeader}>
              <View style={[styles.stepBadge, { backgroundColor: theme.primary }]}>
                <Text style={styles.stepBadgeText}>2</Text>
              </View>
              <Text style={styles.stepTitle}>Enter Activation Key</Text>
            </View>
            <Text style={styles.stepDesc}>
              Paste the key you received from the Developer.
            </Text>

            <View style={[styles.keyInput, key.length > 0 && styles.keyInputFilled]}>
              <TextInput
                value={key}
                onChangeText={setKey}
                placeholder="Paste activation key here…"
                placeholderTextColor={theme.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.keyInputText}
                returnKeyType="done"
                onSubmitEditing={handleActivate}
              />
              {key.length > 0 && (
                <Pressable onPress={() => setKey("")} hitSlop={8} style={styles.keyClearBtn}>
                  <Feather name="x" size={16} color={theme.muted} />
                </Pressable>
              )}
            </View>

            <Pressable
              onPress={handleActivate}
              disabled={!canActivate}
              style={({ pressed }) => [
                styles.actionBtn,
                !canActivate && styles.actionBtnDisabled,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.actionBtnText, !canActivate && { opacity: 0.5 }]}>
                {busy ? "Activating…" : "Activate License"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => goToStep(1)}
              style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.backBtnText}>← Back to Device ID</Text>
            </Pressable>
          </View>
        )}

        {/* ── Contact Developer Card (Compact) ── */}
        <View style={styles.contactCard}>
          <Text style={styles.contactTitle}>Need an activation key?</Text>
          <View style={styles.contactRow}>
            <Pressable
              onPress={() => Linking.openURL("tel:09082489060")}
              style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.7 }]}
            >
              <Feather name="phone" size={13} color={theme.primary} />
              <Text style={styles.contactBtnText}>Call Developer</Text>
            </Pressable>

            <Pressable
              onPress={() => Linking.openURL("https://www.facebook.com/share/1ECUrxVdH8/")}
              style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.7 }]}
            >
              <Feather name="globe" size={13} color={theme.primary} />
              <Text style={styles.contactBtnText}>Facebook</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        confirmLabel={
          pendingRoute === "/set-owner-pin"
            ? "Set Owner PIN"
            : pendingRoute
              ? "Continue"
              : "OK"
        }
        onConfirm={handleAlertConfirm}
      />
    </KeyboardAvoidingView>
  );
}

const useStyles = () => {
  const { theme } = useTheme();

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },

    scroll: {
      padding: 24,
      paddingTop: 36,
      paddingBottom: 48,
      flexGrow: 1,
      justifyContent: "center",
    },

    rowCenter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },

    // Progress Stepper Row
    stepperRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 20,
      paddingHorizontal: 16,
    },
    stepDot: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 1.5,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
    },
    stepDotActive: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },
    stepDotText: {
      color: "#fff",
      fontWeight: "800",
      fontSize: 12,
    },
    stepDotTextInactive: {
      color: theme.muted,
    },
    stepTrack: {
      flex: 1,
      height: 4,
      backgroundColor: theme.border,
      marginHorizontal: 10,
      borderRadius: 2,
      overflow: "hidden",
    },
    stepTrackFill: {
      height: "100%",
      backgroundColor: theme.primary,
    },

    // Hero
    hero: { alignItems: "center", marginBottom: 24 },
    logoBox: {
      width: 80,
      height: 80,
      borderRadius: 24,
      backgroundColor: theme.tabActiveBg,
      borderWidth: 2,
      borderColor: theme.primary + "55",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 14,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 6,
    },
    appName: {
      color: theme.text,
      fontSize: 28,
      fontWeight: "900",
      letterSpacing: 0.5,
    },
    appTagline: {
      color: theme.muted,
      fontSize: 13,
      marginTop: 4,
      letterSpacing: 1,
      textTransform: "uppercase",
    },

    // Step cards
    stepCard: {
      backgroundColor: theme.panel,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 18,
      marginBottom: 14,
    },
    stepHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginBottom: 8,
    },
    stepBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: theme.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    stepBadgeText: { color: "#fff", fontWeight: "900", fontSize: 13 },
    stepTitle: { color: theme.text, fontSize: 16, fontWeight: "800" },
    stepDesc: { color: theme.sub, fontSize: 13, marginBottom: 14, lineHeight: 18 },

    // Device ID
    deviceIdBox: {
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      padding: 14,
      marginBottom: 12,
    },
    deviceIdText: {
      color: theme.text,
      fontSize: 13,
      fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
      lineHeight: 18,
      textAlign: "center",
    },
    copyBtn: {
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingVertical: 13,
      alignItems: "center",
      backgroundColor: theme.tabInactiveBg,
      marginBottom: 12,
    },
    copyBtnCopied: {
      borderColor: "#22C55E55",
      backgroundColor: "#22C55E11",
    },
    copyBtnText: { color: theme.text, fontWeight: "800", fontSize: 14 },

    // Actions
    actionBtn: {
      backgroundColor: theme.primary,
      borderRadius: 14,
      paddingVertical: 16,
      alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4,
      shadowRadius: 10,
      elevation: 5,
    },
    actionBtnDisabled: {
      backgroundColor: theme.border,
      shadowOpacity: 0,
      elevation: 0,
    },
    actionBtnText: { color: "#fff", fontWeight: "900", fontSize: 16, letterSpacing: 0.5 },

    backBtn: {
      alignItems: "center",
      paddingVertical: 12,
      marginTop: 6,
    },
    backBtnText: {
      color: theme.muted,
      fontWeight: "700",
      fontSize: 14,
    },

    // Key input
    keyInput: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 2,
      marginBottom: 14,
    },
    keyInputFilled: { borderColor: theme.primary + "66" },
    keyInputText: {
      flex: 1,
      color: theme.text,
      fontSize: 15,
      fontWeight: "600",
      paddingVertical: 12,
    },
    keyClearBtn: { padding: 4 },

    // Contact card (Compact)
    contactCard: {
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: "center",
      marginTop: 4,
    },
    contactTitle: {
      color: theme.muted,
      fontSize: 12,
      fontWeight: "700",
      marginBottom: 8,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    contactRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      width: "100%",
    },
    contactBtn: {
      flex: 1,
      flexDirection: "row",
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    contactBtnText: {
      color: theme.primary,
      fontWeight: "700",
      fontSize: 12,
    },
  });
};
