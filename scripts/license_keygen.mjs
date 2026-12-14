// scripts/license_keygen.mjs
import { generateKeyPairSync } from "crypto";
import fs from "fs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");

fs.writeFileSync("license_private.pem", privateKey.export({ format: "pem", type: "pkcs8" }));
fs.writeFileSync("license_public.pem", publicKey.export({ format: "pem", type: "spki" }));

console.log("✅ Wrote license_private.pem and license_public.pem");
console.log("KEEP license_private.pem SECRET (never ship it).");