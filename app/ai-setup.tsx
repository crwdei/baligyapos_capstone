import { assistantLandingRoute } from "@/src/services/assistantMode";
import { getDb } from "@/src/infra/db";
import { checkLicense } from "@/src/services/licenseService";
import { getOwnerPinMustChange } from "@/src/services/voidService";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useTheme } from "@/src/ui/ThemeContext";

/**
 * Legacy AI Setup Route.
 *
 * In Phase 2, Qwen GGUF model download is eliminated.
 * The offline TypeScript NLP assistant is always ready and requires no download.
 * This screen immediately validates startup security (licensing, clock, PIN)
 * and redirects gracefully to the appropriate destination.
 */
export default function AiSetupScreen() {
  const { theme } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const db = await getDb();
      const license = await checkLicense(db);
      const pinRequired =
        license.activated && !license.expired
          ? await getOwnerPinMustChange(db)
          : false;
      const route = assistantLandingRoute(license, pinRequired);
      if (alive) router.replace(route);
    })().catch(() => {
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: theme.bg,
      }}
    >
      {failed ? (
        <Text style={{ color: theme.text }}>
          Could not verify startup state. Reopen the app to retry.
        </Text>
      ) : (
        <ActivityIndicator color={theme.primary} />
      )}
    </View>
  );
}