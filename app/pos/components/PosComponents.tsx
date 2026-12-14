import React from "react";
import { Pressable, Text, View, ScrollView, FlatList } from "react-native";
import { Feather } from "@expo/vector-icons";
import { ProductRow } from "../../../src/infra/productRepo";
import { useTheme } from "../../../src/ui/ThemeContext";
import { CartLine } from "../posTypes";
import { useStyles } from "../posStyles";

// ─── Helpers ──────────────────────────────────────────────────
const DECIMAL_UNITS = new Set(["kg", "m", "ft", "L"]);
export function isDecimalUnit(unit: string) { return DECIMAL_UNITS.has(unit); }

export function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

// ─── Components ───────────────────────────────────────────────

export function CatPill({
  label,
  active,
  onPress,
  theme: propTheme,
  styles: propStyles,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const theme = propTheme ?? defaultTheme;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999,
        backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg,
        borderWidth: 1.5, borderColor: active ? theme.primary : theme.border,
        opacity: pressed ? 0.8 : 1, marginRight: 8, alignSelf: "flex-start",
      })}
    >
      <Text style={{ color: active ? theme.primary : theme.text, fontWeight: "800", fontSize: 13 }}>
        {label === "ALL" ? "All" : label === "SALE" ? "Sale" : label}
      </Text>
    </Pressable>
  );
}

