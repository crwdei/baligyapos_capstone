import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { ScrollView, TextInput } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { listActiveProducts, ProductRow } from "../../src/infra/productRepo";
import { addPurchasesBatch } from "../../src/infra/purchaseRepo";
import { getPreloadedProducts } from "../../src/services/appPreloadService";
import { isDayClosed, isTodayClosed } from "../../src/services/dailyClosingService";
import { ThemedAlert, ThemedConfirm } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Types ────────────────────────────────────────────────────

type CartItem = {
  key: string; // unique per row (product id + timestamp)
  product: ProductRow;
  qty: string;
  costPerUnit: string;
  totalCents: number;
};

// ─── Helpers ─────────────────────────────────────────────────

function areProductsEqual(a: ProductRow[], b: ProductRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = b[i];
    if (
      p1.id !== p2.id ||
      p1.name !== p2.name ||
      p1.selling_price_cents !== p2.selling_price_cents ||
      p1.cost_price_cents !== p2.cost_price_cents ||
      p1.current_stock !== p2.current_stock ||
      p1.category !== p2.category ||
      p1.unit !== p2.unit ||
      p1.is_active !== p2.is_active
    ) {
      return false;
    }
  }
  return true;
}

function parsePesos(val: string): number {
  const cleaned = val.trim().replace(/,/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

function money(cents: number) {
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, "0");
  return `₱${pesos.toLocaleString("en-US")}.${c}`;
}

function getTodayString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function normalize(s: string) {
  return s.trim().toLowerCase();
}

function calcItemTotal(qty: string, costPerUnit: string): number {
  const q = Number(qty.trim().replace(/,/g, "")) || 0;
  const c = parsePesos(costPerUnit);
  if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(c) || c < 0) return 0;
  return Math.round(q * c);
}

// ─── Product Picker Modal ─────────────────────────────────────

function ProductPickerModal({
  visible,
  products,
  onSelect,
  onClose,
}: {
  visible: boolean;
  products: ProductRow[];
  onSelect: (p: ProductRow) => void;
  onClose: () => void;
}) {
  const {
    theme: theme
  } = useTheme();

  const pickerStyles = usePickerStyles();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const insets = useSafeAreaInsets();

  const searchIndex = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of products) {
      map.set(p.id, (p.name || "").toLowerCase());
    }
    return map;
  }, [products]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      const name = searchIndex.get(p.id) ?? p.name.toLowerCase();
      return name.includes(q);
    });
  }, [products, deferredSearch, searchIndex]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {visible && (
        <View style={{ flex: 1, backgroundColor: theme.bg, paddingTop: insets.top }}>
          <View style={pickerStyles.header}>
            <Text style={pickerStyles.title}>Select Product</Text>
            <Pressable onPress={onClose} style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
              <Text style={{ color: theme.sub, fontWeight: "700", fontSize: 15 }}>Cancel</Text>
            </Pressable>
          </View>

          <View style={pickerStyles.searchBar}>
            <Feather name="search" size={16} color={theme.muted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search products…"
              placeholderTextColor={theme.muted}
              style={pickerStyles.searchInput}
              autoFocus
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch("")} hitSlop={10}>
                <Feather name="x" size={16} color={theme.sub} />
              </Pressable>
            )}
          </View>

          <FlatList
            data={filtered}
            keyExtractor={(x) => String(x.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 40 }}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => { onSelect(item); setSearch(""); }}
                style={({ pressed }) => [pickerStyles.row, pressed && { opacity: 0.7 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={pickerStyles.rowName}>{item.name}</Text>
                  <Text style={pickerStyles.rowMeta}>
                    {item.unit}
                    {item.track_stock ? ` • stock: ${item.current_stock}` : ""}
                    {item.category ? ` • ${item.category}` : ""}
                  </Text>
                  {item.cost_price_cents && item.cost_price_cents > 0 && (
                    <Text style={pickerStyles.rowCost}>Cost: {money(item.cost_price_cents)}</Text>
                  )}
                </View>
                <Text style={pickerStyles.rowPrice}>{money(item.selling_price_cents)}</Text>
              </Pressable>
            )}
            ListEmptyComponent={
              <View style={{ alignItems: "center", paddingTop: 60 }}>
                <Feather name="box" size={32} color={theme.muted} />
                <Text style={{ color: theme.sub, marginTop: 10, fontWeight: "700" }}>No products found</Text>
              </View>
            }
          />
        </View>
      )}
    </Modal>
  );
}

