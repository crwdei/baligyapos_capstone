import React, { createContext, useContext, useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { darkTheme, lightTheme, AppTheme } from "./theme";
import { getDb } from "../infra/db";

type ThemeMode = "dark" | "light" | "system";

interface ThemeContextValue {
  theme: AppTheme;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: darkTheme,
  themeMode: "system",
  setThemeMode: async () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>("system");

  useEffect(() => {
    async function loadTheme() {
      try {
        const db = await getDb();
        const row = await db.getFirstAsync<{ value: string }>(
          "SELECT value FROM app_meta WHERE key='theme_mode'"
        );
        if (row?.value === "dark" || row?.value === "light" || row?.value === "system") {
          setThemeModeState(row.value as ThemeMode);
        }
      } catch (e) {
        console.error("Failed to load theme mode from db:", e);
      }
    }
    loadTheme();
  }, []);

  const setThemeMode = async (mode: ThemeMode) => {
    setThemeModeState(mode);
    try {
      const db = await getDb();
      await db.runAsync(
        "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ["theme_mode", mode]
      );
    } catch (e) {
      console.error("Failed to save theme mode to db:", e);
    }
  };

  const resolvedMode = themeMode === "system" ? (systemColorScheme || "dark") : themeMode;
  const theme = resolvedMode === "light" ? lightTheme : darkTheme;

  return (
    <ThemeContext.Provider value={{ theme, themeMode, setThemeMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
