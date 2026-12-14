import { useLocalSearchParams, useRouter } from "expo-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
import {
  FlatList,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  CustomerRow,
  getCustomer,
  searchCustomers,
} from "../../src/infra/customerRepo";
import { getDb } from "../../src/infra/db";
import { getPreloadedCustomers } from "../../src/services/appPreloadService";
import { isTodayClosed } from "../../src/services/dailyClosingService";
import { payCustomerUtangOldestFirstAtomic } from "../../src/services/payCustomerUtangService";
import { Btn, Card, HText, SubText, ThemedAlert, useAlert } from "../../src/ui/components";
import { useTheme } from "../../src/ui/ThemeContext";

// FIX 1: Manual formatter — toLocaleString("en-PH") fails on older Android
function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.round(Math.abs(cents));
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
}

function pesosToCents(raw: string): number {
  const s = (raw ?? "").trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export default function PayUtangScreen() {
  const {
    theme: theme
  } = useTheme();

  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const { alert, showAlert, hideAlert } = useAlert();

  const [q, setQ] = useState((params.q ?? "").toString());
  const deferredQ = useDeferredValue(q);
  const [results, setResults] = useState<CustomerRow[]>(() => getPreloadedCustomers());
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [amountText, setAmountText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [todayClosed, setTodayClosed] = useState(false);
  const [paymentType, setPaymentType] = useState<"CASH" | "CASHLESS">("CASH");
  const [cashlessRef, setCashlessRef] = useState("");
  const clientIdRef = useRef<string>(Crypto.randomUUID());

  const selected = useMemo(
    () => results.find((x) => x.id === selectedId) ?? null,
    [results, selectedId]
  );

  // FIX 2: canPay — single source of truth for disabled + visual state.
  // Btn already handles opacity via disabled prop internally.
  const amountCentsPreview = pesosToCents(amountText);
  const canPay =
    !busy &&
    !todayClosed &&
    !!selectedId &&
    Number.isFinite(amountCentsPreview) &&
    amountCentsPreview > 0;

  // FIX 3: searchCustomers called without hardcoded limit — lets repo default (100) apply
  async function refreshList(nextQ: string) {
    try {
      const db = await getDb();
      const [rows, closed] = await Promise.all([
        searchCustomers(db, nextQ),
        isTodayClosed(db),
      ]);
      setResults(rows);
      setTodayClosed(closed);

      // auto-select if exact match and none selected
      if (!selectedId && nextQ.trim()) {
        const exact = rows.find(
          (r) => r.name.toLowerCase() === nextQ.trim().toLowerCase()
        );
        if (exact) setSelectedId(exact.id);
      }
    } catch (e) {
      console.warn("[PayUtang] refreshList failed:", e);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const db = await getDb();
        const closed = await isTodayClosed(db);
        setTodayClosed(closed);
      } catch (e) {
        console.warn("[PayUtang] initial check closed failed:", e);
      }
    })();
  }, []);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      if (alive) refreshList(deferredQ);
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deferredQ]);

  async function onPay() {
    try {
      // FIX 4: setBusy(true) moved immediately after busy guard — closes double-submit gap
      if (busy) return;
      if (todayClosed) {
        showAlert("Day is Closed", "Cannot accept utang payments after daily closing. Please try again tomorrow.", "warn");
        return;
      }
      setBusy(true);

      if (!selectedId) {
        showAlert("Select customer", "Please select a customer first.", "warn");
        return;
      }

      const amountCents = pesosToCents(amountText);
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        showAlert(
          "Invalid amount",
          "Enter a valid amount (e.g. 100 or 100.50).",
          "warn"
        );
        return;
      }

      const db = await getDb();

      const cust = await getCustomer(db, selectedId);
      if (!cust) throw new Error("Customer not found");

      if (amountCents > (cust.balance_cents ?? 0)) {
        showAlert("Too much", `Max payment is ${money(cust.balance_cents ?? 0)}.`, "warn");
        return;
      }

      const res = await payCustomerUtangOldestFirstAtomic(db, {
        customerId: selectedId,
        amountCents,
        paymentType,
        cashlessRef: paymentType === "CASHLESS" ? cashlessRef.trim() : null,
        note: note.trim() ? note.trim() : null,
        clientId: clientIdRef.current,
      });

      clientIdRef.current = Crypto.randomUUID();
      const updated = await getCustomer(db, selectedId);

      const msg = `${cust.name}\nNaibayad: ${money(res.actuallyAllocatedCents)}\nBagong balanse: ${money(
        updated?.balance_cents ?? 0
      )}`;

      showAlert("Payment saved", msg);

      setAmountText("");
      setNote("");

      // refresh list to reflect new balance
      await refreshList(q);
    } catch (e: any) {
      showAlert("Payment failed", e?.message ?? String(e), "danger");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header */}
      <View
        style={{
          padding: theme.pad,
          paddingTop: 18,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <HText style={{ fontSize: 18 }}>Pay Utang</HText>
        <Btn label="Back" onPress={() => router.back()} />
      </View>

      <View style={{ flex: 1, padding: theme.pad }}>
        {todayClosed && (
          <View
            style={{
              backgroundColor: theme.danger + "18",
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.danger + "44",
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text
              style={{
                color: theme.danger,
                fontWeight: "700",
                fontSize: 13,
                textAlign: "center",
              }}
            >
              Day is already closed (Z-Reading completed). Utang payments are disabled until tomorrow.
            </Text>
          </View>
        )}

        {/* Search */}
        <Card style={{ padding: 14, marginBottom: 12 }}>
          <HText style={{ fontSize: 16 }}>Customer</HText>
          <SubText style={{ marginTop: 6 }}>
            Search then tap a customer to select.
          </SubText>

          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search name..."
            placeholderTextColor={theme.muted}
            style={{
              backgroundColor: theme.tabInactiveBg,
              color: theme.text,
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.border,
              marginTop: 10,
            }}
          />
        </Card>

        {/* Results */}
        <Card style={{ marginBottom: 12 }}>
          <FlatList
            data={results}
            keyExtractor={(x) => String(x.id)}
            removeClippedSubviews={true}
            maxToRenderPerBatch={10}
            windowSize={5}
            initialNumToRender={10}
            updateCellsBatchingPeriod={50}
            ListEmptyComponent={
              <View style={{ padding: 14 }}>
                <SubText>No customers found.</SubText>
              </View>
            }
            renderItem={({ item }) => {
              const active = item.id === selectedId;
              return (
                <Pressable
                  onPress={() => setSelectedId(item.id)}
                  style={({ pressed }) => ({
                    padding: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: theme.border,
                    backgroundColor: active ? theme.tabActiveBg : "transparent",
                    opacity: pressed ? 0.95 : 1,
                  })}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.text, fontWeight: "900" }}>
                        {item.name}
                      </Text>
                      <SubText style={{ marginTop: 4 }}>
                        Balance: {money(item.balance_cents)}
                      </SubText>
                    </View>

                    <View style={{ justifyContent: "center" }}>
                      <Text style={{ color: theme.sub, fontWeight: "900" }}>
                        {active ? "Selected" : "Tap"}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        </Card>

        {/* Payment form */}
        <Card style={{ padding: 14 }}>
          <HText style={{ fontSize: 16 }}>Payment</HText>

          <SubText style={{ marginTop: 8 }}>
            Selected:{" "}
            {selected
              ? `${selected.name} (${money(selected.balance_cents)})`
              : "None"}
          </SubText>

          <SubText style={{ marginTop: 12 }}>Amount (₱)</SubText>
          <TextInput
            value={amountText}
            onChangeText={setAmountText}
            placeholder="e.g. 100 or 100.50"
            placeholderTextColor={theme.muted}
            keyboardType="decimal-pad"
            style={{
              backgroundColor: theme.tabInactiveBg,
              color: theme.text,
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.border,
              marginTop: 6,
            }}
          />

          <SubText style={{ marginTop: 12 }}>Payment Type</SubText>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
            {(["CASH", "CASHLESS"] as const).map((type) => (
              <Pressable
                key={type}
                onPress={() => setPaymentType(type)}
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: paymentType === type ? theme.primary : theme.border,
                  backgroundColor: paymentType === type ? theme.tabActiveBg : theme.tabInactiveBg,
                  alignItems: "center"
                }}
              >
                <Text style={{ color: paymentType === type ? theme.primary : theme.text, fontWeight: "800" }}>
                  {type === "CASH" ? "CASH" : "GCASH / MAYA"}
                </Text>
              </Pressable>
            ))}
          </View>

          {paymentType === "CASHLESS" && (
            <>
              <SubText style={{ marginTop: 12 }}>Reference No. (Optional)</SubText>
              <TextInput
                value={cashlessRef}
                onChangeText={setCashlessRef}
                placeholder="Ref no."
                placeholderTextColor={theme.muted}
                style={{
                  backgroundColor: theme.tabInactiveBg,
                  color: theme.text,
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.border,
                  marginTop: 6,
                }}
              />
            </>
          )}

          <SubText style={{ marginTop: 12 }}>Note (optional)</SubText>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g. paid partial"
            placeholderTextColor={theme.muted}
            style={{
              backgroundColor: theme.tabInactiveBg,
              color: theme.text,
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.border,
              marginTop: 6,
            }}
          />

          <View style={{ marginTop: 14 }}>
            <Btn
              label={busy ? "Saving..." : "Save Payment"}
              tone="primary"
              disabled={!canPay || todayClosed}
              onPress={onPay}
            />
          </View>
        </Card>
      </View>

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