// app/set-owner-pin.tsx
// Mandatory "Set Owner PIN" screen. Shown when the owner_pin_must_change flag
// is set (fresh installs, or legacy installs upgraded by migration v21).
// Blocks void/closing/restore actions until a strong PIN is set.
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  BackHandler,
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
import { getDb } from "../src/infra/db";
import { useTheme } from "../src/ui/ThemeContext";
import { setOwnerPin, validateNewPin } from "../src/services/voidService";

export default function SetOwnerPinScreen() {
  const { theme } = useTheme();
  const styles = useStyles();
  const router = useRouter();

  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const confirmInputRef = useRef<TextInput>(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  async function handleSave() {
    if (savingRef.current || saving) return;
    setError("");
    const p = pin.trim();
    const c = confirmPin.trim();

    const weak = validateNewPin(p);
    if (weak) {
      setError(weak);
      return;
    }
    if (p !== c) {
      setError("PINs do not match. Please re-enter.");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const db = await getDb();
      await setOwnerPin(db, p);
      router.replace("/");
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const canSave = pin.trim().length >= 4 && confirmPin.trim().length >= 4 && !saving;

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
        <View style={styles.stepPill}>
          <Feather name="check-circle" size={14} color={theme.primary} />
          <Text style={styles.stepPillText}>License Active • Final Step</Text>
        </View>

        <View style={styles.iconBox}>
          <Feather name="lock" size={36} color={theme.primary} />
        </View>

        <Text style={styles.title}>Set Owner PIN</Text>

        <Text style={styles.body}>
          You must create an Owner PIN before you can void sales, close the day,
          or restore backups.
        </Text>
        <Text style={styles.body}>
          Choose 4–8 digits. Avoid common patterns like 1234 or 0000.
        </Text>

        <View style={styles.form}>
          <TextInput
            value={pin}
            onChangeText={(t) => setPin(t.replace(/[^0-9]/g, "").slice(0, 8))}
            placeholder="New PIN"
            placeholderTextColor={theme.muted}
            keyboardType="number-pad"
            secureTextEntry
            autoFocus
            returnKeyType="next"
            onSubmitEditing={() => confirmInputRef.current?.focus()}
            style={styles.input}
            maxLength={8}
          />
          <TextInput
            ref={confirmInputRef}
            value={confirmPin}
            onChangeText={(t) => setConfirmPin(t.replace(/[^0-9]/g, "").slice(0, 8))}
            placeholder="Confirm PIN"
            placeholderTextColor={theme.muted}
            keyboardType="number-pad"
            secureTextEntry
            returnKeyType="done"
            onSubmitEditing={() => {
              if (canSave) handleSave();
            }}
            style={styles.input}
            maxLength={8}
          />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Pressable
            onPress={handleSave}
            disabled={!canSave}
            style={({ pressed }) => [
              styles.btn,
              (!canSave || pressed) && { opacity: 0.6 },
            ]}
          >
            <Text style={styles.btnText}>
              {saving ? "Saving..." : "Save PIN"}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = () => {
  const { theme } = useTheme();

  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    scroll: {
      flexGrow: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 28,
    },
    stepPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: theme.primary + "18",
      borderWidth: 1,
      borderColor: theme.primary + "44",
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 5,
      marginBottom: 18,
    },
    stepPillText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: "700",
    },
    iconBox: {
      width: 80,
      height: 80,
      borderRadius: 24,
      backgroundColor: theme.primary + "18",
      borderWidth: 1.5,
      borderColor: theme.primary + "44",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 20,
    },
    icon: { fontSize: 38 },
    title: {
      color: theme.text,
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
    form: {
      width: "100%",
      marginTop: 20,
      gap: 12,
    },
    input: {
      width: "100%",
      backgroundColor: theme.panel,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 16,
      paddingVertical: 14,
      color: theme.text,
      fontSize: 18,
      textAlign: "center",
      letterSpacing: 4,
    },
    btn: {
      width: "100%",
      backgroundColor: theme.primary,
      borderRadius: 14,
      paddingVertical: 16,
      alignItems: "center",
      marginTop: 6,
    },
    btnText: { color: "#fff", fontWeight: "900", fontSize: 16 },
    errorText: {
      color: theme.danger,
      fontSize: 13,
      textAlign: "center",
    },
  });
};