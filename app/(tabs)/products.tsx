// app/(tabs)/products.tsx
import { useFocusEffect } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDb } from "../../src/infra/db";
import { getPreloadedProducts, setPreloadedProducts } from "../../src/services/appPreloadService";
import {
  listActiveProducts,
  ProductRow,
  updateProduct
} from "../../src/infra/productRepo";
import { getBusinessDisplayName } from "../../src/services/businessMode";
import { exportStockPdf } from "../../src/services/stockPdf";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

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
      p1.wholesale_price_cents !== p2.wholesale_price_cents ||
      p1.wholesale_min_qty !== p2.wholesale_min_qty ||
      p1.current_stock !== p2.current_stock ||
      p1.is_on_sale !== p2.is_on_sale ||
      p1.sale_price_cents !== p2.sale_price_cents ||
      p1.track_stock !== p2.track_stock ||
      p1.reorder_level !== p2.reorder_level ||
      p1.category !== p2.category ||
      p1.unit !== p2.unit ||
      p1.barcode !== p2.barcode ||
      p1.pricing_mode !== p2.pricing_mode ||
      p1.is_active !== p2.is_active
    ) {
      return false;
    }
  }
  return true;
}

function CatPill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999,
        backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg,
        borderWidth: 1.5, borderColor: active ? theme.primary : theme.border,
        opacity: pressed ? 0.8 : 1, marginRight: 8, alignSelf: "flex-start",
      })}
    >
      <Text style={{ color: active ? theme.primary : theme.text, fontWeight: "800", fontSize: 12 }}>
        {label === "ALL" ? "All" : label === "SALE" ? "Sale" : label}
      </Text>
    </Pressable>
  );
}

function StockBadge({ item }: { item: ProductRow }) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  if (!item.track_stock) return null;
  const isOut = item.current_stock <= 0;
  const isLow = !isOut && item.current_stock <= item.reorder_level;
  if (!isOut && !isLow) return null;
  return (
    <View style={{
      paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6,
      backgroundColor: isOut ? theme.danger + "22" : theme.warn + "22",
      borderWidth: 1, borderColor: isOut ? theme.danger + "55" : theme.warn + "55",
    }}>
      <Text style={{ color: isOut ? theme.danger : theme.warn, fontSize: 10, fontWeight: "900" }}>
        {isOut ? "OUT" : "LOW"}
      </Text>
    </View>
  );
}

const GridCard = memo(function GridCard({
  item,
  onPress,
  onLongPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: ProductRow;
  onPress: (id: number) => void;
  onLongPress?: (p: ProductRow) => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      onLongPress={() => onLongPress?.(item)}
      delayLongPress={400}
      style={({ pressed }) => [styles.gridCard, pressed && { opacity: 0.8, transform: [{ scale: 0.97 }] }]}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
        <StockBadge item={item} />
        <View style={{ flexDirection: "row", gap: 4, marginLeft: "auto" }}>
          {item.is_on_sale === 1 && (
            <View style={{ paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: "#ff6b3522", borderWidth: 1, borderColor: "#ff6b3555" }}>
              <Text style={{ color: "#ff6b35", fontSize: 9, fontWeight: "900" }}>SALE</Text>
            </View>
          )}
          {item.pricing_mode === "WEIGHED" && (
            <View style={styles.wBadge}><Text style={{ color: theme.warn, fontSize: 9, fontWeight: "900" }}>WGD</Text></View>
          )}
        </View>
      </View>
      <Text style={styles.gridCardName} numberOfLines={2}>{item.name}</Text>
      {item.is_on_sale === 1 && item.sale_price_cents != null ? (
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4, flexWrap: "wrap" }}>
          <Text style={[styles.gridCardPrice, { color: theme.danger }]}>{money(item.sale_price_cents)}</Text>
          <Text style={{ color: theme.muted, fontSize: 11, textDecorationLine: "line-through" }}>{money(item.selling_price_cents)}</Text>
        </View>
      ) : (
        <Text style={styles.gridCardPrice}>{money(item.selling_price_cents)}</Text>
      )}
      <Text style={styles.gridCardUnit}>per {item.unit}</Text>
      <View style={styles.gridCardFooter}>
        <Text style={styles.gridCardStock}>
          {item.track_stock ? `${item.current_stock} ${item.unit}` : "No tracking"}
        </Text>
      </View>
    </Pressable>
  );
});

