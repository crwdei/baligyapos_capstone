import { SupabaseClient } from "@supabase/supabase-js";
import * as Crypto from "expo-crypto";
import { SQLiteDatabase } from "expo-sqlite";
import { todayKeyLocal } from "../infra/dateGuard";
import { sumUtangPaymentsForDate } from "../infra/dailyClosingRepo";
import { getDrawerExpensesCents, getTotalExpensesCents } from "../infra/expenseRepo";
import { getBusinessDisplayName, getBusinessName } from "./businessMode";
import { runInTx } from "../infra/db";
import { getSupabaseClient } from "./supabaseClient";

export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudAuthError";
  }
}

export function isRetryableAuthError(err: any): boolean {
  if (!err) return false;
  if (err?.name === "AuthRetryableFetchError") return true;
  const msg = typeof err?.message === "string" ? err.message : String(err);
  return /network|timeout|timed out|failed to fetch|fetch failed|econn|enotfound|offline|socket|load failed/i.test(msg);
}

export async function markCloudSyncCompleted(db: SQLiteDatabase, storeIdArg?: string): Promise<void> {
  const syncTimestamp = new Date().toISOString();
  await upsertAppMeta(db, "cloud_last_sync", syncTimestamp);

  try {
    let storeId = storeIdArg;
    if (!storeId) {
      const storeRow = await db.getFirstAsync<{ value: string }>(
        "SELECT value FROM app_meta WHERE key='store_id'"
      );
      storeId = storeRow?.value;
    }
    if (!storeId) return;
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    withRetry(async () => {
      const { error: updateError } = await supabase
        .from("stores")
        .update({ last_synced_at: syncTimestamp })
        .eq("id", storeId);
      if (updateError) console.warn("Failed to update last_synced_at:", updateError);
    }, { label: "Update store last_synced_at" }).catch(() => {});
  } catch {}
}

export async function syncTodayUtangSnapshot(
  db: SQLiteDatabase,
  preAuth?: { supabase: SupabaseClient; storeId: string }
): Promise<void> {
  const today = todayKeyLocal();
  let supabase = preAuth?.supabase ?? null;
  let storeId = preAuth?.storeId ?? "";

  if (!supabase || !storeId) {
    supabase = await getSupabaseClient();
    if (!supabase) return;
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError && isRetryableAuthError(sessionError)) {
      throw new Error("Offline or network unstable. Will retry later.");
    }
    if (sessionError || !session) {
      throw new CloudAuthError("Your cloud session has expired. Please sign out and log back in from the Settings page.");
    }
    const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
    storeId = storeIdRow?.value ?? "";
    if (!storeId) return;
    await assertCanSync(supabase, session.user.id, storeId);
  }

  const utangs = await db.getAllAsync<any>(
    "SELECT name, balance_cents FROM customers WHERE balance_cents > 0"
  );

  await withRetry(async () => {
    const { error: utangDelErr } = await supabase!
      .from("utang_snapshots")
      .delete()
      .match({ store_id: storeId, snapshot_date: today });
    if (utangDelErr) throw new Error(`Failed to clean utang snapshots: ${utangDelErr.message}`);

    if (utangs.length > 0) {
      const utangsPayload = utangs.map((u) => ({
        store_id: storeId,
        snapshot_date: today,
        customer_name: u.name,
        balance_cents: u.balance_cents,
      }));
      for (let i = 0; i < utangsPayload.length; i += 50) {
        const chunk = utangsPayload.slice(i, i + 50);
        const { error: utangInsErr } = await supabase!.from("utang_snapshots").insert(chunk);
        if (utangInsErr) throw new Error(`Failed to sync utang snapshots: ${utangInsErr.message}`);
      }
    }
  }, { label: `Utang snapshots (${today})` });
}

async function upsertAppMeta(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [key, value]
  );
}

async function enqueuePendingSyncDate(db: SQLiteDatabase, closingDate: string): Promise<void> {
  const existingPending = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'"
  );
  const dates = existingPending?.value ? existingPending.value.split(",").filter(Boolean) : [];
  if (!dates.includes(closingDate)) {
    dates.push(closingDate);
    await upsertAppMeta(db, "cloud_pending_sync_dates", dates.join(","));
  }
}

/** Map raw Supabase auth errors to owner-friendly messages. */
function mapAuthError(err: any): Error {
  const msg = typeof err?.message === "string" ? err.message : String(err ?? "");
  if (/already registered/i.test(msg)) {
    return new Error("This email already has a Baligya Cloud account — tap 'Already have an account? Login' instead.");
  }
  if (/invalid login credentials/i.test(msg)) {
    return new Error("Email or password is incorrect. If you haven't registered yet, tap 'Create new store instead'.");
  }
  if (/email not confirmed/i.test(msg)) {
    return new Error("This email hasn't been confirmed yet. Please check your inbox for the confirmation link.");
  }
  return new Error(msg);
}

