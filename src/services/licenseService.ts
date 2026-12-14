// src/services/licenseService.ts
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { DB, runInTx } from "../infra/db";
import * as DeviceId from "./deviceId";
import { LicenseClockError, VerifiedLicense, verifyLicenseToken } from "./licenseToken";

// Returns local-date string for clock rollback detection
function localDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function metaGet(db: DB, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key=?",
    [key]
  );
  return row?.value ?? null;
}

async function metaSet(db: DB, key: string, value: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [key, value]
  );
}

// Removed weak client-side HMAC; we now rely on SecureStore and signed tokens

/**
 * Activates or extends using a signed offline token.
 * - Token is bound to deviceId
 * - Token contains expiry timestamp and plan duration
 * - If current license is still valid, ADDS the plan months to current expiry (true extension)
 * - If current license expired or doesn't exist, uses token's expiry date
 * - Each token can only be used once (tracked via SHA-256 hash)
 * - Extension history stores: token, usedAt timestamp, expiryBefore, expiryAfter, plan
 * - On every checkLicense(), DB expiry is verified against last recorded expiryAfter
 * - Corrupted history is treated as security violation
 */
function addPlanMonths(base: Date, months: number): Date {
  const extended = new Date(base);
  const originalDay = extended.getDate();
  extended.setMonth(extended.getMonth() + months);

  // Fix month boundary overflow (e.g., Jan 31 + 1 month = Mar 3)
  if (extended.getDate() !== originalDay) {
    extended.setDate(0);
  }
  return extended;
}

export async function activateOrExtendLicense(
  db: DB,
  enteredKey: string
): Promise<{ plan: string; expiresAt: string }> {
  const canonicalKey = enteredKey.trim();
  const deviceId = await DeviceId.getDeviceId();
  const verified = verifyLicenseToken(canonicalKey);

  // --- Device binding ---
  const tokenDeviceId = verified.deviceId;
  if (tokenDeviceId !== deviceId) {
    throw new Error("This license key is for another device");
  }

  const { plan, exp } = verified;
  if (exp <= Date.now()) throw new Error("License key is expired");
  const tokenExpiry = new Date(exp);
  if (Number.isNaN(tokenExpiry.getTime())) {
    throw new Error("Invalid license expiry timestamp");
  }

  const planLabel =
    plan === 1 ? "1 month" : plan === 2 ? "2 months" : plan === 6 ? "6 months" : "12 months";

  // Canonical SHA-256 hashes before transaction so savepoint stays short
  const tokenHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonicalKey
  );
  const usedKey = `license_token_used_${tokenHash}`;
  const payloadHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonicalKey.split(".")[1]
  );
  const usedPayloadKey = `license_token_used_payload_${payloadHash}`;

  const { newExpiry } = await runInTx(db, async () => {
    const alreadyActivated = (await metaGet(db, "is_activated")) === "1";

    // Prevent DB restore onto another device
    if (alreadyActivated) {
      const bound = await metaGet(db, "license_device_id");
      if (bound && bound !== deviceId) {
        throw new Error("License is already activated on another device");
      }
    }

    const [alreadyUsed, payloadUsed] = await Promise.all([
      metaGet(db, usedKey),
      metaGet(db, usedPayloadKey),
    ]);
    if (alreadyUsed === "1" || payloadUsed === "1") {
      throw new Error("This license key was already used");
    }

    const today = localDateKey();
    const lastOpen = await metaGet(db, "last_app_open_date");
    if (lastOpen && today < lastOpen) {
      throw new Error(
        `Your phone's date appears to be incorrect (last opened: ${lastOpen}, today shows: ${today}). ` +
        "Please enable automatic date/time before activating."
      );
    }

    const currentExpiryStr = await metaGet(db, "license_expiry_date");
    const currentExpiry =
      currentExpiryStr && !Number.isNaN(new Date(currentExpiryStr).getTime())
        ? new Date(currentExpiryStr)
        : null;

    const nowDate = new Date();
    let computedExpiry: Date;

    if (currentExpiry && currentExpiry > nowDate) {
      const extended = addPlanMonths(currentExpiry, plan);
      computedExpiry = extended > tokenExpiry ? extended : tokenExpiry;
    } else {
      computedExpiry =
        currentExpiry && currentExpiry > tokenExpiry ? currentExpiry : tokenExpiry;
    }

    // Parse and validate extension history BEFORE writing any state
    const extensionHistory = await metaGet(db, "license_extension_history");
    let history: Array<{
      token: string;
      usedAt: string;
      expiryBefore: string | null;
      expiryAfter: string;
      plan: number;
    }> = [];

    if (extensionHistory) {
      try {
        const parsed = JSON.parse(extensionHistory);
        if (!Array.isArray(parsed)) {
          throw new Error("Invalid history shape");
        }
        history = parsed;
      } catch {
        throw new Error("License history corrupted - please contact support");
      }
    }

    await metaSet(db, "is_activated", "1");
    await metaSet(db, "license_device_id", deviceId);

    history.push({
      token: canonicalKey,
      usedAt: new Date().toISOString(),
      expiryBefore: currentExpiryStr,
      expiryAfter: computedExpiry.toISOString(),
      plan: plan,
    });

    await metaSet(db, "license_extension_history", JSON.stringify(history));
    await metaSet(db, "license_token", canonicalKey);

    if (!alreadyActivated) {
      await metaSet(db, "license_activated_at", today);
    }
    await metaSet(db, "license_expiry_date", computedExpiry.toISOString());
    if (!lastOpen || today > lastOpen) {
      await metaSet(db, "last_app_open_date", today);
    }
    await metaSet(db, usedKey, "1");
    await metaSet(db, usedPayloadKey, "1");

    return { newExpiry: computedExpiry };
  });

  // SecureStore tamper-evident boundary (only updated after SQLite commit)
  try {
    await SecureStore.setItemAsync("secure_last_known_expiry", newExpiry.toISOString());
  } catch (e) {
    console.warn("Failed to save secure expiry. Device might not support SecureStore.", e);
  }

  return {
    plan: planLabel,
    expiresAt: newExpiry.toISOString(),
  };
}

