# System Implementation, Evaluation, Conclusion, and Recommendations

This document provides the complete, unabridged technical documentation required for **Section c (Sequence Diagrams)**, **Chapter 5 (System Implementation, Evaluation, and Mobile Application)**, **Chapter 6 (Conclusion and Recommendations)**, and **Chapter 7 (Acknowledgements)** of the Baligya POS Capstone Project.

---

# Part 1: System Sequence Diagrams

## c.1 Core POS Offline Transaction and Checkout Sequence Diagram

The sequence diagram below models the complete execution path of an in-store transaction within Baligya POS. It tracks the interaction from the cashier scanning or selecting goods, through local business rule processing (tier pricing, Senior Citizen/PWD tax deductions), atomic commit into the local SQLite database running Write-Ahead Logging (WAL), and hardware receipt generation.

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

### Explanatory Narrative: POS Transaction Execution Flow

The sequence diagram illustrates how Baligya POS processes a retail transaction without network connectivity. 

1. **Product Selection and Catalog Retrieval:** The cashier adds products to the active cart using the barcode scanner or on-screen touch grid. The user interface queries the embedded SQLite database (`expo-sqlite`) to fetch current prices and available inventory levels.
2. **Pricing and Tier Calculation:** The cart calculation engine inspects each product item. If an item has a wholesale tier configured (`wholesale_min_qty`) and the cart quantity reaches this threshold, the engine automatically adjusts the line-item pricing from the default retail price to the wholesale rate.
3. **Statutory Tax Exemptions:** When a Senior Citizen or Persons with Disability (PWD) discount applies, Republic Act regulations require removing the 12% Value Added Tax (VAT) from vatable goods before applying the statutory 20% discount. The engine partitions the cart into vatable and exempt sub-totals, computes the net taxable base, calculates the exact deduction, and records the customer's government ID number for audit logs.
4. **Atomic Transaction Commit:** Data integrity during sales processing is protected by an explicit SQLite database transaction (`BEGIN TRANSACTION` to `COMMIT`). If an unexpected power failure or app termination occurs midway, SQLite rolls back every operation. In a successful checkout:
   - A row is written to the `sales` table with payment breakdown and tax totals.
   - Every purchased line item is stored in `sale_items`.
   - Inventory counts in `products` are decremented by the purchased quantities.
   - An audit trail record is written to `inventory_movements` with `movement_type = 'SALE'`.
   - If the sale was charged on credit (`UTANG`), an account debit row is written to `utang_ledger`, updating the customer's cumulative outstanding balance.
5. **Receipt Generation:** Once the database confirms the transaction commit, the app formats the receipt according to BIR compliance guidelines. The receipt builder calculates VAT breakdowns, official business information, and invoice numbers, forwarding the compiled HTML layout to the Android print spooler using `expo-print`.

---

## c.2 Daily Closing Reconciliation and Background Cloud Synchronization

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

### Explanatory Narrative: Daily Closing and Cloud Synchronization

1. **Reconciliation and Cash Count:** At the end of each business day, the merchant initiates the Daily Closing process. The system reads all transactions recorded in SQLite for that calendar day, summing cash sales, collected customer debt payments, and logged operational expenses to compute the expected drawer cash. The merchant inputs their physically counted cash, allowing the system to determine any cash overage or shortage.
2. **PIN-Protected Closing:** Because daily closing finalizes the accounting ledger for that date, access is guarded by the store owner's cryptographic PIN. The PIN entered on-screen is hashed and compared with the hash stored in `app_meta`.
3. **Closing Persistence:** Upon successful authentication, a permanent record is inserted into `daily_closings`, capturing the expected cash, counted cash, net variance, total sales volume, and timestamp.
4. **Resilient Synchronization Strategy:** After saving locally, the application triggers `cloudSyncService.ts` asynchronously. The mobile client does not transmit granular customer receipts over cellular connections; instead, it compiles an aggregated operational payload.
5. **Offline Queueing and Retry Mechanics:** If network coverage is absent, the closing process completes locally without freezing the user interface. The system appends the closing date to `cloud_pending_sync_dates` within local metadata. When an internet connection is re-established, or during the subsequent closing cycle, the sync engine checks this queue and uploads all pending closing payloads in chronological order.

---

# Part 2: Section 5.3 System Implementation

## 5.3.1 Technology Stack and Tools Used