/**
 * Helper to retry network operations on transient errors (e.g. ECONNRESET, network timeout)
 * with exponential backoff and jitter.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; baseDelayMs?: number; label?: string } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 600;
  let attempt = 0;

  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      if (attempt >= maxRetries) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 200;
      console.warn(`[cloudSync] ${options.label || 'Network request'} failed (attempt ${attempt}/${maxRetries}), retrying in ${Math.round(delay)}ms:`, err?.message || err);
      await new Promise(res => setTimeout(res, delay));
    }
  }
}

/** Look up the caller's role for a specific store ('owner' | 'viewer' | null). */
async function getMyRoleForStore(supabase: SupabaseClient, userId: string, storeId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("store_members")
      .select("role")
      .eq("user_id", userId)
      .eq("store_id", storeId)
      .maybeSingle();
    if (error) {
      console.warn("[cloudSync] Role lookup failed:", error.message);
      return null;
    }
    return data?.role ?? null;
  } catch (e: any) {
    console.warn("[cloudSync] Role lookup failed:", e?.message);
    return null;
  }
}

/**
 * Owner-only enforcement for cloud write paths (sync / backup).
 * Blocks ONLY when we positively identify the caller as a non-owner member;
 * if the lookup fails we let the request proceed — Supabase RLS remains the
 * final gatekeeper either way.
 */
export async function assertCanSync(supabase: SupabaseClient, userId: string, storeId: string) {
  const role = await getMyRoleForStore(supabase, userId, storeId);
  if (role && role.toLowerCase() !== "owner") {
    throw new Error("Only the store owner's account can sync to the cloud. Please sign in with the owner email.");
  }
}

/**
 * Push this device's local business name to the cloud `stores` row so the web
 * dashboard reflects renames and second-device logins.
 * Owner-only (matches the ownership-scoped RLS write policy). Silent-fail by
 * design — profile sync must never break data sync.
 */
export async function syncStoreProfile(db: SQLiteDatabase) {
  try {
    const supabase = await getSupabaseClient();
    if (!supabase) return;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
    const storeId = storeIdRow?.value;
    if (!storeId) return;

    const role = await getMyRoleForStore(supabase, session.user.id, storeId);
    if (role !== "owner") return;

    // Read local business name and license expiry
    const name = (await getBusinessName(db)).trim();
    const expiryRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='license_expiry_date'");
    const expiryDate = expiryRow?.value || null;

    const updatePayload: Record<string, any> = {};
    if (name) updatePayload.store_name = name;
    if (expiryDate) updatePayload.license_expiry_date = expiryDate;

    if (Object.keys(updatePayload).length > 0) {
      const { error } = await supabase.from("stores").update(updatePayload).eq("id", storeId);
      if (error) console.warn("[cloudSync] Store profile sync failed:", error.message);
      else console.log(`[cloudSync] Store profile & license synced: "${name}", expiry: ${expiryDate}`);
    }
  } catch (e: any) {
    console.warn("[cloudSync] Store profile sync error:", e?.message);
  }
}

export async function registerStore(db: SQLiteDatabase, email: string, pass: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured in .env variables.");

  // 1. Create account
  const { data: authData, error: authError } = await supabase.auth.signUp({ email, password: pass });
  if (authError) throw mapAuthError(authError);
  if (!authData.user) throw new Error("No user returned from Supabase.");

  // Anti-enumeration guard: when "Confirm email" is enabled on the Supabase
  // project, signing up with an EXISTING email returns an obfuscated dummy
  // user (no session, zero identities) instead of an error. Bail out here so
  // we never create orphaned stores/store_members rows for it.
  const identities = Array.isArray(authData.user.identities) ? authData.user.identities : null;
  if (!authData.session && (!identities || identities.length === 0)) {
    throw new Error("This email is already registered. An existing owner account cannot create a new store. Please use a new email for this branch.");
  }
  if (!authData.session) {
    throw new Error("Account created! Please confirm your email from your inbox, then log in.");
  }

  // Check if user already owns another store
  const { data: existingOwnership } = await supabase
    .from('store_members')
    .select('store_id, role')
    .eq('user_id', authData.user.id)
    .eq('role', 'owner')
    .maybeSingle();

  if (existingOwnership) {
    await supabase.auth.signOut().catch(() => {});
    throw new Error("This email already owns an existing store. A registered owner account cannot create or own a different store. Please use a unique email for this new branch.");
  }

  // 2. Create store row
  const storeName = (await getBusinessDisplayName(db)).trim();
  const bytes = Crypto.getRandomBytes(4);
  const hex = [...bytes].map(b => b.toString(36).padStart(2, '0')).join('');
  const storeCode = "STORE-" + hex.substring(0, 6).toUpperCase();
  const { data: storeData, error: storeError } = await supabase.from('stores').insert({
    store_code: storeCode,
    store_name: storeName,
    owner_id: authData.user.id
  }).select('id').single();

  if (storeError) {
    await supabase.auth.signOut().catch(() => {});
    if (/duplicate key|unique constraint|one_store_per_owner/i.test(storeError.message)) {
      throw new Error("This email already owns a store. A registered owner account cannot own multiple stores. Please use a new email for this branch.");
    }
    throw new Error(storeError.message);
  }

  // 3. Add to members
  const { error: memberInsertError } = await supabase.from('store_members').insert({
    store_id: storeData.id,
    user_id: authData.user.id,
    role: 'owner'
  });
  if (memberInsertError) {
    await supabase.from('stores').delete().eq('id', storeData.id);
    await supabase.auth.signOut().catch(() => {});
    throw new Error(memberInsertError.message || "Failed to assign store owner membership.");
  }

  // 4. Save to app_meta atomically (sign out if local save fails)
  try {
    await runInTx(db as any, async () => {
      await upsertAppMeta(db, "store_id", storeData.id);
      await upsertAppMeta(db, "cloud_owner_email", email);
      await upsertAppMeta(db, "last_cloud_owner_email", email);
    });
  } catch (localErr) {
    await supabase.auth.signOut().catch(() => {});
    throw localErr;
  }
}

