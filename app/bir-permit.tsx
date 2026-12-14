// app/bir-permit.tsx
// Read-only "Permit to Use" display for BIR compliance.
// Shows the business name and BIR accreditation details that
// are required to be visibly posted at the point-of-sale under
// BIR regulations (PTU, Serial No., Accreditation No., TIN, VAT status).
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { getDb } from "../src/infra/db";
import {
  getBirAccNo,
  getBirPtuNo,
  getBirSerialNo,
  getBirTin,
  getBirVatStatus,
  getBusinessAddress,
  getBusinessDisplayName,
  getBusinessPhone,
} from "../src/services/businessMode";
import { useTheme } from "../src/ui/ThemeContext";

type PermitData = {
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  tin: string;
  vatStatus: string;
  ptuNo: string;
  serialNo: string;
  accNo: string;
};

const EMPTY: PermitData = {
  businessName: "",
  businessAddress: "",
  businessPhone: "",
  tin: "",
  vatStatus: "",
  ptuNo: "",
  serialNo: "",
  accNo: "",
};

export default function BirPermitScreen() {
  const { theme } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PermitData>(EMPTY);

  const load = useCallback(async () => {
    try {
      const db = await getDb();
      const [name, address, phone, tin, vat, ptu, serial, acc] =
        await Promise.all([
          getBusinessDisplayName(db),
          getBusinessAddress(db),
          getBusinessPhone(db),
          getBirTin(db),
          getBirVatStatus(db),
          getBirPtuNo(db),
          getBirSerialNo(db),
          getBirAccNo(db),
        ]);
      setData({
        businessName: name ?? "",
        businessAddress: address ?? "",
        businessPhone: phone ?? "",
        tin: tin ?? "",
        vatStatus: vat ?? "",
        ptuNo: ptu ?? "",
        serialNo: serial ?? "",
        accNo: acc ?? "",
      });
    } catch (e) {
      console.warn("[BirPermit] load failed:", String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  // Re-load when the screen regains focus so updates from Settings
  // (e.g. owner editing the TIN) reflect immediately.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const missingFields: string[] = [];
  if (!data.tin) missingFields.push("TIN");
  if (!data.ptuNo) missingFields.push("PTU No.");
  if (!data.serialNo) missingFields.push("Device Serial No.");
  if (!data.accNo) missingFields.push("Accreditation No.");

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      {/* ── Header ── */}
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + 8, borderBottomColor: theme.border },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [pressed && { opacity: 0.5 }]}
        >
          <Feather name="chevron-left" size={22} color={theme.text} />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Permit to Use
          </Text>
          <Text style={[styles.headerSub, { color: theme.muted }]}>
            BIR Accreditation Display
          </Text>
        </View>
        <View
          style={[
            styles.badge,
            { backgroundColor: theme.primary + "18", borderColor: theme.primary + "44" },
          ]}
        >
          <Feather name="shield" size={12} color={theme.primary} />
          <Text style={[styles.badgeText, { color: theme.primary }]}>BIR</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Missing-fields warning ── */}
        {!loading && missingFields.length > 0 && (
          <View
            style={[
              styles.warnCard,
              {
                backgroundColor: "#FEF3C7",
                borderColor: "#F59E0B44",
              },
            ]}
          >
            <Feather name="alert-triangle" size={16} color="#B45309" />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={[styles.warnTitle, { color: "#92400E" }]}>
                Some accreditation details are not yet set
              </Text>
              <Text style={[styles.warnBody, { color: "#A16207" }]}>
                Missing: {missingFields.join(" · ")}.{"\n"}
                Go to Settings → BIR Accreditation to fill these in.
              </Text>
            </View>
          </View>
        )}

        {/* ── The "Sticker" Card ── */}
        <View
          style={[
            styles.sticker,
            {
              backgroundColor: theme.card,
              borderColor: theme.primary + "55",
            },
          ]}
        >
          {/* Ribbon */}
          <View
            style={[
              styles.ribbon,
              { backgroundColor: theme.primary },
            ]}
          >
            <Feather name="check-circle" size={14} color="#fff" />
            <Text style={styles.ribbonText}>REPUBLIC OF THE PHILIPPINES</Text>
            <Text style={styles.ribbonText}>BUREAU OF INTERNAL REVENUE</Text>
          </View>

          {/* Title */}
          <Text style={[styles.stickerTitle, { color: theme.text }]}>
            PERMIT TO USE
          </Text>
          <Text
            style={[
              styles.stickerSubtitle,
              { color: theme.muted, borderBottomColor: theme.border },
            ]}
          >
            Sales Receipt / Invoice / Cash Register Machine
          </Text>

          {/* Business block */}
          <View style={styles.block}>
            <Field
              label="Name of Business / Operator"
              value={data.businessName || "—"}
              valueColor={theme.text}
              labelColor={theme.sub}
              bold
            />
            <Field
              label="Business Address"
              value={data.businessAddress || "—"}
              valueColor={theme.text}
              labelColor={theme.sub}
            />
            <Field
              label="Contact Number"
              value={data.businessPhone || "—"}
              valueColor={theme.text}
              labelColor={theme.sub}
            />
          </View>

          <View
            style={[styles.divider, { backgroundColor: theme.border }]}
          />

          {/* Accreditation block */}
          <View style={styles.block}>
            <Field
              label="TIN (Taxpayer Identification No.)"
              value={data.tin || "—"}
              valueColor={data.tin ? theme.text : theme.muted}
              labelColor={theme.sub}
              bold
            />
            <Field
              label="VAT Status"
              value={data.vatStatus || "—"}
              valueColor={data.vatStatus ? theme.text : theme.muted}
              labelColor={theme.sub}
            />
            <Field
              label="PTU No. (Permit to Use Number)"
              value={data.ptuNo || "—"}
              valueColor={data.ptuNo ? theme.text : theme.muted}
              labelColor={theme.sub}
              bold
            />
            <Field
              label="Device Serial No."
              value={data.serialNo || "—"}
              valueColor={data.serialNo ? theme.text : theme.muted}
              labelColor={theme.sub}
              bold
            />
            <Field
              label="Accreditation No."
              value={data.accNo || "—"}
              valueColor={data.accNo ? theme.text : theme.muted}
              labelColor={theme.sub}
              bold
            />
          </View>

          {/* Footer of sticker */}
          <View
            style={[
              styles.stickerFooter,
              { borderTopColor: theme.border },
            ]}
          >
            <Text style={[styles.footerNote, { color: theme.muted }]}>
              This sticker must be visibly posted at the point-of-sale
              terminal in accordance with BIR regulations.
            </Text>
          </View>
        </View>

        {/* ── Helper text ── */}
        <Text style={[styles.helper, { color: theme.muted }]}>
          To update any of the fields shown above, go to{" "}
          <Text style={{ color: theme.primary, fontWeight: "800" }}>
            Settings → BIR Accreditation Settings
          </Text>
          .
        </Text>
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  value,
  valueColor,
  bold,
  labelColor,
}: {
  label: string;
  value: string;
  valueColor: string;
  bold?: boolean;
  labelColor?: string;
}) {
  return (
    <View style={{ gap: 2 }}>
      <Text
        style={{
          fontSize: 10,
          fontWeight: "700",
          letterSpacing: 0.6,
          textTransform: "uppercase",
          marginBottom: 2,
          color: labelColor ?? "#6B7280",
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontSize: 14,
          fontWeight: bold ? "900" : "700",
          color: valueColor,
          lineHeight: 18,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function useStyles() {
  // theme is intentionally unused here; styles are theme-agnostic
  // and consumers apply theme colors inline via [styles.x, { color: theme.x }].
  return StyleSheet.create({
    root: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 18,
      paddingBottom: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerTitle: {
      fontSize: 20,
      fontWeight: "900",
      letterSpacing: -0.2,
    },
    headerSub: {
      fontSize: 12,
      fontWeight: "600",
      marginTop: 2,
    },
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: 1,
    },
    badgeText: {
      fontSize: 11,
      fontWeight: "900",
      letterSpacing: 0.6,
    },
    scroll: {
      padding: 18,
      gap: 16,
    },
    warnCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      borderWidth: 1,
      borderRadius: 12,
      padding: 14,
    },
    warnTitle: {
      fontSize: 13,
      fontWeight: "900",
    },
    warnBody: {
      fontSize: 12,
      lineHeight: 17,
      marginTop: 4,
    },
    sticker: {
      borderRadius: 16,
      borderWidth: 1.5,
      paddingTop: 0,
      paddingBottom: 18,
      overflow: "hidden",
    },
    ribbon: {
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: "center",
      gap: 1,
    },
    ribbonText: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "900",
      letterSpacing: 1,
    },
    stickerTitle: {
      fontSize: 22,
      fontWeight: "900",
      textAlign: "center",
      letterSpacing: 1.2,
      marginTop: 18,
    },
    stickerSubtitle: {
      fontSize: 11,
      fontWeight: "700",
      textAlign: "center",
      paddingBottom: 14,
      marginHorizontal: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      marginTop: 4,
    },
    block: {
      paddingHorizontal: 18,
      paddingTop: 14,
      gap: 12,
    },
    field: {
      gap: 2,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      marginHorizontal: 18,
      marginVertical: 6,
    },
    stickerFooter: {
      paddingHorizontal: 18,
      paddingTop: 14,
      marginTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    footerNote: {
      fontSize: 11,
      lineHeight: 16,
      fontStyle: "italic",
      textAlign: "center",
    },
    helper: {
      fontSize: 12,
      lineHeight: 18,
      textAlign: "center",
      marginTop: 4,
    },
  });
}