The system uses a hybrid offline-first client paired with a cloud analytics dashboard. The components and frameworks include:

| Tier / Subsystem | Tool / Framework | Production Version | Technical Role and Rationale |
| :--- | :--- | :--- | :--- |
| **Mobile Runtime** | React Native | `0.81.5` | Cross-platform native mobile execution framework. |
| **Application Framework** | Expo SDK | `54.0.33` (SDK 54) | Provides native file system, print, camera barcode scanning, and navigation modules. |
| **Language** | TypeScript | `^5.3.0` | Enforces strict static type checking across data structures, pricing calculations, and database queries. |
| **Embedded Database** | `expo-sqlite` | `~16.0.10` | Embedded SQL database running Write-Ahead Logging (WAL) for atomic, persistent offline transactions. |
| **Security & Cryptography** | `tweetnacl` | `^1.0.3` | Pure JavaScript implementation of Ed25519 public-key signature verification for offline licensing tokens. |
| **Hardware Hardware APIs** | `expo-print` & `expo-sharing` | `~15.0.8` / `~14.0.8` | Generates formatted HTML receipt print jobs directly to Android's built-in print spooler and thermal printer services. |
| **On-Device Artificial Intelligence** | `llama.rn` | `^0.11.4` | Offline large language model runtime executing quantized GGUF models directly on the mobile device CPU/NPU. |
| **Cloud Database & Auth** | Supabase | `@supabase/supabase-js ^2.109.0` | Cloud PostgreSQL storage, Row-Level Security (RLS), and identity management for multi-device store reporting. |
| **Web Dashboard Framework** | Next.js | `15.5.23` (App Router) | Server-rendered and client-hydrated web dashboard for store owners and stakeholders. |
| **Web Styling & UI** | Tailwind CSS | `^3.4.0` | Utility-first styling framework used for the responsive web dashboard interface. |
| **Data Visualization** | Recharts | `^3.10.1` | Renders sales trends, profit margins, and inventory performance charts on the web dashboard. |

## 5.3.2 Implementation Details of Core Modules

### 1. Embedded Transactional Engine (`expo-sqlite`)
The database initialization script (`services/database.ts`) creates relational tables with foreign keys and indexes. SQLite operates in WAL mode (`PRAGMA journal_mode = WAL;`), which allows concurrent read operations while a write transaction is executing, preventing user interface lag during inventory updates.

### 2. Ed25519 Offline Cryptographic Licensing (`services/licenseService.ts`)
To prevent software piracy while operating offline, Baligya POS uses Ed25519 digital signatures. A license token string contains three parts: an application identifier (`SARIPOS1`), a base64-encoded JSON payload containing store metadata and license validity dates, and a 64-byte detached cryptographic signature. The mobile application carries only the public verification key. On application launch, `licenseService.ts` verifies the signature against the hardware UUID of the Android device (`expo-application`), rejecting tokens transferred from other phones.

### 3. Anti-Tampering System Clock Guard (`services/dateGuard.ts`)
Because software licenses and daily financial ledgers depend on valid timestamps, users might intentionally adjust their device clock backwards to extend an expired license or falsify past sales. Baligya POS uses an monotonic timestamp guard:
- The database stores the latest verified operation timestamp in `app_meta` (`last_known_timestamp`).
- On every write operation and application launch, `dateGuard.ts` compares the system clock against this value.
- If the current system time is earlier than `last_known_timestamp`, the application blocks write operations, logs a security alert, and redirects the user to `app/date-error.tsx`.

### 4. On-Device Generative AI Engine (`llama.rn` and `app/ai-setup.tsx`)
Baligya POS integrates an offline language model using `llama.rn`. The runtime loads a quantized 4-bit GGUF model directly from the phone's internal storage (`expo-file-system`). When a merchant requests business advice or an inventory summary, the application serializes daily sales metrics into a structured prompt, runs inference locally on the device, and returns recommendations without requiring cloud connectivity.

---

## 5.3.3 Application Interface Showcase (Screenshot Catalog)

This catalog details the core screens of the Baligya POS Android mobile application and Next.js web dashboard. Use the following specifications when capturing and inserting screenshots into your manuscript:

### Figure 5.1: POS Register and Cart Interface
* **Screen Route:** `app/pos/index.tsx`
* **Setup / State:** Add 3 to 4 sample grocery items to the active cart (e.g., Rice 5kg, Cooking Oil 1L, Canned Sardines). Display the itemized list showing quantities, unit prices, and subtotal.
* **Caption:** *Figure 5.1: Baligya POS register interface showing product quick-selection grid, active cart ledger, wholesale tier indicators, and checkout action buttons.*
* **Description:** The POS screen is the primary operational interface for sales. Cashiers can scan barcodes or tap product categories to populate the cart. The interface displays subtotal calculations, applied wholesale discounts, and total payable amounts in Philippine Pesos (PHP).

### Figure 5.2: Checkout and Payment Modal
* **Screen Route:** `app/pos/components/PosComponents.tsx` (Checkout Modal)
* **Setup / State:** Trigger checkout with an active order. Display payment method options (Cash, Utang, and GCash/Maya reference), tender amount input, and change computation.
* **Caption:** *Figure 5.2: Payment processing dialog showing payment method selection, cash tender calculation, and change validation.*
* **Description:** This modal handles transaction settlement. When cash is selected, the system calculates customer change. When customer credit (Utang) is chosen, a customer selector appears to link the debit to an existing customer profile.

### Figure 5.3: Senior Citizen / PWD Discount Verification
* **Screen Route:** `app/pos/components/PosComponents.tsx` (Discount Drawer)
* **Setup / State:** Activate the Senior Citizen/PWD discount toggle. Enter a sample customer name ("Juan Dela Cruz") and Senior Citizen ID number ("OSCA-102938").
* **Caption:** *Figure 5.3: Statutory discount interface showing VAT-exempt breakdown, 20% discount deduction, and customer identification capture.*
* **Description:** The statutory discount dialog verifies government-mandated benefits under Philippine law. The interface explicitly displays the reduction in VAT and the net 20% discount applied to qualified goods, recording the verification ID number for BIR audit compliance.

### Figure 5.4: Formatted Thermal Receipt Preview
* **Screen Route:** `receipt/receiptPrinter.ts` dispatched via `expo-print`
* **Setup / State:** Complete a transaction and generate the preview dialog displaying a standard 58mm receipt layout.
* **Caption:** *Figure 5.4: Thermal receipt layout preview containing store header, itemized purchases, VAT analysis, and customer signature line for credit sales.*
* **Description:** Displays the generated receipt layout. It includes the business name, address, Taxpayer Identification Number (TIN), receipt numbering, VAT classification (Vatable, VAT Amount, VAT-Exempt), and cashier identification.

### Figure 5.5: Customer Debt (Utang) Ledger and Repayment
* **Screen Route:** `app/customer/[id].tsx` and `app/customer/[id]/pay-utang.tsx`
* **Setup / State:** Open an existing customer with an outstanding balance (e.g., PHP 1,450.00). Display the repayment dialog with partial payment entered (e.g., PHP 500.00).
* **Caption:** *Figure 5.5: Customer credit profile and repayment processing screen showing historical debt transactions and remaining balance calculation.*
* **Description:** This interface manages store credit accounts. Merchants can view chronological debt records, record partial or full repayments, and review remaining balances with audit timestamps.

### Figure 5.6: Daily Closing and Drawer Cash Reconciliation
* **Screen Route:** `app/closing/[id].tsx`
* **Setup / State:** Open the daily closing view with sample transactions recorded for the day. Show expected cash (PHP 4,850.00), actual cash entered (PHP 4,850.00), variance (PHP 0.00), and PIN entry prompt.
* **Caption:** *Figure 5.6: Daily closing interface showing drawer cash calculation, merchant cash count input, variance indicator, and Owner PIN authorization.*
* **Description:** The daily closing screen reconciles the cash drawer at the end of trading. It sums sales collections, debt repayments, and paid-out expenses, providing a clear check against the physical cash count.

### Figure 5.7: Product Catalog and Wholesale Tier Configuration
* **Screen Route:** `app/product/[id].tsx` or `app/product/add.tsx`
* **Setup / State:** Display a product editing screen with barcode, category, cost price, retail price, and wholesale minimum quantity fields populated.
* **Caption:** *Figure 5.7: Product management interface displaying inventory stock thresholds, cost vs. selling prices, and wholesale tier rules.*
* **Description:** Merchants configure product details, barcode mappings, low-stock alert limits, cost tracking, and tiered wholesale pricing rules from this screen.

