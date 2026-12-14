import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Tabs, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Keyboard, Platform, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDb } from "../../src/infra/db";
import { checkLicense } from "../../src/services/licenseService";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function FloatingPillTabBar({ state, navigation }: BottomTabBarProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const [innerWidth, setInnerWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const hasInitialized = useRef(false);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const numTabs = state.routes.length;
  const tabWidth = innerWidth > 0 ? innerWidth / numTabs : 0;
  const indicatorWidth = tabWidth > 0 ? Math.min(tabWidth - 4, 52) : 48;
  const indicatorOffset = tabWidth > 0 ? (tabWidth - indicatorWidth) / 2 : 0;

  useEffect(() => {
    if (tabWidth > 0) {
      const targetX = state.index * tabWidth + indicatorOffset;
      if (!hasInitialized.current) {
        translateX.setValue(targetX);
        hasInitialized.current = true;
      } else {
        Animated.spring(translateX, {
          toValue: targetX,
          useNativeDriver: true,
          friction: 8,
          tension: 70,
        }).start();
      }
    }
  }, [state.index, tabWidth, indicatorOffset]);

  if (keyboardVisible) return null;

  const bottomMargin = insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12);
  const horizontalInset = width >= 640 ? Math.max((width - 560) / 2, 20) : 20;

  const ICONS: Record<string, { label: string; focusedIcon: keyof typeof Ionicons.glyphMap; unfocusedIcon: keyof typeof Ionicons.glyphMap }> = {
    index: { label: "Home", focusedIcon: "home", unfocusedIcon: "home-outline" },
    products: { label: "Inventory", focusedIcon: "cube", unfocusedIcon: "cube-outline" },
    sales: { label: "Sales", focusedIcon: "swap-vertical", unfocusedIcon: "swap-vertical-outline" },
    customers: { label: "Utang", focusedIcon: "people", unfocusedIcon: "people-outline" },
    closings: { label: "Reports", focusedIcon: "bar-chart", unfocusedIcon: "bar-chart-outline" },
    settings: { label: "Settings", focusedIcon: "settings", unfocusedIcon: "settings-outline" },
  };

  return (
    <View
      style={{
        position: "absolute",
        bottom: bottomMargin,
        left: horizontalInset,
        right: horizontalInset,
        height: 64,
        backgroundColor: theme.panel + "F2",
        borderRadius: 24,
        borderWidth: 1,
        borderColor: theme.border,
        paddingHorizontal: 6,
      }}
    >
      <View
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0) setInnerWidth(w);
        }}
        style={{
          flex: 1,
          height: "100%",
          flexDirection: "row",
          alignItems: "center",
          position: "relative",
        }}
      >
        {/* ── Sliding Active Indicator ── */}
        {tabWidth > 0 && (
          <Animated.View
            style={{
              position: "absolute",
              top: (62 - 46) / 2,
              left: 0,
              width: indicatorWidth,
              height: 46,
              borderRadius: 16,
              backgroundColor: theme.primary,
              transform: [{ translateX }],
            }}
          />
        )}

        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const config = ICONS[route.name] || { label: route.name, focusedIcon: "ellipse", unfocusedIcon: "ellipse-outline" };
          const iconName = isFocused ? config.focusedIcon : config.unfocusedIcon;
          const color = isFocused ? "#FFFFFF" : theme.sub;

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              Haptics.selectionAsync().catch(() => {});
              navigation.navigate(route.name);
            }
          };

          return (
            <TouchableOpacity
              key={route.key}
              activeOpacity={0.7}
              onPress={onPress}
              style={{
                flex: 1,
                height: "100%",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 1,
              }}
            >
              <Ionicons name={iconName} size={30} color={color} />
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const {
    theme: theme
  } = useTheme();

  const router = useRouter();
  const { alert, hideAlert } = useAlert();
  const checkingRef = useRef(false);
  const lastCheckedTs = useRef(0);

  const runLicenseCheck = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now >= lastCheckedTs.current && now - lastCheckedTs.current < 300_000) return; // 5 min throttle (bypass on clock rollback)
    if (checkingRef.current) return;
    checkingRef.current = true;
    try {
      const db = await getDb();
      const res = await checkLicense(db);
      lastCheckedTs.current = Date.now();
      if (!res.activated) {
        if (router.canDismiss()) router.dismissAll();
        router.replace("/activate");
      } else if (res.expired) {
        if (router.canDismiss()) router.dismissAll();
        if (res.clockWarning) {
          router.replace("/date-error" as any);
        } else {
          router.replace({
            pathname: "/expired",
            params: { expiryDate: res.expiryDate },
          });
        }
      }
    } catch (e) {
      const errorMsg = String(e);
      if (errorMsg.includes("NullPointerException") || errorMsg.includes("prepareAsync")) {
        console.warn("[TabLayout] Database not ready yet during license check");
        return;
      }
      if (router.canDismiss()) router.dismissAll();
      router.replace("/activate");
    } finally {
      checkingRef.current = false;
    }
  }, [router]);

  return (
    <>
      <Tabs
        tabBar={(props) => <FloatingPillTabBar {...props} />}
        screenListeners={{
          focus: () => { runLicenseCheck(); },
        }}
        screenOptions={{
          headerShown: false,
          animation: "none",
          sceneStyle: { backgroundColor: theme.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="products" options={{ title: "Inventory" }} />
        <Tabs.Screen name="sales" options={{ title: "Sales" }} />
        <Tabs.Screen name="customers" options={{ title: "Utang" }} />
        <Tabs.Screen name="closings" options={{ title: "Reports" }} />
        <Tabs.Screen name="settings" options={{ title: "Settings" }} />
      </Tabs>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "box-none" }}>
        <ThemedAlert
          visible={alert.visible}
          title={alert.title}
          message={alert.message}
          tone={alert.tone}
          onConfirm={hideAlert}
        />
      </View>
    </>
  );
}