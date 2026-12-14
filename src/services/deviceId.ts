// src/services/deviceId.ts
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

const KEY = "baligya_device_id_v1";
const FALLBACK_KEY = "baligya_device_fallback_v1";

/**
 * Returns a stable device/app-install identifier.
 * - Stored in SecureStore so it survives app restarts.
 * - Uses Android ID or iOS vendor ID as seed when available.
 * - Fallback: generates a cryptographically random ID once and stores it
 *   in SecureStore so it survives app restarts (but not reinstalls).
 *
 * NOTE ON REINSTALLS: SecureStore is cleared on uninstall. If a user
 * reinstalls the app (e.g. after a factory reset or phone replacement),
 * their device ID will change and they will need a new license key.
 * Account for this in your support flow.
 */
export async function getDeviceId(): Promise<string> {
  // 1) Return saved id if already computed
  const existing = await SecureStore.getItemAsync(KEY);
  if (existing) return existing;

  // 2) Build seed from platform ids when available
  let seed = "";

  try {
    if (Application.getAndroidId) {
      const androidId = await Application.getAndroidId();
      if (androidId) seed += `android:${androidId};`;
    }
  } catch { }

  try {
    const iosId = Application.getIosIdForVendorAsync
      ? await Application.getIosIdForVendorAsync()
      : null;
    if (iosId) seed += `ios:${iosId};`;
  } catch { }

  // 3) Stable fallback — generate once and store in SecureStore.
  // FIX #4: Use Crypto.getRandomBytesAsync() instead of Math.random()
  // for cryptographically secure entropy. Math.random() is not a CSPRNG
  // and should never be used as a security seed.
  if (!seed) {
    let fallback = await SecureStore.getItemAsync(FALLBACK_KEY);
    if (!fallback) {
      const bytes = await Crypto.getRandomBytesAsync(32);
      fallback = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      await SecureStore.setItemAsync(FALLBACK_KEY, fallback);
    }
    seed = `fallback:${fallback};`;
  }

  const id = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    seed
  );

  await SecureStore.setItemAsync(KEY, id);
  return id;
}