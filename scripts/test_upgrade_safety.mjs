import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import fs from "fs";
import { createPrivateKey, sign } from "crypto";
import nacl from "tweetnacl";
import base64js from "base64-js";

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function b64urlToBytes(s) {
  const pad = (4 - (s.length % 4)) % 4;
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad);
  return base64js.toByteArray(b64);
}

function bytesToUtf8(b) {
  return new TextDecoder().decode(b);
}

console.log("=== 1. TESTING V1 LICENSE COMPATIBILITY ===");
// Load keys config
const keysConfig = JSON.parse(fs.readFileSync("assets/license_public_keys.json", "utf8"));
console.log("Loaded keys config:", JSON.stringify(keysConfig, null, 2));

// Generate a v1 license with issue date = NOW (Oct 2026)
const testDeviceId = "a".repeat(64);
const privPem = fs.readFileSync("license_private_v1.pem", "utf8");
const privateKey = createPrivateKey(privPem);

const now = Date.now();
const exp = now + 30 * 24 * 3600 * 1000;
const payload = {
  v: 1,
  plan: 1,
  deviceId: testDeviceId,
  iat: now,
  exp: exp,
};

const payloadBytes = Buffer.from(JSON.stringify(payload), "utf8");
const sig = sign(null, payloadBytes, privateKey);
const token = `SARIPOS1.${b64url(payloadBytes)}.${b64url(sig)}`;
console.log("Generated test v1 token issued at:", new Date(now).toISOString());

// Now verify using the exact logic of licenseToken.ts
const parts = token.trim().split(".");
assert.equal(parts[0], "SARIPOS1");
const tokenPayloadBytes = b64urlToBytes(parts[1]);
const sigBytes = b64urlToBytes(parts[2]);
const parsed = JSON.parse(bytesToUtf8(tokenPayloadBytes));

// getValidPublicKeys(parsed.iat)
const tokenDate = new Date(parsed.iat);
const validKeys = keysConfig.keys
  .filter((k) => {
    const validFrom = new Date(k.validFrom);
    const validUntil = k.validUntil ? new Date(k.validUntil) : null;
    return tokenDate >= validFrom && (validUntil === null || tokenDate <= validUntil);
  })
  .map((k) => k.key);

console.log("Valid public keys matching token iat:", validKeys.length);
assert.ok(validKeys.length > 0, "Expected at least one valid key matching token issue date!");

let verified = false;
for (const keyB64 of validKeys) {
  const publicKey = b64urlToBytes(keyB64);
  const ok = nacl.sign.detached.verify(tokenPayloadBytes, sigBytes, publicKey);
  if (ok) {
    verified = true;
    break;
  }
}
assert.ok(verified, "Cryptographic verification of v1 license failed!");
console.log("✅ V1 License verified successfully with current assets/license_public_keys.json!");

console.log("\n=== 2. TESTING DATABASE MIGRATION FROM V1.0.79 (v19) TO v1.0.93 (v25) ===");
const db = new DatabaseSync(":memory:");

// Setup schema v19 with sample real data
db.exec(`
  CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO app_meta(key, value) VALUES ('db_version', '19');
  INSERT INTO app_meta(key, value) VALUES ('is_activated', '1');
  INSERT INTO app_meta(key, value) VALUES ('license_token', '${token}');
  INSERT INTO app_meta(key, value) VALUES ('license_expiry_date', '${new Date(exp).toISOString()}');
  INSERT INTO app_meta(key, value) VALUES ('license_device_id', '${testDeviceId}');

  CREATE TABLE products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    cost_cents INTEGER NOT NULL,
    stock INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO products (name, price_cents, cost_cents, stock) VALUES ('Coke 1.5L', 7500, 6000, 24);

  CREATE TABLE customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    phone TEXT,
    balance_cents INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  INSERT INTO customers (name, phone, balance_cents, created_at) VALUES ('Juan Dela Cruz', '09123456789', 50000, '2026-08-01T00:00:00Z');

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_no TEXT NOT NULL UNIQUE,
    datetime TEXT NOT NULL,
    sale_date TEXT,
    subtotal_cents INTEGER NOT NULL,
    discount_total_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL,
    payment_type TEXT NOT NULL,
    customer_id INTEGER,
    status TEXT NOT NULL DEFAULT 'COMPLETED',
    created_at TEXT NOT NULL
  );
  INSERT INTO transactions (receipt_no, datetime, sale_date, subtotal_cents, total_cents, payment_type, customer_id, created_at)
  VALUES ('INV-2026-0001', '2026-08-01T10:00:00Z', '2026-08-01', 10000, 10000, 'UTANG', 1, '2026-08-01T10:00:00Z');

  CREATE TABLE utang_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    datetime TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  INSERT INTO utang_payments (customer_id, amount_cents, datetime, created_at)
  VALUES (1, 20000, '2026-08-02T10:00:00Z', '2026-08-02T10:00:00Z');

  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount_cents INTEGER NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL
  );
  INSERT INTO expenses (amount_cents, category, description, created_at)
  VALUES (15000, 'Utilities', 'Electric bill', '2026-08-02T12:00:00Z');
`);

