// app/purchase/edit.tsx
import DateTimePicker from "@react-native-community/datetimepicker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { deletePurchase, getPurchaseById, updatePurchase } from "../../src/infra/purchaseRepo";
import { ThemedAlert, ThemedConfirm, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Helpers ─────────────────────────────────────────────────

function money(cents: number) {
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, "0");
  return `₱${pesos.toLocaleString("en-US")}.${c}`;
}

function formatDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[parseInt(m) - 1]} ${parseInt(d)}, ${y}`;
}

function getDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ─── Main Screen ──────────────────────────────────────────────

// ─── Pack Splitter / Calculator Modal ────────────────────────

function PackCalculatorModal({
  visible,
  onApply,
  onClose,
  productName,
  unit,
}: {
  visible: boolean;
  onApply: (qty: string, cost: string) => void;
  onClose: () => void;
  productName: string;
  unit: string;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();

  const [packs, setPacks] = useState("");
  const [pcsPerPack, setPcsPerPack] = useState("");
  const [totalCost, setTotalCost] = useState("");

  // Clean values on open/close
  useEffect(() => {
    if (visible) {
      setPacks("");
      setPcsPerPack("");
      setTotalCost("");
    }
  }, [visible]);

  const computed = useMemo(() => {
    const p = Number(packs.trim().replace(/,/g, ""));
    const items = Number(pcsPerPack.trim().replace(/,/g, ""));
    const cost = Number(totalCost.trim().replace(/,/g, ""));

    const validP = Number.isFinite(p) && p > 0 ? p : 0;
    const validItems = Number.isFinite(items) && items > 0 ? items : 0;
    const validCost = Number.isFinite(cost) && cost >= 0 ? cost : 0;

    const totalQtyRaw = validP * validItems;
    const totalQty = Number.isFinite(totalQtyRaw) ? parseFloat(totalQtyRaw.toFixed(4)) : 0;
    const costPerUnit = totalQty > 0 && validCost >= 0 ? totalCost.trim() ? validCost / totalQty : 0 : 0;

    return {
      totalQty,
      costPerUnit,
    };
  }, [packs, pcsPerPack, totalCost]);

  const handleApply = () => {
    if (!Number.isFinite(computed.totalQty) || computed.totalQty <= 0) return;
    if (!Number.isFinite(computed.costPerUnit) || computed.costPerUnit < 0) return;
    onApply(computed.totalQty.toString(), computed.costPerUnit.toFixed(2));
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible && (
        <Pressable style={modalStyles.backdrop} onPress={onClose}>
          <View style={modalStyles.centeredView}>
            <Pressable style={[modalStyles.modalView, { backgroundColor: theme.panel, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Feather name="package" size={18} color={theme.primary} />
                <Text style={[modalStyles.title, { color: theme.text }]}>Pack Calculator</Text>
              </View>
              <Text style={[modalStyles.subtitle, { color: theme.sub }]}>
                Convert bulk purchase of <Text style={{ fontWeight: "700" }}>{productName}</Text> into individual <Text style={{ fontWeight: "700" }}>{unit}</Text>
              </Text>

              {/* Field: Packs */}
              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Packs / Boxes Purchased</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={packs}
                  onChangeText={setPacks}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 2"
                  placeholderTextColor={theme.muted}
                  style={styles.inputText}
                />
              </View>

              {/* Field: Pcs per pack */}
              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>{unit} per Pack / Box</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={pcsPerPack}
                  onChangeText={setPcsPerPack}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 24"
                  placeholderTextColor={theme.muted}
                  style={styles.inputText}
                />
              </View>

              {/* Field: Total Cost */}
              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Total Cost for All Packs (₱)</Text>
              <View style={styles.inputBox}>
                <Text style={styles.pesoSign}>₱</Text>
                <TextInput
                  value={totalCost}
                  onChangeText={setTotalCost}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={theme.muted}
                  style={styles.inputText}
                />
              </View>

              {/* Preview Box */}
              {computed.totalQty > 0 ? (
                <View style={[modalStyles.previewBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={{ color: theme.text, fontSize: 13, fontWeight: "700" }}>Calculated Results:</Text>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
                    <Text style={{ color: theme.sub, fontSize: 12 }}>Total Quantity:</Text>
                    <Text style={{ color: theme.primary, fontSize: 13, fontWeight: "800" }}>
                      {computed.totalQty} {unit}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                    <Text style={{ color: theme.sub, fontSize: 12 }}>Cost / Unit ({unit}):</Text>
                    <Text style={{ color: theme.primary, fontSize: 13, fontWeight: "800" }}>
                      ₱{computed.costPerUnit.toFixed(2)}
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* Actions */}
              <View style={modalStyles.actions}>
                <Pressable
                  onPress={onClose}
                  style={[modalStyles.btn, { backgroundColor: theme.tabInactiveBg }]}
                >
                  <Text style={{ color: theme.text, fontWeight: "600" }}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={handleApply}
                  disabled={computed.totalQty <= 0}
                  style={[
                    modalStyles.btn,
                    { backgroundColor: theme.primary },
                    computed.totalQty <= 0 && { opacity: 0.5 },
                  ]}
                >
                  <Text style={{ color: "#fff", fontWeight: "600" }}>Apply</Text>
                </Pressable>
              </View>
            </Pressable>
          </View>
        </Pressable>
      )}
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  centeredView: {
    width: "90%",
    maxWidth: 400,
    justifyContent: "center",
    alignItems: "center",
  },
  modalView: {
    width: "100%",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  title: {
    fontSize: 18,
    fontWeight: "900",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginBottom: 12,
  },
  previewBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 20,
  },
  btn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
});

export default function EditPurchaseItemScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();
  const params = useLocalSearchParams<{
    id: string;
    productName: string;
    unit: string;
    qty: string;
    costPerUnit: string;
    otherCosts: string;
    supplier: string;
    notes: string;
    purchaseDate: string;
    productId: string;
  }>();

  const [qty, setQty] = useState(params.qty || "");
  const [costPerUnit, setCostPerUnit] = useState(params.costPerUnit || "");
  const [otherCosts, setOtherCosts] = useState(params.otherCosts || "0.00");
  const [supplier, setSupplier] = useState(params.supplier || "");
  const [notes, setNotes] = useState(params.notes || "");
  const [purchaseDate, setPurchaseDate] = useState(params.purchaseDate || getDateString(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [packCalculatorVisible, setPackCalculatorVisible] = useState(false);
  const savingRef = useRef(false);
  const deletingRef = useRef(false);

  const parsedQty = Number(qty.trim().replace(/,/g, ""));
  const qtyNum = Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 0;
  const parsedCost = Number(costPerUnit.trim().replace(/,/g, ""));
  const costPerUnitCents = Number.isFinite(parsedCost) && parsedCost >= 0 ? Math.round(parsedCost * 100) : 0;
  const parsedOther = otherCosts.trim() ? Number(otherCosts.trim().replace(/,/g, "")) : 0;
  const otherCostsCents = Number.isFinite(parsedOther) && parsedOther >= 0 ? Math.round(parsedOther * 100) : 0;
  const totalCostCents = Math.round(qtyNum * costPerUnitCents);
  const grandTotalCents = totalCostCents + otherCostsCents;

  async function handleSave() {
    if (savingRef.current || deletingRef.current || saving || deleting) return;

    const purchaseId = Number(params.id);
    if (!params.id || !Number.isInteger(purchaseId) || purchaseId <= 0) {
      showAlert("Invalid Purchase", "Invalid purchase ID.", "danger");
      return;
    }

    const qtyVal = Number(qty.trim().replace(/,/g, ""));
    const costVal = Number(costPerUnit.trim().replace(/,/g, ""));
    const otherVal = otherCosts.trim() ? Number(otherCosts.trim().replace(/,/g, "")) : 0;

    if (!qty.trim() || !Number.isFinite(qtyVal) || qtyVal <= 0 || qtyVal > 1_000_000) {
      showAlert("Invalid Quantity", "Please enter a valid quantity greater than 0.", "warn");
      return;
    }

    if (!costPerUnit.trim() || !Number.isFinite(costVal) || costVal < 0 || costVal > 10_000_000) {
      showAlert("Invalid Cost", "Please enter a valid non-negative cost per unit.", "warn");
      return;
    }

    if (!Number.isFinite(otherVal) || otherVal < 0 || otherVal > 10_000_000) {
      showAlert("Invalid Other Costs", "Please enter a valid non-negative amount for other costs.", "warn");
      return;
    }

    const dateMatch = purchaseDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) {
      showAlert("Invalid Date", "Date must be in YYYY-MM-DD format.", "warn");
      return;
    }
    const y = Number(dateMatch[1]);
    const m = Number(dateMatch[2]);
    const d = Number(dateMatch[3]);
    const checkDate = new Date(y, m - 1, d);
    if (
      isNaN(checkDate.getTime()) ||
      checkDate.getFullYear() !== y ||
      checkDate.getMonth() + 1 !== m ||
      checkDate.getDate() !== d
    ) {
      showAlert("Invalid Date", "Please select a valid purchase date.", "warn");
      return;
    }

    const nextCostPerUnitCents = Math.round(costVal * 100);
    const nextOtherCostsCents = Math.round(otherVal * 100);
    const nextTotalCostCents = Math.round(qtyVal * nextCostPerUnitCents);
    const nextGrandTotalCents = nextTotalCostCents + nextOtherCostsCents;
    if (
      !Number.isFinite(nextTotalCostCents) ||
      !Number.isFinite(nextGrandTotalCents) ||
      nextGrandTotalCents > 1_000_000_000
    ) {
      showAlert("Invalid Total", "Purchase total exceeds supported limit.", "warn");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let didNavigate = false;

    try {
      const db = await getDb();
      await updatePurchase(db, purchaseId, {
        qty: qtyVal,
        cost_per_unit_cents: nextCostPerUnitCents,
        total_cost_cents: nextTotalCostCents,
        other_costs_cents: nextOtherCostsCents,
        grand_total_cents: nextGrandTotalCents,
        supplier: supplier.trim() || null,
        notes: notes.trim() || null,
        purchase_date: purchaseDate,
      });

      didNavigate = true;
      router.back();
    } catch (e: any) {
      showAlert("Save Failed", e?.message ?? String(e), "danger");
    } finally {
      if (!didNavigate) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  async function handleDelete() {
    if (deletingRef.current || savingRef.current || deleting || saving) return;
    setDeleteConfirmVisible(false);

    const purchaseId = Number(params.id);
    if (!params.id || !Number.isInteger(purchaseId) || purchaseId <= 0) {
      showAlert("Invalid Purchase", "Invalid purchase ID.", "danger");
      return;
    }

    deletingRef.current = true;
    setDeleting(true);
    let didNavigate = false;

    try {
      const db = await getDb();
      await deletePurchase(db, purchaseId);

      didNavigate = true;
      router.back();
    } catch (e: any) {
      showAlert("Delete Failed", e?.message ?? String(e), "danger");
    } finally {
      if (!didNavigate) {
        deletingRef.current = false;
        setDeleting(false);
      }
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={{ flex: 1, paddingTop: insets.top }}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          >
            <Feather name="arrow-left" size={20} color={theme.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Edit Kompra</Text>
          <View style={{ width: 60 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>PRODUCT</Text>
            <Text style={{ color: theme.text, fontSize: 17, fontWeight: "800", marginBottom: 20 }}>
              {params.productName}
            </Text>

            <Text style={styles.fieldLabel}>DATE</Text>
            <Pressable
              onPress={() => setShowDatePicker(true)}
              style={styles.inputBox}
            >
              <Text style={{ color: theme.text, fontWeight: "700", paddingVertical: 14 }}>
                {formatDate(purchaseDate)}
              </Text>
            </Pressable>

            <Text style={styles.fieldLabel}>QTY ({params.unit})</Text>
            <View style={styles.inputBox}>
              <TextInput
                value={qty}
                onChangeText={setQty}
                keyboardType="decimal-pad"
                style={styles.inputText}
                autoFocus
              />
            </View>

            <Pressable
              onPress={() => setPackCalculatorVisible(true)}
              style={({ pressed }) => [{
                alignSelf: "flex-end",
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 8,
                backgroundColor: theme.tabInactiveBg,
                borderWidth: 1,
                borderColor: theme.border,
                marginTop: 6,
                marginBottom: 10,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }, pressed && { opacity: 0.7 }]}
            >
              <Feather name="package" size={13} color={theme.primary} />
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: "700" }}>
                Pack / Bulk Splitter
              </Text>
            </Pressable>

            <Text style={styles.fieldLabel}>COST / UNIT (₱)</Text>
            <View style={styles.inputBox}>
              <Text style={styles.pesoSign}>₱</Text>
              <TextInput
                value={costPerUnit}
                onChangeText={setCostPerUnit}
                keyboardType="decimal-pad"
                style={styles.inputText}
              />
            </View>

            <Text style={styles.fieldLabel}>OTHER COSTS (gas/fare) (₱)</Text>
            <View style={styles.inputBox}>
              <Text style={styles.pesoSign}>₱</Text>
              <TextInput
                value={otherCosts}
                onChangeText={setOtherCosts}
                keyboardType="decimal-pad"
                style={styles.inputText}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
              />
            </View>

            <Text style={styles.fieldLabel}>SUPPLIER</Text>
            <View style={styles.inputBox}>
              <TextInput
                value={supplier}
                onChangeText={setSupplier}
                style={styles.inputText}
                placeholder="Optional"
                placeholderTextColor={theme.muted}
              />
            </View>

            <Text style={styles.fieldLabel}>NOTES</Text>
            <View style={[styles.inputBox, { minHeight: 80 }]}>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                style={[styles.inputText, { minHeight: 60 }]}
                multiline
                placeholder="Optional"
                placeholderTextColor={theme.muted}
              />
            </View>

            <View style={styles.grandTotalRow}>
              <Text style={[styles.totalLabel, { color: theme.text, fontWeight: "900" }]}>
                Grand Total
              </Text>
              <Text style={[styles.totalValue, { color: theme.primary, fontSize: 22 }]}>
                {money(grandTotalCents)}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={handleSave}
            disabled={saving || deleting}
            style={({ pressed }) => [styles.saveBtn, (pressed || saving || deleting) && { opacity: 0.7 }]}
          >
            <Text style={styles.saveBtnText}>{saving ? "Saving…" : "Save Changes"}</Text>
          </Pressable>

          <Pressable
            onPress={() => setDeleteConfirmVisible(true)}
            disabled={saving || deleting}
            style={({ pressed }) => [
              {
                marginTop: 12,
                paddingVertical: 15,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.danger,
                backgroundColor: theme.danger + "18",
                alignItems: "center",
              },
              (pressed || saving || deleting) && { opacity: 0.6 },
            ]}
          >
            <Text style={{ color: theme.danger, fontSize: 15, fontWeight: "800" }}>
              {deleting ? "Deleting…" : "Delete Kompra"}
            </Text>
          </Pressable>

          <View style={{ height: 40 }} />
        </ScrollView>
      </View>

      {/* Date picker */}
      {showDatePicker && (
        <DateTimePicker
          value={(() => {
            const parsed = new Date(`${purchaseDate}T00:00:00`);
            return isNaN(parsed.getTime()) ? new Date() : parsed;
          })()}
          mode="date"
          display={Platform.OS === "ios" ? "spinner" : "default"}
          maximumDate={new Date()}
          onChange={(_, date) => {
            setShowDatePicker(false);
            if (date) setPurchaseDate(getDateString(date));
          }}
        />
      )}

      <PackCalculatorModal
        visible={packCalculatorVisible}
        productName={params.productName || ""}
        unit={params.unit || "pc"}
        onApply={(qty, cost) => {
          setQty(qty);
          setCostPerUnit(cost);
        }}
        onClose={() => setPackCalculatorVisible(false)}
      />

      <ThemedConfirm
        visible={deleteConfirmVisible}
        title="Delete Kompra?"
        message={`Remove "${params.productName || "this purchase"}" on ${formatDate(purchaseDate)}?\n\nStock will be reversed if this product tracks inventory.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmVisible(false)}
      />

      <ThemedAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        tone={alert.tone}
        onConfirm={hideAlert}
      />
    </KeyboardAvoidingView>
  );
}

