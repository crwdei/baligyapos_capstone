// src/services/businessMode.ts
import { DB } from "../infra/db";

export type BusinessMode = "SARI_SARI" | "HARDWARE";

export const SARI_SARI_CATEGORIES = [
  "Drinks", "Snacks", "Canned Goods", "Rice"
];

export const HARDWARE_CATEGORIES = [
  "Electrical", "Plumbing", "Paint", "Tools"
];

export const SARI_SARI_UNITS = ["pc", "pack", "sachet"];
export const HARDWARE_UNITS = ["pc", "box", "roll", "bag", "sheet", "m", "ft", "L"];

export async function getCategoriesForMode(db: DB, mode: BusinessMode): Promise<string[]> {
  try {
    const key = `categories_${mode.toLowerCase()}`;
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      [key]
    );
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn("Failed to load custom categories:", e);
  }
  return mode === "HARDWARE" ? HARDWARE_CATEGORIES : SARI_SARI_CATEGORIES;
}

export function getDefaultCategoriesForMode(mode: BusinessMode): string[] {
  return mode === "HARDWARE" ? HARDWARE_CATEGORIES : SARI_SARI_CATEGORIES;
}

export async function setCategoriesForMode(db: DB, mode: BusinessMode, categories: string[]): Promise<void> {
  const key = `categories_${mode.toLowerCase()}`;
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, JSON.stringify(categories)]
  );
}

export function getUnitsForMode(mode: BusinessMode): string[] {
  return mode === "HARDWARE" ? HARDWARE_UNITS : SARI_SARI_UNITS;
}

export function getDefaultBusinessName(mode: BusinessMode): string {
  return mode === "HARDWARE" ? "Baligya Hardware" : "Tindahan";
}

// ─── Business Mode ────────────────────────────────────────────

export async function getBusinessMode(db: DB): Promise<BusinessMode> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["business_mode"]
    );
    if (row?.value === "HARDWARE") return "HARDWARE";
    return "SARI_SARI";
  } catch {
    return "SARI_SARI";
  }
}

export async function setBusinessMode(db: DB, mode: BusinessMode): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["business_mode", mode]
  );
}

// ─── Business Name ────────────────────────────────────────────

/**
 * The ONE function to call everywhere a business name is needed.
 * Returns custom name if set, otherwise falls back to mode default.
 */
export async function getBusinessDisplayName(db: DB): Promise<string> {
  try {
    const [nameRow, modeRow] = await Promise.all([
      db.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key = ?",
        ["business_name"]
      ),
      db.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key = ?",
        ["business_mode"]
      ),
    ]);

    const custom = (nameRow?.value ?? "").trim();
    if (custom.length > 0) return custom;

    const mode: BusinessMode = modeRow?.value === "HARDWARE" ? "HARDWARE" : "SARI_SARI";
    return getDefaultBusinessName(mode);
  } catch {
    return "Tindahan";
  }
}

/** Returns raw stored name (empty string if not set). Use for editing in Settings. */
export async function getBusinessName(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["business_name"]
    );
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBusinessName(db: DB, name: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["business_name", name.trim()]
  );
}

export async function getBusinessAddress(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["business_address"]
    );
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBusinessAddress(db: DB, address: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["business_address", address.trim()]
  );
}

export async function getBusinessPhone(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["business_phone"]
    );
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBusinessPhone(db: DB, phone: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["business_phone", phone.trim()]
  );
}

export async function getReceiptFooter(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["receipt_footer"]
    );
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setReceiptFooter(db: DB, footer: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["receipt_footer", footer.trim()]
  );
}

// ─── Receipt Paper Size ───────────────────────────────────────

export type PaperSize = "58mm" | "80mm" | "A4" | "Short";

export async function getReceiptPaperSize(db: DB): Promise<PaperSize> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = ?",
      ["receipt_paper_size"]
    );
    const v = row?.value;
    if (v === "58mm" || v === "80mm" || v === "A4" || v === "Short") return v;
    return "80mm"; // default
  } catch {
    return "80mm";
  }
}

export async function setReceiptPaperSize(db: DB, size: PaperSize): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["receipt_paper_size", size]
  );
}

// ─── BIR Settings ─────────────────────────────────────────────

export async function getBirTin(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='bir_tin'");
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBirTin(db: DB, tin: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_tin", tin.trim()]
  );
}

export async function getBirVatStatus(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='bir_vat_status'");
    return (row?.value ?? "NON-VAT").trim();
  } catch {
    return "NON-VAT";
  }
}

export async function setBirVatStatus(db: DB, status: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_vat_status", status.trim()]
  );
}

export async function getBirPtuNo(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='bir_ptu_no'");
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBirPtuNo(db: DB, ptu: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_ptu_no", ptu.trim()]
  );
}

export async function getBirSerialNo(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='bir_serial_no'");
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBirSerialNo(db: DB, serial: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_serial_no", serial.trim()]
  );
}

export async function getBirAccNo(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='bir_acc_no'");
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBirAccNo(db: DB, acc: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_acc_no", acc.trim()]
  );
}

// ─── BIR Machine Identification Number (MIN) ─────────────────────

export async function getBirMin(db: DB): Promise<string> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='bir_min'"
    );
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

export async function setBirMin(db: DB, min: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_min", min.trim()]
  );
}

// ─── BIR Mode Toggle ──────────────────────────────────────────

export async function getBirModeEnabled(db: DB): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='bir_mode_enabled'"
    );
    return row?.value === "1";
  } catch {
    return false;
  }
}

export async function setBirModeEnabled(db: DB, enabled: boolean): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["bir_mode_enabled", enabled ? "1" : "0"]
  );
}