export async function loginStore(db: SQLiteDatabase, email: string, pass: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured in .env variables.");

  // Check if already connected to a DIFFERENT store
  const existingStoreRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM app_meta WHERE key='store_id'"
  );
  const existingStoreId = existingStoreRow?.value;

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password: pass });
  if (authError) throw mapAuthError(authError);
  if (!authData.user) throw new Error("No user returned from Supabase.");

  // Get ALL memberships
  const { data: memberships, error: memberError } = await supabase
    .from('store_members')
    .select('store_id, role')
    .eq('user_id', authData.user.id);

  if (memberError) {
    await supabase.auth.signOut().catch(() => {});
    console.warn("[cloudSync] Membership lookup failed:", memberError.message);
    throw new Error("Could not verify your store membership. Please try again.");
  }

  const ownedStore = memberships?.find(m => m.role?.toLowerCase() === 'owner');
  if (!ownedStore) {
    await supabase.auth.signOut().catch(() => {});
    throw new Error(
      "This email isn't registered as a store owner. " +
      "Store partners log in on the web dashboard with a magic link instead."
    );
  }

  // Guard 1: Prevent switching or attaching an owner account to a device linked to another store
  if (existingStoreId && existingStoreId !== ownedStore.store_id) {
    await supabase.auth.signOut().catch(() => {});
    throw new Error(
      "This device is already linked to a different store. " +
      "A registered owner account cannot be attached to a different store to prevent data loss. " +
      "Please sign out from the current cloud account first (Settings → Cloud → Sign Out) or use this device's original store account."
    );
  }

  // Guard 2: Prevent cross-store contamination if device has local transactions from another owner
  const txCountRow = await db.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM transactions");
  const txCount = txCountRow?.count || 0;
  const prevOwnerEmailRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_owner_email'");
  const lastOwnerEmailRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='last_cloud_owner_email'");
  const prevOwnerEmail = prevOwnerEmailRow?.value || lastOwnerEmailRow?.value || "";

  if (prevOwnerEmail && prevOwnerEmail.toLowerCase() !== email.toLowerCase() && txCount > 0) {
    await supabase.auth.signOut().catch(() => {});
    throw new Error(
      `This device contains local sales and transactions previously linked to "${prevOwnerEmail}". ` +
      `To protect both stores from data cross-contamination, logging into a different owner account is blocked.`
    );
  }

  // Guard 3: Fetch official cloud store details and adopt cloud store name locally
  const { data: cloudStore } = await supabase
    .from('stores')
    .select('id, store_name, store_code')
    .eq('id', ownedStore.store_id)
    .maybeSingle();

  await runInTx(db as any, async () => {
    if (cloudStore?.store_name) {
      await upsertAppMeta(db, "business_name", cloudStore.store_name);
    }
    await upsertAppMeta(db, "store_id", ownedStore.store_id);
    await upsertAppMeta(db, "cloud_owner_email", email);
    await upsertAppMeta(db, "last_cloud_owner_email", email);
  });
}