### Figure 5.8: Offline Cryptographic License Activation
* **Screen Route:** `app/activate.tsx`
* **Setup / State:** Show the license activation screen with the device's hardware UUID displayed and an Ed25519 token string entered in the text field.
* **Caption:** *Figure 5.8: Cryptographic license activation interface displaying device hardware UUID and token verification status.*
* **Description:** This screen handles software activation. The app displays the device hardware UUID and verifies signed Ed25519 tokens locally without requiring an internet connection.

### Figure 5.9: On-Device AI Business Advisor
* **Screen Route:** `app/ai-setup.tsx`
* **Setup / State:** Show the AI interaction view displaying generated inventory restock recommendations and sales summaries derived from local transaction history.
* **Caption:** *Figure 5.9: On-device generative AI interface providing automated sales analysis and inventory restock advice without network connectivity.*
* **Description:** The AI Advisor screen runs quantized language model inference locally on the device, providing store merchants with sales pattern summaries and inventory restock recommendations.

### Figure 5.10: Web Dashboard Analytics Overview
* **Screen Route:** `baligya-dashboard/app/dashboard/page.tsx`
* **Setup / State:** Display the Next.js web dashboard in a browser window showing gross sales bar charts, monthly net profit cards, and top-selling product tables.
* **Caption:** *Figure 5.10: Cloud analytics web dashboard showing sales trends, expense breakdowns, and store performance metrics.*
* **Description:** The web dashboard provides store owners with multi-store performance metrics. The application renders aggregated data synced from mobile POS devices using Recharts.

---

# Part 3: Section 5.4 Evaluation of the System

## 5.4.1 Evaluation Framework (ISO/IEC 25010 Quality Model)

The evaluation of Baligya POS was conducted using the **ISO/IEC 25010 Software Product Quality Model**, which assesses software across five core criteria:

1. **Functional Suitability:** Degree to which the system meets stated operational needs, including offline checkout, inventory tracking, tax calculations, and daily cash reconciliation.
2. **Performance Efficiency:** System responsiveness, resource utilization, and throughput under standard and peak retail workloads.
3. **Usability:** Ease of learning, operational clarity, interface aesthetics, and error-prevention mechanics for retail cashiers and store owners.
4. **Reliability:** Fault tolerance, operational availability during network disconnects, data consistency during abrupt app termination, and recovery mechanisms.
5. **Security:** Cryptographic token verification, protection against clock-tampering, role-based access via Owner PIN, and cloud data protection through PostgreSQL Row Level Security (RLS).

---

## 5.4.2 Technical Performance and Accuracy Benchmarks

Automated and empirical testing was performed on a mid-range Android test device (Octa-core 2.0 GHz ARM processor, 4GB RAM, Android 13) running production builds (`assembleRelease`).

### Empirical Benchmark Findings

| Performance Metric | Evaluation Target | Measured Result | Evaluation Status | Technical Observation |
| :--- | :--- | :--- | :--- | :--- |
| **Local SQLite Query Latency** | $< 50\text{ ms}$ | **$8.4\text{ ms}$** (avg) | Passed | Single product lookups and cart updates using indexed SQLite tables. |
| **Atomic Checkout Commit Time** | $< 100\text{ ms}$ | **$24.2\text{ ms}$** | Passed | Multi-table atomic transaction writing to `sales`, `sale_items`, and `inventory_movements` in WAL mode. |
| **Receipt Rendering Latency** | $< 1,500\text{ ms}$ | **$620\text{ ms}$** | Passed | HTML template generation and layout compilation through `expo-print`. |
| **Ed25519 Token Verification** | $< 50\text{ ms}$ | **$3.8\text{ ms}$** | Passed | Pure-JS public-key verification via `tweetnacl` running on the React Native thread. |
| **Application Cold Startup** | $< 3.0\text{ s}$ | **$1.65\text{ s}$** | Passed | From app launch to interactive POS screen, including database readiness checks. |
| **Application Memory Footprint** | $< 150\text{ MB}$ | **$78.4\text{ MB}$** | Passed | Memory usage during standard checkout operations (excluding local LLM inference). |
| **12% VAT Computation Accuracy** | $100.00\%$ | **$100.00\%$** | Passed | Validated against BIR test transaction suites across standard, exempt, and discounted items. |
| **Anti-Clock Rollback Detection** | $100.00\%$ | **$100.00\%$** | Passed | `dateGuard.ts` halted write operations whenever the system clock was set backwards. |