export async function activateLicense(db: DB, enteredKey: string) {
  await activateOrExtendLicense(db, enteredKey);
}

export async function renewLicense(db: DB, renewalKey: string) {
  await activateOrExtendLicense(db, renewalKey);
}

export async function checkLicense(db: DB): Promise<{
  activated: boolean;
  expired: boolean;
  expiryDate?: string;
  clockWarning?: string;
}> {
  try {
    const activated = (await metaGet(db, "is_activated")) === "1";
    if (!activated) return { activated: false, expired: false };

    // FIX #4: Get deviceId once at the top, reuse everywhere
    const deviceId = await DeviceId.getDeviceId();

    // ── Re-verify the stored token signature & replay signed history ─
    const storedToken = await metaGet(db, "license_token");
    if (!storedToken) {
      return { activated: false, expired: false };
    }

    let verifiedStored: VerifiedLicense;
    try {
      verifiedStored = verifyLicenseToken(storedToken);
      if (verifiedStored.deviceId !== deviceId) {
        return { activated: false, expired: false };
      }
    } catch (e) {
      if (e instanceof LicenseClockError) {
        if (e.verified.deviceId !== deviceId) {
          return { activated: false, expired: false };
        }
        const rawExpiry = await metaGet(db, "license_expiry_date");
        return {
          activated: true,
          expired: true,
          expiryDate: rawExpiry ?? undefined,
          clockWarning:
            "Your phone's date appears to be earlier than your license issue date. " +
            "Please check your date & time settings and enable automatic date/time, then try again.",
        };
      }
      // Token signature/format invalid — treat as not activated
      return { activated: false, expired: false };
    }

    // Cryptographically replay extension history using signed tokens only.
    // Never trust unsigned entry.expiryAfter or entry.usedAt values.
    const extensionHistory = await metaGet(db, "license_extension_history");
    const tokenMap = new Map<string, VerifiedLicense>();
    const storedParts = storedToken.trim().split(".");
    if (storedParts.length === 3) {
      tokenMap.set(storedParts[1], verifiedStored);
    }

    if (extensionHistory) {
      let parsedHistory: unknown;
      try {
        parsedHistory = JSON.parse(extensionHistory);
      } catch {
        return { activated: false, expired: true };
      }
      if (!Array.isArray(parsedHistory)) {
        return { activated: false, expired: true };
      }
      for (const entry of parsedHistory) {
        if (!entry || typeof entry.token !== "string") {
          return { activated: false, expired: true };
        }
        const canonical = entry.token.trim();
        let v: VerifiedLicense;
        try {
          v = verifyLicenseToken(canonical, { ignoreFutureIat: true });
        } catch {
          return { activated: false, expired: true };
        }
        if (v.deviceId !== deviceId) {
          return { activated: false, expired: true };
        }
        const payloadKey = canonical.split(".")[1];
        if (payloadKey && !tokenMap.has(payloadKey)) {
          tokenMap.set(payloadKey, v);
        }
      }
    }

    const uniqueVerifiedTokens = Array.from(tokenMap.values()).sort((a, b) =>
      a.iat !== b.iat ? a.iat - b.iat : a.exp - b.exp
    );

    let maxAllowedExpiry = null as Date | null;
    for (const v of uniqueVerifiedTokens) {
      const tokenExp = new Date(v.exp);
      if (Number.isNaN(tokenExp.getTime())) continue;
      if (maxAllowedExpiry === null) {
        maxAllowedExpiry = tokenExp;
      } else if (maxAllowedExpiry.getTime() > v.iat) {
        const extended = addPlanMonths(maxAllowedExpiry, v.plan);
        maxAllowedExpiry = extended.getTime() > tokenExp.getTime() ? extended : tokenExp;
      } else {
        maxAllowedExpiry =
          maxAllowedExpiry.getTime() > tokenExp.getTime() ? maxAllowedExpiry : tokenExp;
      }
    }

    if (!maxAllowedExpiry || Number.isNaN(maxAllowedExpiry.getTime())) {
      return { activated: false, expired: true };
    }

    // Sync SecureStore to the cryptographically replayed ceiling
    try {
      const secureExpiry = await SecureStore.getItemAsync("secure_last_known_expiry");
      const secureDate = secureExpiry ? new Date(secureExpiry) : null;
      const secureValid = secureDate !== null && !Number.isNaN(secureDate.getTime());
      if (
        !secureValid ||
        Math.abs(secureDate.getTime() - maxAllowedExpiry.getTime()) > 5000
      ) {
        await SecureStore.setItemAsync(
          "secure_last_known_expiry",
          maxAllowedExpiry.toISOString()
        ).catch(() => {});
      }
    } catch (e) {
      console.warn("Could not read/sync secure expiry", e);
    }

    // Repair DB expiry if missing, invalid, or different from replayed expiry
    const dbExpiry = await metaGet(db, "license_expiry_date");
    const dbExpiryDate = dbExpiry ? new Date(dbExpiry) : null;
    const dbDiff =
      dbExpiryDate && !Number.isNaN(dbExpiryDate.getTime())
        ? Math.abs(dbExpiryDate.getTime() - maxAllowedExpiry.getTime())
        : Infinity;
    if (!dbExpiry || !Number.isFinite(dbDiff) || dbDiff > 5000) {
      await metaSet(db, "license_expiry_date", maxAllowedExpiry.toISOString());
    }

    const expiry = await metaGet(db, "license_expiry_date");
    const lastOpen = await metaGet(db, "last_app_open_date");
    const today = localDateKey();

    // ── Date rollback detection ──────────────────────────────────
    if (lastOpen && today < lastOpen) {
      return {
        activated: true,
        expired: true,
        expiryDate: expiry ?? undefined,
        clockWarning:
          `Your phone's date appears to be incorrect (last opened: ${lastOpen}, today shows: ${today}). ` +
          `Please check your date & time settings and enable automatic date/time, then restart the app.`,
      };
    }

    // ── Device binding check ─────────────────────────────────────
    const bound = await metaGet(db, "license_device_id");
    if (bound && bound !== deviceId) {
      return { activated: true, expired: true, expiryDate: expiry ?? undefined };
    }

    const expiryDate = expiry ? new Date(expiry) : null;
    const expired = !expiryDate || Number.isNaN(expiryDate.getTime()) || new Date() > expiryDate;

    // Only advance last_app_open_date when the license is still active;
    // prevents freezing after >30d idle while preventing forward-clock expiry jumps from poisoning last_app_open_date.
    if (!expired && (!lastOpen || today > lastOpen)) {
      await metaSet(db, "last_app_open_date", today);
    }

    return { activated: true, expired, expiryDate: expiry ?? undefined };
  } catch (e: any) {
    // Database error - log it but don't redirect to activation
    console.error("[licenseService] checkLicense database error:", e);
    throw e; // Re-throw so caller knows there was an error
  }
}

// maybeWarnExpiry() removed — was dead code.
// Expiry warning logic lives in app/_layout.tsx.