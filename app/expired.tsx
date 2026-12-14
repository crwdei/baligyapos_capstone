// app/expired.tsx
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "../src/ui/ThemeContext";

export default function ExpiredScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  // FIX #7: Accept optional expiryDate param so the screen can show
  // when the license actually expired — reduces confused support calls.
  // Pass it from _layout.tsx: router.replace({ pathname: "/expired", params: { expiryDate: res.expiryDate } })
  const { expiryDate } = useLocalSearchParams<{ expiryDate?: string }>();

  const expiryLabel = expiryDate
    ? new Date(expiryDate).toLocaleDateString("en-PH", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;

  return (
    <View style={styles.root}>

      <View style={styles.iconBox}>
        <Feather name="lock" size={36} color={theme.primary} />
      </View>

      <Text style={styles.title}>License Expired</Text>

      {/* FIX #7: Show actual expiry date if available */}
      {expiryLabel ? (
        <Text style={styles.expiryDate}>Expired on {expiryLabel}</Text>
      ) : null}

      <Text style={styles.body}>
        Your license has expired. Contact the developer to renew and continue using Baligya POS.
      </Text>

      <View style={styles.contactCard}>
        <Text style={styles.contactLabel}>Contact Developer</Text>

        <Pressable
          onPress={() => Linking.openURL("tel:09082489060")}
          style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.7 }, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }]}
        >
          <Feather name="phone" size={16} color={theme.primary} />
          <Text style={styles.contactBtnText}>0908 248 9060</Text>
        </Pressable>

        <Pressable
          onPress={() => Linking.openURL("https://www.facebook.com/share/1ECUrxVdH8/")}
          style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.7 }, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }]}
        >
          <Feather name="globe" size={16} color={theme.primary} />
          <Text style={styles.contactBtnText}>Facebook: Marco Antonio Viola Lledo</Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => router.replace("/activate")}
        style={({ pressed }) => [styles.renewBtn, pressed && { opacity: 0.85 }]}
      >
        <Text style={styles.renewBtnText}>Enter Activation Key</Text>
      </Pressable>

      {/* Clock hint — shown subtly at bottom for date rollback cases */}
      <Text style={styles.clockHint}>
        {"If your license should still be active, check that your phone's date & time is set to automatic, then restart the app."}
      </Text>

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
      marginBottom: 6,
      textAlign: "center",
    },

    // FIX #7: Expiry date label
    expiryDate: {
      color: theme.muted,
      fontSize: 13,
      fontWeight: "600",
      marginBottom: 10,
      textAlign: "center",
    },

    body: {
      color: theme.sub,
      fontSize: 14,
      textAlign: "center",
      lineHeight: 22,
      marginBottom: 24,
    },

    contactCard: {
      width: "100%",
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      marginBottom: 16,
      gap: 10,
    },
    contactLabel: {
      color: theme.sub,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      textAlign: "center",
      marginBottom: 4,
    },
    contactBtn: {
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: "center",
    },
    contactBtnText: {
      color: theme.primary,
      fontWeight: "700",
      fontSize: 14,
      textAlign: "center",
    },

    renewBtn: {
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
      marginBottom: 20,
    },
    renewBtnText: { color: "#fff", fontWeight: "900", fontSize: 16 },

    clockHint: {
      color: theme.muted,
      fontSize: 11,
      textAlign: "center",
      lineHeight: 16,
      paddingHorizontal: 8,
    },
  });
};