export async function syncGlobalData(db: SQLiteDatabase, options?: { throwOnAuthError?: boolean }) {
  const supabase = await getSupabaseClient();
  if (!supabase) {
    console.warn("[cloudSync] Supabase client is null (global sync).");
    return;
  }
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) {
    if (options?.throwOnAuthError) {
      if (sessionError && isRetryableAuthError(sessionError)) {
        throw new Error("Offline or network unstable. Please check your internet connection and try again.");
      }
      throw new CloudAuthError("Your cloud session has expired. Please sign out and log back in from the Settings page.");
    }
    return; // Silent return for background execution
  }

  const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
  const storeId = storeIdRow?.value;
  if (!storeId) {
    if (options?.throwOnAuthError) {
      throw new CloudAuthError("Store ID not found. Please log in again.");
    }
    return;
  }

  // Owner-only guard: viewers must not attempt catalog/BIR writes
  // (RLS would reject them with cryptic errors).
  await assertCanSync(supabase, session.user.id, storeId);

  console.log(`[cloudSync] Starting global sync (Products & BIR) for store_id: ${storeId}`);

  // Keep the cloud store name in sync (cheap single-row update, owner-only inside)
  await syncStoreProfile(db);

  // Products Catalog
  try {
    const products = await db.getAllAsync<any>(`SELECT * FROM products`);
    if (products && products.length > 0) {
      const productsPayload = products.map(p => ({
        store_id: storeId,
        product_id: p.id.toString(),
        name: p.name,
        category: p.category || 'General',
        barcode: p.barcode || null,
        pricing_mode: p.pricing_mode || 'FIXED',
        unit: p.unit || 'pc',
        selling_price_cents: p.selling_price_cents || 0,
        cost_price_cents: p.cost_price_cents != null ? p.cost_price_cents : null,
        reorder_level: p.reorder_level != null ? p.reorder_level : null,
        track_stock: p.track_stock ?? 1,
        current_stock: p.current_stock || 0,
        is_on_sale: p.is_on_sale ?? 0,
        sale_price_cents: p.sale_price_cents != null ? p.sale_price_cents : null,
        is_active: p.is_active ?? 1,
        updated_at: new Date().toISOString()
      }));

      // Chunk the payload into batches of 100 to prevent payload too large errors/timeouts
      const chunkSize = 100;
      for (let i = 0; i < productsPayload.length; i += chunkSize) {
        const chunk = productsPayload.slice(i, i + chunkSize);
        const { error: prodErr } = await supabase.from('cloud_products').upsert(chunk, { onConflict: 'store_id, product_id' });
        if (prodErr) console.warn(`[cloudSync] Product catalog sync warning (chunk ${i}):`, prodErr.message);
      }
    }
  } catch (prodSyncErr) {
    console.warn('[cloudSync] Failed to sync product catalog:', prodSyncErr);
  }

  // Sync BIR-critical counters
  try {
    const birAgt = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='accumulated_grand_total_cents'"
    );
    const birCounter = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='global_receipt_counter'"
    );
    const birZCounter = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='z_reading_counter'"
    );

    const { error: birError } = await supabase
      .from("store_bir_counters")
      .upsert({
        store_id: storeId,
        accumulated_grand_total_cents: birAgt?.value ?? "0",
        global_receipt_counter: birCounter?.value ?? "0",
        z_reading_counter: birZCounter?.value ?? "0",
        updated_at: new Date().toISOString(),
      }, { onConflict: "store_id" });

    if (birError) console.warn("[cloudSync] BIR counter sync failed:", birError);
  } catch (birSyncErr) {
    console.warn("[cloudSync] BIR counter sync error:", birSyncErr);
  }

  // Push today's utang snapshot even on historical-only syncs
  try {
    await syncTodayUtangSnapshot(db, { supabase, storeId });
  } catch (utangSyncErr) {
    console.warn("[cloudSync] Today's utang snapshot sync error:", utangSyncErr);
  }
}

let closingSyncTail: Promise<void> = Promise.resolve();

export async function syncClosingData(
  db: SQLiteDatabase,
  closingDate: string,
  options?: { deferLastSync?: boolean }
) {
  const run = closingSyncTail.then(
    () => syncClosingDataImpl(db, closingDate, options),
    () => syncClosingDataImpl(db, closingDate, options)
  );
  closingSyncTail = run.then(() => {}, () => {});
  return run;
}

