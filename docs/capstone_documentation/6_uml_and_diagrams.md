# Chapter 8: System Diagrams and Data Flow

This document details the system architecture, entity relationships, data flow, and execution sequences for Baligya POS. The diagrams cover the offline Android node, local SQLite persistence, cloud sync pathways, and the Next.js web dashboard.

---

## 1. System Architecture Diagram (Hybrid Offline/Cloud)

```mermaid
graph TD
    subgraph Offline Environment (Android Smartphone)
        MainApp[("Baligya POS App\n(React Native + Expo)")]
        LocalDB[(Local SQLite DB\nWAL Mode)]
        PrintPipeline[[Android Print Pipeline\n(expo-print / expo-sharing)\n58mm / 80mm Receipt Formats]]
        
        MainApp <-->|Read / Write| LocalDB
        MainApp -->|"Render Receipt PDF & Print / Share"| PrintPipeline
    end

    subgraph Backend as a Service (Cloud Infrastructure)
        SupabaseDB[(Supabase PostgreSQL)]
        SupabaseAuth[(Supabase Auth)]
        SupabaseStorage[(Supabase Storage\npos_backups)]
    end

    subgraph Web Administration Environment
        WebDashboard["Admin Web Dashboard\n(Next.js 15 App Router)"]
    end

    MainApp -- "1. Authenticate Owner" --> SupabaseAuth
    MainApp -- "2. Upsert Daily Sync Payload" --> SupabaseDB
    MainApp -- "3. Upload Encrypted DB Backup" --> SupabaseStorage
    
    WebDashboard -- "1. Authenticate Admin" --> SupabaseAuth
    WebDashboard -- "2. Fetch Analytics & Manage Store Config" --> SupabaseDB
    WebDashboard -- "3. Download DB Backups" --> SupabaseStorage
```

---

## 2. Local Database ERD (SQLite - Primary POS Node)

```mermaid
erDiagram
    PRODUCTS ||--o{ TRANSACTION_ITEMS : "included in"
    PRODUCTS ||--o{ INVENTORY_MOVEMENTS : "tracks changes"
    PRODUCTS ||--o{ PURCHASES : "restocked via"
    PRODUCTS ||--o{ SHRINKAGE_LOGS : "written off via"
    PRODUCTS ||--o{ INVENTORY_SNAPSHOTS : "snapshotted in"

    TRANSACTIONS ||--o{ TRANSACTION_ITEMS : contains
    TRANSACTIONS ||--o{ INVENTORY_MOVEMENTS : triggers
    TRANSACTIONS ||--o{ UTANG_PAYMENTS : "repaid in"

    DAILY_CLOSINGS ||--o{ EXPENSES : logs

    CUSTOMERS ||--o{ TRANSACTIONS : "incurs credit"
    CUSTOMERS ||--o{ UTANG_PAYMENTS : "makes payments"

    PRODUCTS {
        integer id PK
        text name
        text barcode UK
        text pricing_mode
        integer selling_price_cents
        real current_stock
    }

    TRANSACTIONS {
        integer id PK
        integer customer_id FK
        text receipt_no UK
        text datetime
        text payment_type
        integer total_cents
        integer vat_amount_cents
        text status
    }

    TRANSACTION_ITEMS {
        integer id PK
        integer transaction_id FK
        integer product_id FK
        text product_name_snapshot
        real qty
        integer line_total_cents
    }

    INVENTORY_MOVEMENTS {
        integer id PK
        integer product_id FK
        text type
        real qty_delta
        integer ref_transaction_id FK
        text note
        text datetime
        text created_at
    }

    DAILY_CLOSINGS {
        integer id PK
        text closing_date UK
        integer total_sales_cents
        integer expected_cash_cents
        integer actual_cash_cents
        integer difference_cents
    }

    CUSTOMERS {
        integer id PK
        text name UK
        integer balance_cents
    }

    UTANG_PAYMENTS {
        integer id PK
        integer customer_id FK
        integer transaction_id FK
        integer amount_cents
        text datetime
    }

    EXPENSES {
        integer id PK
        integer amount_cents
        text category
        text expense_date
        integer closing_id FK
    }

    PURCHASES {
        integer id PK
        integer product_id FK
        text product_name
        real qty
        integer grand_total_cents
        text purchase_date
    }

    SHRINKAGE_LOGS {
        integer id PK
        integer product_id FK
        real qty
        text reason "DAMAGE | EXPIRED"
        integer total_loss_cents
        text datetime
    }

    INVENTORY_SNAPSHOTS {
        integer id PK
        integer product_id FK
        real stock_at_snapshot
        text snapshot_date
    }

    AUDIT_LOGS {
        integer id PK
        text event_type
        text actor
        text details
        text created_at
    }
```

---

## 3. Cloud Database ERD (Supabase - Web Reporting Node)

