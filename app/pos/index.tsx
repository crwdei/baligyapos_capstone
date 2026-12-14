// app/pos/index.tsx
import { useFocusEffect } from "@react-navigation/native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import * as Crypto from "expo-crypto";
import React, { useCallback, useEffect, useMemo, useState, useDeferredValue, memo, useRef } from "react";
import {
  BackHandler,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  Switch,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getDb } from "../../src/infra/db";
import { listActiveProducts, ProductRow, updateProduct } from "../../src/infra/productRepo";
import {
  getBirVatStatus,
  getBusinessDisplayName,
  getReceiptPaperSize,
  getBusinessAddress,
  getBusinessPhone,
  getReceiptFooter,
} from "../../src/services/businessMode";
import {
  getPreloadedProducts,
  setPreloadedProducts,
  getPreloadedCustomerStubs,
  getPreloadedSettings,
} from "../../src/services/appPreloadService";
import { BirVatStatus, computeScPwdTotals } from "../../src/services/receipt/scPwdMath";
import { checkoutAtomic, PaymentType } from "../../src/services/checkoutService";
import { printReceipt, ReceiptLine } from "../../src/services/receiptService";
import { ThemedAlert, ThemedConfirm } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

import { CartLine, CustomerStub } from "./posTypes";
import { useStyles } from "./posStyles";
import { isDecimalUnit, money, CatPill, ProductCard, CartRow, CashPreset, CartPanel } from "./components/PosComponents";
// ─── Helpers ──────────────────────────────────────────────────
function normalize(s: string) { return s.trim().toLowerCase(); }

function computeEffectiveUnitPrice(
  baseCents: number,
  isOnSale: boolean,
  saleCents: number | null,
  wholesaleCents: number | null,
  wholesaleMinQty: number | null,
  qty: number
): number {
  const prices = [baseCents];
  if (isOnSale && saleCents != null) prices.push(saleCents);
  if (wholesaleMinQty != null && wholesaleCents != null && qty >= wholesaleMinQty) {
    prices.push(wholesaleCents);
  }
  return Math.min(...prices);
}

function getProductEffectiveUnitPrice(p: ProductRow, qty: number): number {
  return computeEffectiveUnitPrice(
    p.selling_price_cents,
    p.is_on_sale === 1,
    p.sale_price_cents ?? null,
    p.wholesale_price_cents ?? null,
    p.wholesale_min_qty ?? null,
    qty
  );
}

function areProductsEqual(a: ProductRow[], b: ProductRow[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = b[i];
    if (
      p1.id !== p2.id ||
      p1.name !== p2.name ||
      p1.selling_price_cents !== p2.selling_price_cents ||
      p1.sale_price_cents !== p2.sale_price_cents ||
      p1.is_on_sale !== p2.is_on_sale ||
      p1.current_stock !== p2.current_stock ||
      p1.is_active !== p2.is_active ||
      p1.category !== p2.category ||
      p1.unit !== p2.unit ||
      p1.pricing_mode !== p2.pricing_mode ||
      p1.updated_at !== p2.updated_at
    ) {
      return false;
    }
  }
  return true;
}

function areCustomersEqual(a: CustomerStub[], b: CustomerStub[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].name !== b[i].name || a[i].balance_cents !== b[i].balance_cents) {
      return false;
    }
  }
  return true;
}

const MemoizedProductItem = memo(function MemoizedProductItem({
  item,
  cartQty,
  cartQtyLabel,
  onPress,
  onLongPress,
  onDec,
  theme,
  styles,
}: {
  item: ProductRow;
  cartQty: number;
  cartQtyLabel: string;
  onPress: (item: ProductRow) => void;
  onLongPress: (id: number) => void;
  onDec: (id: number) => void;
  theme?: any;
  styles?: any;
}) {
  const handlePress = useCallback(() => onPress(item), [onPress, item]);
  const handleLongPress = useCallback(() => onLongPress(item.id), [onLongPress, item.id]);
  const handleDec = useCallback(() => onDec(item.id), [onDec, item.id]);

  return (
    <ProductCard
      item={item}
      cartQty={cartQty}
      cartQtyLabel={cartQtyLabel}
      onPress={handlePress}
      onLongPress={handleLongPress}
      onDec={handleDec}
      theme={theme}
      styles={styles}
    />
  );
});

// ─── Global Cache ─────────────────────────────────────────────
export async function prewarmPosCache(passedDb?: any) {
  try {
    const db = passedDb || (await getDb());
    const prods = await listActiveProducts(db);
    setPreloadedProducts(prods);
  } catch (_) {}
}