async function syncClosingDataImpl(
  db: SQLiteDatabase,
  closingDate: string,
  options?: { deferLastSync?: boolean }
) {
  const supabase = await getSupabaseClient();
  if (!supabase) {
    console.warn("[cloudSync] Supabase client is null.");
    return;
  }

  // Check if the user is actually authenticated
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError && isRetryableAuthError(sessionError)) {
    await enqueuePendingSyncDate(db, closingDate).catch(() => {});
    throw new Error("Offline or network unstable. Will retry later.");
  }
  if (sessionError || !session) {
    throw new CloudAuthError("Your cloud session has expired. Please sign out and log back in from the Settings page.");
  }

  const storeIdRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
  const storeId = storeIdRow?.value;
  if (!storeId) {
    throw new Error("Store ID not found. Please log in again.");
  }

  // Owner-only enforcement — friendly error instead of raw RLS failures
  await assertCanSync(supabase, session.user.id, storeId);

  // Lightweight network ping to fail fast on slow internet (adaptive 8s timeout for mobile 3G)
  try {
    const pingPromise = supabase.from('stores').select('id').limit(1);
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Network timeout')), 8000));
    const { error: pingError } = await Promise.race([pingPromise, timeoutPromise]) as any;
    if (pingError) throw pingError;
  } catch (err: any) {
    await enqueuePendingSyncDate(db, closingDate).catch(() => {});
    throw new Error(`Network timeout: Unable to reach the cloud server. Will retry later. (${err.message})`);
  }

  console.log(`[cloudSync] Starting sync for store_id: ${storeId}, closing_date: ${closingDate}`);

  // 1. Fetch closing summary (if the day was closed)
  let closedSummary = await db.getFirstAsync<any>(
    "SELECT * FROM daily_closings WHERE closing_date = ?",
    [closingDate]
  );

  // ALWAYS Calculate LIVE sales data for the given date to guarantee 100% accuracy matching the Monthly Report
  const salesAgg = await db.getFirstAsync<any>(`
    SELECT 
      SUM(total_cents) as total_sales_cents,
      SUM(CASE WHEN payment_type = 'CASH' THEN total_cents ELSE 0 END) as total_cash_cents,
      SUM(CASE WHEN payment_type = 'CASHLESS' THEN total_cents ELSE 0 END) as total_cashless_cents,
      SUM(CASE WHEN payment_type = 'UTANG' THEN total_cents ELSE 0 END) as total_utang_cents,
      SUM(discount_total_cents) as total_discount_cents,
      SUM(vat_exempt_cents) as total_vat_exempt_cents,
      COUNT(id) as transaction_count
    FROM transactions 
    WHERE status = 'COMPLETED' AND sale_date = ?
  `, [closingDate]);

  const totalExpensesCents = await getTotalExpensesCents(db, closingDate);
  const drawerExpensesCents = await getDrawerExpensesCents(db, closingDate);

  // Use timezone-safe utang payment calculation matching dailyClosingRepo
  const utangPaymentsCashCents = await sumUtangPaymentsForDate(db, closingDate, "CASH");
  const utangPaymentsCashlessCents = await sumUtangPaymentsForDate(db, closingDate, "CASHLESS");

  // Calculate shrinkage LIVE from shrinkage_logs for the given date (same approach as dailyClosingService)
  const [sy, sm, sd] = closingDate.split("-").map(Number);
  const shrinkageStart = new Date(sy, sm - 1, sd, 0, 0, 0, 0).toISOString();
  const shrinkageEnd = new Date(sy, sm - 1, sd, 23, 59, 59, 999).toISOString();
  const shrinkageAgg = await db.getFirstAsync<any>(
    `SELECT COALESCE(SUM(total_loss_cents), 0) as total_shrinkage_cents FROM shrinkage_logs WHERE datetime >= ? AND datetime <= ?`,
    [shrinkageStart, shrinkageEnd]
  );

  let summary = {
    total_sales_cents: salesAgg?.total_sales_cents || 0,
    total_cash_cents: salesAgg?.total_cash_cents || 0,
    total_cashless_cents: salesAgg?.total_cashless_cents || 0,
    total_utang_cents: salesAgg?.total_utang_cents || 0,
    total_discount_cents: salesAgg?.total_discount_cents || 0,
    total_vat_exempt_cents: salesAgg?.total_vat_exempt_cents || 0,
    transaction_count: salesAgg?.transaction_count || 0,
    void_count: closedSummary?.void_count || 0,
    opening_float_cents: closedSummary?.opening_float_cents || 0,
    utang_payments_cents: utangPaymentsCashCents,
    utang_payments_cashless_cents: utangPaymentsCashlessCents,
    total_expenses_cents: totalExpensesCents,
    total_shrinkage_cents: shrinkageAgg?.total_shrinkage_cents || 0,
    difference_cents: closedSummary?.difference_cents || 0,
    expected_cash_cents: 0,
    actual_cash_cents: 0
  };

  if (closedSummary) {
    summary.expected_cash_cents = closedSummary.expected_cash_cents;
    summary.actual_cash_cents = closedSummary.actual_cash_cents;
  } else {
    summary.expected_cash_cents = summary.opening_float_cents + summary.total_cash_cents + summary.utang_payments_cents - drawerExpensesCents;
    summary.actual_cash_cents = summary.expected_cash_cents;
  }

  // Fetch kompra (purchases) for this date to ensure cloud Net Profit matches local app Monthly Report exactly
  const purchaseAgg = await db.getFirstAsync<any>(`SELECT SUM(grand_total_cents) as total_kompra_cents FROM purchases WHERE purchase_date = ?`, [closingDate]);
  const totalKompra = purchaseAgg?.total_kompra_cents || 0;

  // Cloud Net Profit exactly matches local app Monthly Report
  const grossProfitCents = summary.total_sales_cents - totalKompra;
  const netProfitCents = grossProfitCents - summary.total_expenses_cents;

  const summaryPayload = {
    store_id: storeId,
    closing_date: closingDate,
    total_sales_cents: summary.total_sales_cents,
    total_cash_cents: summary.total_cash_cents,
    total_cashless_cents: summary.total_cashless_cents,
    total_utang_cents: summary.total_utang_cents,
    total_discount_cents: summary.total_discount_cents,
    total_vat_exempt_cents: summary.total_vat_exempt_cents,
    transaction_count: summary.transaction_count,
    void_count: summary.void_count,
    opening_float_cents: summary.opening_float_cents,
    expected_cash_cents: summary.expected_cash_cents,
    actual_cash_cents: summary.actual_cash_cents,
    difference_cents: summary.difference_cents,
    utang_payments_cents: summary.utang_payments_cents,
    utang_payments_cashless_cents: summary.utang_payments_cashless_cents,
    total_expenses_cents: summary.total_expenses_cents,
    total_purchases_cents: totalKompra, // New column!
    total_shrinkage_cents: summary.total_shrinkage_cents,
    net_profit_cents: netProfitCents
  };

  // Wait for all local SQLite reads sequentially first
  const topProducts = await db.getAllAsync<any>(`
    SELECT 
      COALESCE(p.name, ti.product_name_snapshot, 'Item #' || ti.product_id) as name, 
      COALESCE(p.unit, ti.unit, 'pc') as unit, 
      SUM(ti.qty - COALESCE(ti.refunded_qty, 0)) as total_qty, 
      CAST(ROUND(SUM(ROUND((ti.qty - COALESCE(ti.refunded_qty, 0)) * ti.unit_price_cents))) AS INTEGER) as total_sales_cents
    FROM transaction_items ti
    JOIN transactions t ON ti.transaction_id = t.id
    LEFT JOIN products p ON ti.product_id = p.id
    WHERE t.status = 'COMPLETED' AND t.sale_date = ?
    GROUP BY ti.product_id, name
    HAVING total_qty > 0
    ORDER BY total_qty DESC
    LIMIT 10
  `, [closingDate]);

  const isTodaySnapshot = closingDate === todayKeyLocal();
  const utangs = isTodaySnapshot
    ? await db.getAllAsync<any>(`SELECT name, balance_cents FROM customers WHERE balance_cents > 0`)
    : [];
  const expenses = await db.getAllAsync<any>(
    `SELECT * FROM expenses WHERE expense_date = ? AND COALESCE(category, '') != 'REFUND_PAYOUT'`,
    [closingDate]
  );
  const purchases = await db.getAllAsync<any>(`SELECT * FROM purchases WHERE purchase_date = ?`, [closingDate]);
  const shrinkages = await db.getAllAsync<any>(
    `SELECT sl.*, p.name as product_name, p.unit as product_unit
     FROM shrinkage_logs sl
     LEFT JOIN products p ON sl.product_id = p.id
     WHERE sl.datetime >= ? AND sl.datetime <= ?`,
    [shrinkageStart, shrinkageEnd]
  );

  // ── Parallel Sub-table Sync Tasks (with retry resilience) ──

  // 1. Daily Summary (UPSERT)
  const syncSummaryTask = withRetry(async () => {
    const { error: upsertError } = await supabase
      .from('daily_summaries')
      .upsert(summaryPayload, { onConflict: 'store_id, closing_date' });
    if (upsertError) throw new Error(`Daily summary sync failed: ${upsertError.message}`);
  }, { label: `Daily summary (${closingDate})` });

  // 2. Top Products (Max 10)
  const syncTopProductsTask = withRetry(async () => {
    const { error: deleteError } = await supabase
      .from('daily_top_products')
      .delete()
      .match({ store_id: storeId, closing_date: closingDate });
    if (deleteError) throw new Error(`Failed to clean top products: ${deleteError.message}`);

    if (topProducts.length > 0) {
      const topProductsPayload = topProducts.map(p => ({
        store_id: storeId,
        closing_date: closingDate,
        product_name: p.name,
        unit: p.unit,
        total_qty: p.total_qty,
        total_sales_cents: p.total_sales_cents
      }));
      const { error: insertError } = await supabase.from('daily_top_products').insert(topProductsPayload);
      if (insertError) throw new Error(`Failed to sync top products: ${insertError.message}`);
    }
  }, { label: `Top products (${closingDate})` });

  // 3. Utang Snapshots (today only — historical balances are not reconstructible from customers.balance_cents)
  const syncUtangTask = isTodaySnapshot ? withRetry(async () => {
    const { error: utangDelErr } = await supabase
      .from('utang_snapshots')
      .delete()
      .match({ store_id: storeId, snapshot_date: closingDate });
    if (utangDelErr) throw new Error(`Failed to clean utang snapshots: ${utangDelErr.message}`);

    if (utangs.length > 0) {
      const utangsPayload = utangs.map(u => ({
        store_id: storeId,
        snapshot_date: closingDate,
        customer_name: u.name,
        balance_cents: u.balance_cents
      }));
      for (let i = 0; i < utangsPayload.length; i += 50) {
        const chunk = utangsPayload.slice(i, i + 50);
        const { error: utangInsErr } = await supabase.from('utang_snapshots').insert(chunk);
        if (utangInsErr) throw new Error(`Failed to sync utang snapshots: ${utangInsErr.message}`);
      }
    }
  }, { label: `Utang snapshots (${closingDate})` }) : Promise.resolve();

  // 4. Expenses
  const syncExpensesTask = withRetry(async () => {
    const { error: expDelErr } = await supabase
      .from('cloud_expenses')
      .delete()
      .match({ store_id: storeId, expense_date: closingDate });
    if (expDelErr) throw new Error(`Failed to clean expenses: ${expDelErr.message}`);

    if (expenses.length > 0) {
      const expensesPayload = expenses.map(e => ({
        store_id: storeId,
        expense_date: closingDate,
        category: e.category,
        description: e.description,
        amount_cents: e.amount_cents
      }));
      for (let i = 0; i < expensesPayload.length; i += 50) {
        const chunk = expensesPayload.slice(i, i + 50);
        const { error: insError } = await supabase.from('cloud_expenses').insert(chunk);
        if (insError) throw new Error(`Failed to sync expenses: ${insError.message}`);
      }
    }
  }, { label: `Expenses (${closingDate})` });

  // 5. Purchases (Kompra)
  const syncPurchasesTask = withRetry(async () => {
    const { error: purDelErr } = await supabase
      .from('cloud_purchases')
      .delete()
      .match({ store_id: storeId, purchase_date: closingDate });
    if (purDelErr) throw new Error(`Failed to clean purchases: ${purDelErr.message}`);

    if (purchases.length > 0) {
      const purchasesPayload = purchases.map(p => ({
        store_id: storeId,
        purchase_date: closingDate,
        product_name: p.product_name,
        qty: p.qty,
        unit: p.unit,
        cost_per_unit_cents: p.cost_per_unit_cents,
        other_costs_cents: p.other_costs_cents,
        grand_total_cents: p.grand_total_cents,
        supplier: p.supplier
      }));
      for (let i = 0; i < purchasesPayload.length; i += 50) {
        const chunk = purchasesPayload.slice(i, i + 50);
        const { error: insError } = await supabase.from('cloud_purchases').insert(chunk);
        if (insError) throw new Error(`Failed to sync purchases: ${insError.message}`);
      }
    }
  }, { label: `Purchases (${closingDate})` });

  // 6. Shrinkage
  const syncShrinkageTask = withRetry(async () => {
    const { error: shDelErr } = await supabase
      .from('cloud_shrinkage')
      .delete()
      .match({ store_id: storeId, shrinkage_date: closingDate });
    if (shDelErr) throw new Error(`Failed to clean shrinkage records: ${shDelErr.message}`);

    if (shrinkages.length > 0) {
      const shrinkagePayload = shrinkages.map(s => ({
        store_id: storeId,
        shrinkage_date: closingDate,
        product_name: s.product_name || `Product #${s.product_id}`,
        unit: s.product_unit || 'pc',
        qty: s.qty,
        reason: s.reason,
        cost_per_unit_cents: s.cost_per_unit_cents,
        total_loss_cents: s.total_loss_cents,
        note: s.note || null,
        datetime: s.datetime
      }));
      for (let i = 0; i < shrinkagePayload.length; i += 50) {
        const chunk = shrinkagePayload.slice(i, i + 50);
        const { error: insError } = await supabase.from('cloud_shrinkage').insert(chunk);
        if (insError) throw new Error(`Failed to sync shrinkage records: ${insError.message}`);
      }
    }
  }, { label: `Shrinkage (${closingDate})` });

  // Run all sub-tables concurrently in 1 round trip
  try {
    await Promise.all([
      syncSummaryTask,
      syncTopProductsTask,
      syncUtangTask,
      syncExpensesTask,
      syncPurchasesTask,
      syncShrinkageTask
    ]);
  } catch (syncErr: any) {
    // Record failed date in cloud_pending_sync_dates queue so it's guaranteed to be retried
    try {
      await enqueuePendingSyncDate(db, closingDate);
    } catch { /* non-critical */ }
    throw syncErr;
  }

  try {
    const existingPending = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'"
    );
    if (existingPending?.value) {
      const remainingDates = existingPending.value.split(",").filter(d => d && d !== closingDate);
      await upsertAppMeta(db, "cloud_pending_sync_dates", remainingDates.join(","));
    }
  } catch { /* non-critical cleanup */ }

  if (!options?.deferLastSync) {
    await markCloudSyncCompleted(db, storeId);
  }
}

