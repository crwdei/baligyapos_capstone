import { useMemo } from "react";
import { StyleSheet } from "react-native";
import { useTheme } from "../../src/ui/ThemeContext";

export const useStyles = () => {
  const { theme } = useTheme();

  return useMemo(() => StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", paddingHorizontal: theme.pad, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: theme.border },
    backBtn: { width: 70 },
    backBtnText: { color: theme.sub, fontWeight: "700", fontSize: 14 },
    headerTitle: { color: theme.text, fontSize: 17, fontWeight: "900" },
    cartCountBadge: { width: 26, height: 26, borderRadius: 13, backgroundColor: theme.primary, alignItems: "center", justifyContent: "center", alignSelf: "flex-end" },
    cartCountText: { color: "#fff", fontWeight: "900", fontSize: 12 },
    searchBar: { flexDirection: "row", alignItems: "center", backgroundColor: theme.panel, borderRadius: 14, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 10, gap: 8 },
    searchIcon: { fontSize: 16 },
    searchInput: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600" },

    // Stock badges
    stockBadge: { position: "absolute", top: 8, right: 8, paddingVertical: 3, paddingHorizontal: 7, borderRadius: 6, borderWidth: 1 },

    // ── NEW: Cart badge on product card ──
    cartBadge: {
      position: "absolute", top: 8, right: 8,
      backgroundColor: theme.primary,
      borderRadius: 8, paddingVertical: 3, paddingHorizontal: 8,
      minWidth: 28, alignItems: "center",
      zIndex: 1,
    },
    cartBadgeText: { color: "#fff", fontSize: 11, fontWeight: "900" },

    wBadge: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: theme.warn + "22", borderWidth: 1, borderColor: theme.warn + "55" },
    emptyProducts: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 60 },
    cartRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.border },
    qtyBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: theme.tabInactiveBg, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
    cartHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
    cartTitle: { color: theme.text, fontSize: 17, fontWeight: "900" },
    cartEmpty: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 40 },
    // Cart footer - now with flexShrink to prevent being cut off
    cartFooter: { paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.border, marginTop: 4, paddingBottom: 4, flexShrink: 0 },
    stickyCartBar: { position: "absolute", left: theme.pad, right: theme.pad, bottom: theme.pad, backgroundColor: theme.panel, borderWidth: 1, borderColor: theme.border, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", shadowColor: "#000", shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 8 },
    stickyCartBarActive: { borderColor: theme.primary + "66" },
    stickyCartLabel: { color: theme.sub, fontSize: 12, fontWeight: "700" },
    stickyCartTotal: { color: theme.text, fontSize: 22, fontWeight: "900", marginTop: 2 },
    stickyCartBtn: { backgroundColor: theme.primary, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 20, shadowColor: theme.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.4, shadowRadius: 6, elevation: 4 },
    stickyCartBtnText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 0.5 },
    bottomSheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.panel, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: theme.border, overflow: "hidden" },
    sheetHandle: { alignSelf: "center", width: 44, height: 4, borderRadius: 99, backgroundColor: theme.border, marginTop: 12, marginBottom: 8 },
    sheetHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: theme.border, marginBottom: 4 },
    sheetTitle: { color: theme.text, fontSize: 18, fontWeight: "900" },
    sheetSubtitle: { color: theme.primary, fontSize: 14, fontWeight: "800", marginTop: 2 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.72)", alignItems: "center", justifyContent: "center", padding: 20 },
    modalBox: { width: "100%", maxWidth: 400, backgroundColor: theme.panel, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: theme.border },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: "900", marginBottom: 6 },
    modalBtn: { paddingVertical: 13, borderRadius: 12, alignItems: "center", backgroundColor: theme.tabInactiveBg, borderWidth: 1, borderColor: theme.border },
    modalBtnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary, shadowColor: theme.primary, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.4, shadowRadius: 6, elevation: 4 },
    modalBtnText: { color: theme.text, fontWeight: "800", fontSize: 15 },
    fieldLabel: { color: theme.sub, fontSize: 12, fontWeight: "700", letterSpacing: 0.5, marginBottom: 8, marginTop: 4, textTransform: "uppercase" },
    textInputBox: { flexDirection: "row", alignItems: "center", backgroundColor: theme.tabInactiveBg, borderRadius: 14, borderWidth: 1.5, borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
    textInputField: { color: theme.text, fontSize: 16, fontWeight: "700" },
    summaryBox: { backgroundColor: theme.tabInactiveBg, borderRadius: 14, borderWidth: 1, borderColor: theme.border, padding: 14, marginBottom: 4 },
    summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    summaryLabel: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    summaryValue: { color: theme.text, fontSize: 20, fontWeight: "900" },
    summaryChange: { fontSize: 26, fontWeight: "900" },
    successOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", alignItems: "center", justifyContent: "center", padding: 24 },
    successBox: { width: "100%", maxWidth: 360, backgroundColor: theme.panel, borderRadius: 24, padding: 24, alignItems: "center", borderWidth: 1, borderColor: theme.primary + "44", shadowColor: theme.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 10 },
    successEmoji: { fontSize: 56, marginBottom: 10 },
    successTitle: { color: theme.text, fontSize: 26, fontWeight: "900", marginBottom: 6 },
    successReceipt: { color: theme.muted, fontSize: 12, marginBottom: 16 },
    successDivider: { width: "100%", height: 1, backgroundColor: theme.border, marginBottom: 16 },
    successRow: { width: "100%", flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
    successLabel: { color: theme.sub, fontSize: 14, fontWeight: "700" },
    successAmount: { color: theme.text, fontSize: 20, fontWeight: "900" },
  }), [theme]);
};
