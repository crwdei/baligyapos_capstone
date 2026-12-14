// app/sale/[id].tsx
import { useFocusEffect } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { getDb } from "../../src/infra/db";
import {
  getTransactionWithItems,
  listUtangPaymentsForTransaction,
  UtangPaymentRow,
} from "../../src/infra/transactionRepo";
import {
  getPreloadedReceipt,
  setPreloadedReceipt,
  getPreloadedSettings,
} from "../../src/services/appPreloadService";
import {
  getBusinessDisplayName,
  getReceiptPaperSize,
  getBusinessAddress,
  getBusinessPhone,
  getReceiptFooter,
  getBirVatStatus,
} from "../../src/services/businessMode";
import { isTodayClosed } from "../../src/services/dailyClosingService";
import { printReceipt } from "../../src/services/receiptService";
import { deriveStoredScPwdBreakdown, resolveTransactionVatStatus } from "../../src/services/receipt/scPwdMath";
import { payUtangForTransactionAtomic } from "../../src/services/utangPaymentService";
import { verifyOwnerPin, getOwnerPinLockRemainingSeconds, voidTransaction, refundTransactionItem } from "../../src/services/voidService";
import { ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// ─── Helpers ──────────────────────────────────────────────────
function money(cents: number) {
  const val = cents / 100;
  const fixed = Math.abs(val).toFixed(2);
  const parts = fixed.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (val < 0 ? "-₱" : "₱") + parts.join(".");
}

function pesosToCents(raw: string): number {
  const n = Number((raw ?? "").trim().replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

function prettyWhen(dt: string) {
  try {
    return new Date(dt).toLocaleString(undefined, {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit",
    });
  } catch (e) {
    console.warn("[SaleDetails] prettyWhen parse error:", e, "raw:", dt);
    return dt;
  }
}

function centsToAmountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

const PAYMENT_ICON_NAMES: Record<string, keyof typeof Feather.glyphMap> = {
  CASH: "dollar-sign",
  CASHLESS: "smartphone",
  UTANG: "clock",
};

// ─── Sub-components ───────────────────────────────────────────
function ReceiptRow({ label, value, bold, color }: {
  label: string; value: string; bold?: boolean; color?: string;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <View style={styles.receiptRow}>
      <Text style={styles.receiptLabel}>{label}</Text>
      <Text style={[styles.receiptValue, bold && { color: theme.text, fontWeight: "900" }, color ? { color } : {}]}>
        {value}
      </Text>
    </View>
  );
}

function Divider() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return <View style={styles.divider} />;
}

function InputBox({ value, onChangeText, placeholder, keyboardType, secureTextEntry, multiline }: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  keyboardType?: any;
  secureTextEntry?: boolean;
  multiline?: boolean;
}) {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  return (
    <View style={styles.inputBox}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        style={styles.inputText}
      />
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────
export default function SaleDetails() {
  const {
    theme: theme
  } = useTheme();

  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { alert, showAlert, hideAlert } = useAlert();

  const saleId = Number(id);
  const isValidId = Number.isFinite(saleId) && saleId > 0;
  const settings = getPreloadedSettings();
  const preloaded = isValidId ? getPreloadedReceipt(saleId) : null;
  const hadPreloadedRef = useRef(Boolean(preloaded));

  const [data, setData] = useState<Awaited<ReturnType<typeof getTransactionWithItems>> | null>(preloaded);
  const [loaded, setLoaded] = useState(Boolean(preloaded));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState(() => settings.bizName || "Tindahan");
  const [businessAddress, setBusinessAddress] = useState(() => settings.bizAddress || "");
  const [businessPhone, setBusinessPhone] = useState(() => settings.bizPhone || "");
  const [receiptFooter, setReceiptFooter] = useState(() => settings.receiptFooter || "");
  const [payments, setPayments] = useState<UtangPaymentRow[]>([]);
  const [printing, setPrinting] = useState(false);
  const [todayClosed, setTodayClosed] = useState(false);

  const [voidOpen, setVoidOpen] = useState(false);
  const [pinText, setPinText] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [voidBusy, setVoidBusy] = useState(false);
  const voidBusyRef = useRef(false);

  const [refundItemOpen, setRefundItemOpen] = useState(false);
  const [refundTargetItem, setRefundTargetItem] = useState<any | null>(null);
  const [refundQtyText, setRefundQtyText] = useState("");

  const [payOpen, setPayOpen] = useState(false);
  const [payAmountText, setPayAmountText] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const payBusyRef = useRef(false);
  const [payPaymentType, setPayPaymentType] = useState<"CASH" | "CASHLESS">("CASH");
  const [payCashlessRef, setPayCashlessRef] = useState("");
  const payClientIdRef = useRef(Crypto.randomUUID());

  async function refresh() {
    if (!isValidId) return;
    try {
      setLoadError(null);
      const db = await getDb();
      const [res, bName, addr, ph, ft, closed, utangPayments] = await Promise.all([
        getTransactionWithItems(db, saleId),
        getBusinessDisplayName(db),
        getBusinessAddress(db),
        getBusinessPhone(db),
        getReceiptFooter(db),
        isTodayClosed(db),
        listUtangPaymentsForTransaction(db, saleId),
      ]);
      setBusinessName(bName);
      setBusinessAddress(addr);
      setBusinessPhone(ph);
      setReceiptFooter(ft);
      if (res) {
        setPreloadedReceipt(saleId, res);
      }
      setData(res);
      setTodayClosed(closed);
      if (res?.tx?.payment_type === "UTANG" && res?.tx?.status !== "VOIDED") {
        setPayments(utangPayments);
      } else {
        setPayments([]);
      }
    } catch (e: any) {
      console.error("[SaleDetails] refresh error:", e);
      setLoadError(e?.message ?? String(e));
    } finally {
      setLoaded(true);
    }
  }

  useFocusEffect(
    useCallback(() => {
      const delay = hadPreloadedRef.current ? 350 : 50;
      const timer = setTimeout(() => {
        refresh();
      }, delay);
      return () => clearTimeout(timer);
    }, [saleId])
  );

  // ── Reprint receipt ───────────────────────────────────────────
  async function handleReprint() {
    if (!data || printing) return;
    try {
      setPrinting(true);
      const { tx, items } = data;
      const db = await getDb();
      const [paperSize, storeVatStatus] = await Promise.all([
        getReceiptPaperSize(db),
        getBirVatStatus(db),
      ]);
      const sc = deriveStoredScPwdBreakdown({
        subtotalCents: tx.subtotal_cents,
        vatExemptCents: tx.vat_exempt_cents,
        discountTotalCents: tx.discount_total_cents,
        scPwdId: tx.sc_pwd_id,
      });

      await printReceipt({
        paperSize,
        businessName,
        businessAddress,
        businessPhone,
        receiptFooter,
        receiptNo: tx.receipt_no,
        datetime: new Date(tx.datetime),
        lines: items
          .filter(item => item.qty - (item.refunded_qty ?? 0) > 0)
          .map((item) => ({
            name: item.product_name_snapshot,
            qty: item.qty - (item.refunded_qty ?? 0),
            unit: item.unit,
            unitPriceCents: item.unit_price_cents,
          })),
        subtotalCents: tx.subtotal_cents,
        totalCents: tx.total_cents,
        paymentType: tx.payment_type,
        customerName: tx.customer_name ?? undefined,
        cashlessRef: tx.cashless_ref ?? undefined,
        cashReceivedCents: tx.cash_received_cents ?? undefined,  // ← add
        changeCents: tx.change_cents ?? undefined,
        scPwdId: tx.sc_pwd_id ?? undefined,
        scPwdName: tx.sc_pwd_name ?? undefined,
        vatExemptCents: sc.vatExemptCents,
        vatAmountCents: tx.vat_amount_cents,
        scPwdDiscountCents: tx.sc_pwd_id ? sc.scPwdDiscountCents : undefined,
        baseDiscountCents: sc.baseDiscountCents,
        birVatStatus: resolveTransactionVatStatus(tx, storeVatStatus),
        reprint: true,
      });
    } catch (e: any) {
      showAlert("Print failed", e?.message ?? String(e), "danger");
    } finally {
      setPrinting(false);
    }
  }

  // ── Guard: invalid route param ────────────────────────────────
  if (!isValidId) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: theme.danger, fontSize: 16, fontWeight: "800", textAlign: "center" }}>
          Invalid sale ID.
        </Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Feather name="arrow-left" size={20} color={theme.primary} />
        </Pressable>
      </View>
    );
  }

  // ── Guard: load error ─────────────────────────────────────────
  if (loadError) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: theme.danger, fontSize: 15, fontWeight: "700", textAlign: "center" }}>
          Failed to load receipt.{"\n"}{loadError}
        </Text>
        <Pressable onPress={refresh} style={{ marginTop: 16 }}>
          <Text style={{ color: theme.primary, fontWeight: "700" }}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  if (!data) {
    if (loaded) {
      return (
        <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: theme.sub, fontSize: 15, fontWeight: "700", marginBottom: 16 }}>
            Receipt not found.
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
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.sub }}>Loading…</Text>
      </View>
    );
  }

  const { tx, items } = data;
  const isVoided = tx.status === "VOIDED";
  const paidCents = tx.utang_paid_cents ?? 0;
  const remainingCents = tx.payment_type === "UTANG" ? Math.max(tx.total_cents - paidCents, 0) : 0;
  const isUtangFullyPaid = tx.payment_type === "UTANG" && remainingCents <= 0 && tx.total_cents > 0;
  const isUtangPartial = tx.payment_type === "UTANG" && paidCents > 0 && !isUtangFullyPaid;
  const payAmountCents = pesosToCents(payAmountText);

  let utangBannerColor = "#F87171";
  let utangBannerLabel = "UTANG UNPAID";
  if (isUtangFullyPaid) { utangBannerColor = "#22C55E"; utangBannerLabel = "UTANG FULLY PAID"; }
  else if (isUtangPartial) { utangBannerColor = theme.warn; utangBannerLabel = "UTANG PARTIALLY PAID"; }

  const canVoid = !voidBusy && pinText.length > 0;
  const canPay = !payBusy && !todayClosed && Number.isFinite(payAmountCents) && payAmountCents > 0 && payAmountCents <= remainingCents;

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={[styles.header, { paddingTop: insets.top}]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Feather name="arrow-left" size={20} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Receipt</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* ── Voided banner ── */}
        {isVoided && (
          <View style={[styles.banner, { backgroundColor: theme.danger + "18", borderColor: theme.danger + "55" }]}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
              <Feather name="slash" size={14} color={theme.danger} />
              <Text style={[styles.bannerText, { color: theme.danger }]}>THIS RECEIPT HAS BEEN VOIDED</Text>
            </View>
          </View>
        )}

        {/* ── Utang status banner ── */}
        {tx.payment_type === "UTANG" && !isVoided && (
          <View style={[styles.banner, { backgroundColor: utangBannerColor + "18", borderColor: utangBannerColor + "55" }]}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
              {isUtangFullyPaid && <Feather name="check-circle" size={14} color={utangBannerColor} />}
              <Text style={[styles.bannerText, { color: utangBannerColor }]}>{utangBannerLabel}</Text>
            </View>
            {!isUtangFullyPaid && (
              <Text style={[styles.bannerSub, { color: utangBannerColor }]}>
                {money(remainingCents)} remaining · {money(paidCents)} paid
              </Text>
            )}
          </View>
        )}

        {/* ── Receipt card ── */}
        <View style={styles.receiptCard}>
          <View style={styles.receiptHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
              <Feather name="shopping-bag" size={18} color={theme.text} />
              <Text style={styles.receiptStoreName}>{businessName}</Text>
            </View>
            <Text style={styles.receiptNo}>{tx.receipt_no}</Text>
            <Text style={styles.receiptDateTime}>{prettyWhen(tx.datetime)}</Text>
          </View>

          <Divider />

          <View style={styles.itemsSection}>
            {items.map((item) => {
              const qtyLabel = item.unit === "kg"
                ? `${item.qty.toFixed(3)} kg`
                : `${item.qty} ${item.unit}`;
              const availableToRefund = item.qty - (item.refunded_qty ?? 0);
              const refundedText = item.refunded_qty > 0 ? ` (Refunded: ${item.refunded_qty})` : "";

              return (
                <View key={String(item.id)}>
                  <View style={styles.itemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemName, item.refunded_qty > 0 && { color: theme.sub }]}>
                        {item.product_name_snapshot}
                        <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 11 }}>{refundedText}</Text>
                      </Text>
                      <Text style={styles.itemQty}>{qtyLabel} × {money(item.unit_price_cents)}</Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={[styles.itemTotal, item.refunded_qty > 0 && { textDecorationLine: 'line-through', color: theme.sub }]}>{money(item.line_total_cents)}</Text>
                      {item.refunded_qty > 0 && (
                        <Text style={[styles.itemTotal, { color: theme.danger, marginTop: 2 }]}>
                          -{money(item.refunded_qty * item.unit_price_cents)}
                        </Text>
                      )}
                    </View>
                  </View>
                  {!isVoided && availableToRefund > 0 && (
                    <Pressable
                      onPress={() => {
                        setRefundTargetItem(item);
                        setRefundQtyText(String(availableToRefund));
                        setPinText("");
                        setVoidReason("");
                        setRefundItemOpen(true);
                      }}
                      style={{ alignSelf: "flex-start", marginTop: 4, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: theme.danger + "22", borderRadius: 6, flexDirection: "row", alignItems: "center", gap: 4 }}
                    >
                      <Feather name="corner-up-left" size={11} color={theme.danger} />
                      <Text style={{ color: theme.danger, fontSize: 11, fontWeight: "800" }}>Refund Item</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>

          <Divider />

          <View style={styles.totalsSection}>
            {tx.sc_pwd_id ? (() => {
              const sc = deriveStoredScPwdBreakdown({
                subtotalCents: tx.subtotal_cents,
                vatExemptCents: tx.vat_exempt_cents,
                discountTotalCents: tx.discount_total_cents,
                scPwdId: tx.sc_pwd_id,
              });
              return (
                <>
                  <ReceiptRow label="Subtotal" value={money(tx.subtotal_cents)} />
                  {sc.vatRemovedCents > 0 && (
                    <ReceiptRow label="Less: VAT (12%)" value={`-${money(sc.vatRemovedCents)}`} />
                  )}
                  {sc.baseDiscountCents > 0 && (
                    <ReceiptRow label="Less: Discount" value={`-${money(sc.baseDiscountCents)}`} />
                  )}
                  <ReceiptRow label="SC/PWD Discount (20%)" value={`-${money(sc.scPwdDiscountCents)}`} />
                  <ReceiptRow label={`Name: ${tx.sc_pwd_name}`} value="" />
                  <ReceiptRow label={`ID: ${tx.sc_pwd_id}`} value="" />
                  <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 6 }} />
                  <ReceiptRow label="Total Due" value={money(tx.total_cents)} bold />
                </>
              );
            })() : (
              <ReceiptRow label="Total" value={money(tx.total_cents)} bold />
            )}
            {tx.payment_type === "CASHLESS" && (
              <ReceiptRow label="Reference" value={tx.cashless_ref ?? "—"} />
            )}
            {tx.payment_type === "UTANG" && (
              <>
                <ReceiptRow label="Customer" value={tx.customer_name ?? "—"} bold />
                <ReceiptRow label="Paid so far" value={money(paidCents)} color="#22C55E" />
                <ReceiptRow label="Remaining" value={money(remainingCents)} color={remainingCents > 0 ? "#F87171" : "#22C55E"} bold />
              </>
            )}
          </View>

          <View style={[styles.paymentTag, { flexDirection: "row", alignItems: "center", gap: 5 }]}>
            {PAYMENT_ICON_NAMES[tx.payment_type] && (
              <Feather name={PAYMENT_ICON_NAMES[tx.payment_type]} size={12} color={theme.primary} />
            )}
            <Text style={styles.paymentTagText}>
              {tx.payment_type}
            </Text>
          </View>
        </View>

        {/* ── Actions ── */}
        {!isVoided && (
          <View style={styles.actionsCard}>
            <Text style={styles.sectionTitle}>Actions</Text>

            <Pressable
              onPress={handleReprint}
              disabled={printing}
              style={({ pressed }) => [
                styles.actionBtn, styles.actionBtnPrint,
                pressed && { opacity: 0.85 },
                printing && { opacity: 0.5 },
                { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
              ]}
            >
              <Feather name="printer" size={15} color={theme.text} />
              <Text style={styles.actionBtnTextPrint}>
                {printing ? "Printing…" : "Reprint Receipt"}
              </Text>
            </Pressable>

            {tx.payment_type === "UTANG" && !isUtangFullyPaid && (
              <Pressable
                onPress={() => { setPayAmountText(""); setPayNote(""); setPayPaymentType("CASH"); setPayCashlessRef(""); setPayOpen(true); }}
                disabled={todayClosed}
                style={({ pressed }) => [
                  styles.actionBtn,
                  styles.actionBtnPrimary,
                  todayClosed && { opacity: 0.4 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.actionBtnTextPrimary}>
                  {todayClosed ? "Day Closed" : "Record Utang Payment"}
                </Text>
              </Pressable>
            )}

            <Pressable
              onPress={() => {
                if (tx.payment_type === "UTANG" && (tx.utang_paid_cents ?? 0) > 0) {
                  showAlert(
                    "Hindi Maaari",
                    `Mayroon nang bayad ang utang na ito (₱${((tx.utang_paid_cents ?? 0) / 100).toFixed(2)}). Hindi na ito maaaring i-void. Mag-item refund na lamang kung may ibinalik.`,
                    "warn"
                  );
                  return;
                }
                setPinText("");
                setVoidReason("");
                setVoidOpen(true);
              }}
              style={({ pressed }) => [styles.actionBtn, styles.actionBtnDanger, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.actionBtnTextDanger}>Void This Receipt</Text>
            </Pressable>
          </View>
        )}

        {/* ── Utang payment history ── */}
        {tx.payment_type === "UTANG" && !isVoided && payments.length > 0 && (
          <View style={styles.actionsCard}>
            <Text style={styles.sectionTitle}>Payment History</Text>
            {payments.map((p, idx) => (
              <View key={p.id}>
                <View style={styles.paymentHistoryRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.paymentHistoryAmount}>{money(p.amount_cents)}</Text>
                    {p.note ? <Text style={styles.paymentHistoryNote}>{p.note}</Text> : null}
                  </View>
                  <Text style={styles.paymentHistoryDate}>{prettyWhen(p.datetime)}</Text>
                </View>
                {idx < payments.length - 1 && <Divider />}
              </View>
            ))}
          </View>
        )}

      </ScrollView>

      {/* ══ PAY UTANG MODAL ══ */}
      <Modal
        visible={payOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !payBusy && setPayOpen(false)}
      >
        {payOpen && (
          <>
            <Pressable style={styles.modalBackdrop} onPress={() => !payBusy && setPayOpen(false)} />
            <View style={styles.modalSheet}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Record Payment</Text>
                <Pressable onPress={() => !payBusy && setPayOpen(false)} hitSlop={10}>
                  <Text style={{ color: theme.sub, fontWeight: "800" }}>Cancel</Text>
                </Pressable>
              </View>

              <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
                <View style={styles.remainingBanner}>
                  <Text style={styles.remainingBannerLabel}>Remaining balance</Text>
                  <Text style={styles.remainingBannerValue}>{money(remainingCents)}</Text>
                  <Text style={styles.remainingBannerCustomer}>{tx.customer_name ?? "Customer"}</Text>
                </View>

                <Text style={styles.modalFieldLabel}>QUICK AMOUNTS</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ flexGrow: 0, marginBottom: 12 }}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {[20, 50, 100, 200, 500]
                    .filter((a) => a * 100 <= remainingCents)
                    .concat(Math.floor(remainingCents / 100) > 0 ? [Math.floor(remainingCents / 100)] : [])
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .sort((a, b) => a - b)
                    .slice(0, 6)
                    .map((amt) => (
                      <Pressable
                        key={amt}
                        onPress={() => setPayAmountText(String(amt))}
                        style={({ pressed }) => [
                          styles.quickAmtBtn,
                          payAmountText === String(amt) && styles.quickAmtBtnActive,
                          pressed && { opacity: 0.8 },
                        ]}
                      >
                        <Text style={[styles.quickAmtText, payAmountText === String(amt) && { color: theme.primary }]}>
                          ₱{amt}
                        </Text>
                      </Pressable>
                    ))}
                  <Pressable
                    onPress={() => setPayAmountText(centsToAmountText(remainingCents))}
                    style={({ pressed }) => [styles.quickAmtBtn, styles.quickAmtBtnFull, pressed && { opacity: 0.8 }]}
                  >
                    <Text style={[styles.quickAmtText, { color: theme.primary }]}>
                      Full {money(remainingCents)}
                    </Text>
                  </Pressable>
                </ScrollView>

                <Text style={styles.modalFieldLabel}>AMOUNT (₱)</Text>
                <View style={[styles.inputBox, { flexDirection: "row", alignItems: "center", marginBottom: 14 }]}>
                  <Text style={{ color: theme.primary, fontWeight: "900", fontSize: 20, marginRight: 6 }}>₱</Text>
                  <TextInput
                    value={payAmountText}
                    onChangeText={setPayAmountText}
                    placeholder="0.00"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    style={[styles.inputText, { flex: 1, fontSize: 24, fontWeight: "900", color: theme.primary }]}
                  />
                </View>

                {Number.isFinite(payAmountCents) && payAmountCents > remainingCents && (
                  <Text style={styles.warningText}>
                    Exceeds remaining balance of {money(remainingCents)}
                  </Text>
                )}

                {Number.isFinite(payAmountCents) && payAmountCents < 0 && (
                  <Text style={styles.warningText}>
                    Amount cannot be negative
                  </Text>
                )}

                {todayClosed && (
                  <View style={[styles.closedBanner, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
                    <Feather name="lock" size={14} color="#EF4444" />
                    <Text style={styles.closedText}>Day is closed. Utang payments are blocked until tomorrow.</Text>
                  </View>
                )}

                <Text style={styles.modalFieldLabel}>PAYMENT TYPE</Text>
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
                  {(["CASH", "CASHLESS"] as const).map((type) => (
                    <Pressable
                      key={type}
                      onPress={() => setPayPaymentType(type)}
                      style={[
                        styles.quickAmtBtn,
                        { flex: 1, alignItems: "center" },
                        payPaymentType === type && styles.quickAmtBtnActive,
                      ]}
                    >
                      <Text style={[styles.quickAmtText, payPaymentType === type && { color: theme.primary }]}>
                        {type === "CASH" ? "CASH" : "GCASH / MAYA"}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {payPaymentType === "CASHLESS" && (
                  <>
                    <Text style={styles.modalFieldLabel}>REFERENCE NO. (OPTIONAL)</Text>
                    <View style={[styles.inputBox, { marginBottom: 14 }]}>
                      <TextInput
                        value={payCashlessRef}
                        onChangeText={setPayCashlessRef}
                        placeholder="Ref no."
                        placeholderTextColor={theme.muted}
                        style={styles.inputText}
                      />
                    </View>
                  </>
                )}

                <Text style={styles.modalFieldLabel}>NOTE (OPTIONAL)</Text>
                <InputBox
                  value={payNote}
                  onChangeText={setPayNote}
                  placeholder="e.g. partial payment"
                  multiline
                />

                <Pressable
                  onPress={async () => {
                    if (payBusyRef.current || !canPay) return;
                    payBusyRef.current = true;
                    setPayBusy(true);
                    try {
                      const db = await getDb();
                      await payUtangForTransactionAtomic(db, {
                        transactionId: tx.id,
                        amountCents: payAmountCents,
                        paymentType: payPaymentType,
                        cashlessRef: payPaymentType === "CASHLESS" ? payCashlessRef.trim() : null,
                        note: payNote.trim() || null,
                        clientId: payClientIdRef.current,
                      });
                      payClientIdRef.current = Crypto.randomUUID();
                      setPayOpen(false);
                      await refresh();
                    } catch (e: any) {
                      showAlert("Payment failed", e?.message ?? String(e), "danger");
                    } finally {
                      payBusyRef.current = false;
                      setPayBusy(false);
                    }
                  }}
                  disabled={!canPay}
                  style={({ pressed }) => [
                    styles.confirmBtn,
                    !canPay && { opacity: 0.4 },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={styles.confirmBtnText}>
                    {payBusy ? "Saving…" : "Confirm Payment"}
                  </Text>
                </Pressable>
              </ScrollView>
            </View>
          </>
        )}
      </Modal>

      {/* ══ VOID MODAL ══ */}
      <Modal
        visible={voidOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !voidBusy && setVoidOpen(false)}
      >
        {voidOpen && (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "rgba(0,0,0,0.75)", padding: 20 }}
          >
            <Pressable style={StyleSheet.absoluteFillObject} onPress={() => !voidBusy && setVoidOpen(false)} />
            <View style={styles.voidBox}>
              <Text style={styles.voidTitle}>Void Receipt</Text>
              <Text style={styles.voidReceiptNo}>{tx.receipt_no}</Text>
              <Text style={styles.voidWarning}>This cannot be undone. Stock will be restored.</Text>

              <Text style={styles.modalFieldLabel}>OWNER PIN</Text>
              <InputBox
                value={pinText}
                onChangeText={setPinText}
                placeholder="PIN"
                keyboardType="number-pad"
                secureTextEntry
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 14 }]}>REASON (OPTIONAL)</Text>
              <InputBox
                value={voidReason}
                onChangeText={setVoidReason}
                placeholder="e.g. wrong item"
                multiline
              />

              <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
                <Pressable
                  onPress={() => !voidBusy && setVoidOpen(false)}
                  style={styles.voidBtn}
                >
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 14 }}>Cancel</Text>
                </Pressable>

                <Pressable
                  onPress={async () => {
                    if (voidBusyRef.current || !canVoid) return;
                    voidBusyRef.current = true;
                    setVoidBusy(true);
                    try {
                      const db = await getDb();
                      if (!(await verifyOwnerPin(db, pinText))) {
                        const lockSec = await getOwnerPinLockRemainingSeconds(db);
                        if (lockSec > 0) {
                          showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
                        } else {
                          showAlert("Wrong PIN", "Owner PIN is incorrect.", "danger");
                        }
                        return;
                      }
                      await voidTransaction(db, { transactionId: tx.id, reason: voidReason });
                      setVoidOpen(false);
                      await refresh();
                    } catch (e: any) {
                      showAlert("Void failed", e?.message ?? String(e), "danger");
                    } finally {
                      voidBusyRef.current = false;
                      setVoidBusy(false);
                    }
                  }}
                  disabled={!canVoid}
                  style={[
                    styles.voidBtn,
                    styles.voidBtnDanger,
                    !canVoid && { opacity: 0.4 },
                  ]}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>
                    {voidBusy ? "Voiding…" : "Confirm Void"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        )}
      </Modal>

      {/* ══ REFUND ITEM MODAL ══ */}
      <Modal
        visible={refundItemOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !voidBusy && setRefundItemOpen(false)}
      >
        {refundItemOpen && (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "rgba(0,0,0,0.75)", padding: 20 }}
          >
            <Pressable style={StyleSheet.absoluteFillObject} onPress={() => !voidBusy && setRefundItemOpen(false)} />
            <View style={styles.voidBox}>
              <Text style={[styles.voidTitle, { color: theme.text }]}>Refund Item</Text>
              <Text style={styles.voidWarning}>
                Refunding: <Text style={{ color: theme.text, fontWeight: "700" }}>{refundTargetItem?.product_name_snapshot}</Text>
              </Text>
              
              <Text style={styles.modalFieldLabel}>QTY TO REFUND (Max: {refundTargetItem ? refundTargetItem.qty - (refundTargetItem.refunded_qty ?? 0) : 0})</Text>
              <InputBox
                value={refundQtyText}
                onChangeText={setRefundQtyText}
                placeholder="Qty"
                keyboardType="decimal-pad"
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 14 }]}>OWNER PIN</Text>
              <InputBox
                value={pinText}
                onChangeText={setPinText}
                placeholder="PIN"
                keyboardType="number-pad"
                secureTextEntry
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 14 }]}>REASON (OPTIONAL)</Text>
              <InputBox
                value={voidReason}
                onChangeText={setVoidReason}
                placeholder="e.g. expired item"
                multiline
              />

              <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
                <Pressable
                  onPress={() => !voidBusy && setRefundItemOpen(false)}
                  style={styles.voidBtn}
                >
                  <Text style={{ color: theme.text, fontWeight: "800", fontSize: 14 }}>Cancel</Text>
                </Pressable>

                <Pressable
                  onPress={async () => {
                    if (voidBusyRef.current || voidBusy || pinText.length === 0 || !refundTargetItem) return;
                    const qtyToRefund = Number(refundQtyText);
                    if (!Number.isFinite(qtyToRefund) || qtyToRefund <= 0) {
                      showAlert("Invalid Quantity", "Please enter a valid quantity to refund.", "danger");
                      return;
                    }
                    
                    voidBusyRef.current = true;
                    setVoidBusy(true);
                    try {
                      const db = await getDb();
                      if (!(await verifyOwnerPin(db, pinText))) {
                        const lockSec = await getOwnerPinLockRemainingSeconds(db);
                        if (lockSec > 0) {
                          showAlert("PIN Locked", `Too many failed attempts. Try again in ${lockSec} seconds.`, "danger");
                        } else {
                          showAlert("Wrong PIN", "Owner PIN is incorrect.", "danger");
                        }
                        return;
                      }
                      await refundTransactionItem(db, {
                        transactionId: tx.id,
                        itemId: refundTargetItem.id,
                        refundQty: qtyToRefund,
                        reason: voidReason,
                      });
                      setRefundItemOpen(false);
                      await refresh();
                    } catch (e: any) {
                      showAlert("Refund failed", e?.message ?? String(e), "danger");
                    } finally {
                      voidBusyRef.current = false;
                      setVoidBusy(false);
                    }
                  }}
                  disabled={voidBusy || pinText.length === 0}
                  style={[
                    styles.voidBtn,
                    styles.voidBtnDanger,
                    (voidBusy || pinText.length === 0) && { opacity: 0.4 },
                  ]}
                >
                  <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>
                    {voidBusy ? "Refunding…" : "Confirm Refund"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        )}
      </Modal>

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

