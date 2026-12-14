import { ReactNode, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { theme } from "./theme";
import { useTheme } from "./ThemeContext";

/* ---------- ALERT HOOK ---------- */
export function useAlert() {
  const [alert, setAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    tone?: "default" | "success" | "danger" | "warn" | "info";
  }>({ visible: false, title: "", message: "" });

  const showAlert = (
    title: string,
    message: string,
    tone?: "default" | "success" | "danger" | "warn" | "info"
  ) => {
    setAlert({ visible: true, title, message, tone });
  };

  const hideAlert = () => {
    setAlert({ visible: false, title: "", message: "" });
  };

  return { alert, showAlert, hideAlert };
}

/* ---------- SCREEN ---------- */
export function Screen({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: theme.border }]}>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        {right}
      </View>

      <View style={{ flex: 1, paddingHorizontal: theme.pad }}>{children}</View>
    </View>
  );
}

/* ---------- CARD ---------- */
export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const { theme } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.panel, borderColor: theme.border }, style]}>
      {children}
    </View>
  );
}

/* ---------- HEADLINE TEXT ---------- */
export function HText({ children, style }: any) {
  const { theme } = useTheme();
  return <Text style={[styles.htext, { color: theme.text }, style]}>{children}</Text>;
}

/* ---------- SUB TEXT ---------- */
export function SubText({ children, style }: any) {
  const { theme } = useTheme();
  return <Text style={[styles.subtext, { color: theme.sub }, style]}>{children}</Text>;
}

/* ---------- BUTTON ---------- */
export function Btn({
  label,
  onPress,
  tone = "default",
  disabled,
}: {
  label: string;
  onPress?: () => void;
  tone?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  let bg = theme.tabInactiveBg;

  if (tone === "primary") bg = theme.primary;
  if (tone === "danger") bg = theme.warn;

  const textColor = tone === "default" ? theme.text : "white";

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={[styles.btnText, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}

/* ---------- PILL ---------- */
export function Pill({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.pill,
        {
          backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg,
          borderColor: active ? theme.primary : theme.border,
        },
      ]}
    >
      <Text style={{ color: theme.text, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

/* ---------- THEMED ALERT MODAL ---------- */
export function ThemedAlert({
  visible,
  title,
  message,
  confirmLabel = "OK",
  onConfirm,
  tone = "default",
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  tone?: "default" | "success" | "danger" | "warn" | "info";
}) {
  const { theme } = useTheme();
  if (!visible) return null;

  let confirmBg = theme.primary;
  if (tone === "danger") confirmBg = theme.danger;
  if (tone === "warn") confirmBg = theme.warn;
  if (tone === "success") confirmBg = theme.primary;
  if (tone === "info") confirmBg = theme.primary;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onConfirm}>
      <View style={styles.modalOverlay}>
        <Pressable 
          style={StyleSheet.absoluteFill} 
          onPress={onConfirm}
        />
        <View style={[styles.modalBox, { backgroundColor: theme.panel }]}>
          <Text style={[styles.modalTitle, { color: theme.text }]}>{title}</Text>
          <Text style={[styles.modalMessage, { color: theme.sub }]}>{message}</Text>
          <View style={{ alignItems: "stretch" }}>
            <Pressable
              onPress={onConfirm}
              style={[styles.modalBtn, { backgroundColor: confirmBg }]}
            >
              <Text style={styles.modalBtnText}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* ---------- THEMED CONFIRM MODAL ---------- */
export function ThemedConfirm({
  visible,
  title,
  message,
  confirmLabel = "Yes",
  cancelLabel = "No",
  onConfirm,
  onCancel,
  tone = "default",
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  tone?: "default" | "danger" | "warn";
}) {
  const { theme } = useTheme();
  if (!visible) return null;

  let confirmBg = theme.primary;
  if (tone === "danger") confirmBg = theme.danger;
  if (tone === "warn") confirmBg = theme.warn;

  const singleButton = !cancelLabel;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={singleButton ? onConfirm : onCancel}>
      <View style={styles.modalOverlay}>
        <Pressable 
          style={StyleSheet.absoluteFill} 
          onPress={onCancel}
        />
        <View style={[styles.modalBox, { backgroundColor: theme.panel }]}>
          <Text style={[styles.modalTitle, { color: theme.text }]}>{title}</Text>
          <Text style={[styles.modalMessage, { color: theme.sub }]}>{message}</Text>
          <View style={singleButton ? { alignItems: "stretch" } : styles.modalButtons}>
            {!singleButton && (
              <>
                <Pressable
                  onPress={onCancel}
                  style={[styles.modalBtn, { backgroundColor: "transparent", flex: 1, borderWidth: 1.5, borderColor: theme.primary }]}
                >
                  <Text style={[styles.modalBtnText, { color: theme.primary }]}>{cancelLabel}</Text>
                </Pressable>
                <View style={{ width: 10 }} />
              </>
            )}
            <Pressable
              onPress={onConfirm}
              style={[styles.modalBtn, { backgroundColor: confirmBg, flex: singleButton ? undefined : 1 }]}
            >
              <Text style={styles.modalBtnText}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: theme.pad,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    color: theme.text,
    fontSize: 22,
    fontWeight: "800",
  },
  card: {
    backgroundColor: theme.panel,
    padding: 14,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
  },
  htext: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
  },
  subtext: {
    color: theme.sub,
    fontSize: 13,
  },
  btn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnText: {
    color: "white",
    fontWeight: "700",
  },
  pill: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalBox: {
    backgroundColor: theme.panel,
    borderRadius: theme.radius,
    padding: 20,
    width: "85%",
    maxWidth: 400,
  },
  modalTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 10,
  },
  modalMessage: {
    color: theme.sub,
    fontSize: 15,
    marginBottom: 20,
    lineHeight: 22,
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
    minWidth: 80,
    alignItems: "center",
  },
  modalBtnText: {
    color: "white",
    fontWeight: "700",
    fontSize: 15,
  },
});