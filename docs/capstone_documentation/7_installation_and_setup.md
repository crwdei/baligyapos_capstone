# Chapter 9: Deployment and Installation Protocol

This guide covers provisioning the Supabase cloud database, building the Android mobile app APK, setting up receipt printing, and deploying the administrative web dashboard.

---

## 1. Environment Prerequisites

### 1.1 Development Hardware & OS Requirements
* **Operating System:** Windows 10/11, macOS, or Linux.
* **Node.js:** v18.x or v20.x LTS.
* **Java Development Kit (JDK):** JDK 17 (Required for Expo Android native builds).
* **Android Studio:** Electric Eel or newer (Includes Android SDK Platform 34 and Build Tools).
* **EAS CLI:** Installed globally (`npm install -g eas-cli`).

### 1.2 Target Deployment Hardware
* **POS Terminal:** Android smartphone (Android 9.0 / API Level 28 or higher; minimum 3GB RAM recommended for local AI).
* **Receipt Printer:** 58mm or 80mm ESC/POS Bluetooth thermal printer supported by the Android Print Service. The app generates print-ready receipts using `expo-print`.
* **Web Dashboard Client:** Any modern web browser (Chrome, Firefox, Edge, Safari).

---

## 2. Cloud Infrastructure Setup (Supabase)

1. **Create Supabase Project:**
   * Sign in to [Supabase](https://supabase.com).
   * Create a new project named `baligya-pos-cloud` and select a deployment region (e.g., `ap-southeast-1` Singapore).

2. **Execute Database DDL Scripts:**
   * Open the **SQL Editor** in the Supabase dashboard.
   * Run the core schema script below to create tables, indexes, and initial Row Level Security policies.
   * Run `docs/cloud_products_setup.sql` to create the `cloud_products` catalog mirror table.
   * Run `docs/supabase_storage_setup.sql` to create the private `pos_backups` storage bucket and access policies.

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Stores Table
CREATE TABLE stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_code TEXT UNIQUE NOT NULL,
    store_name TEXT NOT NULL,
    business_address TEXT,
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    last_synced_at TIMESTAMPTZ,
    license_expiry_date TIMESTAMPTZ,
    archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Store Members Table
CREATE TABLE store_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner','viewer')),
    email TEXT,
    full_name TEXT,
    invited_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (store_id, user_id)
);

-- 3. Daily Summaries Table (Aggregated daily financial totals)
CREATE TABLE daily_summaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    closing_date DATE NOT NULL,
    total_sales_cents BIGINT NOT NULL DEFAULT 0,
    total_cash_cents BIGINT NOT NULL DEFAULT 0,
    total_cashless_cents BIGINT NOT NULL DEFAULT 0,
    total_utang_cents BIGINT NOT NULL DEFAULT 0,
    total_discount_cents BIGINT NOT NULL DEFAULT 0,
    total_vat_exempt_cents BIGINT NOT NULL DEFAULT 0,
    transaction_count INT NOT NULL DEFAULT 0,
    void_count INT NOT NULL DEFAULT 0,
    opening_float_cents BIGINT NOT NULL DEFAULT 0,
    expected_cash_cents BIGINT NOT NULL DEFAULT 0,
    actual_cash_cents BIGINT NOT NULL DEFAULT 0,
    difference_cents BIGINT NOT NULL DEFAULT 0,
    utang_payments_cents BIGINT NOT NULL DEFAULT 0,
    utang_payments_cashless_cents BIGINT NOT NULL DEFAULT 0,
    total_expenses_cents BIGINT NOT NULL DEFAULT 0,
    total_purchases_cents BIGINT NOT NULL DEFAULT 0,
    total_shrinkage_cents BIGINT NOT NULL DEFAULT 0,
    net_profit_cents BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    synced_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (store_id, closing_date)
);

-- 4. Daily Top Products Table (Top 10 selling items per day)
CREATE TABLE daily_top_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    closing_date DATE NOT NULL,
    product_name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'pc',
    total_qty REAL NOT NULL DEFAULT 0,
    total_sales_cents BIGINT NOT NULL DEFAULT 0
);