// ─── Main Screen ──────────────────────────────────────────────
export default function PosScreen() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const isNarrow = width < 768;
  const CARD_GAP = 10;
  const insets = useSafeAreaInsets();
  const [vatStatus, setVatStatus] = useState<BirVatStatus>(() =>
    getPreloadedSettings().birVatStatus === "VAT" ? "VAT" : "NON-VAT"
  );
  const [products, setProducts] = useState<ProductRow[]>(() => getPreloadedProducts());
  const productsRef = useRef(products);
  productsRef.current = products;
  const [customers, setCustomers] = useState<CustomerStub[]>(() => getPreloadedCustomerStubs());
  const customersRef = useRef(customers);
  customersRef.current = customers;
  const [searchText, setSearchText] = useState("");
  const [activeCategory, setActiveCategory] = useState("ALL");
  const [cart, setCart] = useState<CartLine[]>([]);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [cartSheetOpen, setCartSheetOpen] = useState(false);

  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [weightProduct, setWeightProduct] = useState<ProductRow | null>(null);
  const [weightIsEditing, setWeightIsEditing] = useState(false);
  const [kgText, setKgText] = useState("");
  const [weightUnit, setWeightUnit] = useState<"g" | "kg">("g");

  const [qtyModalOpen, setQtyModalOpen] = useState(false);
  const [qtyModalProduct, setQtyModalProduct] = useState<ProductRow | null>(null);
  const [qtyModalCartLine, setQtyModalCartLine] = useState<CartLine | null>(null);
  const [qtyText, setQtyText] = useState("");

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PaymentType>("CASH");
  const [cashReceivedText, setCashReceivedText] = useState("");
  const [cashlessRef, setCashlessRef] = useState("");
  const [utangName, setUtangName] = useState("");
  const [utangSearch, setUtangSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);

  // SC/PWD State
  const [applyScPwd, setApplyScPwd] = useState(false);
  const [scPwdId, setScPwdId] = useState("");
  const [scPwdName, setScPwdName] = useState("");

  const [checkingOut, setCheckingOut] = useState(false);
  const checkingOutRef = useRef(false);
  const checkoutSessionIdRef = useRef<string | null>(null);

  const [successVisible, setSuccessVisible] = useState(false);
  const [successData, setSuccessData] = useState<{
    receiptNo: string; total: number; change: number;
    subtotal?: number;
    paymentType: PaymentType; customerName: string;
    cashlessRef: string; cartSnapshot: ReceiptLine[];
    saleDatetime: Date;
    scPwdId?: string | null; scPwdName?: string | null;
    vatExemptCents?: number; vatAmountCents?: number; scPwdDiscountCents?: number;
    baseDiscountCents?: number;
  } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [backConfirmVisible, setBackConfirmVisible] = useState(false);
  const [clearCartConfirmVisible, setClearCartConfirmVisible] = useState(false);

  // Validation error modals
  const [errorModalVisible, setErrorModalVisible] = useState(false);
  const [errorModalTitle, setErrorModalTitle] = useState("");
  const [errorModalMessage, setErrorModalMessage] = useState("");

  // Quick Sale / Markdown modal
  const [quickSaleOpen, setQuickSaleOpen] = useState(false);
  const [quickSaleProduct, setQuickSaleProduct] = useState<ProductRow | null>(null);
  const [quickSaleOnSale, setQuickSaleOnSale] = useState(false);
  const [quickSalePriceText, setQuickSalePriceText] = useState("");
  const [quickSaleSaving, setQuickSaleSaving] = useState(false);
  const quickSaleSavingRef = useRef(false);

  const refreshData = useCallback(async () => {
    try {
      const db = await getDb();
      const [rows, custRows, currentVatStatus] = await Promise.all([
        listActiveProducts(db),
        db.getAllAsync<CustomerStub>(
          "SELECT id, name, balance_cents FROM customers ORDER BY name COLLATE NOCASE ASC"
        ),
        getBirVatStatus(db),
      ]);
      const normalizedVat: BirVatStatus = currentVatStatus === "VAT" ? "VAT" : "NON-VAT";
      setPreloadedProducts(rows);

      setVatStatus((prev) => (prev === normalizedVat ? prev : normalizedVat));
      if (!areProductsEqual(productsRef.current, rows)) {
        setProducts(rows);
      }
      if (!areCustomersEqual(customersRef.current, custRows)) {
        setCustomers(custRows);
      }
    } catch (_) {}
  }, []);

  async function refreshProducts() {
    return refreshData();
  }

  async function refreshCustomers() {
    return refreshData();
  }

  useFocusEffect(
    useCallback(() => {
      const preVat: BirVatStatus = getPreloadedSettings().birVatStatus === "VAT" ? "VAT" : "NON-VAT";
      setVatStatus((prev) => (prev === preVat ? prev : preVat));
      const timer = setTimeout(() => {
        refreshData();
      }, 350);
      return () => clearTimeout(timer);
    }, [refreshData])
  );

  // ── Back button confirmation ──────────────────────────────────
  function handleBackPress() {
    if (cart.length > 0) {
      setBackConfirmVisible(true);
    } else {
      router.back();
    }
  }

  // ── Error modal helper ────────────────────────────────────────
  function showError(title: string, message: string) {
    setErrorModalTitle(title);
    setErrorModalMessage(message);
    setErrorModalVisible(true);
  }

  useEffect(() => {
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (cart.length > 0) {
        setBackConfirmVisible(true);
        return true;
      }
      return false;
    });
    return () => backHandler.remove();
  }, [cart.length]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    let hasSale = false;
    for (const p of products) {
      if (p.is_on_sale === 1) {
        hasSale = true;
      }
      const c = (p.category ?? "").trim();
      if (c) set.add(c);
    }
    const sorted = Array.from(set)
      .filter((c) => c !== "Fee")
      .sort((a, b) => a.localeCompare(b));
    if (set.has("Fee")) sorted.push("Fee");
    const list = ["ALL"];
    if (hasSale) {
      list.push("SALE");
    }
    list.push(...sorted);
    return list;
  }, [products]);

  useEffect(() => {
    if (!categories.includes(activeCategory)) {
      setActiveCategory("ALL");
    }
  }, [categories, activeCategory]);

  const productSearchIndex = useMemo(() => {
    const map = new Map<number, { nameLower: string; barcodeLower: string; catLower: string }>();
    for (const p of products) {
      map.set(p.id, {
        nameLower: p.name.toLowerCase(),
        barcodeLower: (p.barcode ?? "").toLowerCase(),
        catLower: (p.category ?? "").trim().toLowerCase(),
      });
    }
    return map;
  }, [products]);

  const normalizedActiveCategory = useMemo(() => activeCategory.trim().toLowerCase(), [activeCategory]);

  const deferredSearchText = useDeferredValue(searchText);
  const filteredProducts = useMemo(() => {
    const q = deferredSearchText.trim().toLowerCase();
    const isAll = activeCategory === "ALL";
    const isSale = activeCategory === "SALE";

    return products.filter((p) => {
      if (isSale) {
        if (p.is_on_sale !== 1) return false;
      } else if (!isAll) {
        const indexed = productSearchIndex.get(p.id);
        if (!indexed || indexed.catLower !== normalizedActiveCategory) return false;
      }

      if (!q) return true;
      const indexed = productSearchIndex.get(p.id);
      if (!indexed) return false;
      return indexed.nameLower.includes(q) || (indexed.barcodeLower !== "" && indexed.barcodeLower.includes(q));
    });
  }, [products, deferredSearchText, activeCategory, normalizedActiveCategory, productSearchIndex]);

  const subtotalCents = useMemo(
    () => cart.reduce((s, l) => s + Math.round(l.qty * l.unitPriceCents), 0), [cart]
  );

  const totalDueCents = useMemo(
    () =>
      computeScPwdTotals({
        subtotalCents,
        vatStatus,
        applyScPwd,
      }).totalCents,
    [subtotalCents, vatStatus, applyScPwd]
  );

  const cashReceivedCents = useMemo(() => {
    const cleaned = (cashReceivedText || "").trim().replace(/,/g, "");
    if (!cleaned) return 0;
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n < 0) return 0;
    const cents = Math.round(n * 100);
    return Number.isFinite(cents) && cents <= 1_000_000_000 ? cents : 0;
  }, [cashReceivedText]);

  const changeCents = useMemo(
    () => (paymentType === "CASH" ? cashReceivedCents - totalDueCents : 0),
    [cashReceivedCents, totalDueCents, paymentType]
  );

  const filteredCustomers = useMemo(() => {
    if (!utangSearch.trim()) return customers;
    const q = normalize(utangSearch);
    return customers.filter((c) => normalize(c.name).includes(q));
  }, [customers, utangSearch]);

  // ── Cart lookup helper ────────────────────────────────────────
  const getCartLine = useCallback((productId: number): CartLine | undefined => {
    return cartRef.current.find((x) => x.productId === productId);
  }, []);

  // ── Format qty label for card badge ──────────────────────────
  const cartQtyLabel = useCallback((line: CartLine): string => {
    if (line.unit === "kg") {
      return line.qty < 1 ? `${Math.round(line.qty * 1000)}g` : `${line.qty.toFixed(2)}kg`;
    }
    if (isDecimalUnit(line.unit)) {
      return `${line.qty % 1 === 0 ? line.qty : line.qty.toFixed(2)}${line.unit}`;
    }
    return `×${line.qty}`;
  }, []);

  // ── Cart actions ──────────────────────────────────────────────
  const recalcLine = useCallback((line: CartLine, newQty: number): CartLine => {
    const price = computeEffectiveUnitPrice(
      line.standardPriceCents,
      line.isOnSale,
      line.salePriceCents,
      line.wholesalePriceCents,
      line.wholesaleMinQty,
      newQty
    );
    return { ...line, qty: newQty, unitPriceCents: price };
  }, []);

  const addFixed = useCallback((p: ProductRow, qty = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.productId === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        const newQty = copy[idx].qty + qty;
        copy[idx] = recalcLine(copy[idx], newQty);
        return copy;
      }
      const newLine: CartLine = {
        productId: p.id, name: p.name, unit: p.unit, pricingMode: "FIXED",
        qty: qty, standardPriceCents: p.selling_price_cents,
        wholesalePriceCents: p.wholesale_price_cents ?? null,
        wholesaleMinQty: p.wholesale_min_qty ?? null,
        salePriceCents: p.sale_price_cents ?? null,
        isOnSale: p.is_on_sale === 1,
        unitPriceCents: p.selling_price_cents
      };
      return [...prev, recalcLine(newLine, qty)];
    });
  }, [recalcLine]);

  const addWeighed = useCallback((p: ProductRow, grams: number, replaceExisting = false) => {
    if (!Number.isFinite(grams) || grams <= 0) { setWeightModalOpen(false); setTimeout(() => showError("Invalid weight", "Enter grams greater than 0."), 100); return; }
    if (grams < 1) { setWeightModalOpen(false); setTimeout(() => showError("Too light", "Minimum weight is 1 gram."), 100); return; }
    const kg = grams / 1000;
    const prevLine = cartRef.current.find((x) => x.productId === p.id);
    const targetKg = replaceExisting ? kg : (prevLine ? prevLine.qty + kg : kg);
    if (!Number.isFinite(targetKg) || targetKg > 100) {
      setWeightModalOpen(false);
      setTimeout(() => showError("Too heavy", "Max is 100 kg per line."), 100);
      return;
    }
    const effectivePrice = getProductEffectiveUnitPrice(p, targetKg);
    const lineCents = Math.round(targetKg * effectivePrice);
    if (!Number.isFinite(lineCents) || lineCents === 0) {
      setWeightModalOpen(false);
      setTimeout(() => showError("Amount too small", "Weight is too small to calculate a price."), 100);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.productId === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        const newQty = replaceExisting ? kg : copy[idx].qty + kg;
        copy[idx] = recalcLine(copy[idx], newQty);
        return copy;
      }
      const newLine: CartLine = {
        productId: p.id, name: p.name, unit: "kg", pricingMode: "WEIGHED",
        qty: kg, standardPriceCents: p.selling_price_cents,
        wholesalePriceCents: p.wholesale_price_cents ?? null,
        wholesaleMinQty: p.wholesale_min_qty ?? null,
        salePriceCents: p.sale_price_cents ?? null,
        isOnSale: p.is_on_sale === 1,
        unitPriceCents: p.selling_price_cents
      };
      return [...prev, recalcLine(newLine, kg)];
    });
  }, [recalcLine]);

  const setLineQty = useCallback((productId: number, qty: number) => {
    if (qty <= 0) setCart((prev) => prev.filter((x) => x.productId !== productId));
    else setCart((prev) => prev.map((x) => x.productId === productId ? recalcLine(x, qty) : x));
  }, [recalcLine]);

  const incLine = useCallback((productId: number) => {
    setCart((prev) => prev.map((x) => {
      if (x.productId !== productId) return x;
      const step = isDecimalUnit(x.unit) ? 0.1 : 1;
      const newQty = Number((x.qty + step).toFixed(3));
      return recalcLine(x, newQty);
    }));
  }, [recalcLine]);

  const decLine = useCallback((productId: number) => {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.productId === productId);
      if (idx < 0) return prev;
      const line = prev[idx];
      const step = isDecimalUnit(line.unit) ? 0.1 : 1;
      const newQty = Number((line.qty - step).toFixed(3));
      if (newQty <= 0) return prev.filter((x) => x.productId !== productId);
      return prev.map((x) => x.productId === productId ? recalcLine(x, newQty) : x);
    });
  }, [recalcLine]);

  const removeLine = useCallback((productId: number) => { setCart((prev) => prev.filter((x) => x.productId !== productId)); }, []);

  const clearCartConfirm = useCallback(() => {
    if (cart.length === 0) return;
    setClearCartConfirmVisible(true);
  }, [cart.length]);

  const openQtyModal = useCallback((opts: { product: ProductRow } | { cartLine: CartLine }) => {
    if ("product" in opts) { setQtyModalProduct(opts.product); setQtyModalCartLine(null); setQtyText(""); }
    else { setQtyModalProduct(null); setQtyModalCartLine(opts.cartLine); setQtyText(String(opts.cartLine.qty)); }
    setQtyModalOpen(true);
  }, []);

  const confirmQtyModal = useCallback(() => {
    const qty = Number(qtyText.trim().replace(/,/g, ""));
    if (!Number.isFinite(qty) || qty <= 0) { setQtyModalOpen(false); setTimeout(() => showError("Invalid quantity", "Enter a number greater than 0."), 100); return; }
    if (qty < 0.001) { setQtyModalOpen(false); setTimeout(() => showError("Too small", "Minimum quantity is 0.001."), 100); return; }
    if (qty > 100_000) { setQtyModalOpen(false); setTimeout(() => showError("Too large", "Max quantity is 100,000."), 100); return; }

    const unitPrice = qtyModalCartLine
      ? recalcLine(qtyModalCartLine, qty).unitPriceCents
      : qtyModalProduct
        ? getProductEffectiveUnitPrice(qtyModalProduct, qty)
        : 0;
    const lineCents = Math.round(qty * unitPrice);
    if (!Number.isFinite(lineCents) || lineCents <= 0 || lineCents > 1_000_000_000) {
      setQtyModalOpen(false);
      setTimeout(() => showError("Invalid amount", "Quantity is too small or too large to calculate a valid price."), 100);
      return;
    }

    if (qtyModalCartLine) setLineQty(qtyModalCartLine.productId, qty);
    else if (qtyModalProduct) addFixed(qtyModalProduct, qty);
    setQtyModalOpen(false); setQtyModalProduct(null); setQtyModalCartLine(null); setQtyText("");
  }, [qtyText, qtyModalCartLine, qtyModalProduct, setLineQty, addFixed, recalcLine]);

  // ── Product tap — now checks if already in cart for weighed/decimal ──
  const handleTapProduct = useCallback((p: ProductRow) => {
    if (p.pricing_mode === "WEIGHED") {
      const existing = getCartLine(p.id);
      setWeightProduct(p);
      setWeightIsEditing(Boolean(existing));
      if (existing) {
        // Show current weight in grams
        setKgText(String(Math.round(existing.qty * 1000)));
        setWeightUnit("g");
      } else {
        setKgText("");
        setWeightUnit("g");
      }
      setWeightModalOpen(true);
    } else if (isDecimalUnit(p.unit)) {
      const existing = getCartLine(p.id);
      if (existing) openQtyModal({ cartLine: existing });
      else openQtyModal({ product: p });
    } else {
      addFixed(p);
    }
  }, [getCartLine, addFixed, openQtyModal]);

  const openCheckout = useCallback(() => {
    if (cart.length === 0) return;
    checkoutSessionIdRef.current = Crypto.randomUUID();
    setCartSheetOpen(false);
    setPaymentType("CASH"); setCashReceivedText("");
    setCashlessRef(""); setUtangName(""); setUtangSearch(""); setSelectedCustomerId(null);
    setApplyScPwd(false); setScPwdId(""); setScPwdName("");
    setCheckoutOpen(true);
  }, [cart.length]);

  async function confirmCheckout() {
    if (checkingOutRef.current) return;
    if (paymentType === "CASH" && changeCents < 0) { setCheckoutOpen(false); setTimeout(() => showError("Not enough cash", "Cash received is less than total."), 100); return; }
    if (paymentType === "UTANG" && !utangName.trim()) { setCheckoutOpen(false); setTimeout(() => showError("Missing name", "Customer name is required for Utang."), 100); return; }
    
    if (applyScPwd && (!scPwdId.trim() || !scPwdName.trim())) {
      setCheckoutOpen(false); setTimeout(() => showError("Missing SC/PWD Details", "ID Number and Name are required."), 100); return; 
    }
    const scPwdDetails = applyScPwd ? { id: scPwdId.trim(), name: scPwdName.trim() } : null;

    checkingOutRef.current = true;
    setCheckingOut(true);
    Keyboard.dismiss();
    if (!checkoutSessionIdRef.current) {
      checkoutSessionIdRef.current = Crypto.randomUUID();
    }
    const clientSaleId = checkoutSessionIdRef.current;
    try {
      const db = await getDb();
      const saleDatetime = new Date();
      const res = await checkoutAtomic(db, {
        clientSaleId,
        cart, paymentType,
        cashReceivedCents: paymentType === "CASH" ? cashReceivedCents : null,
        cashlessRef: paymentType === "CASHLESS" ? cashlessRef : null,
        customerId: selectedCustomerId,
        customerName: paymentType === "UTANG" ? utangName.trim() : null,
        allowNegativeStock: false,
        scPwdDetails,
      });
      const cartSnapshot: ReceiptLine[] = cart.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit, unitPriceCents: l.unitPriceCents }));
      setCheckoutOpen(false);
      setSuccessData({ 
        receiptNo: res.receiptNo,
        total: res.totalCents,
        subtotal: res.subtotalCents,
        change: paymentType === "CASH" ? (cashReceivedCents - res.totalCents) : 0, 
        paymentType, 
        customerName: utangName.trim(), 
        cashlessRef: cashlessRef.trim(), 
        cartSnapshot, 
        saleDatetime,
        scPwdId: scPwdDetails?.id,
        scPwdName: scPwdDetails?.name,
        vatExemptCents: res.vatExemptCents,
        vatAmountCents: res.vatAmountCents,
        scPwdDiscountCents: res.scPwdDiscountCents,
        baseDiscountCents: res.baseDiscountCents,
      });
      setSuccessVisible(true);
      setCart([]);
      checkoutSessionIdRef.current = null;
      await refreshData();
    } catch (e: any) {
      setCheckoutOpen(false);
      setTimeout(() => showError("Checkout failed", e?.message ?? String(e)), 100);
    }
    finally { checkingOutRef.current = false; setCheckingOut(false); }
  }

  async function handlePrintReceipt() {
    if (!successData || printing) return;
    try {
      setPrinting(true);
      const db = await getDb();
      const [businessName, businessAddress, businessPhone, receiptFooter, paperSize] = await Promise.all([
        getBusinessDisplayName(db),
        getBusinessAddress(db),
        getBusinessPhone(db),
        getReceiptFooter(db),
        getReceiptPaperSize(db),
      ]);
      await printReceipt({
        paperSize,
        businessName,
        businessAddress,
        businessPhone,
        receiptFooter,
        receiptNo: successData.receiptNo,
        datetime: successData.saleDatetime,
        lines: successData.cartSnapshot,
        subtotalCents: successData.subtotal ?? successData.total,
        totalCents: successData.total,
        paymentType: successData.paymentType,
        cashReceivedCents: successData.paymentType === "CASH" ? successData.total + successData.change : undefined,
        changeCents: successData.paymentType === "CASH" ? successData.change : undefined,
        cashlessRef: successData.cashlessRef || undefined,
        customerName: successData.customerName || undefined,
        scPwdId: successData.scPwdId,
        scPwdName: successData.scPwdName,
        vatExemptCents: successData.vatExemptCents,
        vatAmountCents: successData.vatAmountCents,
        scPwdDiscountCents: successData.scPwdDiscountCents,
        baseDiscountCents: successData.baseDiscountCents,
        birVatStatus: vatStatus,
      });
    } catch (e: any) { setSuccessVisible(false); setTimeout(() => showError("Print failed", e?.message ?? String(e)), 100); }
    finally { setPrinting(false); }
  }

  const handleDec = decLine;
  const handleInc = incLine;
  const handleEdit = useCallback((line: CartLine) => openQtyModal({ cartLine: line }), [openQtyModal]);
  const handleRemove = removeLine;
  const handleClearConfirm = useCallback(() => clearCartConfirm(), [clearCartConfirm]);
  const handleCheckout = useCallback(() => openCheckout(), [openCheckout]);

  const handlePressProductItem = useCallback((p: ProductRow) => {
    handleTapProduct(p);
  }, [handleTapProduct]);

  const handleLongPressProductItem = useCallback((id: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const prod = productsRef.current.find((p) => p.id === id);
    if (!prod) return;
    setQuickSaleProduct(prod);
    setQuickSaleOnSale(prod.is_on_sale === 1);
    setQuickSalePriceText(prod.sale_price_cents != null ? (prod.sale_price_cents / 100).toFixed(2) : "");
    setQuickSaleSaving(false);
    setQuickSaleOpen(true);
  }, []);

  const handleDecProductItem = useCallback((id: number) => {
    decLine(id);
  }, [decLine]);

  const renderProductItem = useCallback(({ item }: { item: ProductRow }) => {
    const cartLine = getCartLine(item.id);
    return (
      <MemoizedProductItem
        item={item}
        cartQty={cartLine?.qty ?? 0}
        cartQtyLabel={cartLine ? cartQtyLabel(cartLine) : ""}
        onPress={handlePressProductItem}
        onLongPress={handleLongPressProductItem}
        onDec={handleDecProductItem}
        theme={theme}
        styles={styles}
      />
    );
  }, [getCartLine, cartQtyLabel, handlePressProductItem, handleLongPressProductItem, handleDecProductItem, theme, styles]);

  const searchBar = (
    <View style={styles.searchBar}>
      <Feather name="search" size={15} color={theme.muted} style={{ marginRight: 6 }} />
      <TextInput value={searchText} onChangeText={setSearchText} placeholder="Search products…"
        placeholderTextColor={theme.muted} style={styles.searchInput} returnKeyType="search" />
      {searchText.length > 0 && (
        <Pressable onPress={() => setSearchText("")} hitSlop={10}>
          <Feather name="x" size={15} color={theme.sub} />
        </Pressable>
      )}
    </View>
  );

  const categoryRow = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}
      style={{ marginBottom: 10, flexGrow: 0 }}
      contentContainerStyle={{ paddingVertical: 2, alignItems: "center" }}
    >
      {categories.map((c) => (
        <CatPill key={c} label={c} active={c === activeCategory} onPress={() => setActiveCategory(c)} theme={theme} styles={styles} />
      ))}
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable onPress={handleBackPress} style={styles.backBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={styles.headerTitle}>Point of Sale</Text>
        </View>
        <View style={styles.backBtn}>
          {isNarrow && cart.length > 0 && (
            <Pressable onPress={() => setCartSheetOpen(true)} style={styles.cartCountBadge}>
              <Text style={styles.cartCountText}>{cart.length}</Text>
            </Pressable>
          )}
        </View>
      </View>

      {isNarrow ? (
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, padding: theme.pad, paddingBottom: 88 }}>
            {searchBar}
            {categoryRow}
            {filteredProducts.length === 0 ? (
              <View style={styles.emptyProducts}>
                <Feather name="box" size={36} color={theme.muted} />
                <Text style={{ color: theme.sub, marginTop: 10, fontWeight: "700" }}>No products found</Text>
              </View>
            ) : (
              <FlatList
                style={{ flex: 1 }}
                data={filteredProducts}
                keyExtractor={(x) => String(x.id)}
                numColumns={2}
                columnWrapperStyle={{ gap: CARD_GAP, marginBottom: CARD_GAP }}
                contentContainerStyle={{ paddingBottom: 16 }}
                showsVerticalScrollIndicator={false}
                extraData={cart}
                removeClippedSubviews={true}
                maxToRenderPerBatch={6}
                windowSize={4}
                initialNumToRender={8}
                updateCellsBatchingPeriod={50}
                renderItem={renderProductItem}
              />
            )}
          </View>

          {/* Sticky cart bar */}
          <Pressable onPress={() => setCartSheetOpen(true)}
            style={({ pressed }) => [styles.stickyCartBar, { opacity: pressed ? 0.9 : 1, bottom: insets.bottom + theme.pad }, cart.length > 0 && styles.stickyCartBarActive]}
          >
            <View>
              <Text style={styles.stickyCartLabel}>
                {cart.length === 0 ? "Cart empty" : `${cart.length} item${cart.length !== 1 ? "s" : ""} in cart`}
              </Text>
              <Text style={styles.stickyCartTotal}>{money(subtotalCents)}</Text>
            </View>
            <View style={styles.stickyCartBtn}>
              <Text style={styles.stickyCartBtnText}>{cart.length === 0 ? "View Cart" : "CHECKOUT →"}</Text>
            </View>
          </Pressable>
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: "row", padding: theme.pad, gap: 12 }}>
          <View style={{ flex: 1, minHeight: 0 }}>
            {searchBar}
            {categoryRow}
            <FlatList
              style={{ flex: 1 }}
              data={filteredProducts}
              keyExtractor={(x) => String(x.id)}
              numColumns={2}
              columnWrapperStyle={{ gap: CARD_GAP, marginBottom: CARD_GAP }}
              contentContainerStyle={{ paddingBottom: 16 }}
              extraData={cart}
              removeClippedSubviews={true}
              maxToRenderPerBatch={6}
              windowSize={4}
              initialNumToRender={8}
              updateCellsBatchingPeriod={50}
              renderItem={renderProductItem}
            />
          </View>
          <View style={{ width: 340, backgroundColor: theme.panel, borderRadius: 18, borderWidth: 1, borderColor: theme.border, padding: 14, minHeight: 0 }}>
            <CartPanel cart={cart} subtotalCents={subtotalCents}
              onDec={handleDec} onInc={handleInc} onEdit={handleEdit}
              onRemove={handleRemove} onClearConfirm={handleClearConfirm} onCheckout={handleCheckout}
            />
          </View>
        </View>
      )}

      {/* ══ CART BOTTOM SHEET ══ */}
      <Modal visible={cartSheetOpen && isNarrow} transparent animationType="slide" onRequestClose={() => setCartSheetOpen(false)}>
        {cartSheetOpen && isNarrow && (
          <>
            <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setCartSheetOpen(false)} />
            <View style={[styles.bottomSheet, { height: height * 0.82, paddingBottom: insets.bottom + 8 }]}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeaderRow}>
                <Text style={styles.sheetTitle}>Your Cart</Text>
                <Pressable onPress={() => setCartSheetOpen(false)} hitSlop={10}>
                  <Text style={{ color: theme.sub, fontWeight: "900", fontSize: 15 }}>Close</Text>
                </Pressable>
              </View>
              <View style={{ flex: 1, paddingHorizontal: 14 }}>
                <CartPanel cart={cart} subtotalCents={subtotalCents}
                  onDec={handleDec} onInc={handleInc} onEdit={handleEdit}
                  onRemove={handleRemove} onClearConfirm={handleClearConfirm} onCheckout={handleCheckout}
                />
              </View>
            </View>
          </>
        )}
      </Modal>

      {/* ══ WEIGHED MODAL ══ */}
      <Modal visible={weightModalOpen} transparent animationType="fade" onRequestClose={() => setWeightModalOpen(false)}>
        {weightModalOpen && (
          <View style={styles.modalOverlay}>
            <View style={styles.modalBox}>
              <Text style={styles.modalTitle}>{weightProduct ? `Enter weight for:\n${weightProduct.name}` : "Enter weight"}</Text>
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
                {(["g", "kg"] as const).map((u) => (
                  <Pressable key={u} onPress={() => {
                    const val = Number(kgText.trim().replace(/,/g, ""));
                    if (Number.isFinite(val) && val > 0) {
                      if (u === "kg" && weightUnit === "g") setKgText(String(val / 1000));
                      if (u === "g" && weightUnit === "kg") setKgText(String(Math.round(val * 1000)));
                    }
                    setWeightUnit(u);
                  }}
                    style={({ pressed }) => ({ flex: 1, paddingVertical: 11, borderRadius: 12, alignItems: "center", backgroundColor: weightUnit === u ? theme.tabActiveBg : theme.tabInactiveBg, borderWidth: 2, borderColor: weightUnit === u ? theme.primary : theme.border, opacity: pressed ? 0.8 : 1 })}
                  >
                    <Text style={{ color: weightUnit === u ? theme.primary : theme.text, fontWeight: "900", fontSize: 15 }}>{u}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.textInputBox}>
                <Text style={{ color: theme.sub, fontSize: 16, marginRight: 6 }}>{weightUnit}</Text>
                <TextInput value={kgText} onChangeText={setKgText} placeholder={weightUnit === "g" ? "250" : "0.5"}
                  placeholderTextColor={theme.muted} keyboardType="decimal-pad" autoFocus
                  style={[styles.textInputField, { flex: 1 }]} />
              </View>
              {(() => {
                const parsedWeight = Number(kgText.trim().replace(/,/g, ""));
                if (!kgText.trim() || !Number.isFinite(parsedWeight) || parsedWeight <= 0 || !weightProduct) return null;
                const g = parsedWeight;
                const kg = weightUnit === "g" ? g / 1000 : g;
                if (!Number.isFinite(kg) || kg <= 0 || kg > 100) return null;
                const priceCents = getProductEffectiveUnitPrice(weightProduct, kg);
                const cents = Math.round(kg * priceCents);
                return (
                  <View style={{ backgroundColor: theme.tabActiveBg, borderRadius: 12, borderWidth: 1.5, borderColor: theme.primary + "55", padding: 12, marginBottom: 12, alignItems: "center" }}>
                    <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700" }}>PRICE PREVIEW</Text>
                    <Text style={{ color: theme.primary, fontSize: 22, fontWeight: "900", marginTop: 4 }}>
                      {"₱" + (cents / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    <Text style={{ color: theme.sub, fontSize: 12, marginTop: 2 }}>
                      {g}{weightUnit} × {"₱" + (priceCents / 100).toLocaleString("en-PH", { minimumFractionDigits: 2 }) + "/kg"}
                    </Text>
                  </View>
                );
              })()}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                {(weightUnit === "g"
                  ? [{ label: "100g", value: "100" }, { label: "250g", value: "250" }, { label: "500g", value: "500" }, { label: "750g", value: "750" }, { label: "1000g", value: "1000" }, { label: "2000g", value: "2000" }]
                  : [{ label: "0.1kg", value: "0.1" }, { label: "0.25kg", value: "0.25" }, { label: "0.5kg", value: "0.5" }, { label: "1kg", value: "1" }, { label: "1.5kg", value: "1.5" }, { label: "2kg", value: "2" }, { label: "3kg", value: "3" }]
                ).map(({ label, value }) => (
                  <Pressable key={value} onPress={() => setKgText(value)}
                    style={({ pressed }) => ({ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: kgText === value ? theme.tabActiveBg : theme.tabInactiveBg, borderWidth: 1.5, borderColor: kgText === value ? theme.primary : theme.border, opacity: pressed ? 0.8 : 1 })}
                  >
                    <Text style={{ color: kgText === value ? theme.primary : theme.text, fontWeight: "800" }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => { setWeightModalOpen(false); setWeightIsEditing(false); }} style={[styles.modalBtn, { flex: 1 }]}>
                  <Text style={styles.modalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    if (!weightProduct) return;
                    const g = Number(kgText.trim().replace(/,/g, ""));
                    if (!Number.isFinite(g) || g <= 0) { setWeightModalOpen(false); setWeightIsEditing(false); setTimeout(() => showError("Invalid", weightUnit === "g" ? "Enter grams > 0" : "Enter kg > 0"), 100); return; }
                    const maxCheck = weightUnit === "g" ? g / 1000 : g;
                    if (maxCheck > 100) { setWeightModalOpen(false); setWeightIsEditing(false); setTimeout(() => showError("Too heavy", "Max is 100 kg per line."), 100); return; }
                    addWeighed(weightProduct, weightUnit === "g" ? g : g * 1000, weightIsEditing);
                    setWeightModalOpen(false); setWeightProduct(null); setWeightIsEditing(false); setKgText("");
                  }}
                  style={[styles.modalBtn, styles.modalBtnPrimary, { flex: 2 }]}
                >
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>{weightIsEditing ? "Update Weight" : "Add to Cart"}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* ══ DECIMAL QTY MODAL ══ */}
      <Modal visible={qtyModalOpen} transparent animationType="fade" onRequestClose={() => setQtyModalOpen(false)}>
        {qtyModalOpen && (
          <View style={styles.modalOverlay}>
            <View style={styles.modalBox}>
              <Text style={styles.modalTitle}>
                {qtyModalCartLine ? `Edit qty: ${qtyModalCartLine.name}` : qtyModalProduct ? `Enter qty for:\n${qtyModalProduct.name}` : "Enter quantity"}
              </Text>
              <Text style={{ color: theme.sub, fontSize: 13, marginBottom: 14 }}>
                {qtyModalCartLine ? `Current: ${qtyModalCartLine.qty} ${qtyModalCartLine.unit}` : `Unit: ${qtyModalProduct?.unit ?? ""} — decimals ok (e.g. 2.5)`}
              </Text>
              <View style={styles.textInputBox}>
                <TextInput value={qtyText} onChangeText={setQtyText} placeholder="0.00" placeholderTextColor={theme.muted}
                  keyboardType="decimal-pad" autoFocus style={[styles.textInputField, { flex: 1, fontSize: 22, fontWeight: "900" }]} />
                <Text style={{ color: theme.sub, fontSize: 16, marginLeft: 8, fontWeight: "700" }}>
                  {qtyModalCartLine?.unit ?? qtyModalProduct?.unit ?? ""}
                </Text>
              </View>
              {qtyText !== "" && (qtyModalCartLine || qtyModalProduct) && (() => {
                const qty = Number(qtyText.trim().replace(/,/g, ""));
                if (!Number.isFinite(qty) || qty <= 0 || qty > 100_000) return null;
                const unitPrice = qtyModalCartLine
                  ? recalcLine(qtyModalCartLine, qty).unitPriceCents
                  : qtyModalProduct
                    ? getProductEffectiveUnitPrice(qtyModalProduct, qty)
                    : 0;
                const lineCents = Math.round(qty * unitPrice);
                if (!Number.isFinite(lineCents) || lineCents > 1_000_000_000) return null;
                return (
                  <View style={{ backgroundColor: theme.tabActiveBg, borderRadius: 12, borderWidth: 1.5, borderColor: theme.primary + "55", padding: 12, marginBottom: 12, alignItems: "center" }}>
                    <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700" }}>PRICE PREVIEW</Text>
                    <Text style={{ color: theme.primary, fontSize: 22, fontWeight: "900", marginTop: 4 }}>
                      {money(lineCents)}
                    </Text>
                    <Text style={{ color: theme.sub, fontSize: 12, marginTop: 2 }}>
                      {qty} {qtyModalCartLine?.unit ?? qtyModalProduct?.unit ?? ""} × {money(unitPrice)}
                    </Text>
                  </View>
                );
              })()}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                {[1, 2, 5, 10].map((q) => (
                  <Pressable key={q} onPress={() => setQtyText(String(q))}
                    style={({ pressed }) => ({ paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, backgroundColor: qtyText === String(q) ? theme.tabActiveBg : theme.tabInactiveBg, borderWidth: 1.5, borderColor: qtyText === String(q) ? theme.primary : theme.border, opacity: pressed ? 0.8 : 1 })}
                  >
                    <Text style={{ color: theme.text, fontWeight: "800" }}>{q}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => { setQtyModalOpen(false); setQtyModalProduct(null); setQtyModalCartLine(null); setQtyText(""); }} style={[styles.modalBtn, { flex: 1 }]}>
                  <Text style={styles.modalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={confirmQtyModal} style={[styles.modalBtn, styles.modalBtnPrimary, { flex: 2 }]}>
                  <Text style={[styles.modalBtnText, { color: "#fff" }]}>{qtyModalCartLine ? "Update" : "Add to Cart"}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* ══ CHECKOUT MODAL ══ */}
      <Modal visible={checkoutOpen} transparent animationType="slide" onRequestClose={() => setCheckoutOpen(false)}>
        {checkoutOpen && (
          <>
            <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)" }} onPress={() => setCheckoutOpen(false)} />
            <View style={[styles.bottomSheet, { height: height * 0.9, paddingBottom: insets.bottom + 8 }]}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeaderRow}>
                <View>
                  <Text style={styles.sheetTitle}>Checkout</Text>
                  <Text style={styles.sheetSubtitle}>{money(totalDueCents)} total</Text>
                </View>
                <Pressable onPress={() => setCheckoutOpen(false)} hitSlop={10}>
                  <Text style={{ color: theme.sub, fontWeight: "900" }}>Cancel</Text>
                </Pressable>
              </View>
              <View style={{ flex: 1, paddingHorizontal: 16 }}>
                <ScrollView 
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 16 }}
                  showsVerticalScrollIndicator={true}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <Text style={styles.fieldLabel}>Apply SC/PWD Discount (20%)</Text>
                    <Switch 
                      value={applyScPwd} 
                      onValueChange={setApplyScPwd}
                      trackColor={{ true: theme.primary }}
                    />
                  </View>
                  
                  {applyScPwd && (
                    <View style={{ marginBottom: 16, backgroundColor: theme.tabInactiveBg, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.border }}>
                      <Text style={styles.fieldLabel}>Customer Name</Text>
                      <View style={[styles.textInputBox, { marginBottom: 10, backgroundColor: theme.bg }]}>
                        <TextInput value={scPwdName} onChangeText={setScPwdName} placeholder="Full Name" placeholderTextColor={theme.muted} style={[styles.textInputField, { flex: 1 }]} />
                      </View>
                      <Text style={styles.fieldLabel}>ID Number</Text>
                      <View style={[styles.textInputBox, { marginBottom: 4, backgroundColor: theme.bg }]}>
                        <TextInput value={scPwdId} onChangeText={setScPwdId} placeholder="e.g. SC-12345" placeholderTextColor={theme.muted} style={[styles.textInputField, { flex: 1 }]} />
                      </View>
                    </View>
                  )}

                  <Text style={styles.fieldLabel}>How is the customer paying?</Text>
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
                  {(["CASH", "CASHLESS", "UTANG"] as PaymentType[]).map((t) => {
                    const active = paymentType === t;
                    const iconColor = active ? theme.primary : theme.text;
                    return (
                      <Pressable key={t} onPress={() => setPaymentType(t)}
                        style={({ pressed }) => ({ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg, borderWidth: 2, borderColor: active ? theme.primary : theme.border, alignItems: "center", opacity: pressed ? 0.8 : 1 })}
                      >
                        {t === "CASH" && <Feather name="dollar-sign" size={20} color={iconColor} />}
                        {t === "CASHLESS" && <Feather name="smartphone" size={20} color={iconColor} />}
                        {t === "UTANG" && <Feather name="file-text" size={20} color={iconColor} />}
                        <Text style={{ color: active ? theme.primary : theme.text, fontWeight: "800", fontSize: 12, marginTop: 6 }}>{t}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                {paymentType === "CASH" && (
                  <>
                    <Text style={styles.fieldLabel}>Cash received (₱)</Text>
                    <View style={[styles.textInputBox, { marginBottom: 12 }]}>
                      <Text style={{ color: theme.sub, fontSize: 18, fontWeight: "900", marginRight: 8 }}>₱</Text>
                      <TextInput value={cashReceivedText} onChangeText={setCashReceivedText} keyboardType="decimal-pad" placeholderTextColor={theme.muted} placeholder="0.00" style={[styles.textInputField, { flex: 1, fontSize: 22, fontWeight: "900" }]} />
                    </View>
                    <Text style={[styles.fieldLabel, { marginBottom: 8 }]}>Quick amounts</Text>
                    <View style={{ marginBottom: 16 }}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                      >
                        {[20, 50, 100, 200, 500, 1000].map((amt) => (
                          <CashPreset key={amt} amount={amt} active={cashReceivedText === String(amt)} onPress={() => setCashReceivedText(String(amt))} />
                        ))}
                      </ScrollView>
                    </View>
                    <View style={styles.summaryBox}>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Total Due</Text>
                        <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(totalDueCents)}</Text>
                      </View>
                      <View style={[styles.summaryRow, { marginTop: 10 }]}>
                        <Text style={styles.summaryLabel}>Change</Text>
                        <Text style={[styles.summaryChange, { color: changeCents < 0 ? theme.danger : theme.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{money(Math.max(changeCents, 0))}</Text>
                      </View>
                      {changeCents < 0 && <Text style={{ color: theme.danger, fontSize: 12, marginTop: 6, fontWeight: "700" }}>Not enough cash — short by {money(Math.abs(changeCents))}</Text>}
                    </View>
                  </>
                )}

                {paymentType === "CASHLESS" && (
                  <>
                    <Text style={styles.fieldLabel}>Reference number (optional)</Text>
                    <View style={[styles.textInputBox, { marginBottom: 8 }]}>
                      <TextInput value={cashlessRef} onChangeText={setCashlessRef} placeholder="GCash ref / Maya ref" placeholderTextColor={theme.muted} style={[styles.textInputField, { flex: 1 }]} />
                    </View>
                    <Text style={{ color: theme.muted, fontSize: 12, marginBottom: 16 }}>{"Optional — leave blank if you don't have the ref yet."}</Text>
                    <View style={styles.summaryBox}>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Total to collect</Text>
                        <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(totalDueCents)}</Text>
                      </View>
                    </View>
                  </>
                )}

                {paymentType === "UTANG" && (
                  <>
                    <Text style={styles.fieldLabel}>Who is this for?</Text>
                    <View style={[styles.textInputBox, { marginBottom: 10, flexDirection: "row", alignItems: "center" }]}>
                      <Feather name="search" size={15} color={theme.sub} style={{ marginRight: 8 }} />
                      <TextInput value={utangSearch} onChangeText={(t) => { setUtangSearch(t); setUtangName(t); setSelectedCustomerId(null); }} placeholder="Search or type new name…" placeholderTextColor={theme.muted} style={[styles.textInputField, { flex: 1 }]} />
                    </View>
                    {filteredCustomers.length > 0 && (
                      <View style={{ marginBottom: 12, maxHeight: 200 }}>
                        <Text style={[styles.fieldLabel, { marginBottom: 6 }]}>Existing customers</Text>
                        <ScrollView
                          style={{ maxHeight: 170, borderRadius: 12, borderWidth: 1, borderColor: theme.border }}
                          contentContainerStyle={{ padding: 4 }}
                          showsVerticalScrollIndicator={true}
                          nestedScrollEnabled={true}
                        >
                          {filteredCustomers.map((c) => {
                            const isSelected = selectedCustomerId === c.id;
                            return (
                              <Pressable key={c.id} onPress={() => { setSelectedCustomerId(c.id); setUtangName(c.name); setUtangSearch(c.name); }}
                                style={({ pressed }) => ({ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 12, borderRadius: 12, backgroundColor: isSelected ? theme.tabActiveBg : theme.tabInactiveBg, borderWidth: 1.5, borderColor: isSelected ? theme.primary : theme.border, marginBottom: 6, opacity: pressed ? 0.85 : 1 })}
                              >
                                <Text style={{ color: theme.text, fontWeight: "700" }}>{c.name}</Text>
                                {c.balance_cents > 0 && <Text style={{ color: "#F87171", fontSize: 12, fontWeight: "800" }}>{money(c.balance_cents)} utang</Text>}
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}
                    {customers.length === 0 && (
                      <Text style={{ color: theme.muted, fontSize: 12, marginBottom: 12 }}>No customers yet — type a name above to create one.</Text>
                    )}
                    <View style={styles.summaryBox}>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Amount to add</Text>
                        <Text style={[styles.summaryValue, { color: "#F87171", flex: 0, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{money(totalDueCents)}</Text>
                      </View>
                      {utangName.trim() && <Text style={{ color: theme.sub, fontSize: 12, marginTop: 8 }}>Will be recorded under: <Text style={{ color: theme.text, fontWeight: "800" }}>{utangName.trim()}</Text></Text>}
                    </View>
                  </>
                )}

                </ScrollView>

                <View style={{ paddingBottom: 8 }}>
                  <Pressable onPress={confirmCheckout} disabled={checkingOut}
                  style={({ pressed }) => ({
                    backgroundColor: checkingOut || (paymentType === "CASH" && changeCents < 0) || (paymentType === "UTANG" && !utangName.trim()) ? theme.border : theme.primary,
                    borderRadius: 16, paddingVertical: 18, alignItems: "center",
                    opacity: pressed || checkingOut ? 0.65 : 1,
                    shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 8, elevation: 5,
                  })}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 17, letterSpacing: 0.5 }}>
                    {checkingOut ? "Processing…" :
                     (paymentType === "CASH" && changeCents < 0) ? `SHORT ${money(Math.abs(changeCents))}` :
                     (paymentType === "UTANG" && !utangName.trim()) ? "ENTER NAME" :
                     "CONFIRM SALE"}
                  </Text>
                </Pressable>
                </View>
              </View>
            </View>
          </>
        )}
      </Modal>

      {/* ══ CLEAR CART CONFIRMATION ══ */}
      <ThemedConfirm
        visible={clearCartConfirmVisible}
        title="Clear cart?"
        message="Remove all items?"
        confirmLabel="Clear"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          setCart([]);
          setClearCartConfirmVisible(false);
        }}
        onCancel={() => setClearCartConfirmVisible(false)}
      />

      {/* ══ BACK CONFIRMATION MODAL ══ */}
      <ThemedConfirm
        visible={backConfirmVisible}
        title="Discard cart?"
        message={`You have ${cart.length} item${cart.length !== 1 ? "s" : ""} in cart. Leave anyway?`}
        confirmLabel="Leave"
        cancelLabel="Stay"
        tone="danger"
        onConfirm={() => {
          setBackConfirmVisible(false);
          router.back();
        }}
        onCancel={() => setBackConfirmVisible(false)}
      />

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
                  <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>Discount this item for POS</Text>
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
                        setQuickSaleOpen(false);
                        setQuickSaleProduct(null);
                        setTimeout(() => showError("Invalid", "Enter a valid sale price."), 100);
                        return;
                      }
                      salePriceCents = Math.round(parsedSale * 100);
                      if (!Number.isFinite(salePriceCents) || salePriceCents < 1 || salePriceCents >= quickSaleProduct.selling_price_cents) {
                        setQuickSaleOpen(false);
                        setQuickSaleProduct(null);
                        setTimeout(() => showError("Invalid", "Sale price must be less than regular price."), 100);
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
                      
                      // If the product is currently in the cart, we also update it in the cart!
                      setCart((prev) => {
                        const idx = prev.findIndex((x) => x.productId === quickSaleProduct.id);
                        if (idx >= 0) {
                          const copy = [...prev];
                          copy[idx] = recalcLine({
                            ...copy[idx],
                            isOnSale: quickSaleOnSale,
                            salePriceCents: quickSaleOnSale ? salePriceCents : null,
                          }, copy[idx].qty);
                          return copy;
                        }
                        return prev;
                      });

                      await refreshData();
                      setQuickSaleOpen(false);
                      setQuickSaleProduct(null);
                    } catch (e: any) {
                      setQuickSaleOpen(false);
                      setQuickSaleProduct(null);
                      setTimeout(() => showError("Failed to save", e?.message ?? String(e)), 100);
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

      {/* ══ SUCCESS SCREEN ══ */}
      <Modal visible={successVisible} transparent animationType="fade" onRequestClose={() => setSuccessVisible(false)}>
        {successVisible && (
          <View style={styles.successOverlay}>
            <View style={styles.successBox}>
              <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: "#22C55E20", alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: 12 }}>
                <Feather name="check" size={32} color="#22C55E" />
              </View>
              <Text style={styles.successTitle}>Sale Complete!</Text>
              <Text style={styles.successReceipt}>{successData?.receiptNo}</Text>
              <View style={styles.successDivider} />
              <View style={styles.successRow}>
                <Text style={styles.successLabel}>Total</Text>
                <Text style={styles.successAmount}>{money(successData?.total ?? 0)}</Text>
              </View>
              {successData?.paymentType === "CASH" && (
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Change</Text>
                  <Text style={[styles.successAmount, { color: theme.primary }]}>{money(successData?.change ?? 0)}</Text>
                </View>
              )}
              {successData?.paymentType === "UTANG" && (
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Utang for</Text>
                  <Text style={[styles.successAmount, { color: "#F87171" }]}>{successData?.customerName}</Text>
                </View>
              )}
              {successData?.paymentType === "CASHLESS" && (
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Payment</Text>
                  <Text style={styles.successAmount}>GCash / Maya</Text>
                </View>
              )}
              <View style={{ height: 20 }} />
              <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
                <Pressable onPress={handlePrintReceipt} disabled={printing}
                  style={({ pressed }) => ({ flex: 1, paddingVertical: 16, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: theme.tabActiveBg, borderWidth: 1.5, borderColor: theme.primary + "55", opacity: pressed || printing ? 0.75 : 1 })}
                >
                  <Feather name="printer" size={16} color={theme.primary} />
                  <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 15 }}>{printing ? "…" : "Print"}</Text>
                </Pressable>
                <Pressable onPress={() => setSuccessVisible(false)}
                  style={({ pressed }) => ({ flex: 1, backgroundColor: theme.primary, borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, opacity: pressed ? 0.85 : 1, shadowColor: theme.primary, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.4, shadowRadius: 6, elevation: 4 })}
                >
                  <Feather name="shopping-cart" size={16} color="#fff" />
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>New Sale</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* ══ ERROR MODAL ══ */}
      <ThemedAlert
        visible={errorModalVisible}
        title={errorModalTitle}
        message={errorModalMessage}
        confirmLabel="OK"
        onConfirm={() => setErrorModalVisible(false)}
        tone="danger"
      />
    </View>
  );
}