export const ProductCard = React.memo(function ProductCard({
  item,
  cartQty,
  cartQtyLabel,
  onPress,
  onLongPress,
  onDec,
  theme: propTheme,
  styles: propStyles,
}: {
  item: ProductRow;
  cartQty: number;
  cartQtyLabel: string;
  onPress: () => void;
  onLongPress: () => void;
  onDec: () => void;
  theme?: any;
  styles?: any;
}) {
  const defaultTheme = useTheme().theme;
  const defaultStyles = useStyles();
  const theme = propTheme ?? defaultTheme;
  const styles = propStyles ?? defaultStyles;
  const isWeighed = item.pricing_mode === "WEIGHED";
  const isDecimal = !isWeighed && isDecimalUnit(item.unit);
  const isLow = item.track_stock === 1 && item.current_stock <= item.reorder_level;
  const isOut = item.track_stock === 1 && item.current_stock <= 0;
  const inCart = cartQty > 0;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      style={({ pressed }) => ({
        flex: 1,
        backgroundColor: inCart ? theme.tabActiveBg : theme.panel,
        borderRadius: 16,
        borderWidth: inCart ? 2 : 1.5,
        borderColor: inCart ? theme.primary : isOut ? theme.danger + "55" : item.is_on_sale === 1 ? "#ff6b3566" : theme.border,
        padding: 12,
        opacity: pressed ? 0.88 : 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {isOut ? (
        <View style={[styles.stockBadge, { backgroundColor: theme.danger + "22", borderColor: theme.danger + "55" }]}>
          <Text style={{ color: theme.danger, fontSize: 10, fontWeight: "800" }}>OUT</Text>
        </View>
      ) : isLow ? (
        <View style={[styles.stockBadge, { backgroundColor: theme.warn + "22", borderColor: theme.warn + "55" }]}>
          <Text style={{ color: theme.warn, fontSize: 10, fontWeight: "800" }}>LOW</Text>
        </View>
      ) : null}

      {inCart && (
        <View style={styles.cartBadge}>
          <Text style={styles.cartBadgeText}>{cartQtyLabel}</Text>
        </View>
      )}

      <Text
        style={{
          color: inCart ? theme.primary : theme.text,
          fontSize: 15,
          fontWeight: "900",
          marginBottom: 6,
        }}
        numberOfLines={2}
      >
        {item.name}
      </Text>

      {item.is_on_sale === 1 && item.sale_price_cents != null ? (
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ color: theme.danger, fontSize: 18, fontWeight: "900" }}>
            {money(item.sale_price_cents)}
          </Text>
          <Text style={{ color: theme.muted, fontSize: 12, textDecorationLine: "line-through" }}>
            {money(item.selling_price_cents)}
          </Text>
        </View>
      ) : (
        <Text style={{ color: theme.primary, fontSize: 18, fontWeight: "900" }}>
          {money(item.selling_price_cents)}
        </Text>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, flexWrap: "wrap" }}>
          {isWeighed ? (
            <>
              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700" }}>₱/kg</Text>
              <View style={{ paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: theme.warn + "22", borderWidth: 1, borderColor: theme.warn + "55" }}>
                <Text style={{ color: theme.warn, fontSize: 9, fontWeight: "900" }}>WEIGHED</Text>
              </View>
            </>
          ) : (
            <>
              <Text style={{ color: theme.muted, fontSize: 11, fontWeight: "700" }}>{`per ${item.unit}`}</Text>
              {isDecimal && (
                <View style={{ paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: theme.primary + "22", borderWidth: 1, borderColor: theme.primary + "55" }}>
                  <Text style={{ color: theme.primary, fontSize: 10, fontWeight: "900" }}>QTY</Text>
                </View>
              )}
            </>
          )}
          {item.is_on_sale === 1 && (
            <View style={{ paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: "#ff6b3522", borderWidth: 1, borderColor: "#ff6b3555" }}>
              <Text style={{ color: "#ff6b35", fontSize: 9, fontWeight: "900" }}>SALE</Text>
            </View>
          )}
        </View>

        {inCart && (
          <Pressable
            onPress={(e) => { e.stopPropagation?.(); onDec(); }}
            style={({ pressed }) => ({
              width: 28, height: 28, borderRadius: 8,
              backgroundColor: theme.tabInactiveBg,
              borderWidth: 1.5, borderColor: theme.warn + "88",
              alignItems: "center", justifyContent: "center",
              opacity: pressed ? 0.7 : 1,
            })}
            hitSlop={6}
          >
            <Text style={{ color: theme.warn, fontWeight: "900", fontSize: 16, lineHeight: 18 }}>−</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
});

export const CartRow = React.memo(function CartRow({ item, onDec, onInc, onEdit, onRemove }: {
  item: CartLine;
  onDec: (id: number) => void;
  onInc: (id: number) => void;
  onEdit: (line: CartLine) => void;
  onRemove: (id: number) => void;
}) {
  const { theme } = useTheme();
  const styles = useStyles();
  const isDecimal = isDecimalUnit(item.unit);
  const lineCents = Math.round(item.qty * item.unitPriceCents);
  const qtyLabel = item.unit === "kg"
    ? item.qty < 1 ? `${Math.round(item.qty * 1000)}g` : `${item.qty.toFixed(3)} kg`
    : isDecimal ? `${item.qty % 1 === 0 ? item.qty : item.qty.toFixed(2)} ${item.unit}`
    : `${item.qty} ${item.unit}`;

  const handleDec = React.useCallback(() => onDec(item.productId), [onDec, item.productId]);
  const handleInc = React.useCallback(() => onInc(item.productId), [onInc, item.productId]);
  const handleEdit = React.useCallback(() => onEdit(item), [onEdit, item]);
  const handleRemove = React.useCallback(() => onRemove(item.productId), [onRemove, item.productId]);

  return (
    <View style={styles.cartRow}>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text style={{ color: theme.text, fontSize: 14, fontWeight: "800" }} numberOfLines={1}>
          {item.name}
          {item.isOnSale && <Text style={{ color: "#ff6b35", fontSize: 11, fontWeight: "900" }}> SALE</Text>}
        </Text>
        <Text style={{ color: theme.sub, fontSize: 12, marginTop: 3 }}>{qtyLabel} × {money(item.unitPriceCents)}</Text>
      </View>
      <View style={{ alignItems: "flex-end", gap: 8 }}>
        <Text style={{ color: theme.text, fontSize: 15, fontWeight: "900" }}>{money(lineCents)}</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable onPress={handleDec} style={styles.qtyBtn} hitSlop={8}>
            <Text style={{ color: theme.warn, fontWeight: "900", fontSize: 16 }}>−</Text>
          </Pressable>
          <Pressable onPress={handleInc} style={styles.qtyBtn} hitSlop={8}>
            <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 16 }}>+</Text>
          </Pressable>
          {isDecimal && (
            <Pressable onPress={handleEdit} style={[styles.qtyBtn, { borderColor: theme.primary + "55", paddingHorizontal: 10, width: "auto", flexDirection: "row", alignItems: "center", gap: 3 }]} hitSlop={8}>
              <Feather name="edit-2" size={11} color={theme.primary} />
              <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 12 }}>qty</Text>
            </Pressable>
          )}
          <Pressable onPress={handleRemove} style={[styles.qtyBtn, { borderColor: theme.danger + "55", alignItems: "center", justifyContent: "center" }]} hitSlop={8}>
            <Feather name="trash-2" size={13} color={theme.danger} />
          </Pressable>
        </View>
      </View>
    </View>
  );
});