-- 5. Utang Snapshots Table (Outstanding customer credit)
CREATE TABLE utang_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    snapshot_date DATE NOT NULL,
    customer_name TEXT NOT NULL,
    balance_cents BIGINT NOT NULL DEFAULT 0,
    UNIQUE (store_id, snapshot_date, customer_name)
);

-- 6. Cloud Expenses Table (Daily operating expenses)
CREATE TABLE cloud_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    expense_date DATE NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    amount_cents BIGINT NOT NULL
);

-- 7. Cloud Purchases (Kompra) Table (Inventory restocking logs)
CREATE TABLE cloud_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    purchase_date DATE NOT NULL,
    product_name TEXT NOT NULL,
    qty REAL NOT NULL,
    unit TEXT NOT NULL DEFAULT 'pc',
    cost_per_unit_cents BIGINT NOT NULL DEFAULT 0,
    other_costs_cents BIGINT NOT NULL DEFAULT 0,
    grand_total_cents BIGINT NOT NULL DEFAULT 0,
    supplier TEXT
);

-- 8. Cloud Shrinkage Table (Itemized stock losses: spoilage/damage/expiration)
CREATE TABLE cloud_shrinkage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES stores(id) ON DELETE CASCADE,
    shrinkage_date DATE NOT NULL,
    product_name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'pc',
    qty REAL NOT NULL DEFAULT 0,
    reason TEXT CHECK (reason IN ('DAMAGE','EXPIRED')),
    cost_per_unit_cents BIGINT NOT NULL DEFAULT 0,
    total_loss_cents BIGINT NOT NULL DEFAULT 0,
    note TEXT,
    datetime TIMESTAMPTZ DEFAULT now()
);

-- 9. BIR Counters (device-wipe recovery)
CREATE TABLE store_bir_counters (
    store_id UUID PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
    accumulated_grand_total_cents TEXT NOT NULL DEFAULT '0',
    global_receipt_counter TEXT NOT NULL DEFAULT '0',
    z_reading_counter TEXT NOT NULL DEFAULT '0',
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 10. Admin Audit Logs (Platform Monitoring & Diagnostics)
CREATE TABLE admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_email TEXT NOT NULL,
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Indexes for maximum query performance
CREATE INDEX idx_daily_summaries_store_date ON daily_summaries(store_id, closing_date);
CREATE INDEX idx_daily_top_products_store_date ON daily_top_products(store_id, closing_date);
CREATE INDEX idx_utang_snapshots_store_date ON utang_snapshots(store_id, snapshot_date);
CREATE INDEX idx_cloud_expenses_store_date ON cloud_expenses(store_id, expense_date);
CREATE INDEX idx_cloud_purchases_store_date ON cloud_purchases(store_id, purchase_date);
CREATE INDEX idx_cloud_shrinkage_store_date ON cloud_shrinkage(store_id, shrinkage_date);
CREATE INDEX idx_admin_audit_logs_created_at ON admin_audit_logs(created_at DESC);

-- ═══ Enable RLS on ALL tables ═══
ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_top_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE utang_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_shrinkage ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_bir_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- ═══ SELECT policies (members see their own store) ═══
CREATE POLICY "members_select_stores" ON stores
  FOR SELECT USING (id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_memberships" ON store_members
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "members_select_summaries" ON daily_summaries
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_top_products" ON daily_top_products
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_utang" ON utang_snapshots
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_expenses" ON cloud_expenses
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_purchases" ON cloud_purchases
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_shrinkage" ON cloud_shrinkage
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

CREATE POLICY "members_select_bir" ON store_bir_counters
  FOR SELECT USING (store_id IN (SELECT store_id FROM store_members WHERE user_id = auth.uid()));

-- ═══ Owner write policies (owner_id on stores table) ═══
CREATE POLICY "owner_manage_store" ON stores
  FOR ALL USING (owner_id = auth.uid());

CREATE POLICY "owner_manage_members" ON store_members
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_summaries" ON daily_summaries
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_top_products" ON daily_top_products
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_utang" ON utang_snapshots
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_expenses" ON cloud_expenses
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_purchases" ON cloud_purchases
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_write_shrinkage" ON cloud_shrinkage
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));

