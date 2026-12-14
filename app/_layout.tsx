import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { Stack, useGlobalSearchParams, useRootNavigationState, useRouter, useSegments } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, AppState, AppStateStatus, StatusBar, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { getDb } from "../src/infra/db";
import { getOwnerPinMustChange } from "../src/services/voidService";
import { checkAndCreateBackupIfNeeded, handleAutoBackupTrigger } from "../src/services/autoBackupScheduler";
import { flushAuditSpool } from "../src/utils/auditLog";
import { prewarmAllScreens } from "../src/services/appPreloadService";
import { checkLicense } from "../src/services/licenseService";
import {
  areRemindersScheduled,
  cancelReminderNotifications,
  checkLowStockAndNotify,
  checkOutOfStockAndNotify,
  getNotificationsEnabled,
  requestNotificationPermissions,
  scheduleDailyCloseReminder,
  scheduleMorningGreeting,
  scheduleStockCheckNotifications,
} from "../src/services/notifications";
import { darkTheme } from "../src/ui/theme";
import { ThemeProvider, useTheme } from "../src/ui/ThemeContext";

// Keep native splash screen visible until license check and pre-warming are complete
SplashScreen.preventAutoHideAsync().catch(() => {});

function localDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function InnerLayout() {
  const router = useRouter();
  const rootNavigationState = useRootNavigationState();
  const { theme } = useTheme();
  const isDark = theme === darkTheme;
  const segments = useSegments();
  const globalParams = useGlobalSearchParams<{ mode?: string }>();
  const globalModeRef = useRef<string | undefined>(undefined);
  globalModeRef.current = globalParams.mode;
  const [bootReady, setBootReady] = useState(false);
  const [expectedSegment, setExpectedSegment] = useState<string | null>(null);
  const bootReadyRef = useRef(false);
  const isCheckingRef = useRef(false);
  const notificationsInitRef = useRef(false);
  const dbRetryCountRef = useRef(0);

  function revealBootScreen() {
    bootReadyRef.current = true;
    setExpectedSegment(null);
    setBootReady(true);
    SplashScreen.hideAsync().catch(() => {});
  }

  function navigateToGate(segment: string, route: any) {
    if (segments[0] === segment) {
      revealBootScreen();
      return;
    }
    if (!bootReadyRef.current) {
      setExpectedSegment(segment);
    }
    if (router.canDismiss()) {
      router.dismissAll();
    }
    router.replace(route);
  }

  function ensureNotificationsInitialized() {
    if (notificationsInitRef.current) return;
    notificationsInitRef.current = true;

    void (async () => {
      try {
        const db = await getDb();
        const enabled = await getNotificationsEnabled(db);
        if (!enabled) {
          await cancelReminderNotifications().catch(() => {});
          return;
        }

        // Request permissions only after activation/PIN gate so Android prompt never interrupts /activate
        const granted = await requestNotificationPermissions();
        if (!granted) return;

        if (!(await areRemindersScheduled())) {
          await Promise.all([
            scheduleStockCheckNotifications().catch((e) => {
              console.error("[RootLayout] Schedule stock check failed:", e);
            }),
            scheduleMorningGreeting().catch((e) => {
              console.error("[RootLayout] Schedule morning greeting failed:", e);
            }),
            scheduleDailyCloseReminder().catch((e) => {
              console.error("[RootLayout] Schedule close reminder failed:", e);
            }),
          ]);
        }
      } catch (e) {
        notificationsInitRef.current = false;
        console.error("[RootLayout] Notification initialization failed:", e);
      }
    })();
  }

  async function runLicenseCheck() {
    if (!rootNavigationState?.key) return;
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;

    try {
      const db = await getDb();
      dbRetryCountRef.current = 0;
      const res = await checkLicense(db);
      const first = segments[0];

      if (res.activated && !res.expired && res.expiryDate) {
        const expMs = new Date(res.expiryDate).getTime();
        if (!Number.isNaN(expMs)) {
          const daysLeft = Math.ceil(
            (expMs - Date.now()) / (1000 * 60 * 60 * 24)
          );

          if (daysLeft > 0 && daysLeft <= 7) {
            const today = localDateKey();
            const row = await db.getFirstAsync<{ value: string }>(
              "SELECT value FROM app_meta WHERE key=?",
              ["license_last_warn_date"]
            );
            const lastWarn = row?.value ?? null;

            if (lastWarn !== today) {
              await db.runAsync(
                "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                ["license_last_warn_date", today]
              );

              const msg =
                daysLeft === 1
                  ? "Your license will expire tomorrow."
                  : `Your license will expire in ${daysLeft} days.`;

              Alert.alert("License Expiring Soon", msg);
            }
          }
        }
      }

      if (!res.activated) {
        navigateToGate("activate", "/activate");
        return;
      }

      if (res.expired) {
        if (res.clockWarning) {
          navigateToGate("date-error", "/date-error" as any);
          return;
        }
        if (first === "activate") {
          if (!bootReadyRef.current) revealBootScreen();
          return;
        }
        navigateToGate("expired", {
          pathname: "/expired",
          params: { expiryDate: res.expiryDate },
        });
        return;
      }

      if (await getOwnerPinMustChange(db)) {
        navigateToGate("set-owner-pin", "/set-owner-pin");
        return;
      }

      ensureNotificationsInitialized();
      prewarmAllScreens(db).catch((e) =>
        console.warn("[RootLayout] prewarm error:", e)
      );

      const isRenewing = first === "activate" && globalModeRef.current === "renew";
      if (
        (!isRenewing && first === "activate") ||
        first === "expired" ||
        first === "ai-setup" ||
        first === "date-error"
      ) {
        navigateToGate("(tabs)", "/(tabs)");
        return;
      }

      if (!bootReadyRef.current) {
        revealBootScreen();
      }
    } catch (e) {
      console.error("[RootLayout] License check failed:", e);
      // Only redirect to activation if it's NOT a database error
      // Database errors are temporary and will resolve on next check
      const errorMsg = String(e);
      if (errorMsg.includes("NullPointerException") || errorMsg.includes("prepareAsync")) {
        console.warn("[RootLayout] Database not ready yet, will retry");
        if (!bootReadyRef.current) {
          if (dbRetryCountRef.current < 5) {
            dbRetryCountRef.current += 1;
            setTimeout(() => {
              runLicenseCheck();
            }, 250);
          } else {
            navigateToGate("activate", "/activate");
          }
        }
      } else {
        navigateToGate("activate", "/activate");
      }
    } finally {
      isCheckingRef.current = false;
    }
  }

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    runLicenseCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootNavigationState?.key]);

  useEffect(() => {
    if (bootReady || !expectedSegment) return;
    if (segments[0] === expectedSegment) {
      revealBootScreen();
      return;
    }
    const fallback = setTimeout(() => {
      revealBootScreen();
    }, 1500);
    return () => clearTimeout(fallback);
  }, [bootReady, expectedSegment, segments]);

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    if (bootReady && segments[0] === "(tabs)" && !notificationsInitRef.current) {
      runLicenseCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootNavigationState?.key, bootReady, segments]);

  useEffect(() => {

    // Check if auto backup is needed (fallback if scheduled task failed)
        checkAndCreateBackupIfNeeded().catch((e) => {
          console.error("[RootLayout] Auto backup check failed:", e);
        });

        // Replay any audit events that failed to write while the DB was unhealthy.
        // Fire-and-forget: never let recovery block app launch.
        flushAuditSpool().catch((e) => {
          console.warn("[RootLayout] audit spool flush failed:", e);
        });

    // Set up notification listener for stock checks (foreground)
    const receivedSub = Notifications.addNotificationReceivedListener(async (notification) => {
      const data = notification.request.content.data;

      // Handle auto backup trigger
      if (data?.type === "auto_backup_trigger") {
        try {
          await handleAutoBackupTrigger();
        } catch (e) {
          console.error("[RootLayout] Auto backup trigger failed:", e);
        }
        return;
      }

      // Handle stock check trigger
      if (data?.type === "stock_check_trigger") {
        try {
          const db = await getDb();
          if (!(await getNotificationsEnabled(db))) return;
          await checkOutOfStockAndNotify(db);
          await checkLowStockAndNotify(db);
        } catch (e) {
          console.error("[RootLayout] Stock check notification failed:", e);
        }
      }
    });

    return () => {
      receivedSub.remove();
    };
  }, []);

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === "active") {
        runLicenseCheck();
        checkAndCreateBackupIfNeeded().catch((e) => {
          console.error("[RootLayout] Active auto backup check failed:", e);
        });
      }
    };

    const sub = AppState.addEventListener("change", handleAppStateChange);
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, rootNavigationState?.key]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
          <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={theme.bg} />
          <Stack
            initialRouteName="(tabs)"
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.bg },
              animation: "slide_from_right",
              animationDuration: 220,
              gestureEnabled: true,
              gestureDirection: "horizontal",
              presentation: "card",
              animationTypeForReplace: "push",
            }}
          >
            <Stack.Screen name="(tabs)" options={{ animation: bootReady ? "fade" : "none" }} />
            <Stack.Screen name="activate" options={{ animation: "none", gestureEnabled: false }} />
            <Stack.Screen name="expired" options={{ animation: "none", gestureEnabled: false }} />
            <Stack.Screen name="set-owner-pin" options={{ animation: bootReady ? "fade" : "none", gestureEnabled: false }} />
            <Stack.Screen name="ai-setup" options={{ animation: "none" }} />
            <Stack.Screen name="pos/index" />
            <Stack.Screen name="purchase/index" />
            <Stack.Screen name="expense/index" />
            <Stack.Screen name="customer/[id]" />
            <Stack.Screen name="closing/[id]" />
            <Stack.Screen name="product/add" />
            <Stack.Screen name="product/[id]" />
            <Stack.Screen name="purchase/add" />
            <Stack.Screen name="purchase/edit" />
            <Stack.Screen name="expense/add" />
            <Stack.Screen name="utang/pay" />
            <Stack.Screen name="sale/[id]" />
            <Stack.Screen name="customer/[id]/pay-utang" />
            <Stack.Screen name="reports/monthly" />
            <Stack.Screen name="expense/[id]" />
            <Stack.Screen name="date-error" options={{ animation: "none", gestureEnabled: false }} />
            <Stack.Screen name="auto-backups" />
            <Stack.Screen name="bir-permit" />
          </Stack>
          {!bootReady && (
            <View
              pointerEvents="auto"
              style={[StyleSheet.absoluteFillObject, { backgroundColor: theme.bg, zIndex: 9999 }]}
            />
          )}
        </SafeAreaProvider>
      </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <InnerLayout />
    </ThemeProvider>
  );
}