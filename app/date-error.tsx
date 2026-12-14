// app/date-error.tsx
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { getDb } from "../src/infra/db";
import { useTheme } from "../src/ui/ThemeContext";
import { checkLicense } from "../src/services/licenseService";
import { getTrustedTime } from "../src/services/trustedTime";
import { getOwnerPinMustChange } from "../src/services/voidService";

function formatLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function DateErrorScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();

  const [isVerifying, setIsVerifying] = useState(false);
  const verifyingRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  async function routeFromLicenseResult(
    db: Awaited<ReturnType<typeof getDb>>,
    res: Awaited<ReturnType<typeof checkLicense>>,
    fallbackMsg: string
  ) {
    if (!res.activated) {
      router.replace("/activate");
      return;
    }
    if (!res.expired) {
      if (await getOwnerPinMustChange(db)) {
        router.replace("/set-owner-pin");
        return;
      }
      router.replace("/(tabs)");
      return;
    }
    if (!res.clockWarning) {
      router.replace({
        pathname: "/expired",
        params: { expiryDate: res.expiryDate },
      });
      return;
    }
    setError(res.clockWarning || fallbackMsg);
  }

  async function handleTryAgain() {
    if (verifyingRef.current || isVerifying) return;
    verifyingRef.current = true;
    setIsVerifying(true);
    setError("");
    try {
      const db = await getDb();
      const res = await checkLicense(db);
      await routeFromLicenseResult(
        db,
        res,
        "Please set your phone date & time to Automatic and try again."
      );
    } catch (e: any) {
      setError("Check failed: " + (e?.message || String(e)));
    } finally {
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  }

  async function handleNetworkRecover() {
    if (verifyingRef.current || isVerifying) return;
    verifyingRef.current = true;
    setIsVerifying(true);
    setError("");
    try {
      const trustedNow = await getTrustedTime();
      if (!trustedNow) {
        setError("Cannot connect to internet. Please connect to WiFi/Data once so we can verify the real date.");
        return;
      }

      // Device's own clock must agree with network time within 15 minutes before unlocking
      if (Math.abs(Date.now() - trustedNow.getTime()) > 15 * 60 * 1000) {
        setError("Your device clock still does not match network time. Please set Date & Time to Automatic in phone settings and try again.");
        return;
      }

      const db = await getDb();
      const localKey = formatLocalDateKey(trustedNow);
      await db.runAsync(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ["last_app_open_date", localKey]
      );

      const res = await checkLicense(db);
      await routeFromLicenseResult(db, res, "Date/time verification failed.");
    } catch (e: any) {
      setError("Verification failed: " + (e?.message || String(e)));
    } finally {
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  }

  return (
    <View style={styles.root}>

      <View style={styles.iconBox}>
        <Feather name="alert-triangle" size={40} color="#F59E0B" />
      </View>

      <Text style={styles.title}>Date / Time Error</Text>

      <Text style={styles.body}>
        The app detected your device date went backwards.
      </Text>
      <Text style={styles.body}>
        Please set your phone date and time to{" "}
        <Text style={{ color: theme.text, fontWeight: "700" }}>Automatic</Text>
        {" "}and try again.
      </Text>

      <View style={styles.hint}>
        <Text style={styles.hintText}>
          Settings → General → Date & Time → Set Automatically
        </Text>
      </View>

      <Pressable
        onPress={handleTryAgain}
        disabled={isVerifying}
        style={({ pressed }) => [styles.btn, (pressed || isVerifying) && { opacity: 0.85 }]}
      >
        <Text style={styles.btnText}>Try Again</Text>
      </Pressable>

      {/* Network Verification section */}
      <View style={styles.adminSection}>
        <View style={styles.adminForm}>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Pressable
            onPress={handleNetworkRecover}
            disabled={isVerifying}
            style={({ pressed }) => [styles.adminBtn, (pressed || isVerifying) && { opacity: 0.85 }]}
          >
            <Text style={styles.adminBtnText}>{isVerifying ? "Verifying..." : "Verify Online & Unlock"}</Text>
          </Pressable>
        </View>
      </View>

    </View>
  );
}

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.bg,
      justifyContent: "center",
      alignItems: "center",
      padding: 28,
    },

    iconBox: {
      width: 80,
      height: 80,
      borderRadius: 24,
      backgroundColor: theme.danger + "18",
      borderWidth: 1.5,
      borderColor: theme.danger + "44",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 20,
    },
    icon: { fontSize: 38 },

    title: {
      color: theme.danger,
      fontSize: 22,
      fontWeight: "900",
      marginBottom: 14,
      textAlign: "center",
    },
    body: {
      color: theme.sub,
      fontSize: 14,
      textAlign: "center",
      lineHeight: 22,
      marginBottom: 6,
    },

    hint: {
      marginTop: 16,
      marginBottom: 28,
      backgroundColor: theme.panel,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    hintText: {
      color: theme.muted,
      fontSize: 12,
      textAlign: "center",
      lineHeight: 18,
    },

    btn: {
      width: "100%",
      backgroundColor: theme.primary,
      borderRadius: 14,
      paddingVertical: 17,
      alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 10,
      elevation: 5,
    },
    btnText: { color: "#fff", fontWeight: "900", fontSize: 16 },

    adminSection: {
      position: "absolute",
      bottom: 24,
      width: "100%",
      alignItems: "center",
    },
    adminLink: {
      color: theme.muted,
      fontSize: 12,
      textDecorationLine: "underline",
    },
    adminForm: {
      width: "100%",
      alignItems: "center",
      gap: 8,
    },
    adminInput: {
      width: "80%",
      backgroundColor: theme.panel,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: theme.text,
      textAlign: "center",
    },
    adminBtn: {
      backgroundColor: theme.sub,
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    adminBtnText: {
      color: theme.bg,
      fontWeight: "700",
      fontSize: 13,
    },
    errorText: {
      color: theme.danger,
      fontSize: 12,
    },
  });
};