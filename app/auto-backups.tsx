// app/auto-backups.tsx
import { useFocusEffect } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../src/infra/db";
import { listAutoBackups } from "../src/services/autoBackupService";
import { safeRestore, previewBackup } from "../src/services/restoreService";
import { verifyOwnerPin, getOwnerPinLockRemainingSeconds } from "../src/services/voidService";
import { ThemedAlert, ThemedConfirm, useAlert } from "../src/ui/components";
import { useTheme } from "../src/ui/ThemeContext";

function fmt(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

function daysOld(date: Date): number {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function formatDate(date: Date): string {
  const days = daysOld(date);
  if (days === 0) {
    return `Today (${date.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})`;
  }
  if (days === 1) {
    return `Yesterday (${date.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})`;
  }
  return `${days} days ago (${date.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})`;
}

export default function AutoBackupsScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const [backups, setBackups] = useState<Array<{
    uri: string;
    fileName: string;
    date: Date;
    size: number;
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [restoreModalVisible, setRestoreModalVisible] = useState(false);
  const [restorePin, setRestorePin] = useState("");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const restoreBusyRef = useRef(false);
  const [selectedBackup, setSelectedBackup] = useState<{
    uri: string;
    fileName: string;
    date: Date;
    size: number;
  } | null>(null);
  const [backupPreview, setBackupPreview] = useState<{
    date: string;
    productCount: number;
    transactionCount: number;
    customerCount: number;
    lastTransaction: string | null;
    totalSalesCents: number;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    uri: string;
    fileName: string;
  } | null>(null);

  async function loadBackups() {
    try {
      const list = await listAutoBackups();
      setBackups(list);
    } catch (e) {
      console.warn("[AutoBackupsScreen] Failed to load backups:", e);
      setBackups([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadBackups();
    } finally {
      setRefreshing(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        loadBackups();
      }, 350);
      return () => clearTimeout(timer);
    }, [])
  );

  function openRestoreModal(backup: typeof backups[0]) {
    setSelectedBackup(backup);
    setRestorePin("");
    setBackupPreview(null);
    setRestoreModalVisible(true);
    loadPreview(backup.uri);
  }

  async function loadPreview(uri: string) {
    setPreviewLoading(true);
    try {
      const preview = await previewBackup(uri);
      setBackupPreview(preview);
    } catch (e) {
      console.warn("[AutoBackupsScreen] Failed to load preview:", e);
      setBackupPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function doRestore() {
    if (restoreBusyRef.current || restoreBusy || !selectedBackup) return;
    restoreBusyRef.current = true;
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

      const result = await safeRestore(db, selectedBackup.uri);
      const freshDb = await getDb();
      const storeRow = await freshDb.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key='store_id'"
      );
      let syncNote = "";
      if (storeRow?.value) {
        await freshDb.runAsync(
          "INSERT INTO app_meta(key, value) VALUES('cloud_auto_sync', '0') ON CONFLICT(key) DO UPDATE SET value=excluded.value"
        );
        syncNote = "\n\nCloud Auto Sync has been disabled — verify your data before re-enabling or syncing.";
      }
      setRestorePin("");
      setRestoreModalVisible(false);
      
      const currentBackupName = result.currentBackupUri.split("/").pop() ?? "backup.json";
      
      showAlert(
        "Restore complete",
        `Data has been restored.\n\nYour current data was backed up to:\n${currentBackupName}\n\nYou can restore this backup to undo if needed.${syncNote}`,
        "success"
      );
    } catch (e: any) {
      showAlert("Restore failed", e?.message ?? String(e), "danger");
    } finally {
      restoreBusyRef.current = false;
      setRestoreBusy(false);
    }
  }

  function openDeleteConfirm(backup: typeof backups[0]) {
    setDeleteTarget({ uri: backup.uri, fileName: backup.fileName });
    setDeleteConfirmVisible(true);
  }

  async function doDelete() {
    if (!deleteTarget) return;
    setDeleteConfirmVisible(false);
    try {
      await FileSystem.deleteAsync(deleteTarget.uri, { idempotent: true });
      showAlert("Deleted", `Backup deleted: ${deleteTarget.fileName}`, "success");
      await loadBackups();
    } catch (e: any) {
      showAlert("Delete failed", e?.message ?? String(e), "danger");
    }
  }

  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
          <Feather name="x" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Auto Backups</Text>
        <View style={{ width: 80 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        {loading && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>Loading backups...</Text>
          </View>
        )}

        {!loading && backups.length === 0 && (
          <View style={styles.emptyState}>
            <Feather name="folder" size={40} color={theme.muted} style={{ marginBottom: 10 }} />
            <Text style={styles.emptyTitle}>No auto backups yet</Text>
            <Text style={styles.emptySub}>
              Enable auto backup in Settings to create daily backups at 2:00 AM.
            </Text>
          </View>
        )}

        {!loading && backups.length > 0 && (
          <View style={styles.list}>
            {backups.map((backup, idx) => {
              const days = daysOld(backup.date);
              const showWarning = days >= 2;

              return (
                <View key={backup.uri} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.tabInactiveBg, alignItems: "center", justifyContent: "center", marginRight: 12 }}>
                      <Feather name="file-text" size={18} color={theme.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{formatDate(backup.date)}</Text>
                      <Text style={styles.cardSub}>
                        {fmt(backup.size)} · {days === 0 ? "Today" : days === 1 ? "1 day old" : `${days} days old`}
                      </Text>
                    </View>
                  </View>

                  {showWarning && (
                    <View style={styles.warningBanner}>
                      <Feather name="alert-triangle" size={13} color="#F87171" style={{ marginRight: 6 }} />
                      <Text style={styles.warningText}>
                        {days} days old — will lose {days} days if restored
                      </Text>
                    </View>
                  )}

                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={() => openRestoreModal(backup)}
                      style={({ pressed }) => [
                        styles.actionBtn,
                        styles.restoreBtn,
                        pressed && { opacity: 0.75 }
                      ]}
                    >
                      <Text style={styles.restoreBtnText}>Restore</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => openDeleteConfirm(backup)}
                      style={({ pressed }) => [
                        styles.actionBtn,
                        styles.deleteBtn,
                        pressed && { opacity: 0.75 }
                      ]}
                    >
                      <Text style={styles.deleteBtnText}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ══ RESTORE MODAL ══ */}
      <Modal
        visible={restoreModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => !restoreBusy && setRestoreModalVisible(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !restoreBusy && setRestoreModalVisible(false)}
        >
          <Pressable
            style={[styles.modalSheet, { paddingBottom: insets.bottom + 20 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHandle} />
            <ScrollView
              contentContainerStyle={{ padding: 20 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <Feather name="alert-triangle" size={20} color={theme.danger} />
                <Text style={styles.modalTitle}>Restore Backup</Text>
              </View>
              <Text style={styles.modalSub}>
                This will replace all products, sales, and customers. Your current data will be backed up first.
              </Text>

              {previewLoading && (
                <View style={styles.backupInfo}>
                  <Text style={styles.backupInfoValue}>Loading backup details...</Text>
                </View>
              )}

              {!previewLoading && backupPreview && (
                <View style={styles.backupInfo}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
                    <Feather name="file-text" size={14} color={theme.primary} />
                    <Text style={styles.previewTitle}>Backup Preview</Text>
                  </View>
                  
                  <Text style={styles.backupInfoLabel}>Created:</Text>
                  <Text style={styles.backupInfoValue}>
                    {new Date(backupPreview.date).toLocaleString("en-PH", {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit"
                    })}
                  </Text>

                  <Text style={styles.backupInfoLabel}>Contents:</Text>
                  <Text style={styles.backupInfoValue}>
                    • {backupPreview.productCount} products{"\n"}
                    • {backupPreview.transactionCount} transactions{"\n"}
                    • {backupPreview.customerCount} customers{"\n"}
                    • Total sales: {money(backupPreview.totalSalesCents)}
                  </Text>

                  {backupPreview.lastTransaction && (
                    <>
                      <Text style={styles.backupInfoLabel}>Last sale:</Text>
                      <Text style={styles.backupInfoValue}>
                        {new Date(backupPreview.lastTransaction).toLocaleString("en-PH", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit"
                        })}
                      </Text>
                    </>
                  )}
                </View>
              )}

              {selectedBackup && daysOld(selectedBackup.date) >= 1 && (
                <View style={styles.backupInfo}>
                  <View style={styles.lossWarning}>
                    <Text style={styles.lossWarningText}>
                      YOU WILL LOSE:{"\n"}
                      • {daysOld(selectedBackup.date)} days of sales data{"\n"}
                      • All transactions after {selectedBackup.date.toLocaleDateString("en-PH")}{"\n"}
                      • Customer payments after this date{"\n"}
                      • Inventory changes after this date
                    </Text>
                  </View>
                  <View style={styles.safetyNote}>
                    <Text style={styles.safetyNoteText}>
                      Your current data will be backed up before restore.{"\n"}
                      You can undo by restoring that backup.
                    </Text>
                  </View>
                </View>
              )}

              <Text style={styles.fieldLabel}>OWNER PIN</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={restorePin}
                  onChangeText={setRestorePin}
                  placeholder="4-digit PIN"
                  placeholderTextColor={theme.muted}
                  keyboardType="number-pad"
                  secureTextEntry
                  style={styles.inputText}
                />
              </View>

              <View style={{ gap: 10, marginTop: 16 }}>
                <Pressable
                  onPress={doRestore}
                  disabled={restoreBusy || restorePin.length === 0}
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.modalBtnDanger,
                    (restoreBusy || restorePin.length === 0) && { opacity: 0.4 },
                    pressed && { opacity: 0.75 }
                  ]}
                >
                  <Text style={styles.modalBtnTextDanger}>
                    {restoreBusy ? "Restoring…" : "Restore Now"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => !restoreBusy && setRestoreModalVisible(false)}
                  disabled={restoreBusy}
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.modalBtnSecondary,
                    pressed && { opacity: 0.75 }
                  ]}
                >
                  <Text style={styles.modalBtnTextSecondary}>Cancel</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ══ DELETE CONFIRMATION ══ */}
      <ThemedConfirm
        visible={deleteConfirmVisible}
        title="Delete Backup"
        message={`Delete backup from ${deleteTarget?.fileName ?? ""}?\n\nThis cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={doDelete}
        onCancel={() => setDeleteConfirmVisible(false)}
      />

      {/* ══ THEMED ALERT ══ */}
      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        onConfirm={hideAlert}
      />
    </View>
  );
}

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    backBtn: { width: 80 },
    backText: { color: theme.sub, fontWeight: "700", fontSize: 14 },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    scroll: { paddingTop: 14, paddingBottom: 40 },

    emptyState: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 80,
      paddingHorizontal: 40,
    },
    emptyIcon: { fontSize: 60, marginBottom: 16 },
    emptyTitle: {
      color: theme.text,
      fontSize: 18,
      fontWeight: "900",
      marginBottom: 8,
      textAlign: "center",
    },
    emptySub: {
      color: theme.sub,
      fontSize: 14,
      textAlign: "center",
      lineHeight: 20,
    },
    emptyText: {
      color: theme.muted,
      fontSize: 15,
    },

    list: { gap: 12, paddingHorizontal: theme.pad },

    card: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    cardHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginBottom: 12,
    },
    cardIcon: { fontSize: 28 },
    cardTitle: {
      color: theme.text,
      fontSize: 15,
      fontWeight: "700",
    },
    cardSub: {
      color: theme.muted,
      fontSize: 12,
      marginTop: 2,
    },

    warningBanner: {
      backgroundColor: theme.warn + "11",
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.warn + "33",
      padding: 10,
      marginBottom: 12,
    },
    warningText: {
      color: theme.warn,
      fontSize: 12,
      fontWeight: "700",
    },

    cardActions: {
      flexDirection: "row",
      gap: 8,
    },
    actionBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: "center",
      borderWidth: 1.5,
    },
    restoreBtn: {
      backgroundColor: theme.primary + "18",
      borderColor: theme.primary + "55",
    },
    restoreBtnText: {
      color: theme.primary,
      fontSize: 14,
      fontWeight: "800",
    },
    deleteBtn: {
      backgroundColor: theme.danger + "11",
      borderColor: theme.danger + "33",
    },
    deleteBtnText: {
      color: theme.danger,
      fontSize: 14,
      fontWeight: "800",
    },

    modalOverlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    modalSheet: {
      backgroundColor: theme.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: theme.border,
      maxHeight: "90%",
    },
    modalHandle: {
      alignSelf: "center",
      width: 44,
      height: 4,
      borderRadius: 99,
      backgroundColor: theme.border,
      marginTop: 12,
      marginBottom: 4,
    },
    modalTitle: {
      color: theme.text,
      fontSize: 18,
      fontWeight: "900",
      marginBottom: 6,
    },
    modalSub: {
      color: theme.sub,
      fontSize: 13,
      marginBottom: 16,
      lineHeight: 18,
    },

    backupInfo: {
      backgroundColor: theme.bg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      marginBottom: 12,
    },
    previewTitle: {
      color: theme.text,
      fontSize: 15,
      fontWeight: "800",
      marginBottom: 8,
    },
    backupInfoLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      marginTop: 8,
    },
    backupInfoValue: {
      color: theme.text,
      fontSize: 13,
      fontWeight: "600",
      marginTop: 2,
      lineHeight: 18,
    },

    lossWarning: {
      backgroundColor: theme.danger + "11",
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.danger + "33",
      padding: 10,
      marginBottom: 8,
    },
    lossWarningText: {
      color: theme.danger,
      fontSize: 12,
      fontWeight: "700",
      lineHeight: 17,
    },
    safetyNote: {
      backgroundColor: theme.primary + "11",
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.primary + "33",
      padding: 10,
    },
    safetyNoteText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: "700",
      lineHeight: 17,
    },

    fieldLabel: {
      color: theme.sub,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1,
      marginTop: 8,
      marginBottom: 6,
    },
    inputBox: {
      backgroundColor: theme.tabInactiveBg,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    inputText: {
      color: theme.text,
      fontSize: 15,
      fontWeight: "600",
    },

    modalBtn: {
      paddingVertical: 15,
      borderRadius: 12,
      borderWidth: 1.5,
      alignItems: "center",
    },
    modalBtnDanger: {
      backgroundColor: theme.danger + "18",
      borderColor: theme.danger + "55",
    },
    modalBtnTextDanger: {
      color: theme.danger,
      fontWeight: "800",
      fontSize: 15,
    },
    modalBtnSecondary: {
      backgroundColor: theme.tabInactiveBg,
      borderColor: theme.border,
    },
    modalBtnTextSecondary: {
      color: theme.text,
      fontWeight: "800",
      fontSize: 15,
    },
  });
};