// ─── Styles ──────────────────────────────────────────────────

const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    header: {
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
    },
    backBtn: { width: 60 },
    backBtnText: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    headerTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 17,
      fontWeight: "900",
      textAlign: "center",
    },

    scroll: { padding: theme.pad },

    sectionBox: {
      backgroundColor: theme.panel,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
    },
    sectionTitle: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 14,
    },

    fieldLabel: {
      color: theme.muted,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 8,
      marginTop: 16,
    },

    inputBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
    },
    pesoSign: { color: theme.sub, fontSize: 18, fontWeight: "700", marginRight: 4 },
    inputText: {
      flex: 1,
      color: theme.text,
      fontSize: 20,
      fontWeight: "800",
      paddingVertical: 14,
    },

    grandTotalRow: {
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.primary + "44",
      paddingHorizontal: 16,
      paddingVertical: 12,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginTop: 20,
    },
    totalLabel: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    totalValue: { color: theme.text, fontSize: 18, fontWeight: "900" },

    saveBtn: {
      backgroundColor: theme.primary,
      borderRadius: theme.radius,
      paddingVertical: 18,
      alignItems: "center",
      marginTop: 24,
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 5,
    },
    saveBtnText: { color: "#fff", fontSize: 16, fontWeight: "900" },
  });
};
