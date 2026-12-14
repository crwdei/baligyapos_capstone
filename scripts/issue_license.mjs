// scripts/issue_license.mjs
import { createPrivateKey, sign } from "crypto";
import fs from "fs";
import path from "path";

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

const deviceId = process.argv[2];
const months = Number(process.argv[3]); // 2, 6, or 12

const keyVersion = process.argv[4] ? process.argv[4].toLowerCase() : "v2";

// FIX #7: Hard cap on max duration
const MAX_MONTHS = 12;

if (!deviceId || (months !== 1 && months !== 2 && months !== 6 && months !== 12) || (keyVersion !== "v1" && keyVersion !== "v2")) {
  console.log("Usage: node scripts/issue_license.mjs <DEVICE_ID> <1|2|6|12> [v1|v2]");
  console.log("  Note: Use 'v1' for client app versions <= 1.0.79, 'v2' for >= 1.0.90");
  process.exit(1);
}

if (!/^[a-f0-9]{64}$/.test(deviceId)) {
  console.error("❌ Invalid device ID format. Expected: 64-char hex SHA-256 hash");
  process.exit(1);
}

if (months > MAX_MONTHS) {
  console.error(`❌ Max allowed duration is ${MAX_MONTHS} months.`);
  process.exit(1);
}

// FIX #6: Read key from env variable, warn if inside project dir
const defaultKeyFile = keyVersion === "v1" ? "license_private_v1.pem" : "license_private.pem";
const keyPath = process.env.LICENSE_KEY_PATH ?? defaultKeyFile;
const resolvedKeyPath = path.resolve(keyPath);
const cwd = path.resolve(".");

if (resolvedKeyPath.startsWith(cwd)) {
  console.warn(
    `\n⚠️  WARNING: ${path.basename(resolvedKeyPath)} is inside the project directory.\n` +
    "   This file must NEVER be committed to version control.\n" +
    `   Set LICENSE_KEY_PATH=/path/outside/repo/${path.basename(resolvedKeyPath)}\n`
  );
}

if (!fs.existsSync(resolvedKeyPath)) {
  console.error(`❌ Private key not found at: ${resolvedKeyPath}`);
  process.exit(1);
}

const privPem = fs.readFileSync(resolvedKeyPath, "utf8");
const privateKey = createPrivateKey(privPem);

const now = new Date();
const expDate = new Date(now);
expDate.setMonth(expDate.getMonth() + months);

const payload = {
  v: 1,
  plan: months,
  deviceId,
  iat: Date.now(),
  exp: expDate.getTime(),
};

const payloadBytes = Buffer.from(JSON.stringify(payload), "utf8");
const sig = sign(null, payloadBytes, privateKey);
const token = `SARIPOS1.${b64url(payloadBytes)}.${b64url(sig)}`;

console.log("\n✅ License token generated (v1 — hard expiry, no replay risk)");
console.log(`   Device : ${deviceId}`);
console.log(`   Plan   : ${months} months`);
console.log(`   Issued : ${now.toLocaleDateString()}`);
console.log(`   Expires: ${expDate.toLocaleDateString()}`);
console.log(`\n${token}\n`);

const logPath = `license_${deviceId}_${months}mo_${Date.now()}.txt`;
fs.writeFileSync(logPath, token + "\n");
console.log(`   Saved  : ${logPath}\n`);