// ─── Styles ───────────────────────────────────────────────────
const useStyles = () => {
  const {
    theme: theme
  } = useTheme();

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: theme.pad, paddingBottom: 14,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    backBtn: { width: 60 },
    backText: { color: theme.sub, fontWeight: "700", fontSize: 14 },
    headerTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "900", textAlign: "center" },
    scroll: { padding: theme.pad, paddingBottom: 40 },
    banner: { borderRadius: 12, borderWidth: 1, padding: 12, marginBottom: 12, alignItems: "center" },
    bannerText: { fontWeight: "900", fontSize: 13, letterSpacing: 0.5 },
    bannerSub: { fontSize: 12, marginTop: 4, fontWeight: "700" },
    receiptCard: {
      backgroundColor: theme.panel, borderRadius: 18,
      borderWidth: 1, borderColor: theme.border, marginBottom: 12, overflow: "hidden",
    },
    receiptHeader: { alignItems: "center", padding: 20, paddingBottom: 16 },
    receiptStoreName: { color: theme.text, fontSize: 18, fontWeight: "900" },
    receiptNo: { color: theme.muted, fontSize: 11, marginTop: 4 },
    receiptDateTime: { color: theme.sub, fontSize: 12, marginTop: 2 },
    divider: { height: 1, backgroundColor: theme.border },
    itemsSection: { padding: 14, gap: 12 },
    itemRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    itemName: { color: theme.text, fontSize: 14, fontWeight: "700" },
    itemQty: { color: theme.muted, fontSize: 12, marginTop: 2 },
    itemTotal: { color: theme.text, fontSize: 14, fontWeight: "900" },
    totalsSection: { padding: 14 },
    receiptRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 },
    receiptLabel: { color: theme.sub, fontSize: 13 },
    receiptValue: { color: theme.sub, fontSize: 13 },
    paymentTag: {
      margin: 14, marginTop: 0, paddingVertical: 8, borderRadius: 8,
      backgroundColor: theme.tabInactiveBg, alignItems: "center",
      borderWidth: 1, borderColor: theme.border,
    },
    paymentTagText: { color: theme.sub, fontWeight: "700", fontSize: 12 },
    actionsCard: {
      backgroundColor: theme.panel, borderRadius: 16,
      borderWidth: 1, borderColor: theme.border, padding: 14, marginBottom: 12, gap: 10,
    },
    sectionTitle: { color: theme.text, fontSize: 15, fontWeight: "800", marginBottom: 4 },
    actionBtn: { paddingVertical: 15, borderRadius: 12, alignItems: "center", borderWidth: 1.5 },
    actionBtnPrint: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary + "55" },
    actionBtnPrimary: { backgroundColor: theme.primary + "18", borderColor: theme.primary + "55" },
    actionBtnDanger: { backgroundColor: theme.danger + "11", borderColor: theme.danger + "44" },
    actionBtnTextPrint: { color: theme.primary, fontWeight: "800", fontSize: 15 },
    actionBtnTextPrimary: { color: theme.primary, fontWeight: "800", fontSize: 15 },
    actionBtnTextDanger: { color: theme.danger, fontWeight: "800", fontSize: 15 },
    paymentHistoryRow: {
      flexDirection: "row", justifyContent: "space-between",
      alignItems: "flex-start", paddingVertical: 10, gap: 12,
    },
    paymentHistoryAmount: { color: theme.primary, fontSize: 15, fontWeight: "900" },
    paymentHistoryNote: { color: theme.muted, fontSize: 12, marginTop: 2 },
    paymentHistoryDate: { color: theme.sub, fontSize: 12 },
    modalBackdrop: {
      position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: "rgba(0,0,0,0.65)",
    },
    modalSheet: {
      position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "85%",
      maxWidth: 560, alignSelf: "center", width: "100%",
      backgroundColor: theme.panel, borderTopLeftRadius: 24, borderTopRightRadius: 24,
      borderWidth: 1, borderColor: theme.border,
    },
    modalHandle: {
      alignSelf: "center", width: 44, height: 4, borderRadius: 99,
      backgroundColor: theme.border, marginTop: 12, marginBottom: 4,
    },
    modalHeaderRow: {
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
      paddingHorizontal: 16, paddingVertical: 12,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: "900" },
    modalFieldLabel: { color: theme.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 4 },
    remainingBanner: {
      backgroundColor: "#F87171" + "11", borderRadius: 12,
      borderWidth: 1, borderColor: "#F87171" + "44",
      padding: 14, alignItems: "center", marginBottom: 16,
    },
    remainingBannerLabel: { color: theme.sub, fontSize: 11, fontWeight: "700" },
    remainingBannerValue: { color: "#F87171", fontSize: 28, fontWeight: "900", marginTop: 4 },
    remainingBannerCustomer: { color: theme.muted, fontSize: 12, marginTop: 4 },
    quickAmtBtn: {
      paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10,
      backgroundColor: theme.tabInactiveBg, borderWidth: 1.5, borderColor: theme.border,
    },
    quickAmtBtnActive: { backgroundColor: theme.tabActiveBg, borderColor: theme.primary },
    quickAmtBtnFull: { borderColor: theme.primary + "55", backgroundColor: theme.primary + "11" },
    quickAmtText: { color: theme.text, fontWeight: "800", fontSize: 13 },
    warningText: { color: theme.warn, fontSize: 12, fontWeight: "700", marginBottom: 10 },
    closedBanner: {
      backgroundColor: theme.danger + "18",
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.danger + "44",
      padding: 12,
      marginBottom: 12,
    },
    closedText: { color: theme.danger, fontSize: 13, fontWeight: "700", lineHeight: 18 },
    inputBox: {
      backgroundColor: theme.tabInactiveBg, borderRadius: 12, borderWidth: 1.5,
      borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 4,
    },
    inputText: { color: theme.text, fontSize: 15, fontWeight: "600" },
    confirmBtn: {
      marginTop: 16, backgroundColor: theme.primary, borderRadius: 14,
      paddingVertical: 17, alignItems: "center",
      shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35, shadowRadius: 8, elevation: 4,
    },
    confirmBtnText: { color: "#fff", fontWeight: "900", fontSize: 16 },
    voidBox: {
      backgroundColor: theme.panel,
      borderRadius: 20,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.border,
      maxWidth: 420,
      width: "100%",
      alignSelf: "center",
    },
    voidTitle: { color: theme.danger, fontSize: 18, fontWeight: "900", marginBottom: 4 },
    voidReceiptNo: { color: theme.muted, fontSize: 12, marginTop: 2, marginBottom: 8 },
    voidWarning: { color: theme.sub, fontSize: 13, marginBottom: 14 },
    voidBtn: {
      flex: 1,
      minHeight: 48,
      paddingVertical: 13,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: theme.tabInactiveBg,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
    },
    voidBtnDanger: {
      backgroundColor: theme.danger,
      borderColor: theme.danger,
    },
  });
};