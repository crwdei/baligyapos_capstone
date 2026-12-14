# Chapter 3: System Requirements and Design

## 3.1 Functional Requirements

* **FR-1.0 Offline-First Transaction Processing:** The POS processes sales, computes discounts, and prints receipts without an internet connection, writing all records to local SQLite.
* **FR-2.0 Automated Cloud Synchronization:** When the user completes Daily Closing, the system compiles daily totals (sales, cash, credit, purchases, expenses, top 10 products) and upserts them to Supabase. An unclosed-day sync (`syncUnclosedDays`) also uploads active trading days before closing.
* **FR-2.1 Sync Failure Queuing:** If sync fails due to network loss, the app records pending dates in SQLite `app_meta` (`cloud_pending_sync_dates`) and retries during the next closing or when the user taps Sync.
* **FR-3.0 Direct Supabase Authentication:** Store owners register and log in with email and password directly to Supabase from the Settings tab.
* **FR-4.0 Web Dashboard Analytics:** A Next.js web dashboard lets owners and members review past daily closings, customer debt, expenses, and top-selling products.
* **FR-5.0 Receipt Printing Pipeline:** The app generates receipts with VAT breakdowns in 58mm and 80mm formats (`receipt/receiptTypes.ts`), printing through Android's print spooler (`expo-print`) or sharing via `expo-sharing`.
* **FR-6.0 Offline On-Device AI:** An embedded LLM runtime (`llama.rn`) generates sales summaries and restock recommendations offline without sending store records over the network.
* **FR-7.0 Ed25519 Cryptographic Licensing:** The app verifies an Ed25519 detached signature against the device's hardware UUID on startup to prevent unauthorized copying.
* **FR-8.0 System Clock Anti-Tampering:** To prevent clock rollbacks, `licenseService.ts` flags backward date adjustments on launch and routes to `app/expired.tsx`. `dateGuard.ts` also halts database writes if the system clock rolls back.
* **FR-9.0 Senior Citizen & PWD Discounts:** The POS computes 20% Senior Citizen and PWD discounts net of 12% VAT, storing customer details and ID numbers for audit logs.
* **FR-10.0 Shrinkage and Spoilage Tracking:** Stock write-offs (damage, expiration, theft) are logged to `shrinkage_logs` and deducted from daily net profit.
* **FR-11.0 Wholesale Tier Pricing:** Products support wholesale price tiers that apply automatically once cart quantity reaches `wholesale_min_qty`.
* **FR-12.0 Partial Line-Item Refunds:** Partial returns update `refunded_qty` on line items and restore inventory without modifying or deleting original receipt records.
* **FR-13.0 Database Backups:** The app schedules on-device SQLite backup rotations (`autoBackupScheduler.ts`) and supports uploading encrypted backups to Supabase Storage.
* **FR-14.0 Monthly Reporting Suite:** The app exports monthly reports as PDF documents (`monthlyReportPdf.ts`) and CSV spreadsheets (`monthlyReportCsv.ts`), including BIR e-journal data and eSales files (`eSalesService.ts`).
* **FR-15.0 Customer Credit (Utang) Management:** Customer ledgers record credit sales, cash or cashless repayments (`payCustomerUtangService.ts`), and current balances.
* **FR-16.0 Business Operating Profiles:** Store profiles (`SARI_SARI`, `BAKERY`, `CARINDERIA`, `WATER_STATION`, `GENERIC_RETAIL`) set default tax settings, product categories, and receipt layouts (`businessMode.ts`).
* **FR-17.0 Owner PIN Security:** Administrative actions (receipt voids, daily closings, protected settings) require a salted and hashed Owner PIN (`set-owner-pin.tsx`, `voidService.ts`).
* **FR-18.0 Operating Expense Management:** Store expenses (utilities, transport, supplies) record drawer cash impact and reduce daily net profit.

---

## 3.2 Formal Use Case Specifications

### Use Case 1: Process Daily Closing & Auto-Sync
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-01 |
| **Use Case Name** | Process Daily Closing & Auto-Sync |
| **Primary Actor** | Store Owner |
| **Description** | The owner reconciles drawer cash, finalizes the day's books, and triggers cloud sync. |
| **Pre-conditions** | 1. The POS app is running.<br>2. At least one transaction exists for the day. |
| **Post-conditions** | A local closing row is saved in SQLite and daily summaries upload to Supabase. |
| **Normal Flow** | 1. Owner opens Daily Closing.<br>2. System displays calculated drawer cash from recorded sales.<br>3. Owner enters physically counted cash.<br>4. Owner enters Owner PIN and taps "Confirm Closing".<br>5. App saves the closing row to SQLite `daily_closings`.<br>6. App starts `cloudSyncService.ts` in the background.<br>7. Cloud sync pushes the summary payload to Supabase.<br>8. Supabase confirms receipt and the app updates `last_synced_at`. |
| **Alternative Flow (Offline)** | 6a. Network is offline or cloud credentials are not set.<br>6b. Closing completes locally and opens the summary dialog. The background sync logs the network error silently and queues the date in SQLite `app_meta` (`cloud_pending_sync_dates`). |

