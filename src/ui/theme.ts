export const darkTheme = {
  bg: "#0B0F14",
  panel: "#121826",
  card: "#0F172A",
  border: "#1F2937",
  text: "#E5E7EB",
  sub: "#9CA3AF",
  muted: "#6B7280",

  primary: "#22C55E",
  primary2: "#16A34A",
  danger: "#EF4444",
  warn: "#F59E0B",

  tabActiveBg: "#1B2A1F",
  tabInactiveBg: "#101826",

  radius: 16,
  pad: 14,
};

export const lightTheme = {
  bg: "#F8F9FA",
  panel: "#FFFFFF",
  card: "#F1F5F9",
  border: "#E2E8F0",
  text: "#111827",
  sub: "#4B5563",
  muted: "#9CA3AF",

  primary: "#16A34A",
  primary2: "#15803D",
  danger: "#DC2626",
  warn: "#D97706",

  tabActiveBg: "#DCFCE7",
  tabInactiveBg: "#F1F5F9",

  radius: 16,
  pad: 14,
};

export type AppTheme = typeof darkTheme;
export const theme = darkTheme; // Fallback