export async function inviteMember(db: SQLiteDatabase, email: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Supabase client not found.");
  // Note: inviting relies on auth.admin in full supabase, or just redirecting to a signup link.
  throw new Error("Invite flow is to be implemented on the web dashboard settings.");
}

export async function updateCloudPassword(newPassword: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Cloud not configured in .env variables.");

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) {
    throw new Error("You must be logged into the cloud dashboard to change your password.");
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword
  });

  if (updateError) {
    throw new Error(`Failed to update password: ${updateError.message}`);
  }
}

export async function getCloudStatus(db: SQLiteDatabase) {
  const storeRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='store_id'");
  const emailRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_owner_email'");
  const syncRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_last_sync'");
  const pendingRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'");
  const pendingDates = pendingRow?.value ? pendingRow.value.split(',').filter(Boolean) : [];

  // Preserve the persisted store link and sync metadata across offline sessions / token-refresh failures;
  // explicit Sign Out in Settings clears store_id, cloud_owner_email, and cloud_last_sync.
  return {
    registered: !!storeRow?.value,
    storeId: storeRow?.value || "",
    email: emailRow?.value || "",
    lastSyncDate: syncRow?.value || "",
    pendingSyncCount: pendingDates.length
  };
}

export async function syncUnclosedDays(db: SQLiteDatabase) {
  try {
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    // Find all dates with transactions that haven't been closed yet
    const unclosedDates = await db.getAllAsync<{ sale_date: string }>(`
      SELECT DISTINCT sale_date 
      FROM transactions 
      WHERE sale_date NOT IN (SELECT closing_date FROM daily_closings)
    `);

    for (const row of unclosedDates) {
      if (row.sale_date) {
        console.log(`[cloudSync] Syncing unclosed/live sales for ${row.sale_date}`);
        await syncClosingData(db, row.sale_date).catch(e => 
          console.warn(`[cloudSync] Failed to sync unclosed day ${row.sale_date}:`, e)
        );
      }
    }
  } catch (err) {
    console.warn("[cloudSync] Error in syncUnclosedDays:", err);
  }
}

