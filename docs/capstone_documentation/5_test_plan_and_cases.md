# Chapter 5: System Testing and Evaluation

## 5.1 Testing Methodology
Testing for Baligya POS follows the ISO/IEC 25010 Systems and Software Quality Requirements and Evaluation (SQuaRE) model. Because the software interacts directly with device peripherals (Bluetooth thermal printers, cameras for barcode scanning, and hardware-bound cryptographic tokens), verification relies primarily on physical device acceptance testing across target Android phones and desktop web browsers.

The test plan evaluates three key quality characteristics: **Security**, **Reliability**, and **Functional Suitability**.

## 5.2 Formal Acceptance Testing Protocol

### 5.2.1 Security & Cryptographic Integrity Evaluation
**Objective:** Verify license enforcement, hardware binding, and clock-tamper protection.

| Test ID | Scenario | Pre-Condition | Steps to Execute | Expected Outcome (Pass Criteria) | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Ed25519 License Validation | Valid signed license key present. | 1. Paste signed token string into `activate.tsx`.<br>2. `licenseService.ts` verifies detached signature against embedded Ed25519 public key. | License unlocks and records expiry in `app_meta`. If token is modified by 1 character, system rejects it with "Invalid license token signature". | [x] Pass |
| **SEC-02** | Hardware UUID Binding | License token bound to Device A. | 1. Copy the signed license token string generated for Device A.<br>2. Open `app/activate.tsx` on Device B, paste the token, and tap "Activate POS". | System rejects activation with error "This license key is for another device" because embedded `deviceId` does not match Device B. | [x] Pass |
| **SEC-03** | System Date Anti-Tampering | POS has logged transactions up to today. | 1. Manually set Android system clock backward by 1 month.<br>2. Launch the POS app. | `licenseService.ts` startup check detects `today < lastOpen`, shows a "Date/Time Issue" warning alert, and redirects to `app/expired.tsx`. Additionally, `dateGuard.ts` blocks all mutating repository operations. | [x] Pass |

### 5.2.2 Reliability Evaluation
**Objective:** Verify offline continuity, queueing, and idempotent cloud synchronization.

| Test ID | Scenario | Pre-Condition | Steps to Execute | Expected Outcome (Pass Criteria) | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REL-01** | Total Network Loss during POS Operations | Device airplane mode is active. | 1. Process transactions and repayments.<br>2. Execute Daily Closing. | System completes closing locally without crashing. Writes record to local SQLite and queues date in `cloud_pending_sync_dates`. | [x] Pass |
| **REL-02** | Asynchronous Sync Recovery | Device has a pending closing. | 1. Disable airplane mode.<br>2. Open Settings and tap "Sync" (or run subsequent closing). | System connects to Supabase and successfully upserts the `daily_summaries` payload and sub-tables. | [x] Pass |
| **REL-03** | Idempotency Verification | Daily closing payload synced. | 1. Trigger sync twice for same date. | Supabase executes UPSERT on conflict `(store_id, closing_date)`; zero duplicate records are created in `daily_summaries`. | [x] Pass |

### 5.2.3 Functional Suitability Evaluation
**Objective:** Verify statutory discount formulas, tax calculations, and profit reconciliation.

| Test ID | Scenario | Pre-Condition | Steps to Execute | Expected Outcome (Pass Criteria) | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FUN-01** | SC/PWD Discount Calculation | Cart contains ₱100 VAT-inclusive item. | 1. Apply Senior Citizen discount.<br>2. Enter SC ID Number. | System deducts 12% VAT (Base = ₱89.29), applies 20% discount (₱17.86), leaving Net Due = ₱71.43 (`checkoutService.ts`). | [x] Pass |
| **FUN-02** | Net Profit Reconciliation | POS has 1 day of sales, expenses, and kompra. | 1. Perform Daily Closing.<br>2. View Next.js Dashboard. | Dashboard displays computed `net_profit_cents` matching the Monthly Report PDF exactly (`sales - expenses - purchases - shrinkage`). | [x] Pass |
