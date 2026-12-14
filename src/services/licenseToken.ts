// src/services/licenseToken.ts
import * as base64js from "base64-js";
import nacl from "tweetnacl";

type LicenseV1 = {
  v: 1;
  plan: 1 | 2 | 6 | 12;
  deviceId: string;
  iat: number; // ms
  exp: number; // ms
};

export type VerifiedLicense = LicenseV1;

type PublicKeyConfig = {
  version: number;
  keys: Array<{
    id: string;
    key: string;
    validFrom: string;
    validUntil: string | null;
  }>;
  currentKeyId: string;
};

// Embedded fallback key (v2) - used if JSON file cannot be loaded
const FALLBACK_PUBLIC_KEY_B64URL = "z0iFW1dewtWnWEsSq0Vdk7D5MwtPabfvJmyhdtj_Eyw";

let cachedPublicKeys: PublicKeyConfig | null = null;

// Load public keys from assets with fallback to embedded key
function getPublicKeys(): PublicKeyConfig {
  if (cachedPublicKeys) return cachedPublicKeys;

  try {
    // Try to load from assets
    const keysJson = require("../../assets/license_public_keys.json");
    cachedPublicKeys = keysJson as PublicKeyConfig;
    return cachedPublicKeys;
  } catch (e) {
    console.warn("[licenseToken] Could not load public keys from assets, using fallback");
    // Fallback to embedded key
    cachedPublicKeys = {
      version: 1,
      keys: [
        {
          id: "v2",
          key: FALLBACK_PUBLIC_KEY_B64URL,
          validFrom: "2026-08-23T00:00:00.000Z",
          validUntil: null,
        },
      ],
      currentKeyId: "v2",
    };
    return cachedPublicKeys;
  }
}

// Get all valid public keys for verification (supports multiple keys during rotation)
function getValidPublicKeys(tokenIssuedAt: number): string[] {
  const config = getPublicKeys();
  const tokenDate = new Date(tokenIssuedAt);

  return config.keys
    .filter((k) => {
      const validFrom = new Date(k.validFrom);
      const validUntil = k.validUntil ? new Date(k.validUntil) : null;

      // Key is valid if token was issued after validFrom and before validUntil (if set)
      return (
        tokenDate >= validFrom &&
        (validUntil === null || tokenDate <= validUntil)
      );
    })
    .map((k) => k.key);
}

export class LicenseClockError extends Error {
  readonly code = "CLOCK_BEHIND_IAT" as const;
  readonly verified: VerifiedLicense;

  constructor(message: string, verified: VerifiedLicense) {
    super(message);
    this.name = "LicenseClockError";
    this.verified = verified;
  }
}

function bytesToB64Url(bytes: Uint8Array): string {
  return base64js
    .fromByteArray(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64urlToBytes(s: string): Uint8Array {
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) {
    throw new Error("Invalid license format");
  }
  const pad = (4 - (s.length % 4)) % 4;
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad);
  const bytes = base64js.toByteArray(b64);
  if (bytesToB64Url(bytes) !== s) {
    throw new Error("Invalid license format");
  }
  return bytes;
}

function bytesToUtf8(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}

function isFiniteNum(n: any): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function verifyLicenseToken(
  token: string,
  opts?: { ignoreFutureIat?: boolean }
): VerifiedLicense {
  const t = token.trim();
  const parts = t.split(".");
  if (parts.length !== 3) throw new Error("Invalid license format");

  const prefix = parts[0];

  if (prefix !== "SARIPOS1") {
    throw new Error("Invalid license format");
  }

  const payloadBytes = b64urlToBytes(parts[1]);
  const sigBytes = b64urlToBytes(parts[2]);

function isCanonicalScalar(s: Uint8Array): boolean {
  if (s.length !== 32) return false;
  // Little-endian order L = 2^252 + 27742317777372353535851937790883648493
  const orderL = [
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58,
    0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10,
  ];
  for (let i = 31; i >= 0; i--) {
    if (s[i] < orderL[i]) return true;
    if (s[i] > orderL[i]) return false;
  }
  return false;
}

  if (sigBytes.length !== nacl.sign.signatureLength || !isCanonicalScalar(sigBytes.subarray(32, 64))) {
    throw new Error("Invalid license signature");
  }

  // Parse payload first to get issue date for key selection
  const payloadStr = bytesToUtf8(payloadBytes);
  let parsed: any;
  try {
    parsed = JSON.parse(payloadStr);
  } catch {
    throw new Error("Invalid license payload");
  }

  if (parsed?.v !== 1) {
    throw new Error("Unsupported license version");
  }

  const p = parsed as LicenseV1;

  if ((p.plan !== 1 && p.plan !== 2 && p.plan !== 6 && p.plan !== 12) || !p.deviceId) {
    throw new Error("Invalid license payload");
  }
  if (!isFiniteNum(p.iat) || !isFiniteNum(p.exp)) {
    throw new Error("Invalid license payload");
  }

  // Try all valid public keys for this token's issue date BEFORE iat clock check
  // so clock-skewed activated devices are distinguished from forged tokens.
  const validKeys = getValidPublicKeys(p.iat);

  if (validKeys.length === 0) {
    throw new Error("No valid public key found for this license");
  }

  let verified = false;
  for (const keyB64 of validKeys) {
    try {
      const publicKey = b64urlToBytes(keyB64);

      if (publicKey.length !== nacl.sign.publicKeyLength) {
        console.warn("[licenseToken] Skipping malformed public key");
        continue;
      }

      const ok = nacl.sign.detached.verify(payloadBytes, sigBytes, publicKey);
      if (ok) {
        verified = true;
        break;
      }
    } catch {
      // Try next key
      continue;
    }
  }

  if (!verified) {
    throw new Error("Invalid license signature");
  }

  if (!opts?.ignoreFutureIat && p.iat > Date.now() + 60_000) {
    throw new LicenseClockError("Invalid license: issue date is in the future", p);
  }

  return p;
}