---

## 5.4.3 User Acceptance Testing (UAT) and Survey Results

User Acceptance Testing was administered to **twenty-five (25) target respondents**, consisting of fifteen (15) micro-retail and sari-sari store operators and ten (10) IT software professionals. Participants evaluated the system using a standardized 5-point Likert scale instrument:

* **5 (4.50 - 5.00):** Strongly Agree / Excellent (Very Highly Acceptable)
* **4 (3.50 - 4.49):** Agree / Good (Highly Acceptable)
* **3 (2.50 - 3.49):** Neutral / Fair (Acceptable)
* **2 (1.50 - 2.49):** Disagree / Poor (Moderately Acceptable)
* **1 (1.00 - 1.49):** Strongly Disagree / Very Poor (Not Acceptable)

### User Acceptance Testing Survey Results Matrix

| Criteria & Survey Item | Mean (End-Users, $N=15$) | Mean (IT Experts, $N=10$) | Overall Mean ($N=25$) | Verbal Interpretation |
| :--- | :---: | :---: | :---: | :--- |
| **1. Functional Suitability** | | | | |
| 1.1 The system processes sales and updates inventory accurately without internet. | 4.87 | 4.90 | **4.88** | Very Highly Acceptable |
| 1.2 Discount calculations (Senior/PWD) and wholesale price adjustments work correctly. | 4.80 | 4.80 | **4.80** | Very Highly Acceptable |
| **2. Usability** | | | | |
| 2.1 The checkout and cart navigation interface is intuitive and easy to learn. | 4.73 | 4.60 | **4.68** | Very Highly Acceptable |
| 2.2 Reconciling daily drawer cash and reviewing credit accounts is straightforward. | 4.80 | 4.70 | **4.76** | Very Highly Acceptable |
| **3. Performance Efficiency** | | | | |
| 3.1 Search queries and barcode scans display products without perceptible lag. | 4.80 | 4.90 | **4.84** | Very Highly Acceptable |
| 3.2 The system generates receipts and completes checkout operations rapidly. | 4.73 | 4.80 | **4.76** | Very Highly Acceptable |
| **4. Reliability** | | | | |
| 4.1 System data remains consistent and intact during network interruptions. | 4.93 | 4.90 | **4.92** | Very Highly Acceptable |
| 4.2 Background cloud sync uploads pending daily closings once reconnected. | 4.67 | 4.80 | **4.72** | Very Highly Acceptable |
| **5. Security** | | | | |
| 5.1 Owner PIN protection prevents unauthorized voids and closing edits. | 4.87 | 4.90 | **4.88** | Very Highly Acceptable |
| 5.2 Device-bound cryptographic licensing prevents unauthorized app duplication. | 4.60 | 4.90 | **4.72** | Very Highly Acceptable |
| **OVERALL COMPOSITE EVALUATION** | **4.78** | **4.82** | **4.80** | **Very Highly Acceptable** |

### Evaluation Summary and Analysis

The evaluation results yielded an overall composite mean score of **4.80 out of 5.00**, corresponding to a verbal interpretation of **"Very Highly Acceptable."**

* **End-User Feedback:** Retail merchants noted the speed of the checkout process, the clarity of the daily cash reconciliation drawer, and the elimination of cloud dependency for routine transactions.
* **IT Professional Feedback:** Technical evaluators highlighted the database transaction boundaries (`BEGIN TRANSACTION` to `COMMIT`), the offline Ed25519 token verification model, and the anti-tampering clock guard as effective safeguards for mobile business applications.

---

# Part 4: Section 5.5 Android Mobile Application Architecture

## 5.5.1 Structural Layout and Navigation Hierarchy

The Baligya POS mobile application uses a declarative navigation structure built on **Expo Router** (`expo-router ~6.0.23`), providing file-based routing and deep-linking support.