```mermaid
erDiagram
    STORES ||--o{ STORE_MEMBERS : has
    STORES ||--o{ DAILY_SUMMARIES : "aggregates"
    STORES ||--o{ DAILY_TOP_PRODUCTS : "tracks"
    STORES ||--o{ UTANG_SNAPSHOTS : "snapshots"
    STORES ||--o{ CLOUD_EXPENSES : logs
    STORES ||--o{ CLOUD_PURCHASES : logs
    STORES ||--o{ CLOUD_SHRINKAGE : logs
    STORES ||--o{ CLOUD_PRODUCTS : "catalog mirror"
    STORES ||--|| STORE_BIR_COUNTERS : "backs up"
    STORES ||--o{ ADMIN_AUDIT_LOGS : "monitored by"

    STORES {
        uuid id PK
        text store_code UK
        text store_name
        uuid owner_id
        timestamptz last_synced_at
        timestamptz license_expiry_date
        boolean archived
    }

    STORE_MEMBERS {
        uuid id PK
        uuid store_id FK
        uuid user_id
        text role
        text email
        text full_name
    }

    DAILY_SUMMARIES {
        uuid id PK
        uuid store_id FK
        date closing_date
        bigint total_sales_cents
        bigint total_cash_cents
        bigint total_utang_cents
        bigint net_profit_cents "Computed"
        timestamptz created_at
        timestamptz updated_at
    }

    DAILY_TOP_PRODUCTS {
        uuid id PK
        uuid store_id FK
        date closing_date
        text product_name
        real total_qty
        bigint total_sales_cents
    }

    UTANG_SNAPSHOTS {
        uuid id PK
        uuid store_id FK
        date snapshot_date
        text customer_name
        bigint balance_cents
    }

    CLOUD_EXPENSES {
        uuid id PK
        uuid store_id FK
        date expense_date
        bigint amount_cents
        text category
    }

    CLOUD_PURCHASES {
        uuid id PK
        uuid store_id FK
        date purchase_date
        text product_name
        bigint grand_total_cents
    }

    CLOUD_SHRINKAGE {
        uuid id PK
        uuid store_id FK
        date shrinkage_date
        text product_name
        text reason "DAMAGE | EXPIRED"
        bigint total_loss_cents
    }

    CLOUD_PRODUCTS {
        uuid id PK
        uuid store_id FK
        text product_id
        text name
        numeric current_stock
        integer is_on_sale
        bigint sale_price_cents
        timestamptz updated_at
    }

    STORE_BIR_COUNTERS {
        uuid store_id PK, FK
        text accumulated_grand_total_cents
        text global_receipt_counter
        text z_reading_counter
    }

    ADMIN_AUDIT_LOGS {
        uuid id PK
        text action
        text actor_email
        uuid target_store_id
        jsonb metadata
        timestamptz created_at
    }
```

---

## 4. Data Flow Diagram (Level 1) - Daily Closing & Cloud Sync

```mermaid
flowchart LR
    Owner([Store Owner])
    POS[Main POS App]
    LocalSQLite[(Local SQLite DB)]
    SupabaseDB[(Supabase Cloud DB)]
    Dashboard[Next.js Web Dashboard]

    Owner -- "1. Finalizes Daily Closing" --> POS
    POS -- "2. Aggregates Local Transactions" --> LocalSQLite
    LocalSQLite -- "3. Returns Daily Totals" --> POS
    POS -- "4. Saves Closing Record" --> LocalSQLite
    
    POS -- "5. Upserts Daily Closing Payloads (Summaries, Products, Utang, Expenses, Kompra, Shrinkage)" --> SupabaseDB
    SupabaseDB -- "6. Confirms Save; POS Updates Local & Cloud last_synced_at" --> POS
    
    Dashboard -- "7. Queries Cloud Metrics" --> SupabaseDB
    SupabaseDB -- "8. Renders Financial Charts & Analytics" --> Dashboard
```

---

## 5. Sequence Diagrams

### 5.1 Offline Ed25519 License Verification

```mermaid
sequenceDiagram
    participant Owner as Store Owner
    participant POS as React Native App (activate.tsx)
    participant Engine as licenseService / TweetNaCl
    participant SQLite as Local App Meta (SQLite)

    Owner->>POS: Pastes Signed Token String ("SARIPOS1.<payload>.<sig>")
    POS->>Engine: activateOrExtendLicense(db, tokenString)
    Engine->>Engine: Decode Base64 Payload & Detached Signature
    Engine->>Engine: Verify Signature using Hardcoded Ed25519 Public Key
    alt Signature Cryptographically Invalid
        Engine-->>POS: Throw "Invalid license token signature"
        POS-->>Owner: Display Error: "Invalid License Signature"
    else Signature Valid
        Engine->>Engine: Compare token deviceId against Hardware Device UUID
        alt Device UUID Mismatch
            Engine-->>POS: Throw "This license key is for another device"
            POS-->>Owner: Display Error: "Device Mismatch"
        else Device Matched
            Engine->>SQLite: UPDATE app_meta SET is_activated='1', license_expiry_date=...
            SQLite-->>Engine: Confirm Saved
            Engine-->>POS: Return Success
            POS-->>Owner: Display "Activation Successful" & Redirect to Home
        end
    end
```

