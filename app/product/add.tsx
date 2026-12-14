// app/product/add.tsx
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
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
import { insertProduct } from "../../src/infra/productRepo";
import {
  BusinessMode,
  getBusinessMode,
  getCategoriesForMode,
  getDefaultCategoriesForMode,
  getUnitsForMode,
} from "../../src/services/businessMode";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function money(val: string) {
  const n = Number(val);
  if (!val || !Number.isFinite(n)) return "₱—";
  const pesos = Math.floor(n);
  const cents = Math.round((n - pesos) * 100);
  return `₱${pesos.toLocaleString("en-US")}.${String(cents).padStart(2, "0")}`;
}

export default function AddProductScreen() {
  const { theme } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [wholesalePrice, setWholesalePrice] = useState("");
  const [wholesaleMinQty, setWholesaleMinQty] = useState("");
  const [stock, setStock] = useState("");
  const [pricingMode, setPricingMode] = useState<"FIXED" | "WEIGHED">("FIXED");
  const [selectedUnit, setSelectedUnit] = useState("pc");
  const [trackStock, setTrackStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isOnSale, setIsOnSale] = useState(false);
  const [salePrice, setSalePrice] = useState("");
  const [showWholesale, setShowWholesale] = useState(false);
  const savingRef = useRef(false);

  const [bizMode, setBizMode] = useState<BusinessMode>("SARI_SARI");
  const [presetCategories, setPresetCategories] = useState<string[]>(getDefaultCategoriesForMode("SARI_SARI"));
  const [availableUnits, setAvailableUnits] = useState<string[]>(getUnitsForMode("SARI_SARI"));

  useEffect(() => {
    (async () => {
      try {
        const db = await getDb();
        const mode = await getBusinessMode(db);
        setBizMode(mode);
        setPresetCategories(await getCategoriesForMode(db, mode));
        setAvailableUnits(getUnitsForMode(mode));
      } catch (e) {
        console.warn("[AddProduct] failed to load business mode:", e);
      }
    })();
  }, []);

  const canSave = name.trim().length > 0 && !saving;
  const unit = pricingMode === "WEIGHED" ? "kg" : selectedUnit;

  // Live profit margin calculation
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

  async function save() {
    if (savingRef.current || saving) return;

    const trimmedPrice = price.trim().replace(/,/g, "");
    const parsedPrice = Number(trimmedPrice);
    if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 10_000_000) {
      showAlert("Invalid price", "Enter a valid price greater than 0 e.g. 25 or 199.50", "warn");
      return;
    }
    const priceCents = Math.round(parsedPrice * 100);
    if (!Number.isFinite(priceCents) || priceCents < 1) {
      showAlert("Invalid price", "Enter a valid price e.g. 25 or 199.50", "warn");
      return;
    }
    if (!name.trim()) {
      showAlert("Name required", "Enter a product name.", "warn");
      return;
    }

    let costPriceCents: number | null = null;
    if (costPrice.trim()) {
      const parsedCost = Number(costPrice.trim().replace(/,/g, ""));
      if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 10_000_000) {
        showAlert("Invalid cost price", "Enter a valid cost price or leave it empty.", "warn");
        return;
      }
      costPriceCents = Math.round(parsedCost * 100);
    }

    let wholesalePriceCents: number | null = null;
    let parsedWholesaleMinQty: number | null = null;
    if (showWholesale && (wholesalePrice.trim() || wholesaleMinQty.trim())) {
      if (!wholesalePrice.trim() || !wholesaleMinQty.trim()) {
        showAlert("Invalid wholesale", "Both wholesale price and minimum quantity must be filled together.", "warn");
        return;
      }
      const pWP = Number(wholesalePrice.trim().replace(/,/g, ""));
      const pWMQ = Number(wholesaleMinQty.trim().replace(/,/g, ""));
      if (
        !Number.isFinite(pWP) || pWP <= 0 || pWP > 10_000_000 ||
        !Number.isFinite(pWMQ) || pWMQ <= 0 || pWMQ > 1_000_000
      ) {
        showAlert("Invalid wholesale", "Enter valid numbers for wholesale.", "warn");
        return;
      }
      wholesalePriceCents = Math.round(pWP * 100);
      parsedWholesaleMinQty = pWMQ;
    }

    let salePriceCents: number | null = null;
    if (isOnSale) {
      const trimmedSale = salePrice.trim().replace(/,/g, "");
      const parsedSale = Number(trimmedSale);
      if (!trimmedSale || !Number.isFinite(parsedSale) || parsedSale <= 0 || parsedSale > 10_000_000) {
        showAlert("Invalid sale price", "Enter a valid sale price.", "warn");
        return;
      }
      salePriceCents = Math.round(parsedSale * 100);
      if (!Number.isFinite(salePriceCents) || salePriceCents < 1 || salePriceCents >= priceCents) {
        showAlert("Invalid sale price", "Sale price must be less than the regular price.", "warn");
        return;
      }
    }

    let initialStock = 0;
    if (trackStock) {
      const trimmedStock = stock.trim().replace(/,/g, "");
      const parsedStock = trimmedStock === "" ? 0 : Number(trimmedStock);
      if (!Number.isFinite(parsedStock) || parsedStock < 0 || parsedStock > 10_000_000) {
        showAlert("Invalid stock", "Enter a valid starting stock count.", "warn");
        return;
      }
      initialStock = parsedStock;
    }

    savingRef.current = true;
    setSaving(true);
    Keyboard.dismiss();
    try {
      const db = await getDb();
      await insertProduct(db, {
        name: name.trim(),
        category: category.trim() || null,
        pricing_mode: pricingMode,
        unit,
        selling_price_cents: priceCents,
        cost_price_cents: costPriceCents,
        wholesale_price_cents: wholesalePriceCents,
        wholesale_min_qty: parsedWholesaleMinQty,
        track_stock: trackStock ? 1 : 0,
        current_stock: initialStock,
        is_on_sale: isOnSale ? 1 : 0,
        sale_price_cents: isOnSale ? salePriceCents : null,
      });
      router.back();
    } catch (e: any) {
      showAlert("Failed to save", e?.message ?? String(e), "danger");
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.root}>
      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.cancelBtn}>
          <Feather name="arrow-left" size={22} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>New Product</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Live Preview Card ── */}
          <View style={styles.previewCard}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.previewName} numberOfLines={1}>
                {name.trim() || "Product name…"}
              </Text>
              <Text style={styles.previewMeta}>
                {category || "No category"}
                {" · "}
                {pricingMode === "WEIGHED" ? "per kg" : `per ${selectedUnit}`}
                {trackStock && stock ? ` · ${stock} in stock` : ""}
                {!trackStock ? " · no stock tracking" : ""}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={[styles.previewPrice, !price && { color: theme.muted }]}>
                {money(price)}
              </Text>
              {isOnSale && Number(salePrice) > 0 && (
                <Text style={styles.previewSaleBadge}>
                  Sale: ₱{Number(salePrice).toFixed(2)}
                </Text>
              )}
            </View>
          </View>

          {/* ════════════════════════════════════════════════════════════
              SECTION 1: PRODUCT BASICS
          ════════════════════════════════════════════════════════════ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Product Details</Text>

            {/* Product Name */}
            <Text style={styles.fieldLabel}>PRODUCT NAME *</Text>
            <View style={styles.inputWrap}>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g Coke 1.5 L"
                placeholderTextColor={theme.muted}
                style={styles.input}
                autoFocus
                returnKeyType="next"
              />
            </View>

            {/* Category Selector */}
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

          {/* ════════════════════════════════════════════════════════════
              SECTION 2: UNIT & MEASUREMENT
          ════════════════════════════════════════════════════════════ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Measurement & Pricing Type</Text>

            {/* Pricing Mode Toggle */}
            <View style={styles.segmentedRow}>
              {(["FIXED", "WEIGHED"] as const).map((m) => {
                const active = pricingMode === m;
                const iconColor = active ? theme.primary : theme.sub;
                return (
                  <Pressable
                    key={m}
                    onPress={() => {
                      setPricingMode(m);
                      if (m === "WEIGHED") setSelectedUnit("kg");
                      else setSelectedUnit(availableUnits[0] ?? "pc");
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

            {/* Unit Selector (if Fixed) */}
            {pricingMode === "FIXED" && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.fieldLabel}>SELLING UNIT</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                >
                  {availableUnits.map((u) => {
                    const active = selectedUnit === u;
                    return (
                      <Pressable
                        key={u}
                        onPress={() => setSelectedUnit(u)}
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

          {/* ════════════════════════════════════════════════════════════
              SECTION 3: PRICING & PROFIT MARGINS
          ════════════════════════════════════════════════════════════ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Pricing & Profit</Text>

            {/* Selling Price */}
            <Text style={styles.fieldLabel}>SELLING PRICE (₱) *</Text>
            <View style={[styles.inputWrap, styles.priceWrap]}>
              <Text style={styles.pesosSign}>₱</Text>
              <TextInput
                value={price}
                onChangeText={setPrice}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                style={[styles.input, styles.priceInput]}
                returnKeyType="next"
              />
              <Text style={styles.priceUnit}>
                {pricingMode === "WEIGHED" ? "/ kg" : `/ ${selectedUnit}`}
              </Text>
            </View>

            {/* Cost Price */}
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
              COST PRICE (₱) — capital cost per unit
            </Text>
            <View style={[styles.inputWrap, styles.priceWrap]}>
              <Text style={styles.pesosSign}>₱</Text>
              <TextInput
                value={costPrice}
                onChangeText={setCostPrice}
                placeholder="0.00"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                style={[styles.input, styles.priceInput]}
                returnKeyType="next"
              />
              <Text style={styles.priceUnit}>
                {pricingMode === "WEIGHED" ? "/ kg" : `/ ${selectedUnit}`}
              </Text>
            </View>

            {/* Live Profit Margin Badge */}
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

            {/* Wholesale Pricing Accordion / Toggle */}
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
                        onChangeText={setWholesalePrice}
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
                        onChangeText={setWholesaleMinQty}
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

            {/* Sale / Markdown Section */}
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
                      onChangeText={setSalePrice}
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

          {/* ════════════════════════════════════════════════════════════
              SECTION 4: INVENTORY & STOCK
          ════════════════════════════════════════════════════════════ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Inventory & Stock</Text>

            {/* Track Stock Toggle */}
            <View style={styles.segmentedRow}>
              <Pressable
                onPress={() => setTrackStock(true)}
                style={[styles.segmentBtn, trackStock && styles.segmentBtnActive]}
              >
                <Feather name="box" size={15} color={trackStock ? theme.primary : theme.sub} />
                <Text style={[styles.segmentBtnText, trackStock && styles.segmentBtnTextActive]}>
                  Track Stock
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setTrackStock(false);
                  setStock("");
                }}
                style={[styles.segmentBtn, !trackStock && styles.segmentBtnActive]}
              >
                <Feather name="slash" size={15} color={!trackStock ? theme.primary : theme.sub} />
                <Text style={[styles.segmentBtnText, !trackStock && styles.segmentBtnTextActive]}>
                  No Tracking
                </Text>
              </Pressable>
            </View>

            {/* Initial Stock Input */}
            {trackStock ? (
              <View style={{ marginTop: 14 }}>
                <Text style={styles.fieldLabel}>INITIAL STOCK LEVEL</Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    value={stock}
                    onChangeText={setStock}
                    placeholder="0"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    style={[styles.input, { fontSize: 24, fontWeight: "900" }]}
                    returnKeyType="done"
                  />
                </View>
                <Text style={styles.stockHint}>
                  Unit: {pricingMode === "WEIGHED" ? "kilograms (kg)" : unit}
                </Text>
                {Number(stock) > 0 && (
                  <View style={[styles.stockPill, { flexDirection: "row", alignItems: "center", gap: 4 }]}>
                    <Feather name="check" size={12} color="#22C55E" />
                    <Text style={styles.stockPillText}>
                      {Number(stock)} {unit} ready in inventory
                    </Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.noTrackBanner}>
                <Text style={styles.noTrackText}>
                  This product is always available. Stock won&apos;t be tracked or deducted at POS.
                </Text>
              </View>
            )}
          </View>

          {/* ── Save Button ── */}
          <Pressable
            onPress={save}
            disabled={!canSave}
            style={({ pressed }) => [
              styles.saveBtn,
              !canSave && styles.saveBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.saveBtnText, !canSave && { opacity: 0.5 }]}>
              {saving ? "Saving…" : "Save Product"}
            </Text>
          </Pressable>

          {!name.trim() && (
            <Text style={styles.saveHint}>Enter a product name to enable saving</Text>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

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

  return StyleSheet.create({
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
    cancelBtn: { width: 44, height: 44, alignItems: "flex-start", justifyContent: "center" },
    headerTitle: { color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    form: { padding: theme.pad, paddingBottom: 48 },

    previewCard: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: theme.panel,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: theme.primary + "44",
      padding: 16,
      marginBottom: 14,
    },
    previewName: { color: theme.text, fontSize: 17, fontWeight: "900" },
    previewMeta: { color: theme.muted, fontSize: 12, marginTop: 4 },
    previewPrice: { color: theme.primary, fontSize: 22, fontWeight: "900" },
    previewSaleBadge: { color: theme.danger, fontSize: 12, fontWeight: "800", marginTop: 2 },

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

    stockHint: { color: theme.muted, fontSize: 11, marginTop: 6 },
    stockPill: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: theme.primary + "22",
      borderWidth: 1,
      borderColor: theme.primary + "44",
      alignSelf: "flex-start",
      marginTop: 8,
    },
    stockPillText: { color: theme.primary, fontSize: 12, fontWeight: "800" },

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
    saveHint: { color: theme.muted, fontSize: 12, textAlign: "center", marginTop: 10 },
  });
};