### Use Case 2: Monitor Analytics via Dashboard
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-02 |
| **Use Case Name** | Monitor Business Analytics |
| **Primary Actor** | Store Owner / Stakeholder |
| **Description** | A store stakeholder logs into the Next.js web dashboard to review performance metrics. |
| **Pre-conditions** | Store owner has synced at least one daily closing from the POS. |
| **Post-conditions** | Dashboard loads charts for revenue, profit, expenses, and inventory. |

### Use Case 3: Activate Offline License via Ed25519 Signature
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-03 |
| **Use Case Name** | Activate Offline License |
| **Primary Actor** | Store Owner |
| **Description** | Unlocks the POS application offline using an asymmetric digital signature. |
| **Pre-conditions** | 1. App is installed.<br>2. User has a signed license token string. |
| **Post-conditions** | App features unlock for the period encoded in the signed payload. |
| **Normal Flow** | 1. Owner pastes license key into `activate.tsx`.<br>2. `licenseService.ts` reads the hardware UUID via `deviceId.ts`.<br>3. App verifies the signature against `assets/license_public_keys.json` with TweetNaCl.<br>4. App verifies that the signed device ID matches the physical hardware UUID.<br>5. App saves activation status and expiration date to SQLite `app_meta`. |

### Use Case 4: Process Senior Citizen / PWD Transaction
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-04 |
| **Use Case Name** | Process SC/PWD Discount |
| **Primary Actor** | Cashier / Store Owner |
| **Description** | Applies 20% statutory discount and 12% VAT exemption for eligible customers. |
| **Pre-conditions** | 1. Cart contains items.<br>2. Customer presents a valid SC or PWD ID card. |
| **Post-conditions** | Transaction records VAT exemption and customer identification. |
| **Normal Flow** | 1. Cashier taps "SC/PWD Discount".<br>2. Cashier inputs customer name and ID number.<br>3. `checkoutService.ts` strips 12% VAT and applies 20% discount to the net base.<br>4. System updates order total and stores `vat_exempt_cents` on the receipt. |

### Use Case 5: Log Restocking Purchases (Kompra)
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-05 |
| **Use Case Name** | Log Restocking Purchase (Kompra) |
| **Primary Actor** | Store Owner |
| **Description** | Records inventory restocking expenses, including supplier costs and freight. |
| **Pre-conditions** | 1. Owner is logged in.<br>2. Product exists in catalog or is entered manually. |
| **Post-conditions** | Purchase row is saved, stock increases via `RESTOCK` movement, and costs feed into net profit calculations. |
| **Normal Flow** | 1. Owner opens Purchase -> Add.<br>2. Owner enters product, quantity, unit, unit cost, extra fees, and supplier.<br>3. System writes to SQLite `purchases` with computed `grand_total_cents`.<br>4. Next cloud sync pushes the row to Supabase `cloud_purchases`. |

### Use Case 6: Void a Transaction
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-06 |
| **Use Case Name** | Void Transaction & Reverse Stock |
| **Primary Actor** | Store Owner |
| **Description** | Cancels a transaction while preserving the audit trail. |
| **Pre-conditions** | 1. Transaction status is 'COMPLETED'.<br>2. User has owner credentials. |
| **Post-conditions** | Status changes to 'VOIDED', stock is returned via 'VOID_RETURN' movements, and void counts increment. |
| **Normal Flow** | 1. Owner selects the receipt in sales history.<br>2. Owner enters Owner PIN and selects a void reason (`voidReason`).<br>3. `voidService.ts` verifies PIN hash, marks status 'VOIDED', and creates return movements.<br>4. Daily closing calculations exclude the voided totals. |

### Use Case 7: Manage Customer Credit (Utang) & Settle Balances
| Attribute | Description |
| :--- | :--- |
| **Use Case ID** | UC-07 |
| **Use Case Name** | Settle Customer Utang Repayment |
| **Primary Actor** | Cashier / Store Owner |
| **Description** | Records partial or full debt payments, updates customer ledgers, and prints a receipt. |
| **Pre-conditions** | Customer exists in SQLite `customers` with `balance_cents > 0`. |
| **Post-conditions** | Customer balance decreases, repayment is logged in `utang_payments`, and drawer cash increments for cash payments. |
| **Normal Flow** | 1. Cashier opens Customers tab and selects customer.<br>2. Cashier taps "Pay Utang".<br>3. Cashier selects payment type ('CASH' or 'CASHLESS'), enters repayment amount, and confirms.<br>4. `payCustomerUtangService.ts` updates customer balance and writes to `utang_payments`.<br>5. App prints or shares payment receipt. |
