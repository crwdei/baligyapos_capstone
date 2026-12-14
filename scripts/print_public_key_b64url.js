// scripts/print_public_key_b64url.js
const fs = require("fs");
const crypto = require("crypto");

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

const pubPem = fs.readFileSync("license_public.pem", "utf8");
const pubKeyObj = crypto.createPublicKey(pubPem);
const der = pubKeyObj.export({ format: "der", type: "spki" });

// Ed25519 raw public key is last 32 bytes of SPKI DER
const raw = der.slice(-32);

console.log(b64url(raw));