// ─── Cart Item Row ────────────────────────────────────────────

function CartItemRow({
  item,
  onRemove,
  onEdit,
}: {
  item: CartItem;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const {
    theme: theme
  } = useTheme();

  const pickerStyles = usePickerStyles();
  const cartStyles = useCartStyles();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onEdit}
      style={({ pressed }) => [cartStyles.row, pressed && { backgroundColor: theme.bg }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={cartStyles.name} numberOfLines={1}>{item.product.name}</Text>
        <Text style={cartStyles.meta}>
          {item.qty} {item.product.unit} × {money(parsePesos(item.costPerUnit))}/{item.product.unit}
        </Text>
        {item.product.track_stock === 1 && (
          <Text style={cartStyles.stockHint}>
            New stock: {item.product.current_stock + parseFloat(item.qty)}
          </Text>
        )}
      </View>
      <Text style={cartStyles.total}>{money(item.totalCents)}</Text>
      <Pressable
        onPress={onRemove}
        hitSlop={10}
        style={({ pressed }) => [cartStyles.removeBtn, pressed && { opacity: 0.6 }]}
      >
        <Feather name="x" size={14} color={theme.sub} />
      </Pressable>
    </Pressable>
  );
}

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
    const costPerUnit = totalQty > 0 && validCost >= 0 ? validCost / totalQty : 0;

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

// ─── Main Screen ──────────────────────────────────────────────

export default function AddPurchaseScreen() {
  const {
    theme: theme
  } = useTheme();

  const pickerStyles = usePickerStyles();
  const cartStyles = useCartStyles();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [products, setProducts] = useState<ProductRow[]>(() => getPreloadedProducts());
  const productsRef = useRef(products);
  productsRef.current = products;

  const [pickerVisible, setPickerVisible] = useState(false);
  const [packCalculatorVisible, setPackCalculatorVisible] = useState(false);

  // ── Cart (list of added items) ──
  const [cartItems, setCartItems] = useState<CartItem[]>([]);

  // ── Draft (current item being built) ──
  const [draftProduct, setDraftProduct] = useState<ProductRow | null>(null);
  const [draftQty, setDraftQty] = useState("");
  const [draftCost, setDraftCost] = useState("");
  const [showDatePicker, setShowDatePicker] = useState(false);

  // ── Session-level fields ──
  const [otherCosts, setOtherCosts] = useState("");
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(getTodayString());
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Error modal
  const [errorModalVisible, setErrorModalVisible] = useState(false);
  const [errorModalTitle, setErrorModalTitle] = useState("");
  const [errorModalMessage, setErrorModalMessage] = useState("");

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const timer = setTimeout(() => {
        getDb()
          .then((db) => listActiveProducts(db))
          .then((rows) => {
            if (alive && !areProductsEqual(productsRef.current, rows)) {
              setProducts(rows);
            }
          })
          .catch((e) => console.warn("[AddPurchase] load products failed:", e));
      }, 350);
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [])
  );

  // ── Error modal helper ──
  function showError(title: string, message: string) {
    setErrorModalTitle(title);
    setErrorModalMessage(message);
    setErrorModalVisible(true);
  }

  // ── Computed ──
  const draftSubtotal = useMemo(() => calcItemTotal(draftQty, draftCost), [draftQty, draftCost]);
  const otherCostsCents = useMemo(() => parsePesos(otherCosts), [otherCosts]);
  const cartSubtotal = useMemo(() => cartItems.reduce((s, i) => s + i.totalCents, 0), [cartItems]);
  const grandTotal = cartSubtotal + (Number.isFinite(otherCostsCents) && otherCostsCents >= 0 ? otherCostsCents : 0);

  // ── Add draft item to cart ──
  function handleAddToCart() {
    if (!draftProduct) {
      showError("Missing Product", "Please select a product.");
      return;
    }
    const qtyNum = Number(draftQty.trim().replace(/,/g, ""));
    if (!draftQty.trim() || !Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > 1_000_000) {
      showError("Invalid Qty", "Please enter a valid quantity greater than 0.");
      return;
    }
    const costCents = parsePesos(draftCost);
    if (!draftCost.trim() || !Number.isFinite(costCents) || costCents <= 0 || costCents > 1_000_000_000) {
      showError("Invalid Cost", "Please enter a valid cost per unit greater than 0.");
      return;
    }

    const totalCents = Math.round(qtyNum * costCents);
    if (!Number.isFinite(totalCents) || totalCents <= 0 || totalCents > 1_000_000_000) {
      showError("Invalid Total", "Item total exceeds supported limit.");
      return;
    }

    const newItem: CartItem = {
      key: `${draftProduct.id}-${Date.now()}`,
      product: draftProduct,
      qty: String(qtyNum),
      costPerUnit: (costCents / 100).toFixed(2),
      totalCents,
    };

    setCartItems((prev) => [...prev, newItem]);

    // Reset draft fields
    setDraftProduct(null);
    setDraftQty("");
    setDraftCost("");
  }

  function handleRemoveCartItem(key: string) {
    setCartItems((prev) => prev.filter((i) => i.key !== key));
  }

  function handleEditCartItem(item: CartItem) {
    // Load it back into the Add Item form
    setDraftProduct(item.product);
    setDraftQty(item.qty);
    setDraftCost(item.costPerUnit);
    // Remove it from the cart list so they can modify and re-add it
    setCartItems((prev) => prev.filter((i) => i.key !== item.key));
  }

  // ── Save all cart items ──
  async function handleSave() {
    if (savingRef.current || saving) return;
    if (cartItems.length === 0) {
      showError("Empty Cart", "Add at least one product before confirming.");
      return;
    }
    if (!Number.isFinite(otherCostsCents) || otherCostsCents < 0 || otherCostsCents > 1_000_000_000) {
      showError("Invalid Other Costs", "Other costs must be a valid non-negative amount.");
      return;
    }
    // Validate date format and actual date validity
    const dateMatch = purchaseDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) {
      showError("Invalid Date", "Date must be in YYYY-MM-DD format.");
      return;
    }
    const y = Number(dateMatch[1]);
    const m = Number(dateMatch[2]);
    const d = Number(dateMatch[3]);
    const dateObj = new Date(y, m - 1, d);
    if (
      isNaN(dateObj.getTime()) ||
      dateObj.getFullYear() !== y ||
      dateObj.getMonth() + 1 !== m ||
      dateObj.getDate() !== d
    ) {
      showError("Invalid Date", "Please enter a valid date (e.g., 2024-01-15).");
      return;
    }

    const batchItems = [];
    const baseOther = Math.floor(otherCostsCents / cartItems.length);
    const remainderOther = otherCostsCents - baseOther * cartItems.length;

    for (let i = 0; i < cartItems.length; i++) {
      const ci = cartItems[i];
      const qtyNum = Number(ci.qty.trim().replace(/,/g, ""));
      const costPerUnitCents = parsePesos(ci.costPerUnit);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(costPerUnitCents) || costPerUnitCents <= 0) {
        showError("Invalid Item", `Check quantity and cost for "${ci.product.name}".`);
        return;
      }
      const itemOther = baseOther + (i < remainderOther ? 1 : 0);
      batchItems.push({
        product_id: ci.product.id,
        product_name: ci.product.name,
        qty: qtyNum,
        unit: ci.product.unit,
        cost_per_unit_cents: costPerUnitCents,
        total_cost_cents: ci.totalCents,
        other_costs_cents: itemOther,
        grand_total_cents: ci.totalCents + itemOther,
        supplier: supplier || null,
        purchase_date: purchaseDate,
        notes: notes || null,
      });
    }

    savingRef.current = true;
    setSaving(true);
    let didNavigate = false;
    try {
      const db = await getDb();
      if ((await isDayClosed(db, purchaseDate)) || (await isTodayClosed(db))) {
        showError("Day is Closed", "Cannot record purchases after the day has been closed (Z-Reading completed).");
        return;
      }

      await addPurchasesBatch(db, batchItems);
      didNavigate = true;
      router.back();
    } catch (e: any) {
      showError("Error", e?.message ?? "Something went wrong.");
    } finally {
      if (!didNavigate) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  return (
    <>
      <ProductPickerModal
        visible={pickerVisible}
        products={products}
        onSelect={(p) => {
          setDraftProduct(p);
          setPickerVisible(false);
          // Auto-fill cost from product's cost_price_cents
          if (p.cost_price_cents && p.cost_price_cents > 0) {
            setDraftCost((p.cost_price_cents / 100).toFixed(2));
          }
        }}
        onClose={() => setPickerVisible(false)}
      />

      <PackCalculatorModal
        visible={packCalculatorVisible}
        productName={draftProduct?.name || ""}
        unit={draftProduct?.unit || "pc"}
        onApply={(qty, cost) => {
          setDraftQty(qty);
          setDraftCost(cost);
        }}
        onClose={() => setPackCalculatorVisible(false)}
      />

      {/* Date picker - outside KeyboardAvoidingView for Android */}
      {showDatePicker && (() => {
        const d = new Date(`${purchaseDate}T00:00:00`);
        const now = new Date();
        return (
          <DateTimePicker
            value={isNaN(d.getTime()) ? now : d}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            maximumDate={new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)}
            onChange={(_, date) => {
              setShowDatePicker(false);
              if (date) setPurchaseDate(getTodayString(date));
            }}
          />
        );
      })()}

      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: theme.bg }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* ── Header ── */}
        <View style={[styles.header, { paddingTop: insets.top }]}>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          >
            <Feather name="arrow-left" size={20} color={theme.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Record Kompra</Text>
          <View style={{ width: 60 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >

          {/* ════════════════════════════════════════
              SECTION 1 — Add item to cart
          ════════════════════════════════════════ */}
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>ADD ITEM</Text>

            {/* Product picker */}
            <Text style={styles.fieldLabel}>PRODUCT</Text>
            <Pressable
              onPress={() => setPickerVisible(true)}
              style={({ pressed }) => [styles.pickerBtn, pressed && { opacity: 0.75 }]}
            >
              {draftProduct ? (
                <View style={{ flex: 1 }}>
                  <Text style={styles.pickerBtnSelected}>{draftProduct.name}</Text>
                  <Text style={styles.pickerBtnSub}>
                    {draftProduct.unit}
                    {draftProduct.track_stock ? ` • current stock: ${draftProduct.current_stock}` : ""}
                  </Text>
                </View>
              ) : (
                <Text style={styles.pickerBtnPlaceholder}>Tap to select product…</Text>
              )}
              <Text style={{ color: theme.muted, fontSize: 18 }}>›</Text>
            </Pressable>

            {draftProduct && (
              <Pressable
                onPress={() => setPackCalculatorVisible(true)}
                style={({ pressed }) => [{
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  backgroundColor: theme.panel,
                  alignSelf: "flex-start",
                  borderWidth: 1,
                  borderColor: theme.border,
                  marginTop: -6,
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
            )}

            {/* Qty + Cost */}
            <View style={styles.row2col}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>
                  QTY {draftProduct ? `(${draftProduct.unit})` : ""}
                </Text>
                <View style={styles.inputBox}>
                  <TextInput
                    style={styles.inputText}
                    value={draftQty}
                    onChangeText={setDraftQty}
                    placeholder="0"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>COST / UNIT (₱)</Text>
                <View style={styles.inputBox}>
                  <Text style={styles.pesoSign}>₱</Text>
                  <TextInput
                    style={styles.inputText}
                    value={draftCost}
                    onChangeText={setDraftCost}
                    placeholder="0.00"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
            </View>

            {/* Draft subtotal */}
            {(draftProduct || draftQty || draftCost) ? (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Item subtotal</Text>
                <Text style={styles.totalValue}>{money(draftSubtotal)}</Text>
              </View>
            ) : null}

            {/* Add to cart button */}
            <Pressable
              onPress={handleAddToCart}
              style={({ pressed }) => [styles.addToCartBtn, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.addToCartBtnText}>+ Add to List</Text>
            </Pressable>
          </View>

          {/* ════════════════════════════════════════
              SECTION 2 — Cart
          ════════════════════════════════════════ */}
          {cartItems.length > 0 && (
            <View style={[styles.sectionBox, { marginTop: 16 }]}>
              <Text style={styles.sectionTitle}>
                ITEMS TO PURCHASE ({cartItems.length})
              </Text>

              {cartItems.map((ci) => (
                <CartItemRow
                  key={ci.key}
                  item={ci}
                  onEdit={() => handleEditCartItem(ci)}
                  onRemove={() => handleRemoveCartItem(ci.key)}
                />
              ))}

              {/* Cart subtotal */}
              <View style={[styles.totalRow, { marginTop: 8 }]}>
                <Text style={styles.totalLabel}>Items subtotal</Text>
                <Text style={styles.totalValue}>{money(cartSubtotal)}</Text>
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════
              SECTION 3 — Session details
          ════════════════════════════════════════ */}
          <View style={[styles.sectionBox, { marginTop: 16 }]}>
            <Text style={styles.sectionTitle}>SESSION DETAILS</Text>

            {/* Other costs */}
            <Text style={styles.fieldLabel}>
              OTHER COSTS <Text style={styles.optional}>(gas, fare, etc — optional)</Text>
            </Text>
            <View style={styles.inputBox}>
              <Text style={styles.pesoSign}>₱</Text>
              <TextInput
                style={styles.inputText}
                value={otherCosts}
                onChangeText={setOtherCosts}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
              />
            </View>

            {/* Grand total */}
            <View style={[styles.totalRow, styles.grandTotalRow]}>
              <Text style={[styles.totalLabel, { color: theme.text, fontWeight: "900" }]}>
                Grand Total
              </Text>
              <Text style={[styles.totalValue, { color: theme.primary, fontSize: 22 }]}>
                {money(grandTotal)}
              </Text>
            </View>

            {/* Supplier */}
            <Text style={[styles.fieldLabel, { marginTop: 20 }]}>
              SUPPLIER <Text style={styles.optional}>(optional)</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={supplier}
              onChangeText={setSupplier}
              placeholder="e.g. SM Grocery, Lola Nena"
              placeholderTextColor={theme.muted}
            />

            {/* Date */}
            <Text style={[styles.fieldLabel, { marginTop: 16 }]}>DATE</Text>
            <Pressable
              onPress={() => setShowDatePicker(true)}
              style={({ pressed }) => [styles.textInput, pressed && { opacity: 0.7 }]}
            >
              <Text style={{ color: theme.text, fontWeight: "700" }}>
                {purchaseDate.split('-').reverse().join('/')}
              </Text>
            </Pressable>

            {/* Notes */}
            <Text style={[styles.fieldLabel, { marginTop: 16 }]}>
              NOTES <Text style={styles.optional}>(optional)</Text>
            </Text>
            <TextInput
              style={[styles.textInput, { minHeight: 80, textAlignVertical: "top" }]}
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Bought from palengke, price went up"
              placeholderTextColor={theme.muted}
              multiline
              numberOfLines={3}
            />
          </View>

          {/* ── Confirm ── */}
          <Pressable
            onPress={handleSave}
            disabled={saving || cartItems.length === 0}
            style={({ pressed }) => [
              styles.saveBtn,
              (pressed || saving || cartItems.length === 0) && { opacity: 0.5 },
            ]}
          >
            <Text style={styles.saveBtnText}>
              {saving
                ? "Saving…"
                : cartItems.length === 0
                ? "Add items above first"
                : `Confirm Kompra (${cartItems.length} item${cartItems.length > 1 ? "s" : ""})`}
            </Text>
          </Pressable>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
      
      {/* ══ ERROR MODAL ══ */}
      <ThemedAlert
        visible={errorModalVisible}
        title={errorModalTitle}
        message={errorModalMessage}
        confirmLabel="OK"
        onConfirm={() => setErrorModalVisible(false)}
        tone="danger"
      />
    </>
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
    },
    optional: { color: theme.muted, fontWeight: "400", letterSpacing: 0 },

    pickerBtn: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 16,
      paddingVertical: 14,
      marginBottom: 16,
      gap: 8,
    },
    pickerBtnPlaceholder: { color: theme.muted, fontSize: 15, flex: 1 },
    pickerBtnSelected: { color: theme.text, fontSize: 15, fontWeight: "800" },
    pickerBtnSub: { color: theme.sub, fontSize: 12, marginTop: 2 },

    row2col: { flexDirection: "row", gap: 12, marginBottom: 4 },

    inputBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
      marginBottom: 8,
    },
    pesoSign: { color: theme.sub, fontSize: 18, fontWeight: "700", marginRight: 4 },
    inputText: {
      flex: 1,
      color: theme.text,
      fontSize: 20,
      fontWeight: "800",
      paddingVertical: 14,
    },

    textInput: {
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
      fontSize: 15,
      paddingHorizontal: 14,
      paddingVertical: 14,
      marginBottom: 4,
    },

    totalRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 8,
      paddingHorizontal: 4,
    },
    grandTotalRow: {
      backgroundColor: theme.bg,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.primary + "44",
      paddingHorizontal: 16,
      marginTop: 8,
    },
    totalLabel: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    totalValue: { color: theme.text, fontSize: 18, fontWeight: "900" },

    addToCartBtn: {
      backgroundColor: theme.primary + "22",
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.primary + "55",
      paddingVertical: 14,
      alignItems: "center",
      marginTop: 8,
    },
    addToCartBtnText: { color: theme.primary, fontSize: 15, fontWeight: "900" },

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

// ─── Cart item row styles ─────────────────────────────────────

const useCartStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      gap: 10,
    },
    name: { color: theme.text, fontSize: 14, fontWeight: "800" },
    meta: { color: theme.sub, fontSize: 12, marginTop: 2 },
    total: { color: theme.primary, fontSize: 14, fontWeight: "900" },
    stockHint: { color: theme.primary, fontSize: 11, marginTop: 4, fontWeight: "600" },
    removeBtn: {
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    removeBtnText: { color: theme.danger, fontSize: 14, fontWeight: "900" },
  });
};

// ─── Picker styles ───────────────────────────────────────────

const usePickerStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    title: { color: theme.text, fontSize: 17, fontWeight: "900" },
    searchBar: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 12,
      margin: theme.pad,
      gap: 8,
    },
    searchInput: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600" },
    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: theme.pad,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      gap: 12,
    },
    rowName: { color: theme.text, fontSize: 15, fontWeight: "800" },
    rowMeta: { color: theme.sub, fontSize: 12, marginTop: 2 },
    rowCost: { color: theme.muted, fontSize: 11, marginTop: 2, fontStyle: "italic" },
    rowPrice: { color: theme.primary, fontWeight: "900", fontSize: 15 },
  });
};