const ListRow = memo(function ListRow({
  item,
  onPress,
  onLongPress,
  theme: propTheme,
  styles: propStyles,
}: {
  item: ProductRow;
  onPress: (id: number) => void;
  onLongPress?: (p: ProductRow) => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      onLongPress={() => onLongPress?.(item)}
      delayLongPress={400}
      style={({ pressed }) => [styles.listRow, pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }]}
    >
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Text style={styles.listRowName} numberOfLines={1}>{item.name}</Text>
          <StockBadge item={item} />
          {item.is_on_sale === 1 && (
            <View style={{ paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: "#ff6b3522", borderWidth: 1, borderColor: "#ff6b3555" }}>
              <Text style={{ color: "#ff6b35", fontSize: 9, fontWeight: "900" }}>SALE</Text>
            </View>
          )}
          {item.pricing_mode === "WEIGHED" && (
            <View style={styles.wBadge}><Text style={{ color: theme.warn, fontSize: 9, fontWeight: "900" }}>WGD</Text></View>
          )}
        </View>
        <Text style={styles.listRowMeta}>
          {item.category ? `${item.category} • ` : ""}
          {item.track_stock ? `stock ${item.current_stock} ${item.unit}` : "no tracking"}
        </Text>
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        {item.is_on_sale === 1 && item.sale_price_cents != null ? (
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
            <Text style={[styles.listRowPrice, { color: theme.danger }]}>{money(item.sale_price_cents)}</Text>
            <Text style={{ color: theme.muted, fontSize: 11, textDecorationLine: "line-through" }}>{money(item.selling_price_cents)}</Text>
          </View>
        ) : (
          <Text style={styles.listRowPrice}>{money(item.selling_price_cents)}</Text>
        )}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "600" }}>Edit →</Text>
        </View>
      </View>
    </Pressable>
  );
});