export function CashPreset({ amount, active, onPress }: { amount: number; active: boolean; onPress: () => void }) {
  const { theme } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({
      width: 82,
      height: 48,
      borderRadius: 12,
      backgroundColor: active ? theme.tabActiveBg : theme.tabInactiveBg,
      borderWidth: 1.5, borderColor: active ? theme.primary : theme.border,
      opacity: pressed ? 0.75 : 1,
      alignItems: "center",
      justifyContent: "center",
    })}>
      <Text style={{ color: active ? theme.primary : theme.text, fontWeight: "800", fontSize: 15 }}>₱{amount}</Text>
    </Pressable>
  );
}

type CartPanelProps = {
  cart: CartLine[]; subtotalCents: number;
  onDec: (productId: number) => void; onInc: (productId: number) => void;
  onEdit: (line: CartLine) => void; onRemove: (productId: number) => void;
  onClearConfirm: () => void; onCheckout: () => void;
};

export function CartPanel({ cart, subtotalCents, onDec, onInc, onEdit, onRemove, onClearConfirm, onCheckout }: CartPanelProps) {
  const { theme } = useTheme();
  const styles = useStyles();

  const renderItem = React.useCallback(({ item }: { item: CartLine }) => (
    <CartRow
      item={item}
      onDec={onDec}
      onInc={onInc}
      onEdit={onEdit}
      onRemove={onRemove}
    />
  ), [onDec, onInc, onEdit, onRemove]);

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={styles.cartHeader}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="shopping-cart" size={16} color={theme.text} />
          <Text style={styles.cartTitle}>Cart{cart.length > 0 ? ` (${cart.length})` : ""}</Text>
        </View>
        {cart.length > 0 && (
          <Pressable onPress={onClearConfirm} hitSlop={8}>
            <Text style={{ color: theme.danger, fontWeight: "800", fontSize: 13 }}>Clear all</Text>
          </Pressable>
        )}
      </View>
      {cart.length === 0 ? (
        <View style={styles.cartEmpty}>
          <Feather name="shopping-cart" size={32} color={theme.muted} />
          <Text style={{ color: theme.sub, marginTop: 8, fontWeight: "700" }}>Cart is empty</Text>
          <Text style={{ color: theme.muted, fontSize: 12, marginTop: 4, textAlign: "center" }}>Tap a product to add it</Text>
        </View>
      ) : (
        <>
          <FlatList
            style={{ flex: 1 }}
            data={cart}
            keyExtractor={(item) => String(item.productId)}
            contentContainerStyle={{ paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={true}
            renderItem={renderItem}
          />
          <View style={styles.cartFooter}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}>
              <Text style={{ color: theme.sub, fontSize: 14, fontWeight: "700" }}>Total</Text>
              <Text style={{ color: theme.text, fontSize: 26, fontWeight: "900" }}>{money(subtotalCents)}</Text>
            </View>
            <Pressable onPress={onCheckout} disabled={cart.length === 0}
              style={({ pressed }) => ({
                backgroundColor: cart.length === 0 ? theme.border : theme.primary,
                borderRadius: 14, paddingVertical: 16, alignItems: "center",
                opacity: pressed ? 0.85 : 1,
                shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 },
                shadowOpacity: cart.length === 0 ? 0 : 0.35, shadowRadius: 8,
                elevation: cart.length === 0 ? 0 : 4,
              })}
            >
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16, letterSpacing: 0.5 }}>
                {cart.length === 0 ? "Add items to checkout" : `CHECKOUT — ${money(subtotalCents)}`}
              </Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}