### 5.2 Cloud Store Registration and Account Association (Online)

```mermaid
sequenceDiagram
    participant Owner as Store Owner
    participant POS as React Native App (settings.tsx)
    participant SyncSvc as cloudSyncService
    participant SupaAuth as Supabase Auth
    participant SupaDB as Supabase PostgreSQL

    Owner->>POS: Enters Email, Password, & Store Name
    POS->>SyncSvc: registerStoreWithCredentials(email, password, storeName)
    SyncSvc->>SupaAuth: supabase.auth.signUp({ email, password })
    SupaAuth-->>SyncSvc: Return User Session & user.id
    SyncSvc->>SyncSvc: Generate store_code ("STORE-XXXXXX")
    SyncSvc->>SupaDB: INSERT INTO stores (store_code, store_name, owner_id)
    SupaDB-->>SyncSvc: Return store record (uuid id)
    SyncSvc->>SupaDB: INSERT INTO store_members (store_id, user_id, role='owner')
    SupaDB-->>SyncSvc: Confirm Member Insertion
    SyncSvc->>POS: Save store_id & credentials to local app_meta
    POS-->>Owner: Display "Cloud Connected: STORE-XXXXXX"
```

### 5.3 Core POS Offline Transaction and Checkout

```mermaid
sequenceDiagram
    autonumber
    actor Cashier as Cashier / Merchant
    participant UI as POS Cart UI (app/pos/index.tsx)
    participant Engine as Cart & Pricing Engine (posTypes.ts)
    participant DB as Local SQLite DB (expo-sqlite WAL)
    participant Receipt as Print Pipeline (receiptPrinter.ts)

    Cashier->>UI: Selects products or scans barcodes
    UI->>DB: SELECT id, name, price_cents, wholesale_price_cents, wholesale_min_qty, current_stock FROM products
    DB-->>UI: Return product inventory records
    UI->>Engine: addItemToCart(product, quantity)
    
    Engine->>Engine: Check wholesale_min_qty threshold
    alt Quantity >= wholesale_min_qty
        Engine->>Engine: Apply wholesale tier price
    else Quantity < wholesale_min_qty
        Engine->>Engine: Apply regular retail price
    end
    Engine-->>UI: Update cart state with line item totals

    Cashier->>UI: Selects payment method (Cash or Utang / Credit)
    opt Senior Citizen / PWD Discount Applied
        Cashier->>UI: Toggle SC/PWD discount, enter Name & ID Number
        UI->>Engine: applySpecialDiscount(cart, idNumber)
        Engine->>Engine: Strip 12% VAT (Vatable Sales = Net / 1.12)
        Engine->>Engine: Deduct 20% discount from net amount
        Engine-->>UI: Update cart totals (Vatable, VAT-Exempt, 20% Discount, Final Balance)
    end

    Cashier->>UI: Confirms payment and taps "Checkout"
    UI->>DB: BEGIN TRANSACTION (Atomic Sales Commit)
    
    DB->>DB: INSERT INTO sales (total_cents, discount_cents, payment_type, customer_id, vat_exempt_cents, vat_cents, is_void)
    DB->>DB: INSERT INTO sale_items (sale_id, product_id, qty, unit_price_cents, line_total_cents)
    DB->>DB: UPDATE products SET current_stock = current_stock - qty WHERE id = product_id
    DB->>DB: INSERT INTO inventory_movements (product_id, movement_type='SALE', qty_delta=-qty, ref_id=sale_id)
    
    opt Payment Method is Customer Debt (Utang)
        DB->>DB: INSERT INTO utang_ledger (customer_id, sale_id, debit_cents, credit_cents=0, balance_after)
        DB->>DB: UPDATE customers SET current_debt_cents = current_debt_cents + balance_cents WHERE id = customer_id
    end
    
    DB->>UI: COMMIT TRANSACTION (SQLite WAL flush)
    UI-->>Cashier: Display sale success confirmation & modal

    opt Cashier selects Print / Share Receipt
        UI->>Receipt: buildReceiptPayload(sale_id, store_profile)
        Receipt->>Receipt: Format HTML with 58mm/80mm ESC-POS styles
        Receipt->>Receipt: Render document via expo-print
        Receipt-->>Cashier: Hardware print spooler dispatch / PDF share sheet
    end
```

