// app/product/[id].tsx
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDb } from "../../src/infra/db";
import {
  applyInventoryMovement,
  deactivateProduct,
  getProductById,
  updateProduct,
} from "../../src/infra/productRepo";
import { recordShrinkage, ShrinkageReason } from "../../src/infra/shrinkageRepo";
import { getPreloadedProducts, getPreloadedSettings } from "../../src/services/appPreloadService";
import {
  BusinessMode,
  getBusinessMode,
  getCategoriesForMode,
  getDefaultCategoriesForMode,
  getUnitsForMode,
} from "../../src/services/businessMode";
import { ThemedAlert, ThemedConfirm, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

export default function ProductDetails() {
  const { theme } = useTheme();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const productId = Number(id);

  const preloaded = useMemo(() => {
    if (!id || !Number.isFinite(productId)) return null;
    return getPreloadedProducts().find((p) => p.id === productId) ?? null;
  }, [productId, id]);

  const [name, setName] = useState(() => preloaded?.name ?? "");
  const [category, setCategory] = useState(() => preloaded?.category ?? "");
  const [price, setPrice] = useState(() => preloaded ? (preloaded.selling_price_cents / 100).toFixed(2) : "");
  const [costPrice, setCostPrice] = useState(() => preloaded?.cost_price_cents ? (preloaded.cost_price_cents / 100).toFixed(2) : "");
  const [wholesalePrice, setWholesalePrice] = useState(() => preloaded?.wholesale_price_cents != null ? (preloaded.wholesale_price_cents / 100).toFixed(2) : "");
  const [wholesaleMinQty, setWholesaleMinQty] = useState(() => preloaded?.wholesale_min_qty != null ? String(preloaded.wholesale_min_qty) : "");
  const [mode, setMode] = useState<"FIXED" | "WEIGHED">(() => preloaded?.pricing_mode ?? "FIXED");
  const [unit, setUnit] = useState<string>(() => preloaded?.unit ?? "pc");
  const [trackStock, setTrackStock] = useState(() => preloaded ? preloaded.track_stock === 1 : true);
  const [currentStock, setCurrentStock] = useState(() => preloaded?.current_stock ?? 0);
  const [isOnSale, setIsOnSale] = useState(() => preloaded ? preloaded.is_on_sale === 1 : false);
  const [salePrice, setSalePrice] = useState(() => preloaded?.sale_price_cents != null ? (preloaded.sale_price_cents / 100).toFixed(2) : "");
  const [showWholesale, setShowWholesale] = useState(() => preloaded ? (preloaded.wholesale_price_cents != null || preloaded.wholesale_min_qty != null) : false);

  const [bizMode, setBizMode] = useState<BusinessMode>(() => getPreloadedSettings().bizMode ?? "SARI_SARI");
  const [presetCategories, setPresetCategories] = useState<string[]>(() => getPreloadedSettings().categories?.length ? getPreloadedSettings().categories : getDefaultCategoriesForMode(getPreloadedSettings().bizMode ?? "SARI_SARI"));
  const [availableUnits, setAvailableUnits] = useState<string[]>(() => getPreloadedSettings().bizMode ? getUnitsForMode(getPreloadedSettings().bizMode) : getUnitsForMode("SARI_SARI"));

  const [saving, setSaving] = useState(false);
  const [restocking, setRestocking] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);
  const [notFound, setNotFound] = useState(false);

  const dirtyRef = useRef(false);
  const loadedProductIdRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const restockBusyRef = useRef(false);
  const adjustBusyRef = useRef(false);
  const shrinkageBusyRef = useRef(false);
  const deactivateBusyRef = useRef(false);

  const markDirtySet = useCallback(<T,>(setter: (v: T) => void) => (val: T) => {
    dirtyRef.current = true;
    setter(val);
  }, []);

  const [restockOpen, setRestockOpen] = useState(false);
  const [restockAmt, setRestockAmt] = useState("10");
  const [adjustConfirmVisible, setAdjustConfirmVisible] = useState(false);
  const [deactivateConfirmVisible, setDeactivateConfirmVisible] = useState(false);

  const [shrinkageOpen, setShrinkageOpen] = useState(false);
  const [shrinkageAmt, setShrinkageAmt] = useState("1");
  const [shrinkageReason, setShrinkageReason] = useState<ShrinkageReason>("DAMAGE");
  const [shrinkageNote, setShrinkageNote] = useState("");
  const [savingShrinkage, setSavingShrinkage] = useState(false);

  function showToast(msg: string, tone: "ok" | "err" = "ok") {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 1800);
  }

  useFocusEffect(
    useCallback(() => {
      if (!id || !Number.isFinite(productId)) return;
      if (loadedProductIdRef.current !== productId) {
        dirtyRef.current = false;
        setNotFound(false);
      }
      let alive = true;
      const timer = setTimeout(async () => {
        try {
          const db = await getDb();
          const bm = await getBusinessMode(db);
          if (!alive) return;
          setBizMode(bm);
          const cats = await getCategoriesForMode(db, bm);
          if (!alive) return;
          setPresetCategories(cats);
          setAvailableUnits(getUnitsForMode(bm));

          const p = await getProductById(db, productId);
          if (!alive) return;
          if (!p) {
            if (!preloaded) setNotFound(true);
            return;
          }

          setCurrentStock(p.current_stock);

          // Hydrate editable fields only on initial load for this productId and never overwrite user edits
          if (!dirtyRef.current && loadedProductIdRef.current !== productId) {
            setName(p.name);
            setCategory(p.category ?? "");
            setPrice((p.selling_price_cents / 100).toFixed(2));
            setWholesalePrice(p.wholesale_price_cents != null ? (p.wholesale_price_cents / 100).toFixed(2) : "");
            setWholesaleMinQty(p.wholesale_min_qty != null ? String(p.wholesale_min_qty) : "");
            setShowWholesale(p.wholesale_price_cents != null || p.wholesale_min_qty != null);
            setCostPrice(p.cost_price_cents ? (p.cost_price_cents / 100).toFixed(2) : "");
            setMode(p.pricing_mode);
            setUnit(p.unit);
            setTrackStock(p.track_stock === 1);
            setIsOnSale(p.is_on_sale === 1);
            setSalePrice(p.sale_price_cents != null ? (p.sale_price_cents / 100).toFixed(2) : "");
          }
          loadedProductIdRef.current = productId;
        } catch (e) {
          console.warn("[ProductDetails] load failed:", e);
        }
      }, 350);
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [productId])
  );

  async function reloadStock() {
    try {
      const db = await getDb();
      const p = await getProductById(db, productId);
      if (p) setCurrentStock(p.current_stock);
    } catch (e) {
      console.warn("[ProductDetails] reloadStock failed:", e);
    }
  }

  const isLow = trackStock && currentStock <= 0;

  const summaryPrice = useMemo(() => {
    const n = Number(price);
    return Number.isFinite(n) ? money(Math.round(n * 100)) : "₱—";
  }, [price]);

  const profitInfo = useMemo(() => {
    const sell = Number(price);
    const cost = Number(costPrice);
    if (!Number.isFinite(sell) || !Number.isFinite(cost) || sell <= 0 || cost <= 0) return null;
    const profit = sell - cost;
    const margin = (profit / sell) * 100;
    const isLoss = profit < 0;
    return {
      profit,
      margin: Math.round(margin),
      isLoss,
    };
  }, [price, costPrice]);

  const displayedCategories = useMemo(() => {
    if (category && !presetCategories.some((c) => c.toLowerCase() === category.trim().toLowerCase())) {
      return [category, ...presetCategories];
    }
    return presetCategories;
  }, [category, presetCategories]);

  if (!id || !Number.isFinite(productId)) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.sub }}>Invalid product.</Text>
      </View>
    );
  }

  if (notFound) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: theme.sub, fontSize: 15, fontWeight: "700", marginBottom: 16 }}>
          Product not found.
        </Text>
        <Pressable
          onPress={() => router.back()}
          style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: theme.primary }}
        >
          <Text style={{ color: "#fff", fontWeight: "800" }}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  async function save() {
    if (savingRef.current || saving) return;

    const trimmedPrice = price.trim().replace(/,/g, "");
    const n = Number(trimmedPrice);
    if (!name.trim()) return showToast("Name is required", "err");
    if (!trimmedPrice || !Number.isFinite(n) || n <= 0 || n > 10_000_000) {
      return showToast("Invalid price", "err");
    }
    const priceCents = Math.round(n * 100);
    if (!Number.isFinite(priceCents) || priceCents < 1) {
      return showToast("Invalid price", "err");
    }

    let costCents: number | null = null;
    if (costPrice.trim()) {
      const parsedCost = Number(costPrice.trim().replace(/,/g, ""));
      if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 10_000_000) {
        return showToast("Invalid cost price", "err");
      }
      costCents = Math.round(parsedCost * 100);
    }

    let wholesalePriceCents: number | null = null;
    let parsedWholesaleMinQty: number | null = null;
    if (showWholesale && (wholesalePrice.trim() || wholesaleMinQty.trim())) {
      if (!wholesalePrice.trim() || !wholesaleMinQty.trim()) {
        return showToast("Both wholesale fields req.", "err");
      }
      const pWP = Number(wholesalePrice.trim().replace(/,/g, ""));
      const pWMQ = Number(wholesaleMinQty.trim().replace(/,/g, ""));
      if (
        !Number.isFinite(pWP) || pWP <= 0 || pWP > 10_000_000 ||
        !Number.isFinite(pWMQ) || pWMQ <= 0 || pWMQ > 1_000_000
      ) {
        return showToast("Invalid wholesale", "err");
      }
      wholesalePriceCents = Math.round(pWP * 100);
      parsedWholesaleMinQty = pWMQ;
    }

    let salePriceCents: number | null = null;
    if (isOnSale) {
      const trimmedSale = salePrice.trim().replace(/,/g, "");
      const parsedSale = Number(trimmedSale);
      if (!trimmedSale || !Number.isFinite(parsedSale) || parsedSale <= 0 || parsedSale > 10_000_000) {
        return showToast("Invalid sale price", "err");
      }
      salePriceCents = Math.round(parsedSale * 100);
      if (!Number.isFinite(salePriceCents) || salePriceCents < 1 || salePriceCents >= priceCents) {
        return showToast("Sale price must be less than regular price", "err");
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const db = await getDb();
      await updateProduct(db, productId, {
        name: name.trim(),
        category: category.trim() || null,
        pricing_mode: mode,
        unit,
        track_stock: trackStock ? 1 : 0,
        selling_price_cents: priceCents,
        cost_price_cents: costCents,
        wholesale_price_cents: wholesalePriceCents,
        wholesale_min_qty: parsedWholesaleMinQty,
        is_on_sale: isOnSale ? 1 : 0,
        sale_price_cents: isOnSale ? salePriceCents : null,
      });
      Keyboard.dismiss();
      InteractionManager.runAfterInteractions(() => {
        router.back();
      });
    } catch {
      showToast("Save failed", "err");
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function confirmRestock() {
    if (restockBusyRef.current || restocking) return;
    const amt = Number(restockAmt.trim().replace(/,/g, ""));
    if (!restockAmt.trim() || !Number.isFinite(amt) || amt <= 0 || amt > 1_000_000) {
      setRestockOpen(false);
      setTimeout(() => showAlert("Invalid amount", "Enter a valid number greater than 0 (max 1,000,000).", "warn"), 100);
      return;
    }
    restockBusyRef.current = true;
    setRestocking(true);
    try {
      const db = await getDb();
      await applyInventoryMovement(db, productId, "RESTOCK", amt, `Manual restock +${amt}`);
      await reloadStock();
      setRestockOpen(false);
      setRestockAmt("10");
      showToast(`+${amt} added to stock`);
    } catch (e: any) {
      setRestockOpen(false);
      setTimeout(() => showAlert("Restock failed", e?.message ?? String(e), "danger"), 100);
    } finally {
      restockBusyRef.current = false;
      setRestocking(false);
    }
  }

  async function confirmAdjustMinus() {
    if (adjustBusyRef.current) return;
    adjustBusyRef.current = true;
    try {
      const db = await getDb();
      await applyInventoryMovement(db, productId, "ADJUST", -1, "Manual adjust -1");
      await reloadStock();
      setAdjustConfirmVisible(false);
      showToast("Stock adjusted -1");
    } catch (e: any) {
      setAdjustConfirmVisible(false);
      setTimeout(() => showAlert("Adjust failed", e?.message ?? String(e), "danger"), 100);
    } finally {
      adjustBusyRef.current = false;
    }
  }

  async function confirmShrinkage() {
    if (shrinkageBusyRef.current || savingShrinkage) return;
    const amt = Number(shrinkageAmt.trim().replace(/,/g, ""));
    if (!shrinkageAmt.trim() || !Number.isFinite(amt) || amt <= 0 || amt > 1_000_000) {
      setShrinkageOpen(false);
      setTimeout(() => showAlert("Invalid amount", "Enter a valid quantity (max 1,000,000).", "warn"), 100);
      return;
    }
    shrinkageBusyRef.current = true;
    setSavingShrinkage(true);
    try {
      const db = await getDb();
      await recordShrinkage(db, {
        product_id: productId,
        qty: amt,
        reason: shrinkageReason,
        note: shrinkageNote.trim() || undefined,
      });
      await reloadStock();
      setShrinkageOpen(false);
      setShrinkageAmt("1");
      setShrinkageNote("");
      showToast(`Recorded ${amt} as ${shrinkageReason}`);
    } catch (e: any) {
      setShrinkageOpen(false);
      setTimeout(() => showAlert("Save failed", e?.message || "Could not record shrinkage.", "danger"), 100);
    } finally {
      shrinkageBusyRef.current = false;
      setSavingShrinkage(false);
    }
  }

  async function deactivate() {
    setDeactivateConfirmVisible(true);
  }

  async function confirmDeactivate() {
    if (deactivateBusyRef.current) return;
    deactivateBusyRef.current = true;
    setDeactivateConfirmVisible(false);
    try {
      const db = await getDb();
      await deactivateProduct(db, productId);
      router.back();
    } catch (e: any) {
      showAlert("Deactivate failed", e?.message ?? String(e), "danger");
    } finally {
      deactivateBusyRef.current = false;
    }
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <Feather name="arrow-left" size={22} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>Edit Product</Text>
        <View style={{ width: 44 }} />
      </View>

      {toast && (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={[styles.toastPill, { borderColor: toast.tone === "ok" ? theme.primary : theme.danger }]}>
            <Text style={styles.toastText}>{toast.msg}</Text>
          </View>
        </View>
      )}

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.stockOverviewCard}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.stockCardName} numberOfLines={1}>
                  {name.trim() || "Product"}
                </Text>
                <Text style={styles.stockCardPrice}>{summaryPrice}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.stockCardLabel}>Current Stock</Text>
                {trackStock ? (
                  <>
                    <Text style={[styles.stockCardValue, isLow && { color: theme.danger }]}>
                      {currentStock} {unit}
                    </Text>
                    {isLow && (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 }}>
                        <Feather name="alert-triangle" size={11} color={theme.danger} />
                        <Text style={{ color: theme.danger, fontSize: 11, fontWeight: "700" }}>
                          Out of stock
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <Text style={{ color: theme.muted, fontSize: 13, fontWeight: "700", marginTop: 4 }}>
                    ∞ Not tracked
                  </Text>
                )}
              </View>
            </View>

            {trackStock ? (
              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <Pressable
                  onPress={() => { setRestockAmt("10"); setRestockOpen(true); }}
                  style={({ pressed }) => [styles.stockActionBtn, styles.stockActionBtnPrimary, pressed && { opacity: 0.8 }]}
                >
                  <Feather name="plus-circle" size={16} color={theme.primary} style={{ marginBottom: 4 }} />
                  <Text style={[styles.stockActionBtnLabel, { color: theme.primary }]}>Restock</Text>
                  <Text style={[styles.stockActionBtnSub, { color: theme.primary + "AA" }]}>Add stock</Text>
                </Pressable>

                <Pressable
                  onPress={() => setAdjustConfirmVisible(true)}
                  style={({ pressed }) => [styles.stockActionBtn, pressed && { opacity: 0.8 }]}
                >
                  <Feather name="minus-circle" size={16} color={theme.text} style={{ marginBottom: 4 }} />
                  <Text style={styles.stockActionBtnLabel}>Adjust</Text>
                  <Text style={styles.stockActionBtnSub}>Remove 1</Text>
                </Pressable>

                <Pressable
                  onPress={() => setShrinkageOpen(true)}
                  style={({ pressed }) => [styles.stockActionBtn, pressed && { opacity: 0.8 }]}
                >
                  <Feather name="alert-triangle" size={16} color={theme.danger} style={{ marginBottom: 4 }} />
                  <Text style={[styles.stockActionBtnLabel, { color: theme.danger }]}>Loss</Text>
                  <Text style={[styles.stockActionBtnSub, { color: theme.danger + "AA" }]}>Bad stock</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.noTrackBanner}>
                <Text style={styles.noTrackText}>
                  Stock actions are disabled — this product is set to always available. Enable tracking below to manage stock.
                </Text>
              </View>
            )}
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Product Details</Text>

            <Text style={styles.fieldLabel}>PRODUCT NAME *</Text>
            <View style={styles.inputWrap}>
              <TextInput
                value={name}
                onChangeText={markDirtySet(setName)}
                placeholder="e.g Coke 1.5 L"
                placeholderTextColor={theme.muted}
                style={styles.input}
              />
            </View>

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>CATEGORY</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
            >
              {displayedCategories.map((c) => {
                const active = category.trim().toLowerCase() === c.toLowerCase();
                return (
                  <Pressable
                    key={c}
                    onPress={() => {
                      Keyboard.dismiss();
                      dirtyRef.current = true;
                      setCategory(active ? "" : c);
                    }}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{c}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Measurement & Pricing Type</Text>

            <View style={styles.segmentedRow}>
              {(["FIXED", "WEIGHED"] as const).map((m) => {
                const active = mode === m;
                const iconColor = active ? theme.primary : theme.sub;
                return (
                  <Pressable
                    key={m}
                    onPress={() => {
                      dirtyRef.current = true;
                      setMode(m);
                      if (m === "WEIGHED") setUnit("kg");
                      else setUnit(availableUnits[0] ?? "pc");
                    }}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    {m === "FIXED" ? (
                      <Feather name="tag" size={15} color={iconColor} />
                    ) : (
                      <Feather name="sliders" size={15} color={iconColor} />
                    )}
                    <Text style={[styles.segmentBtnText, active && styles.segmentBtnTextActive]}>
                      {m === "FIXED" ? "Fixed Price" : "Weighed (kg)"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {mode === "FIXED" && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.fieldLabel}>SELLING UNIT</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                >
                  {availableUnits.map((u) => {
                    const active = unit === u;
                    return (
                      <Pressable
                        key={u}
                        onPress={() => { dirtyRef.current = true; setUnit(u); }}
                        style={[styles.unitChip, active && styles.unitChipActive]}
                      >
                        <Text style={[styles.unitChipText, active && styles.unitChipTextActive]}>
                          {u}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Pricing & Profit</Text>

            <Text style={styles.fieldLabel}>SELLING PRICE (₱) *</Text>
            <View style={[styles.inputWrap, styles.priceWrap]}>
              <Text style={styles.pesosSign}>₱</Text>
              <TextInput
                value={price}
                onChangeText={markDirtySet(setPrice)}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                style={[styles.input, styles.priceInput]}
                returnKeyType="next"
              />
              <Text style={styles.priceUnit}>
                {mode === "WEIGHED" ? "/ kg" : `/ ${unit}`}
              </Text>
            </View>

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
              COST PRICE (₱) — capital cost per unit
            </Text>
            <View style={[styles.inputWrap, styles.priceWrap]}>
              <Text style={styles.pesosSign}>₱</Text>
              <TextInput
                value={costPrice}
                onChangeText={markDirtySet(setCostPrice)}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                style={[styles.input, styles.priceInput]}
                returnKeyType="next"
              />
              <Text style={styles.priceUnit}>
                {mode === "WEIGHED" ? "/ kg" : `/ ${unit}`}
              </Text>
            </View>

            {profitInfo && (
              <View
                style={[
                  styles.profitBadge,
                  profitInfo.isLoss
                    ? { backgroundColor: theme.danger + "15", borderColor: theme.danger + "44" }
                    : { backgroundColor: theme.primary + "15", borderColor: theme.primary + "44" },
                ]}
              >
                <Feather
                  name={profitInfo.isLoss ? "alert-triangle" : "trending-up"}
                  size={15}
                  color={profitInfo.isLoss ? theme.danger : theme.primary}
                />
                <Text
                  style={[
                    styles.profitBadgeText,
                    { color: profitInfo.isLoss ? theme.danger : theme.primary },
                  ]}
                >
                  {profitInfo.isLoss
                    ? `Selling at loss: -₱${Math.abs(profitInfo.profit).toFixed(2)} (${profitInfo.margin}% margin)`
                    : `Profit: +₱${profitInfo.profit.toFixed(2)} per unit (${profitInfo.margin}% margin)`}
                </Text>
              </View>
            )}

            <View style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: theme.border }}>
              <Pressable
                onPress={() => setShowWholesale(!showWholesale)}
                style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Feather name="layers" size={16} color={theme.sub} />
                  <Text style={{ color: theme.text, fontSize: 13, fontWeight: "800" }}>
                    Wholesale / Bulk Pricing
                  </Text>
                </View>
                <Feather name={showWholesale ? "chevron-up" : "chevron-down"} size={18} color={theme.sub} />
              </Pressable>

              {showWholesale && (
                <View style={{ marginTop: 12 }}>
                  <Text style={[styles.fieldLabel, { marginTop: 0 }]}>WHOLESALE PRICE & MIN. QUANTITY</Text>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={[styles.inputWrap, styles.priceWrap, { flex: 1 }]}>
                      <Text style={styles.pesosSign}>₱</Text>
                      <TextInput
                        value={wholesalePrice}
                        onChangeText={markDirtySet(setWholesalePrice)}
                        placeholder="Bulk Price"
                        placeholderTextColor={theme.muted}
                        keyboardType="decimal-pad"
                        style={[styles.input, styles.priceInput, { fontSize: 16 }]}
                        returnKeyType="next"
                      />
                    </View>
                    <View style={[styles.inputWrap, { flex: 1 }]}>
                      <TextInput
                        value={wholesaleMinQty}
                        onChangeText={markDirtySet(setWholesaleMinQty)}
                        placeholder="Min. Qty"
                        placeholderTextColor={theme.muted}
                        keyboardType="decimal-pad"
                        style={styles.input}
                        returnKeyType="next"
                      />
                    </View>
                  </View>
                </View>
              )}
            </View>

            <View style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: theme.border }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Feather name="percent" size={16} color={isOnSale ? theme.danger : theme.sub} />
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: "800" }}>
                      Put on Sale / Markdown
                    </Text>
                  </View>
                  <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>
                    Lowers price at POS checkout
                  </Text>
                </View>
                <Switch
                  value={isOnSale}
                  onValueChange={(val) => {
                    dirtyRef.current = true;
                    setIsOnSale(val);
                    if (val && !salePrice) setSalePrice(price);
                  }}
                  trackColor={{ false: theme.border, true: theme.danger + "88" }}
                  thumbColor={isOnSale ? theme.danger : Platform.OS === "android" ? theme.sub : undefined}
                />
              </View>

              {isOnSale && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.fieldLabel}>DISCOUNTED SALE PRICE (₱)</Text>
                  <View style={[styles.inputWrap, { flexDirection: "row", alignItems: "center", borderColor: theme.danger + "66" }]}>
                    <Text style={{ color: theme.danger, fontWeight: "800", fontSize: 18, marginRight: 8 }}>₱</Text>
                    <TextInput
                      value={salePrice}
                      onChangeText={markDirtySet(setSalePrice)}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={theme.muted}
                      style={[styles.input, { flex: 1, fontSize: 20, fontWeight: "900", color: theme.danger }]}
                    />
                  </View>

                  {(() => {
                    const reg = Number(price);
                    const sale = Number(salePrice);
                    if (Number.isFinite(reg) && Number.isFinite(sale) && reg > 0 && sale > 0 && sale < reg) {
                      const diff = reg - sale;
                      const pct = Math.round((diff / reg) * 100);
                      return (
                        <View style={styles.discountCallout}>
                          <Text style={{ color: theme.danger, fontWeight: "800", fontSize: 13 }}>
                            ~~₱{reg.toFixed(2)}~~ → ₱{sale.toFixed(2)} ({pct}% OFF)
                          </Text>
                        </View>
                      );
                    }
                    return null;
                  })()}
                </View>
              )}
            </View>
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Stock Tracking</Text>

            <View style={styles.segmentedRow}>
              <Pressable
                onPress={() => { dirtyRef.current = true; setTrackStock(true); }}
                style={[styles.segmentBtn, trackStock && styles.segmentBtnActive]}
              >
                <Feather name="box" size={15} color={trackStock ? theme.primary : theme.sub} />
                <Text style={[styles.segmentBtnText, trackStock && styles.segmentBtnTextActive]}>
                  Track Stock
                </Text>
              </Pressable>
              <Pressable
                onPress={() => { dirtyRef.current = true; setTrackStock(false); }}
                style={[styles.segmentBtn, !trackStock && styles.segmentBtnActive]}
              >
                <Feather name="slash" size={15} color={!trackStock ? theme.primary : theme.sub} />
                <Text style={[styles.segmentBtnText, !trackStock && styles.segmentBtnTextActive]}>
                  No Tracking
                </Text>
              </Pressable>
            </View>
          </View>

          <Pressable
            onPress={save}
            disabled={saving}
            style={({ pressed }) => [
              styles.saveBtn,
              saving && styles.saveBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={styles.saveBtnText}>
              {saving ? "Saving…" : "Save Changes"}
            </Text>
          </Pressable>

          <Pressable
            onPress={deactivate}
            style={({ pressed }) => [
              styles.deactivateBtn,
              pressed && { opacity: 0.8 },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Feather name="trash-2" size={16} color={theme.danger} />
              <Text style={{ color: theme.danger, fontWeight: "800", fontSize: 15 }}>
                Deactivate Product
              </Text>
            </View>
            <Text style={{ color: theme.danger + "88", fontSize: 11, marginTop: 3 }}>
              Removes from POS — sales history is preserved
            </Text>
          </Pressable>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {restockOpen && (
        <Modal
          visible={true}
          transparent
          animationType="fade"
          onRequestClose={() => setRestockOpen(false)}
        >
          <Pressable style={styles.modalOverlay} onPress={() => setRestockOpen(false)}>
            <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
              <Text style={styles.modalTitle}>Restock: {name}</Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 16 }}>
                Current stock: {currentStock} {unit}
              </Text>

              <Text style={styles.fieldLabel}>Amount to add</Text>
              <View style={[styles.inputWrap, { flexDirection: "row", alignItems: "center", marginBottom: 14 }]}>
                <Text style={{ color: theme.sub, marginRight: 8, fontWeight: "800" }}>+</Text>
                <TextInput
                  value={restockAmt}
                  onChangeText={setRestockAmt}
                  keyboardType="decimal-pad"
                  autoFocus
                  style={[styles.input, { flex: 1, fontSize: 22, fontWeight: "900" }]}
                />
                <Text style={{ color: theme.sub, marginLeft: 8 }}>{unit}</Text>
              </View>

              <View style={{ flexDirection: "row", gap: 8, marginBottom: 18 }}>
                {[5, 10, 20, 50].map((a) => (
                  <Pressable
                    key={a}
                    onPress={() => setRestockAmt(String(a))}
                    style={({ pressed }) => ({
                      flex: 1, paddingVertical: 10, borderRadius: 10,
                      backgroundColor: restockAmt === String(a) ? theme.tabActiveBg : theme.bg,
                      borderWidth: 1.5,
                      borderColor: restockAmt === String(a) ? theme.primary : theme.border,
                      alignItems: "center", opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Text style={{ color: restockAmt === String(a) ? theme.primary : theme.text, fontWeight: "800" }}>
                      +{a}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => setRestockOpen(false)} style={[styles.modalBtn, { flex: 1 }]}>
                  <Text style={styles.modalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={confirmRestock}
                  disabled={restocking}
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.modalBtnPrimary,
                    { flex: 2 },
                    (pressed || restocking) && { opacity: 0.5 },
                  ]}
                >
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>
                    {restocking ? "Saving…" : `Add ${restockAmt} ${unit}`}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      )}

      {shrinkageOpen && (
        <Modal
          visible={true}
          transparent
          animationType="fade"
          onRequestClose={() => setShrinkageOpen(false)}
        >
          <Pressable style={styles.modalOverlay} onPress={() => setShrinkageOpen(false)}>
            <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
              <Text style={styles.modalTitle}>Record Loss: {name}</Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 16 }}>
                This will deduct stock but won&apos;t count as a sale.
              </Text>

              <Text style={styles.fieldLabel}>Reason</Text>
              <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
                {(["DAMAGE", "EXPIRED"] as ShrinkageReason[]).map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setShrinkageReason(r)}
                    style={({ pressed }) => ({
                      flex: 1, paddingVertical: 10, borderRadius: 10,
                      backgroundColor: shrinkageReason === r ? theme.tabActiveBg : theme.bg,
                      borderWidth: 1.5, borderColor: shrinkageReason === r ? theme.danger : theme.border,
                      alignItems: "center", opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Text style={{ color: shrinkageReason === r ? theme.danger : theme.text, fontWeight: "800" }}>
                      {r === "DAMAGE" ? "Damaged" : "Expired"}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Quantity</Text>
              <View style={[styles.inputWrap, { flexDirection: "row", alignItems: "center", marginBottom: 14 }]}>
                <Text style={{ color: theme.danger, marginRight: 8, fontWeight: "800" }}>-</Text>
                <TextInput
                  value={shrinkageAmt}
                  onChangeText={setShrinkageAmt}
                  keyboardType="decimal-pad"
                  style={[styles.input, { flex: 1, fontSize: 22, fontWeight: "900", color: theme.danger }]}
                />
                <Text style={{ color: theme.sub, marginLeft: 8 }}>{unit}</Text>
              </View>

              <Text style={styles.fieldLabel}>Note (Optional)</Text>
              <View style={[styles.inputWrap, { marginBottom: 20 }]}>
                <TextInput
                  value={shrinkageNote}
                  onChangeText={setShrinkageNote}
                  placeholder="e.g. Broken box"
                  placeholderTextColor={theme.muted}
                  style={styles.input}
                />
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => setShrinkageOpen(false)} style={[styles.modalBtn, { flex: 1 }]}>
                  <Text style={styles.modalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={confirmShrinkage}
                  disabled={savingShrinkage}
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.modalBtnPrimary,
                    { flex: 2, backgroundColor: theme.danger, borderColor: theme.danger },
                    (pressed || savingShrinkage) && { opacity: 0.5 },
                  ]}
                >
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>
                    {savingShrinkage ? "Saving…" : "Confirm Loss"}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      )}

      <ThemedConfirm
        visible={adjustConfirmVisible}
        title="Adjust stock?"
        message="This will subtract 1 unit from current stock."
        confirmLabel="Subtract -1"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmAdjustMinus}
        onCancel={() => setAdjustConfirmVisible(false)}
      />

      <ThemedConfirm
        visible={deactivateConfirmVisible}
        title="Deactivate product?"
        message={`"${name}" will be removed from POS. Sales history is kept.`}
        confirmLabel="Deactivate"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmDeactivate}
        onCancel={() => setDeactivateConfirmVisible(false)}
      />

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
  const { theme } = useTheme();

  return useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: theme.pad,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.panel,
    },
    backBtn: { width: 44, height: 44, alignItems: "flex-start", justifyContent: "center" },
    headerTitle: { color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    form: { padding: theme.pad, paddingBottom: 48 },

    toastWrap: {
      position: "absolute", left: 16, right: 16, top: 68,
      zIndex: 999, alignItems: "center",
    },
    toastPill: {
      paddingVertical: 10, paddingHorizontal: 18,
      borderRadius: 999, borderWidth: 1, backgroundColor: theme.tabInactiveBg,
    },
    toastText: { color: theme.text, fontWeight: "800", fontSize: 13 },

    stockOverviewCard: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: theme.primary + "44",
      padding: 16,
      marginBottom: 14,
    },
    stockCardName: { color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 2 },
    stockCardPrice: { color: theme.primary, fontSize: 20, fontWeight: "900" },
    stockCardLabel: { color: theme.sub, fontSize: 11, fontWeight: "700", textAlign: "right" },
    stockCardValue: { color: theme.text, fontSize: 22, fontWeight: "900", textAlign: "right" },

    stockActionBtn: {
      flex: 1,
      backgroundColor: theme.bg,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: theme.border,
      padding: 12,
      alignItems: "center",
    },
    stockActionBtnPrimary: {
      borderColor: theme.primary + "55",
      backgroundColor: theme.primary + "11",
    },
    stockActionBtnLabel: { color: theme.text, fontWeight: "800", fontSize: 13 },
    stockActionBtnSub: { color: theme.muted, fontSize: 10, marginTop: 2 },

    sectionCard: {
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      marginBottom: 14,
    },
    sectionTitle: {
      color: theme.text,
      fontSize: 15,
      fontWeight: "900",
      marginBottom: 12,
    },
    fieldLabel: {
      color: theme.sub,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      marginBottom: 6,
    },

    inputWrap: {
      backgroundColor: theme.bg,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    input: { color: theme.text, fontSize: 15, fontWeight: "600", paddingVertical: 0 },
    priceWrap: { flexDirection: "row", alignItems: "center", borderColor: theme.primary + "66" },
    pesosSign: { color: theme.primary, fontSize: 20, fontWeight: "900", marginRight: 6 },
    priceInput: { flex: 1, fontSize: 24, fontWeight: "900", color: theme.primary },
    priceUnit: { color: theme.muted, fontSize: 13, fontWeight: "600", marginLeft: 4 },

    chip: {
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 999,
      backgroundColor: theme.bg,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    chipActive: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary },
    chipText: { color: theme.text, fontWeight: "700", fontSize: 12 },
    chipTextActive: { color: theme.primary, fontWeight: "900" },

    segmentedRow: {
      flexDirection: "row",
      backgroundColor: theme.bg,
      borderRadius: 12,
      padding: 4,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 6,
    },
    segmentBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 9,
      borderRadius: 9,
      gap: 6,
    },
    segmentBtnActive: {
      backgroundColor: theme.tabActiveBg,
      borderWidth: 1,
      borderColor: theme.primary,
    },
    segmentBtnText: { color: theme.sub, fontWeight: "800", fontSize: 13 },
    segmentBtnTextActive: { color: theme.primary, fontWeight: "900" },

    unitChip: {
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: theme.bg,
      borderWidth: 1.5,
      borderColor: theme.border,
      alignItems: "center",
    },
    unitChipActive: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary },
    unitChipText: { color: theme.text, fontWeight: "700", fontSize: 12 },
    unitChipTextActive: { color: theme.primary, fontWeight: "900" },

    profitBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      marginTop: 10,
    },
    profitBadgeText: { fontSize: 12, fontWeight: "800" },

    saleToggleBtn: {
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 8,
      backgroundColor: theme.bg,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    saleToggleBtnActive: {
      backgroundColor: theme.danger + "15",
      borderColor: theme.danger,
    },
    saleToggleText: { color: theme.text, fontWeight: "800", fontSize: 12 },

    discountCallout: {
      padding: 10,
      borderRadius: 10,
      backgroundColor: theme.danger + "11",
      borderWidth: 1,
      borderColor: theme.danger + "33",
      marginTop: 8,
    },

    noTrackBanner: {
      marginTop: 12,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.bg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    noTrackText: { color: theme.muted, fontSize: 12, fontWeight: "600", lineHeight: 18 },

    saveBtn: {
      marginTop: 10,
      backgroundColor: theme.primary,
      borderRadius: 16,
      paddingVertical: 18,
      alignItems: "center",
      shadowColor: theme.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 10,
      elevation: 5,
    },
    saveBtnDisabled: { backgroundColor: theme.border, shadowOpacity: 0, elevation: 0 },
    saveBtnText: { color: "#fff", fontWeight: "900", fontSize: 17, letterSpacing: 0.5 },

    deactivateBtn: {
      marginTop: 14,
      borderRadius: 16,
      paddingVertical: 15,
      alignItems: "center",
      borderWidth: 1.5,
      borderColor: theme.danger + "55",
      backgroundColor: theme.danger + "11",
    },

    modalOverlay: {
      flex: 1, backgroundColor: "rgba(0,0,0,0.75)",
      alignItems: "center", justifyContent: "center", padding: 20,
    },
    modalBox: {
      width: "100%", maxWidth: 400, backgroundColor: theme.panel,
      borderRadius: 20, padding: 18, borderWidth: 1, borderColor: theme.border,
    },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: "900", marginBottom: 4 },
    modalBtn: {
      paddingVertical: 13, borderRadius: 12, alignItems: "center",
      backgroundColor: theme.tabInactiveBg, borderWidth: 1, borderColor: theme.border,
    },
    modalBtnPrimary: {
      backgroundColor: theme.primary, borderColor: theme.primary,
      shadowColor: theme.primary, shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.4, shadowRadius: 6, elevation: 4,
    },
    modalBtnText: { color: theme.text, fontWeight: "800", fontSize: 15 },
  }), [theme]);
};