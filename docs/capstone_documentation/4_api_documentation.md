# Chapter 7: API and Integration Specifications

## 7.1 Backend-as-a-Service (BaaS) Overview
Baligya POS integrates directly with Supabase rather than maintaining a custom REST backend. Both the React Native mobile app and the Next.js web dashboard query Supabase PostgreSQL and authentication endpoints using `@supabase/supabase-js`.

## 7.2 Authentication and Authorization
* **Provider:** Supabase Auth
* **Method:** Email & Password (`signInWithPassword`, `signUp`)
* **Session Management:** Supabase manages JWT session tokens directly on the client.

## 7.3 Data Synchronization Operations

### 7.3.1 Daily Summary Upsertion Payload
Instead of streaming individual checkout receipts over mobile data, the POS computes daily totals locally and syncs an aggregated summary record.
* **Method:** `supabase.from('daily_summaries').upsert(payload, { onConflict: 'store_id, closing_date' })`
* **Idempotency Guarantee:** Upserting on the composite key (`store_id`, `closing_date`) ensures that retried network requests update existing records without creating duplicates.
* **Exact JSON Payload Structure:**
```json
{
  "store_id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "closing_date": "2026-08-18",
  "total_sales_cents": 1500000,
  "total_cash_cents": 1200000,
  "total_cashless_cents": 200000,
  "total_utang_cents": 100000,
  "total_discount_cents": 5000,
  "total_vat_exempt_cents": 0,
  "transaction_count": 45,
  "void_count": 1,
  "opening_float_cents": 50000,
  "expected_cash_cents": 1250000,
  "actual_cash_cents": 1250000,
  "difference_cents": 0,
  "utang_payments_cents": 15000,
  "utang_payments_cashless_cents": 0,
  "total_expenses_cents": 300000,
  "total_purchases_cents": 500000,
  "total_shrinkage_cents": 0,
  "net_profit_cents": 700000
}
```

### 7.3.2 Top Products Synchronization
The POS uploads the top 10 selling products for the closing date, replacing any previous records for that date.
* **Method:** 
  1. `supabase.from('daily_top_products').delete().match({ store_id, closing_date })`
  2. `supabase.from('daily_top_products').insert(payload)`
* **Exact JSON Payload Structure (Array):**
```json
[
  {
    "store_id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
    "closing_date": "2026-08-18",
    "product_name": "Coca-Cola 1.5L",
    "unit": "pc",
    "total_qty": 15,
    "total_sales_cents": 120000
  },
  {
    "store_id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
    "closing_date": "2026-08-18",
    "product_name": "Pancit Canton",
    "unit": "pack",
    "total_qty": 30,
    "total_sales_cents": 60000
  }
]
```

### 7.3.3 Expenses, Purchases (Kompra), Utang Snapshots & Shrinkage
Expenses, purchases (kompra), customer credit snapshots (utang), and shrinkage logs sync using a wipe-and-replace strategy per day: records matching `{ store_id, date }` are deleted, then new records are inserted in batches of 50 rows:
* `cloud_expenses` — matched on `{ store_id, expense_date }`
* `cloud_purchases` — matched on `{ store_id, purchase_date }`
* `utang_snapshots` — matched on `{ store_id, snapshot_date }` (all customers with `balance_cents > 0`)
* `cloud_shrinkage` — matched on `{ store_id, shrinkage_date }`
* **Expense JSON Payload Structure:**
```json
{
  "store_id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "expense_date": "2026-08-18",
  "category": "Utilities",
  "description": "Electric Bill",
  "amount_cents": 250000
}
```

### 7.3.4 Product Catalog Synchronization
The POS mirrors active products to `cloud_products` so the dashboard reflects current stock and pricing. Items are upserted in batches of 100 rows.
* **Method:** `supabase.from('cloud_products').upsert(chunk, { onConflict: 'store_id, product_id' })`

### 7.3.5 BIR Counter Backup
Running BIR counters are upserted after every sync session so they survive device loss or factory resets:
* **Method:** `supabase.from('store_bir_counters').upsert({ store_id, accumulated_grand_total_cents, global_receipt_counter, z_reading_counter, updated_at }, { onConflict: 'store_id' })`

### 7.3.6 Live Sync of Unclosed Days
In addition to manual closing syncs, `syncUnclosedDays()` identifies dates with completed sales that have not yet undergone end-of-day closing, and uploads temporary summary data so that cloud reports reflect current intraday trading.

## 7.4 Web Dashboard Retrieval
The web dashboard queries `daily_summaries`, `cloud_expenses`, and `cloud_purchases` directly through Supabase client libraries, filtered by `store_id` and date range, to render sales charts and financial tables.

## 7.5 Serverless API Routes & Resend Email Integration
The web dashboard uses Next.js serverless route handlers and the Resend API for store invitations and authentication emails:

### 7.5.1 Store Member Invitation (`POST /api/invite`)
* **Purpose:** Invites new or existing store partners and associates them with a store context.
* **Headers:** `Authorization: Bearer <session-token>`
* **Payload:** `{ "email": "user@example.com", "storeId": "d290f1ee-6c54-4b01-90e6-d701748f0851" }`
* **Flow & Protections:**
  1. Verifies the inviter's authenticated session and confirms owner privileges.
  2. Enforces a 60-second cooldown rate limit per target email.
  3. Resolves the verified `store_name` from PostgreSQL using `storeId`.
  4. Generates an invite link via Supabase Auth Admin API (`generateLink` / `signInWithOtp`).
  5. Dispatches a branded HTML email via `Resend` SDK containing store metadata.
  6. Inserts a pending record in `store_members` with `store_id` and `user_id`.

### 7.5.2 Magic Link Authentication (`POST /api/magic-link`)
* **Purpose:** Sends passwordless magic login links to registered store owners.
* **Payload:** `{ "email": "owner@example.com" }`
* **Flow:**
  1. Sanitizes user input (`email.trim().toLowerCase()`).
  2. Enforces anti-enumeration delay (`MIN_PROCESSING_TIME = 800ms`).
  3. Requests magic link token from Supabase Auth (`generateLink` type `magiclink`).
  4. Sends customized email containing action URL via `Resend`.

### 7.5.3 Store Members Directory (`GET /api/members?storeId=...`)
* **Purpose:** Lists all members of a store with enriched profile data (full name, email) resolved from Supabase Auth Admin.
* **Security:** Requires a valid `Authorization: Bearer <session-token>` header. When a service-role key is present (RLS bypass), the route manually verifies the caller's membership in `store_members` before returning data.

### 7.5.4 Profile Update (`POST /api/profile`)
* **Purpose:** Updates the authenticated user's display name in both Supabase Auth `user_metadata` and all associated `store_members` rows.
* **Payload:** `{ "name": "Juan Dela Cruz" }`
* **Security:** Validates the bearer session token; uses the admin client only after token verification.

### 7.5.5 Platform Admin Overview (`GET /api/admin/overview`)
* **Purpose:** Returns platform-wide diagnostics and metrics for the administrative monitoring view: total stores, global product/summary counts, active stores in the last 24 hours, storage bucket health, and per-store sync recency (products, summaries, BIR counters).
* **Security:** Access requires either a matching `x-dev-passcode` header (`ADMIN_DEV_PASSCODE` env var) used by the standalone Dev Admin page, or a valid Supabase session whose email appears in the `PLATFORM_ADMIN_EMAILS` allowlist env var. Requests from any other account receive `403 Forbidden`. Responses are rate-limited per caller identity. When available, the service-role key is used after authorization to bypass RLS for aggregate counts (`head: true`).

### 7.5.6 Store Member Revocation (`DELETE /api/members/[id]`)
* **Purpose:** Allows store owners to revoke a member's access from their store.
* **Headers:** `Authorization: Bearer <session-token>`
* **Parameters:** `id` (UUID of the `store_members` record to delete).
* **Protections:**
  1. Confirms the requester is an active `owner` of the member's store.
  2. Prevents a user from removing themselves (`targetMember.user_id === user.id`).
  3. Prevents deleting the sole remaining owner of the store.

### 7.5.7 Platform Admin Audit Logs (`GET /api/admin/audit-logs`)
* **Purpose:** Returns recent administrative audit records from `admin_audit_logs` (e.g., store renames, sync resets, member suspensions).
* **Security:** Gated by `x-dev-passcode` or `PLATFORM_ADMIN_EMAILS` session allowlist.

### 7.5.8 Platform Admin Store Management (`PATCH` & `DELETE /api/admin/stores/[id]`)
* **Purpose:** Administrative maintenance of registered stores.
* **Security:** Requires platform admin authorization.
* **Operations:**
  * `PATCH /api/admin/stores/[id]`: Payload `{ "action": "rename" | "reset_sync" | "archive", ... }`. Records mutation to `admin_audit_logs`.
  * `DELETE /api/admin/stores/[id]?confirmName=<store_name>`: Permanently removes a store and its child data, requiring explicit name confirmation to prevent accidental loss.

### 7.5.9 Platform Admin Member Management (`PATCH` & `DELETE /api/admin/stores/[id]/members/[memberId]`)
* **Purpose:** Administrative user moderation within specific store contexts.
* **Security:** Requires platform admin authorization.
* **Operations:**
  * `PATCH`: Suspends or unsuspends the user account via Supabase Auth Admin API (`ban_duration: '876600h'` or `'none'`).
  * `DELETE`: Removes the targeted member association from `store_members`.