#### Explanatory Narrative: POS Transaction Flow
This diagram models the execution path of an in-store transaction in Baligya POS. 
1. **Catalog Query & Tier Pricing:** When the cashier adds items to the cart, the system queries the embedded SQLite database. The pricing engine evaluates item quantity against `wholesale_min_qty`, automatically applying tier discounts when thresholds are satisfied.
2. **Statutory Tax Exemptions:** For Senior Citizen and PWD sales, the engine removes the 12% Value Added Tax on vatable goods before applying the statutory 20% discount. The customer's identification number is recorded for tax audit logs.
3. **Atomic Sales Commit:** An explicit transaction (`BEGIN TRANSACTION` to `COMMIT`) locks write operations in SQLite WAL mode. In one atomic step, it writes the master `sales` row, itemized `sale_items`, inventory balance reductions, audit movements, and any customer credit additions.
4. **Receipt Generation:** Upon transaction commit, the thermal receipt builder generates a 58mm or 80mm format and dispatches it directly to the Android print spooler.

---

### 5.4 Daily Closing Cash Reconciliation and Cloud Sync

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Store Owner
    participant ClosingUI as Closing Screen (app/closing/[id].tsx)
    participant LocalDB as Local SQLite DB (expo-sqlite)
    participant SyncService as Cloud Sync Engine (cloudSyncService.ts)
    participant SupaAuth as Supabase Auth Service
    participant SupaDB as Supabase PostgreSQL Database

    Owner->>ClosingUI: Opens Daily Closing tab
    ClosingUI->>LocalDB: Query day's sales, cash collections, utang, expenses, and returns
    LocalDB-->>ClosingUI: Return calculated expected cash in drawer
    
    Owner->>ClosingUI: Enters physical cash count and notes
    Owner->>ClosingUI: Inputs Owner PIN and taps "Confirm Daily Closing"
    
    ClosingUI->>LocalDB: Verify hashed PIN against app_meta
    alt PIN Invalid
        ClosingUI-->>Owner: Display "Incorrect PIN" error
    else PIN Verified
        ClosingUI->>LocalDB: INSERT INTO daily_closings (closing_date, expected_cash, actual_cash, variance, net_sales, closed_at)
        LocalDB-->>ClosingUI: Confirm closing record saved
        ClosingUI-->>Owner: Display Closing Summary Dialog
        
        ClosingUI->>SyncService: triggerBackgroundSync(closingDate)
        SyncService->>LocalDB: Check cloud credentials in app_meta (store_id, session_token)
        
        alt Cloud Sync Not Configured or Device Offline
            SyncService->>LocalDB: Append closingDate to app_meta (cloud_pending_sync_dates)
            SyncService-->>ClosingUI: Terminate silently without interrupting user
        else Cloud Sync Configured and Online
            SyncService->>SupaAuth: Validate active session (refresh JWT if expired)
            SupaAuth-->>SyncService: Valid Session Confirmed
            
            SyncService->>LocalDB: Compile closing summary payload (sales, top 10 products, expenses, debts)
            LocalDB-->>SyncService: Payload JSON assembled
            
            SyncService->>SupaDB: UPSERT INTO daily_summaries (store_id, closing_date, total_sales_cents, ...)
            SyncService->>SupaDB: UPSERT INTO daily_top_products (store_id, closing_date, ...)
            SyncService->>SupaDB: UPSERT INTO cloud_expenses (store_id, date, amount_cents, ...)
            SyncService->>SupaDB: UPSERT INTO utang_snapshots (store_id, date, balance_cents, ...)
            
            alt Supabase Network Error During Upload
                SupaDB-->>SyncService: HTTP Timeout / Network Disconnect
                SyncService->>LocalDB: Append closingDate to app_meta (cloud_pending_sync_dates)
            else Upload Completed Successfully
                SupaDB-->>SyncService: HTTP 200 OK (Row confirmations)
                SyncService->>LocalDB: UPDATE app_meta SET last_synced_at = CURRENT_TIMESTAMP
                SyncService->>LocalDB: Remove closingDate from cloud_pending_sync_dates
            end
        end
    end
```

#### Explanatory Narrative: Daily Closing and Cloud Sync Flow
1. **Cash Reconciliation:** The store owner opens the daily closing module. SQLite aggregates day sales, collections, and expenses to display expected drawer cash. The merchant inputs the physical cash count to calculate cash variance.
2. **Owner PIN Verification:** Hashed PIN verification in `app_meta` prevents unauthorized closing commits.
3. **Closing Commit:** The closing summary is saved to local SQLite `daily_closings`.
4. **Resilient Background Synchronization:** The system checks cloud credentials and network connectivity. When connected, it upserts summarized metrics to Supabase PostgreSQL without blocking the UI. If offline, the date is queued in `cloud_pending_sync_dates` and retried automatically during the next session.