export default function ProductsScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const navClearance = (insets.bottom > 0 ? insets.bottom + 8 : (Platform.OS === "android" ? 18 : 12)) + 64;
  const { width } = useWindowDimensions();
  const numCols = width >= 1024 ? 4 : width >= 768 ? 3 : 2;
  const [items, setItems] = useState<ProductRow[]>(() => getPreloadedProducts());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [searchText, setSearchText] = useState("");
  const deferredSearch = useDeferredValue(searchText);

  const [activeCategory, setActiveCategory] = useState("ALL");
  const [filterMode, setFilterMode] = useState<"ALL" | "NO_STOCK" | "LOW_STOCK" | "NO_COST" | "UNCATEGORIZED" | "ON_SALE">("ALL");
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exportConfirmVisible, setExportConfirmVisible] = useState(false);
  const { alert, showAlert, hideAlert } = useAlert();

  // Quick Sale / Markdown modal states
  const [quickSaleOpen, setQuickSaleOpen] = useState(false);
  const [quickSaleProduct, setQuickSaleProduct] = useState<ProductRow | null>(null);
  const [quickSaleOnSale, setQuickSaleOnSale] = useState(false);
  const [quickSalePriceText, setQuickSalePriceText] = useState("");
  const [quickSaleSaving, setQuickSaleSaving] = useState(false);
  const quickSaleSavingRef = useRef(false);
  const handlePressProductItem = useCallback((id: number) => {
    router.push(`/product/${id}`);
  }, [router]);

  const handleLongPressProductItem = useCallback((p: ProductRow) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => { });
    setQuickSaleProduct(p);
    setQuickSaleOnSale(p.is_on_sale === 1);
    setQuickSalePriceText(p.sale_price_cents != null ? (p.sale_price_cents / 100).toFixed(2) : "");
    setQuickSaleSaving(false);
    setQuickSaleOpen(true);
  }, []);

  async function refresh() {
    try {
      const db = await getDb();
      const rows = await listActiveProducts(db);
      if (!areProductsEqual(itemsRef.current, rows)) {
        setItems(rows);
        setPreloadedProducts(rows);
      }
    } catch (e) {
      console.warn("[ProductsScreen] refresh failed:", e);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        refresh();
      }, 350);
      return () => clearTimeout(timer);
    }, [])
  );

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 1800);
  }

  async function onExport(type: "pdf" | "csv") {
    if (exporting || items.length === 0) return;
    setExporting(true);
    try {
      const db = await getDb();
      const businessName = await getBusinessDisplayName(db);

      if (type === "pdf") {
        await exportStockPdf({ businessName, products: items });
      } else {
        const header = "Product,Category,Barcode,Selling Price,Cost Price,Wholesale Price,Wholesale Min Qty,On Sale,Sale Price,Unit,Track Stock,Current Stock,Reorder Level,Active";
        const sortedForCsv = [...items].sort((a, b) => {
          const catA = (a.category ?? "").trim().toLowerCase();
          const catB = (b.category ?? "").trim().toLowerCase();
          if (catA !== catB) {
            if (!catA) return 1;
            if (!catB) return -1;
            return catA.localeCompare(catB);
          }
          return a.name.localeCompare(b.name);
        });
        const rows = sortedForCsv.map((p) => [
          `"${p.name.replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
          `"${(p.category ?? "").replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
          `"${(p.barcode ?? "").replace(/"/g, '""')}"`,
          (p.selling_price_cents / 100).toFixed(2),
          ((p.cost_price_cents ?? 0) / 100).toFixed(2),
          p.wholesale_price_cents != null ? (p.wholesale_price_cents / 100).toFixed(2) : "",
          p.wholesale_min_qty != null ? p.wholesale_min_qty : "",
          p.is_on_sale === 1 ? "Yes" : "No",
          (p.is_on_sale === 1 && p.sale_price_cents != null) ? (p.sale_price_cents / 100).toFixed(2) : "",
          `"${(p.unit ?? "").replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`,
          p.track_stock === 1 ? "Yes" : "No",
          p.current_stock,
          p.reorder_level,
          p.is_active === 1 ? "Yes" : "No",
        ].join(","));
        const csv = "\uFEFF" + [header, ...rows].join("\n");

        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const safeName = businessName.replace(/[^a-zA-Z0-9]/g, "_");
        const filename = `${safeName}_Inventory_${dateStr}.csv`;
        const csvUri = `${FileSystem.cacheDirectory}${filename}`;

        try {
          const info = await FileSystem.getInfoAsync(csvUri);
          if (info.exists) await FileSystem.deleteAsync(csvUri, { idempotent: true });
        } catch (e) {
          console.warn("[inventoryCsv] could not delete old file:", e);
        }

        await FileSystem.writeAsStringAsync(csvUri, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          try {
            await Sharing.shareAsync(csvUri, {
              mimeType: "text/csv",
              dialogTitle: `${businessName} — Inventory Export`,
              UTI: "public.comma-separated-values-text",
            });
          } catch (e) {
            console.warn("[inventoryCsv] Share failed:", e);
            showAlert(
              "CSV Saved",
              `File saved to ${filename}\n\nCouldn't open share dialog. You can find the file in your device's cache folder.`
            );
          }
        } else {
          showAlert(
            "CSV Saved",
            `File saved to ${filename}\n\nSharing is not available on this device.`
          );
        }
      }
    } catch (e: any) {
      showAlert("Export failed", e?.message ?? String(e), "danger");
    } finally {
      setExporting(false);
    }
  }

  function promptExport() {
    setExportConfirmVisible(true);
  }

  // Pre-indexed lowercased search tokens for fast matching
  const productSearchIndex = useMemo(() => {
    const map = new Map<number, { name: string; barcode: string; category: string }>();
    for (const p of items) {
      map.set(p.id, {
        name: (p.name || "").toLowerCase(),
        barcode: (p.barcode || "").toLowerCase(),
        category: (p.category || "").toLowerCase(),
      });
    }
    return map;
  }, [items]);

  // Combined single-pass computation for categories, low stock, and out-of-stock counts
  const { categories, lowStockCount, outCount } = useMemo(() => {
    const set = new Set<string>();
    let hasSale = false;
    let low = 0;
    let out = 0;

    for (const p of items) {
      if (p.is_on_sale === 1) {
        hasSale = true;
      }
      if (p.track_stock === 1) {
        if (p.current_stock <= 0) {
          out++;
        } else if (p.current_stock <= p.reorder_level) {
          low++;
        }
      }
      const c = (p.category ?? "").trim();
      if (c) set.add(c);
    }

    const list = ["ALL"];
    if (hasSale) {
      list.push("SALE");
    }
    list.push(...Array.from(set).sort());

    return { categories: list, lowStockCount: low, outCount: out };
  }, [items]);

  useEffect(() => {
    if (!categories.includes(activeCategory)) {
      setActiveCategory("ALL");
    }
  }, [categories, activeCategory]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const normCategory = activeCategory.toLowerCase();

    return items.filter((p) => {
      const tokens = productSearchIndex.get(p.id);
      const cat = tokens ? tokens.category : (p.category ?? "").toLowerCase();

      let catOk = false;
      if (activeCategory === "ALL") {
        catOk = true;
      } else if (activeCategory === "SALE") {
        catOk = p.is_on_sale === 1;
      } else {
        catOk = cat === normCategory;
      }
      if (!catOk) return false;

      if (filterMode === "NO_STOCK" && (p.track_stock === 0 || p.current_stock > 0)) return false;
      if (filterMode === "LOW_STOCK" && (p.track_stock === 0 || p.current_stock <= 0 || p.current_stock > p.reorder_level)) return false;
      if (filterMode === "NO_COST" && p.cost_price_cents !== null && p.cost_price_cents > 0) return false;
      if (filterMode === "UNCATEGORIZED" && (p.category ?? "").trim() !== "") return false;
      if (filterMode === "ON_SALE" && p.is_on_sale !== 1) return false;

      if (!q) return true;
      const nameStr = tokens ? tokens.name : p.name.toLowerCase();
      const barcodeStr = tokens ? tokens.barcode : (p.barcode ?? "").toLowerCase();
      return nameStr.includes(q) || barcodeStr.includes(q);
    });
  }, [items, deferredSearch, activeCategory, filterMode, productSearchIndex]);

  // ── List header: category pills + search bar ──
  const categoryRow = categories.length > 1 ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginTop: 10, marginBottom: 8 }}
      contentContainerStyle={{ alignItems: "center" }}
    >
      {categories.map((c) => (
        <CatPill key={c} label={c} active={c === activeCategory} onPress={() => setActiveCategory(c)} />
      ))}
    </ScrollView>
  ) : null;

  const searchBar = (
    <View style={{ flexDirection: "row", gap: 8, marginBottom: 8, marginTop: categories.length > 1 ? 0 : 10 }}>
      <View style={[styles.searchBar, { flex: 1, marginBottom: 0 }]}>
        <Feather name="search" size={15} color={theme.muted} style={{ marginRight: 6 }} />
        <TextInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search products…"
          placeholderTextColor={theme.muted}
          style={styles.searchInput}
        />
        {searchText.length > 0 && (
          <Pressable onPress={() => setSearchText("")} hitSlop={10}>
            <Feather name="x" size={15} color={theme.sub} />
          </Pressable>
        )}
      </View>
      <Pressable
        onPress={() => setFilterModalOpen(true)}
        style={({ pressed }) => ({
          justifyContent: "center", alignItems: "center",
          paddingHorizontal: 12, borderRadius: 12,
          backgroundColor: filterMode === "ALL" ? theme.panel : theme.primary + "22",
          borderWidth: 1,
          borderColor: filterMode === "ALL" ? theme.border : theme.primary,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Feather name="sliders" size={16} color={filterMode === "ALL" ? theme.sub : theme.primary} />
      </Pressable>
    </View>
  );

  // ── Empty state ──
  const emptyState = (
    <View style={styles.emptyState}>
      <Feather name="box" size={40} color={theme.muted} />
      <Text style={styles.emptyTitle}>{items.length === 0 ? "No products yet" : "No results found"}</Text>
      <Text style={styles.emptySub}>{items.length === 0 ? "Tap + Add to create your first product" : "Try a different search or category"}</Text>
    </View>
  );

  const renderGridItem = useCallback(({ item }: { item: ProductRow }) => (
    <GridCard
      item={item}
      onPress={handlePressProductItem}
      onLongPress={handleLongPressProductItem}
      theme={theme}
      styles={styles}
    />
  ), [handlePressProductItem, handleLongPressProductItem, theme, styles]);

  const renderListItem = useCallback(({ item }: { item: ProductRow }) => (
    <ListRow
      item={item}
      onPress={handlePressProductItem}
      onLongPress={handleLongPressProductItem}
      theme={theme}
      styles={styles}
    />
  ), [handlePressProductItem, handleLongPressProductItem, theme, styles]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={styles.headerTitle}>Inventory</Text>
          <Text style={styles.headerSub} numberOfLines={2}>
            {items.length} active
            {lowStockCount > 0 ? ` • ` : ""}
            {lowStockCount > 0 && <Text style={{ color: theme.warn }}>{lowStockCount} low</Text>}
            {outCount > 0 ? ` • ` : ""}
            {outCount > 0 && <Text style={{ color: theme.danger }}>{outCount} out</Text>}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <Pressable onPress={promptExport} disabled={exporting || items.length === 0} style={({ pressed }) => [styles.exportBtn, { flexDirection: "row", alignItems: "center", gap: 5 }, (pressed || exporting) && { opacity: 0.5 }]}>
            <Feather name="upload" size={13} color={theme.primary} />
            <Text style={styles.exportBtnText}>{exporting ? "…" : "Export"}</Text>
          </Pressable>
          <View style={styles.viewToggle}>
            <Pressable onPress={() => setViewMode("grid")} style={[styles.toggleBtn, viewMode === "grid" && styles.toggleBtnActive]}>
              <Feather name="grid" size={15} color={viewMode === "grid" ? theme.primary : theme.sub} />
            </Pressable>
            <Pressable onPress={() => setViewMode("list")} style={[styles.toggleBtn, viewMode === "list" && styles.toggleBtnActive]}>
              <Feather name="list" size={15} color={viewMode === "list" ? theme.primary : theme.sub} />
            </Pressable>
          </View>
        </View>
      </View>

      {toastMsg && (
        <View style={[styles.toast, { flexDirection: "row", alignItems: "center", gap: 6 }]} pointerEvents="none">
          <Feather name="check-circle" size={14} color="#fff" />
          <Text style={styles.toastText}>{toastMsg}</Text>
        </View>
      )}

      <View style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: theme.pad }}>
          {categoryRow}
          {searchBar}
        </View>

        {filtered.length === 0 ? (
          emptyState
        ) : viewMode === "grid" ? (
          <FlatList
            key={`grid-${numCols}`}
            data={filtered}
            keyExtractor={(x) => String(x.id)}
            numColumns={numCols}
            columnWrapperStyle={{ gap: 10, marginBottom: 10 }}
            contentContainerStyle={{ paddingHorizontal: theme.pad, paddingTop: 0, paddingBottom: navClearance + 84 }}
            showsVerticalScrollIndicator={false}
            // ✅ Performance optimizations
            removeClippedSubviews={Platform.OS === "android"}
            maxToRenderPerBatch={6}
            windowSize={4}
            initialNumToRender={8}
            updateCellsBatchingPeriod={50}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await Promise.all([
                    refresh(),
                    new Promise(resolve => setTimeout(resolve, 200)),
                  ]);
                  setRefreshing(false);
                }}
                colors={[theme.primary]}
                tintColor={theme.primary}
              />
            }
            renderItem={renderGridItem}
          />
        ) : (
          <FlatList
            key="list"
            data={filtered}
            keyExtractor={(x) => String(x.id)}
            numColumns={1}
            contentContainerStyle={{ paddingHorizontal: theme.pad, paddingTop: 0, paddingBottom: navClearance + 84 }}
            showsVerticalScrollIndicator={false}
            // ✅ Performance optimizations
            removeClippedSubviews={Platform.OS === "android"}
            maxToRenderPerBatch={6}
            windowSize={4}
            initialNumToRender={8}
            updateCellsBatchingPeriod={50}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await Promise.all([
                    refresh(),
                    new Promise(resolve => setTimeout(resolve, 200)),
                  ]);
                  setRefreshing(false);
                }}
                colors={[theme.primary]}
                tintColor={theme.primary}
              />
            }
            renderItem={renderListItem}
          />
        )}
      </View>

      {/* ── Kompra FAB — routes to history screen ── */}
      <Pressable
        onPress={() => router.push("/purchase")}
        style={({ pressed }) => [
          styles.kompraFab,
          { bottom: navClearance + 14 + 56 + 10 },
          pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }
        ]}
      >
        <Feather name="shopping-bag" size={22} color="#fff" />
      </Pressable>

      {/* ── Add Product FAB ── */}
      <Pressable
        onPress={() => router.push("/product/add")}
        style={({ pressed }) => [
          styles.fab,
          { bottom: navClearance + 14 },
          pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }
        ]}
      >
        <Feather name="plus" size={20} color="#fff" />
        <Text style={styles.fabLabel}>Add</Text>
      </Pressable>

      {/* ── Export Format Selection ── */}
      <Modal visible={exportConfirmVisible} transparent animationType="fade" onRequestClose={() => setExportConfirmVisible(false)}>
        {exportConfirmVisible && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 8 }}>Export Inventory</Text>
              <Text style={{ color: theme.sub, fontSize: 14, marginBottom: 20 }}>Export {items.length} product{items.length !== 1 ? "s" : ""}?</Text>
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    onExport("pdf");
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: theme.primary,
                    borderRadius: 12,
                    paddingVertical: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Feather name="file-text" size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>PDF</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setExportConfirmVisible(false);
                    onExport("csv");
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: theme.primary,
                    borderRadius: 12,
                    paddingVertical: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Feather name="grid" size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>CSV</Text>
                </Pressable>
                <Pressable
                  onPress={() => setExportConfirmVisible(false)}
                  style={({ pressed }) => ({
                    backgroundColor: theme.tabInactiveBg,
                    borderRadius: 12,
                    paddingVertical: 14,
                    alignItems: "center",
                    borderWidth: 1,
                    borderColor: theme.border,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 15 }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      <Modal visible={filterModalOpen} transparent animationType="fade" onRequestClose={() => setFilterModalOpen(false)}>
        {filterModalOpen && (
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 20 }}>
            <View style={{ width: "100%", maxWidth: 320, backgroundColor: theme.panel, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: theme.border }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <Text style={{ fontSize: 18, fontWeight: "900", color: theme.text }}>Filter Products</Text>
                <Pressable onPress={() => setFilterModalOpen(false)} hitSlop={10}>
                  <Feather name="x" size={18} color={theme.sub} />
                </Pressable>
              </View>

              {([
                { id: "ALL", label: "All Products" },
                { id: "ON_SALE", label: "On Sale Products" },
                { id: "UNCATEGORIZED", label: "Uncategorized (No Category)" },
                { id: "NO_STOCK", label: "Out of Stock (Zero/Negative)" },
                { id: "LOW_STOCK", label: "Low Stock" },
                { id: "NO_COST", label: "No Capital / Cost Price" },
              ] as const).map((opt) => (
                <Pressable
                  key={opt.id}
                  onPress={() => { setFilterMode(opt.id); setFilterModalOpen(false); }}
                  style={({ pressed }) => ({
                    paddingVertical: 14, paddingHorizontal: 16, borderRadius: 10,
                    backgroundColor: filterMode === opt.id ? theme.tabActiveBg : theme.bg,
                    borderWidth: 1.5, borderColor: filterMode === opt.id ? theme.primary : theme.border,
                    marginBottom: 8, opacity: pressed ? 0.7 : 1
                  })}
                >
                  <Text style={{ color: filterMode === opt.id ? theme.primary : theme.text, fontWeight: "800", fontSize: 14 }}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </Modal>

      {/* ── QUICK SALE/MARKDOWN MODAL ── */}
      <Modal
        visible={quickSaleOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!quickSaleSaving) {
            setQuickSaleOpen(false);
            setQuickSaleProduct(null);
          }
        }}
      >
        {quickSaleOpen && (
          <View style={styles.modalOverlay}>
            <View style={styles.modalBox}>
              <Text style={styles.modalTitle}>Quick Sale: {quickSaleProduct?.name}</Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 16 }}>
                Regular Price: {quickSaleProduct ? money(quickSaleProduct.selling_price_cents) : ""}
              </Text>

              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={{ color: theme.text, fontSize: 14, fontWeight: "800" }}>Put on sale</Text>
                  <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>Discount this item</Text>
                </View>
                <Pressable
                  onPress={() => {
                    const next = !quickSaleOnSale;
                    setQuickSaleOnSale(next);
                    if (next && !quickSalePriceText && quickSaleProduct) {
                      setQuickSalePriceText((quickSaleProduct.selling_price_cents / 100).toFixed(2));
                    }
                  }}
                  style={({ pressed }) => ({
                    paddingVertical: 8,
                    paddingHorizontal: 16,
                    borderRadius: 10,
                    backgroundColor: quickSaleOnSale ? theme.tabActiveBg : theme.tabInactiveBg,
                    borderWidth: 1.5,
                    borderColor: quickSaleOnSale ? theme.primary : theme.border,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{ color: quickSaleOnSale ? theme.primary : theme.text, fontWeight: "800", fontSize: 13 }}>
                    {quickSaleOnSale ? "ON SALE" : "OFF"}
                  </Text>
                </Pressable>
              </View>

              {quickSaleOnSale && (
                <>
                  <Text style={styles.fieldLabel}>Sale Price (₱)</Text>
                  <View style={[styles.textInputBox, { marginBottom: 12, borderColor: theme.danger + "66" }]}>
                    <Text style={{ color: theme.danger, fontSize: 18, fontWeight: "900", marginRight: 8 }}>₱</Text>
                    <TextInput
                      value={quickSalePriceText}
                      onChangeText={setQuickSalePriceText}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={theme.muted}
                      style={[styles.textInputField, { flex: 1, fontSize: 20, fontWeight: "900", color: theme.danger }]}
                      autoFocus
                    />
                  </View>

                  {(() => {
                    if (!quickSaleProduct) return null;
                    const reg = quickSaleProduct.selling_price_cents / 100;
                    const sale = Number(quickSalePriceText);
                    if (Number.isFinite(reg) && Number.isFinite(sale) && reg > 0 && sale > 0 && sale < reg) {
                      const diff = reg - sale;
                      const pct = Math.round((diff / reg) * 100);
                      return (
                        <View style={{ padding: 10, borderRadius: 10, backgroundColor: theme.danger + "11", borderWidth: 1, borderColor: theme.danger + "33", marginBottom: 16 }}>
                          <Text style={{ color: theme.danger, fontWeight: "800", fontSize: 13, textAlign: "center" }}>
                            ~~₱{reg.toFixed(2)}~~ → ₱{sale.toFixed(2)}  ({pct}% OFF)
                          </Text>
                        </View>
                      );
                    }
                    return null;
                  })()}
                </>
              )}

              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable
                  onPress={() => {
                    setQuickSaleOpen(false);
                    setQuickSaleProduct(null);
                  }}
                  disabled={quickSaleSaving}
                  style={[styles.modalBtn, { flex: 1 }]}
                >
                  <Text style={styles.modalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    if (quickSaleSavingRef.current || quickSaleSaving || !quickSaleProduct) return;
                    let salePriceCents: number | null = null;
                    if (quickSaleOnSale) {
                      const trimmedSale = quickSalePriceText.trim().replace(/,/g, "");
                      const parsedSale = Number(trimmedSale);
                      if (!trimmedSale || !Number.isFinite(parsedSale) || parsedSale <= 0 || parsedSale > 10_000_000) {
                        showAlert("Invalid", "Enter a valid sale price.", "danger");
                        return;
                      }
                      salePriceCents = Math.round(parsedSale * 100);
                      if (!Number.isFinite(salePriceCents) || salePriceCents < 1 || salePriceCents >= quickSaleProduct.selling_price_cents) {
                        showAlert("Invalid", "Sale price must be less than regular price.", "danger");
                        return;
                      }
                    }

                    quickSaleSavingRef.current = true;
                    setQuickSaleSaving(true);
                    try {
                      const db = await getDb();
                      await updateProduct(db, quickSaleProduct.id, {
                        is_on_sale: quickSaleOnSale ? 1 : 0,
                        sale_price_cents: quickSaleOnSale ? salePriceCents : null,
                      });

                      await refresh();
                      setQuickSaleOpen(false);
                      setQuickSaleProduct(null);
                      showToast("Product updated!");
                    } catch (e: any) {
                      showAlert("Failed to save", e?.message ?? String(e), "danger");
                    } finally {
                      quickSaleSavingRef.current = false;
                      setQuickSaleSaving(false);
                    }
                  }}
                  disabled={quickSaleSaving}
                  style={[styles.modalBtn, styles.modalBtnPrimary, { flex: 2 }]}
                >
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>
                    {quickSaleSaving ? "Saving…" : "Save"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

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

  return useMemo(() => StyleSheet.create({
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.pad, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: theme.border },
    headerTitle: { color: theme.text, fontSize: 22, fontWeight: "800" },
    headerSub: { color: theme.sub, fontSize: 12, marginTop: 2 },
    kompraFab: { position: "absolute", right: theme.pad, height: 56, width: 56, borderRadius: 999, backgroundColor: theme.primary2, alignItems: "center", justifyContent: "center", shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 10, elevation: 8 },
    exportBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: theme.tabActiveBg, borderWidth: 1, borderColor: theme.primary + "55" },
    exportBtnText: { color: theme.primary, fontWeight: "800", fontSize: 13 },
    viewToggle: { flexDirection: "row", backgroundColor: theme.tabInactiveBg, borderRadius: 10, borderWidth: 1, borderColor: theme.border, overflow: "hidden" },
    toggleBtn: { paddingVertical: 7, paddingHorizontal: 10 },
    toggleBtnActive: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary },
    toast: { position: "absolute", left: 20, right: 20, top: 72, zIndex: 999, alignItems: "center" },
    toastText: { color: theme.text, fontWeight: "800", fontSize: 13, backgroundColor: theme.panel, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 999, borderWidth: 1, borderColor: theme.primary + "55", overflow: "hidden" },
    searchBar: { flexDirection: "row", alignItems: "center", backgroundColor: theme.panel, borderRadius: 12, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
    searchInput: { flex: 1, color: theme.text, fontSize: 14, fontWeight: "600", paddingVertical: 0 },
    emptyState: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 60 },
    emptyTitle: { color: theme.text, fontSize: 18, fontWeight: "800", marginTop: 12 },
    emptySub: { color: theme.sub, fontSize: 13, marginTop: 6, textAlign: "center" },
    gridCard: { flex: 1, backgroundColor: theme.panel, borderRadius: 16, borderWidth: 1.5, borderColor: theme.border, padding: 12, minHeight: 130 },
    gridCardName: { color: theme.text, fontSize: 14, fontWeight: "900", marginBottom: 4 },
    gridCardPrice: { color: theme.primary, fontSize: 17, fontWeight: "900" },
    gridCardUnit: { color: theme.muted, fontSize: 11, marginTop: 2 },
    gridCardFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 },
    gridCardStock: { color: theme.sub, fontSize: 11, fontWeight: "600", flex: 1 },
    listRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: theme.panel, borderRadius: 14, borderWidth: 1, borderColor: theme.border, padding: 14, marginBottom: 8 },
    listRowName: { color: theme.text, fontSize: 15, fontWeight: "800" },
    listRowMeta: { color: theme.sub, fontSize: 12, marginTop: 4 },
    listRowPrice: { color: theme.primary, fontSize: 16, fontWeight: "900" },
    restockBtn: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: theme.primary + "22", borderWidth: 1, borderColor: theme.primary + "55" },
    restockBtnText: { color: theme.primary, fontWeight: "900", fontSize: 12 },
    wBadge: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: theme.warn + "22", borderWidth: 1, borderColor: theme.warn + "55" },
    fab: { position: "absolute", right: theme.pad, height: 56, paddingHorizontal: 20, borderRadius: 999, backgroundColor: theme.primary, flexDirection: "row", alignItems: "center", gap: 8, shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 10, elevation: 8 },
    fabLabel: { color: "#fff", fontWeight: "900", fontSize: 15 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.72)", alignItems: "center", justifyContent: "center", padding: 20 },
    modalBox: { width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: theme.border },
    modalTitle: { color: theme.text, fontSize: 18, fontWeight: "900", marginBottom: 6 },
    modalBtn: { paddingVertical: 14, borderRadius: 12, alignItems: "center", backgroundColor: theme.tabInactiveBg, borderWidth: 1, borderColor: theme.border },
    modalBtnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary },
    modalBtnText: { color: theme.text, fontWeight: "800", fontSize: 15 },
    fieldLabel: { color: theme.sub, fontSize: 13, fontWeight: "800", marginBottom: 6, marginTop: 14 },
    textInputBox: { flexDirection: "row", alignItems: "center", backgroundColor: theme.bg, borderRadius: 10, borderWidth: 1.5, borderColor: theme.border, paddingHorizontal: 12, paddingVertical: 10 },
    textInputField: { color: theme.text, fontSize: 16, fontWeight: "600", paddingVertical: 0 },
  }), [theme]);
};