CREATE POLICY "owner_manage_bir" ON store_bir_counters
  FOR ALL USING (store_id IN (SELECT id FROM stores WHERE owner_id = auth.uid()));
```

### 2.1 Production RLS Policies and Notes
In production, access is scoped using two helper functions: `get_my_store_ids()` (stores the caller belongs to) and `get_my_owned_store_ids()` (stores where the caller is an owner). Cloud tables enforce membership-scoped access for read operations, with ownership checks on writes. Multi-store members see only data for stores they belong to.

A security migration was applied to prevent unauthorized member enrollment: the initial self-insert policy on `store_members` was replaced with an ownership-verified INSERT policy (`docs/migrations/001_fix_store_members_insert_policy.sql`).

3. **Retrieve Project API Keys:**
   * Go to **Project Settings** -> **API**.
   * Copy the **Project URL** and the **`anon` public API key**.

---

## 3. Mobile POS Application Setup (`baligya-pos-offline`)

### 3.1 Local Environment Configuration
1. Navigate into the mobile POS app folder:
   ```bash
   cd baligya-pos-offline  # or remain in repository root if already cloned
   npm install
   ```
2. Create a `.env` file in the root folder:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

### 3.2 Compiling the Android APK
1. Log into your Expo account:
   ```bash
   eas login
   ```
2. Configure Expo Application Services:
   ```bash
   eas build:configure
   ```
3. Run the production Android build command (configured for standalone APK distribution):
   ```bash
   eas build -p android --profile production
   ```
   *Alternative (Local Offline Compilation via Gradle):*
   ```bash
   npm run build:android
   ```
4. Collect the generated `.apk` binary file (`android/app/build/outputs/apk/release/app-release.apk` for local builds).

### 3.3 Device Installation & Bluetooth Pairing
1. **Enable Developer Options:** On the target Android phone, go to **Settings -> About Phone**, tap **Build Number** 7 times, and enable **USB Debugging**.
2. **Sideload APK:** Transfer the `.apk` file to the phone and install it via the Android File Manager.
3. **Pair Bluetooth Printer:**
   * Power on the 58mm/80mm thermal printer.
   * Pair the printer in Android **Settings -> Bluetooth** (Default PIN: `0000` or `1234`).
   * Verify the printer appears in the **Android Default Print Service** (**Settings -> Printing -> Default Print Service**), as receipt printing routes through the system print dialog.
   * Open the **Baligya POS App**, complete a checkout, and tap **Print** to send the job to the paired printer.

---

## 4. Web Dashboard Setup (`baligya-dashboard`)
The web dashboard is maintained in its own repository (`baligya-dashboard`).

### 4.1 Local Development
1. Clone and navigate into the dashboard repository directory:
   ```bash
   cd baligya-dashboard
   npm install
   ```
2. Create a `.env.local` file:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   RESEND_API_KEY=re_your_resend_api_key
   ADMIN_DEV_PASSCODE=your_dev_admin_passcode
   PLATFORM_ADMIN_EMAILS=admin@example.com
   ```
3. Launch the development server:
   ```bash
   npm run dev
   ```
   Access the dashboard at `http://localhost:3000`.

### 4.2 Production Deployment via Vercel
1. Push `baligya-dashboard` to GitHub.
2. Log into [Vercel](https://vercel.com) and click **Add New -> Project**.
3. Import the GitHub repository.
4. Add the environment variables (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`), plus the server-side variables used by the route handlers: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `ADMIN_DEV_PASSCODE`, and optionally `PLATFORM_ADMIN_EMAILS` (comma-separated emails permitted to view platform-wide admin diagnostics).
5. Click **Deploy**. Vercel will host the dashboard live.