/**
 * Detects all dates with new or modified transactions, expenses, purchases, shrinkage,
 * unclosed trading days, or pending sync queue entries since the last successful sync.
 */
export async function getDirtyOrPendingDates(db: SQLiteDatabase): Promise<string[]> {
  const syncRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_last_sync'");
  const lastSync = syncRow?.value || "1970-01-01T00:00:00.000Z";

  // 1. Pending failed dates from previous attempts
  const pendingRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM app_meta WHERE key='cloud_pending_sync_dates'");
  const pendingDates = pendingRow?.value ? pendingRow.value.split(',').filter(Boolean) : [];

  // 2. Unclosed days with transactions
  const unclosedDatesRes = await db.getAllAsync<{ sale_date: string }>(`
    SELECT DISTINCT sale_date 
    FROM transactions 
    WHERE sale_date NOT IN (SELECT closing_date FROM daily_closings)
  `);
  const unclosedDates = unclosedDatesRes.map(r => r.sale_date).filter(Boolean);

  // 3. Dates with activity modified after lastSync
  const modifiedDatesRes = await db.getAllAsync<{ d: string }>(`
    SELECT d FROM (
      SELECT DISTINCT sale_date as d FROM transactions WHERE (updated_at > ? OR created_at > ?) AND sale_date IS NOT NULL
      UNION
      SELECT DISTINCT expense_date as d FROM expenses WHERE (updated_at > ? OR created_at > ?) AND expense_date IS NOT NULL
      UNION
      SELECT DISTINCT purchase_date as d FROM purchases WHERE (updated_at > ? OR created_at > ?) AND purchase_date IS NOT NULL
      UNION
      SELECT DISTINCT closing_date as d FROM daily_closings WHERE (closed_at > ?) AND closing_date IS NOT NULL
      UNION
      SELECT DISTINCT date(datetime, 'localtime') as d FROM utang_payments WHERE (created_at > ? OR datetime > ?) AND datetime IS NOT NULL
      UNION
      SELECT DISTINCT date(datetime, 'localtime') as d FROM shrinkage_logs WHERE (created_at > ? OR datetime > ?) AND datetime IS NOT NULL
    ) WHERE d IS NOT NULL
  `, [lastSync, lastSync, lastSync, lastSync, lastSync, lastSync, lastSync, lastSync, lastSync, lastSync, lastSync]);

  const modifiedDates = modifiedDatesRes.map(r => r.d).filter(Boolean);

  // If brand new or no activity found, return today as fallback
  const combined = Array.from(new Set([...pendingDates, ...unclosedDates, ...modifiedDates])).sort();
  if (combined.length === 0) {
    const d = new Date();
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return [`${y}-${mo}-${day}`];
  }
  return combined;
}

/**
 * Extracts ALL unique dates with activity across all time.
 */
export async function getAllActiveDates(db: SQLiteDatabase): Promise<string[]> {
  const datesRes = await db.getAllAsync<{ d: string }>(`
    SELECT d FROM (
      SELECT DISTINCT sale_date as d FROM transactions WHERE sale_date IS NOT NULL
      UNION
      SELECT DISTINCT expense_date as d FROM expenses WHERE expense_date IS NOT NULL
      UNION
      SELECT DISTINCT purchase_date as d FROM purchases WHERE purchase_date IS NOT NULL
      UNION
      SELECT DISTINCT date(datetime, 'localtime') as d FROM utang_payments WHERE datetime IS NOT NULL
      UNION
      SELECT DISTINCT closing_date as d FROM daily_closings WHERE closing_date IS NOT NULL
      UNION
      SELECT DISTINCT date(datetime, 'localtime') as d FROM shrinkage_logs WHERE datetime IS NOT NULL
    ) WHERE d IS NOT NULL ORDER BY d ASC
  `);
  const all = Array.from(new Set(datesRes.map(r => r.d).filter(Boolean)));
  if (all.length === 0) {
    const d = new Date();
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return [`${y}-${mo}-${day}`];
  }
  return all;
}