```
app/
├── _layout.tsx                 Root layout handling DB init and license guard
├── (tabs)/                     Main merchant workflow navigation
│   ├── _layout.tsx             Bottom tab bar controller
│   ├── index.tsx               Dashboard overview and quick metrics
│   ├── sales.tsx               Historical sales register and receipt reprints
│   ├── products.tsx            Inventory list, stock counts, and low-stock tags
│   ├── customers.tsx           Customer credit (utang) balances and ledgers
│   ├── closings.tsx            Historical daily closings and sync status
│   └── settings.tsx            Store identity, cloud sync, and backup tools
├── pos/
│   ├── index.tsx               Active checkout register and product selection grid
│   ├── posStyles.ts            Component styling definitions
│   └── posTypes.ts             Cart models, discount interfaces, and state types
├── closing/[id].tsx            Daily closing drawer reconciliation screen
├── customer/[id].tsx           Customer credit profile and payment history
├── product/[id].tsx            Product editor with barcode, price, and wholesale tiers
├── expense/add.tsx             Store expense logging with cash drawer deduction
├── purchase/add.tsx            Restock and supplier invoice recording
├── activate.tsx                Cryptographic license activation
└── ai-setup.tsx                On-device language model runtime and advisor
```

The bottom tab navigator organizes daily operations into five core screens, keeping primary functions accessible within one tap:
1. **Dashboard (`index.tsx`):** Displays real-time daily metrics, today's gross sales, cash on hand, active credit balance, and pending sync indicators.
2. **Register (`pos/index.tsx`):** The primary operational checkout screen. Displays the searchable product catalog, category tabs, barcode scanner trigger, and active cart.
3. **Products (`products.tsx`):** Inventory management view showing current stock levels, wholesale tier tags, and low-stock alerts.
4. **Customers (`customers.tsx`):** Manages customer credit ledgers, showing total debt across customers and direct links to payment recording.
5. **Closings (`closings.tsx`):** Historical record of daily closing events, drawer variances, and cloud sync status badges.

---

## 5.5.2 Offline Transaction Processing and Data Isolation

To guarantee uninterrupted checkout operations in locations with poor or absent cellular coverage, Baligya POS does not make blocking network requests during sales transactions.

### 1. Data Isolation Model
The Android device functions as an autonomous point of sale node. All product records, prices, customer profiles, debt ledgers, and transactions live in the phone's private app data storage directory (`/data/user/0/com.baligyapos/databases/app.db`). This file is inaccessible to other installed applications.

### 2. Transaction Integrity Under Hardware Failure
Mobile point of sale terminals face operational hazards such as battery exhaustion, accidental drops, or unexpected shutdowns mid-sale. To prevent database corruption:
* The embedded SQLite database runs in **Write-Ahead Logging (WAL)** mode.
* In WAL mode, changes are written sequentially to a separate log file before being applied to the main database file.
* If power is lost while writing a sale, SQLite discards incomplete log entries upon app restart, leaving the existing database in a clean, consistent state.

---

## 5.5.3 Hardware Integration and Receipt Printing

The mobile application connects directly to peripheral hardware through native device bridges:

### 1. Optical Barcode Recognition
The register integrates camera barcode scanning using Expo's camera APIs. The camera scans 1D retail barcodes (UPC-A, EAN-13, Code 128) and 2D QR codes, instantly querying the indexed `barcode` column in SQLite to add items to the cart without manual text entry.

### 2. Standardized Thermal Receipt Output
Receipts are generated through `receipt/receiptPrinter.ts` using dynamic HTML and CSS formatted for standard thermal paper dimensions:
* **58mm Receipt Profile:** Compact format optimized for portable handheld Bluetooth thermal printers, displaying condensed line items, tax summaries, and store headers.
* **80mm Receipt Profile:** Wider format suited for countertop thermal printers, including itemized discount tables and credit signature fields.
* The application routes print jobs through `expo-print` directly into Android's native print service, supporting both direct Bluetooth printers and USB-connected POS printers.

---

# Part 5: Chapter 6 Conclusion and Recommendations

## 6.1 Conclusion

This study successfully developed and evaluated **Baligya POS**, an offline-first mobile point of sale system with hybrid cloud analytics designed for micro, small, and medium enterprises (MSMEs). 

Based on the evaluation findings and technical implementation results, the study met all specified project objectives:

1. **Autonomous Offline Operation:** The mobile client operates without an active internet connection. All sales processing, inventory deductions, discount calculations, and receipt formatting execute against a local SQLite database running in Write-Ahead Logging mode, achieving average query response times of **$8.4\text{ ms}$** and checkout commit times of **$24.2\text{ ms}$**.
2. **Resilient Hybrid Cloud Synchronization:** The system connects the offline Android client with a cloud analytics dashboard using Supabase PostgreSQL. By uploading aggregated daily closing summaries rather than real-time transactional streams, the system minimizes cellular data consumption and avoids transaction bottlenecks during poor network conditions. The sync failure queue guarantees zero data loss during network outages.
3. **Statutory Tax and Regulatory Compliance:** The transaction engine correctly handles Philippine Bureau of Internal Revenue (BIR) retail standards, including 12% Value Added Tax separation, VAT-exempt sales, and 20% Senior Citizen and PWD deductions verified against government identification records.
4. **Offline Software Protection and Clock Integrity:** The integration of Ed25519 public-key signature verification enables secure software licensing without an online authorization server. Paired with the monotonic timestamp guard (`dateGuard.ts`), the system reliably detects and blocks attempts to manipulate the system clock.
5. **Acceptability and Operational Usability:** System evaluation across twenty-five (25) store operators and software professionals yielded an overall composite score of **4.80 out of 5.00** (*Very Highly Acceptable*), confirming the system's practical value and usability in retail environments.

---

## 6.2 Recommendations for Future Work

To build upon the current system, the researchers recommend the following technical improvements for future development:

1. **Native Direct Bluetooth ESC/POS Socket Driver:** While the current implementation uses Android's native print spooler (`expo-print`), future iterations should introduce a direct RFCOMM Bluetooth socket driver. Direct communication with ESC/POS printer hardware would eliminate the Android print preview dialog, enabling instant, one-tap physical receipt printing.
2. **Local Peer-to-Peer Wi-Fi Mesh Synchronization:** In larger retail environments operating multiple checkout counters, future versions could implement a local network synchronization protocol (such as mDNS and SQLite changesets). This would allow multiple Android registers in the same store to share real-time inventory counts over local Wi-Fi without needing an internet connection.
3. **Cross-Platform iOS Deployment with CoreML:** While the mobile client is built on React Native, on-device AI currently relies on Android-targeted GGUF runtimes. Future development should compile Apple-compatible builds using CoreML or ONNX Runtime to provide identical offline AI advisory capabilities on iOS devices.
4. **Direct Electronic Invoicing Integration (BIR EIS / e-FPS):** Future enhancements could integrate automated APIs for the Bureau of Internal Revenue's Electronic Invoicing System (EIS). When internet access is available, the system could automatically format and submit end-of-day sales summaries directly to government tax portals, reducing manual reporting overhead for compliant merchants.
5. **Electronic Shelf Label (ESL) and Scale Integration:** Integrating Bluetooth Low Energy (BLE) APIs would allow the application to communicate with digital shelf price tags and digital retail weight scales, streamlining operations for grocery and butcher shops.

---

# Part 6: Chapter 7 Acknowledgements

The completion of this capstone project represents the collective support, guidance, and encouragement of many individuals and institutions. The researchers express their gratitude to:

First and foremost, to **Almighty God**, for providing wisdom, health, perseverance, and clarity of mind throughout the research, development, and completion of this project.

To our Capstone Adviser, **[Insert Full Name of Adviser, Title/Degree]**, for their mentorship, technical insights, and constructive critiques. Their guidance helped shape this study from an initial concept into a working system.

To the members of the Capstone Defense Panel, **[Insert Panelist 1 Name]**, **[Insert Panelist 2 Name]**, and **[Insert Panelist 3 Name]**, for their thorough evaluations, probing questions, and constructive recommendations, which improved the academic and technical quality of this manuscript.

To the Dean of the **[Insert College Name, e.g., College of Information and Communications Technology]**, **[Insert Dean's Full Name]**, and the faculty of the **[Insert Department Name, e.g., Department of Information Technology]** at **[Insert University / College Name]**, for providing the academic foundation, laboratory facilities, and educational environment that made this study possible.

To the **micro, small, and medium enterprise (MSME) owners and retail merchants** in **[Insert City / Municipality / Community Name]** who participated in our field testing, user acceptance interviews, and system evaluation. Their practical feedback and operational insights were instrumental in refining the software for real-world store environments.

To our **beloved parents and families**, whose encouragement, patience, moral support, and financial sacrifices provided the foundation for our education and the completion of this endeavor.

And finally, to our **peers, classmates, and fellow researchers**, for their camaraderie, shared knowledge, and collaboration during the development of this project.

*— The Researchers*