console.log("Initial v19 data loaded:");
console.log("- Products:", db.prepare("SELECT COUNT(*) AS c FROM products").get().c);
console.log("- Customers:", db.prepare("SELECT COUNT(*) AS c FROM customers").get().c);
console.log("- Transactions:", db.prepare("SELECT COUNT(*) AS c FROM transactions").get().c);
console.log("- Utang Payments:", db.prepare("SELECT COUNT(*) AS c FROM utang_payments").get().c);
console.log("- Expenses:", db.prepare("SELECT COUNT(*) AS c FROM expenses").get().c);

// Simulate DB migrations v20 -> v25 as implemented in src/infra/db.ts
console.log("\nRunning migrations v20 through v25...");

// v20
const newKeys = [
  ["supabase_url", ""],
  ["supabase_anon_key", ""],
  ["cloud_auto_sync", "0"],
  ["cloud_owner_email", ""],
  ["cloud_last_sync", ""],
];
for (const [k, v] of newKeys) {
  db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING").run(k, v);
}
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "20");

// v21
db.exec("ALTER TABLE transactions ADD COLUMN client_sale_id TEXT;");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_client_sale_id ON transactions(client_sale_id);");
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "21");

// v22
db.exec("CREATE INDEX IF NOT EXISTS idx_products_active_name ON products(is_active, name COLLATE NOCASE);");
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "22");

// v23
db.exec("CREATE INDEX IF NOT EXISTS idx_transactions_customer_utang ON transactions(customer_id, payment_type, status);");
db.exec("CREATE INDEX IF NOT EXISTS idx_transactions_utang_unpaid ON transactions(payment_type, status, sale_date);");
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "23");

// v24
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    actor TEXT,
    details TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON audit_logs(event_type);
  CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
`);
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "24");

// v25
db.exec("ALTER TABLE utang_payments ADD COLUMN client_id TEXT;");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_utang_payments_client_id ON utang_payments(client_id);");
db.exec("ALTER TABLE expenses ADD COLUMN client_id TEXT;");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_client_id ON expenses(client_id);");
db.prepare("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run("db_version", "25");

const finalVer = db.prepare("SELECT value FROM app_meta WHERE key='db_version'").get().value;
assert.equal(finalVer, "25");

// Check data integrity
const product = db.prepare("SELECT * FROM products WHERE id=1").get();
assert.equal(product.name, "Coke 1.5L");
assert.equal(product.stock, 24);

const customer = db.prepare("SELECT * FROM customers WHERE id=1").get();
assert.equal(customer.name, "Juan Dela Cruz");
assert.equal(customer.balance_cents, 50000);

const tx = db.prepare("SELECT * FROM transactions WHERE id=1").get();
assert.equal(tx.receipt_no, "INV-2026-0001");
assert.equal(tx.total_cents, 10000);
assert.equal(tx.client_sale_id, null); // Column was safely added with null default

const utangPay = db.prepare("SELECT * FROM utang_payments WHERE id=1").get();
assert.equal(utangPay.amount_cents, 20000);
assert.equal(utangPay.client_id, null); // Column safely added

const expRow = db.prepare("SELECT * FROM expenses WHERE id=1").get();
assert.equal(expRow.amount_cents, 15000);
assert.equal(expRow.client_id, null); // Column safely added

const metaActivated = db.prepare("SELECT value FROM app_meta WHERE key='is_activated'").get().value;
assert.equal(metaActivated, "1");

console.log("✅ All migrations v20-v25 passed without single row lost or corrupted!");
console.log("✅ Client remains activated with license token intact!");
console.log("\nALL PRE-UPGRADE VERIFICATION CHECKS PASSED 100%!");
