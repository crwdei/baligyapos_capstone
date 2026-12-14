# Chapter 10: Source Code Architecture

This document outlines the directory structure for both the Baligya POS offline mobile app (`baligya-pos-offline`) and the cloud web dashboard (`baligya-dashboard`).

---

## 1. Primary POS Mobile Application (`baligya-pos-offline`)

The main mobile application uses Expo Router for file-based routing and a modular service-repository architecture under `src/`.

```text
baligya-pos-offline/
├── app/                                 # Expo Router Navigation Layer
│   ├── _layout.tsx                      # Root Application Layout & Provider Wrapper
│   ├── activate.tsx                     # License Activation Screen (Ed25519)
│   ├── ai-setup.tsx                     # Offline AI Setup Screen (llama.rn model downloader)
│   ├── auto-backups.tsx                 # Automated Database Backup Configuration
│   ├── bir-permit.tsx                   # BIR Permit to Use Compliance Sticker Screen
│   ├── date-error.tsx                   # System Date Integrity Guard Screen
│   ├── expired.tsx                      # License Expiration Warning Screen
│   ├── set-owner-pin.tsx                # Owner PIN Setup / Security Credential Screen
│   │
│   ├── (tabs)/                          # Primary Bottom-Tab Navigation Group
│   │   ├── _layout.tsx                  # Tab Bar Layout & Icon Configuration
│   │   ├── index.tsx                    # Main POS Checkout & Register Interface
│   │   ├── closings.tsx                 # Daily Closing & Financial Summary Screen
│   │   ├── customers.tsx                # Customer Credit (Utang) Directory Screen
│   │   ├── products.tsx                 # Inventory & Product Catalog Management
│   │   ├── sales.tsx                    # Transaction History & E-Journal View
│   │   └── settings.tsx                 # Store Config, Printer, & Supabase Cloud Sync UI
│   │
│   ├── closing/                         # Daily Closing Sub-routes
│   │   └── [id].tsx                     # Detailed view of a closed day
│   ├── customer/                        # Customer Details & Utang Payment Routes
│   │   ├── [id].tsx                     # Customer profile and transaction history
│   │   └── [id]/pay-utang.tsx           # Customer debt repayment screen
│   ├── expense/                         # Store Expense Logging Routes
│   │   ├── index.tsx                    # Expenses list view
│   │   ├── add.tsx                      # Log new store expense
│   │   ├── edit.tsx                     # Edit existing expense
│   │   └── [id].tsx                     # Expense detail view
│   ├── pos/                             # Checkout Workflow & Cart Management
│   │   ├── index.tsx                    # Full-screen POS cart & checkout interface
│   │   ├── posStyles.ts                 # POS UI styling rules
│   │   ├── posTypes.ts                  # Cart and checkout TypeScript interfaces
│   │   └── components/
│   │       └── PosComponents.tsx        # Sub-components (CartItem, QuickAmount, CustomerPicker)
│   ├── product/                         # Add / Edit Product Modals & Routes
│   │   ├── add.tsx                      # New inventory product entry
│   │   └── [id].tsx                     # Edit product details, stock, wholesale tiers
│   ├── purchase/                        # Restocking (Kompra) Logging Routes
│   │   ├── index.tsx                    # Restocking purchase history
│   │   ├── add.tsx                      # Log new restocking purchase
│   │   └── edit.tsx                     # Edit purchase record
│   ├── reports/                         # Offline PDF & CSV Report Generators
│   │   └── monthly.tsx                  # Monthly BIR report generator screen
│   ├── sale/                            # Single Receipt & Transaction Details
│   │   └── [id].tsx                     # Receipt viewer & reprint/share interface
│   └── utang/                           # Customer Credit Repayment History
│       └── pay.tsx                      # Fast direct utang payment route
│
├── src/                                 # Business Logic & Infrastructure Layer
│   ├── infra/                           # Data Persistence & Repositories (SQLite)
│   │   ├── db.ts                        # Singleton Database Initialization & Migrations (v1-v24)
│   │   ├── schema_v1.ts                 # SQL DDL Script for 11 Baseline SQLite Tables (extended to v24)
│   │   ├── customerRepo.ts              # Data Access Layer: Customers & Debt Balances
│   │   ├── dailyClosingRepo.ts          # Data Access Layer: Daily Financial Reconciliation
│   │   ├── dateGuard.ts                 # Prevents Clock Tampering & Data Corruption
│   │   ├── expenseRepo.ts               # Data Access Layer: Operating Outflows
│   │   ├── productRepo.ts               # Data Access Layer: Catalog & Stock Movements
│   │   ├── purchaseRepo.ts              # Data Access Layer: Restocking (Kompra) Logs
│   │   ├── shrinkageRepo.ts             # Data Access Layer: Stock Loss & Inventory Adjustments
│   │   └── transactionRepo.ts           # Data Access Layer: Receipts & Line Items
│   │
│   ├── services/                        # Business Domain Logic Services
│   │   ├── aiContextService.ts          # Compiles Financial Data for Local LLM
│   │   ├── aiService.ts                 # Local LLM Inference Driver (llama.rn)
│   │   ├── aiTextUtils.ts               # AI Response Sanitization & Intent Classification
│   │   ├── appPreloadService.ts         # Startup Pre-warming & In-Memory Screen Cache
│   │   ├── autoBackupScheduler.ts       # Background Job Scheduler for DB Backups
│   │   ├── autoBackupService.ts         # Handles Local Database Backup Rotations
│   │   ├── backupService.ts             # Manual Export & Supabase DB Backup Upload
│   │   ├── cloudBackupService.ts        # Supabase Cloud Backup Upload & Restore Source
│   │   ├── businessMode.ts              # Business Name, Address, & BIR Settings
│   │   ├── checkoutService.ts           # Cart Calculations, Discounts, & 12% VAT Computation
│   │   ├── closingPdf.ts                # PDF Generation for Daily Closing Summary
│   │   ├── cloudSyncService.ts          # Core Cloud Ingestion: Pushes Payload to Supabase
│   │   ├── dailyClosingService.ts       # Cash Drawer Reconciliation & Variance Calculations
│   │   ├── dashboardService.ts          # Home Dashboard Data Aggregation & Cache
│   │   ├── deviceId.ts                  # Unique Hardware Fingerprinting
│   │   ├── eJournalService.ts           # Immutable Electronic Sales Log Audit Trail
│   │   ├── eSalesService.ts             # BIR Monthly eSales Export Generator (RR 7-2024)
│   │   ├── expensePdf.ts                # PDF Generation for Expense Reports
│   │   ├── expenseService.ts            # Outflow Category Management
│   │   ├── licenseService.ts            # Ed25519 Cryptographic License Verification
│   │   ├── licenseToken.ts              # Local License File Handler
│   │   ├── monthlyReportCsv.ts          # CSV Export Engine for Monthly Financials
│   │   ├── monthlyReportPdf.ts          # PDF Generation for Monthly Financial Statements
│   │   ├── monthlyReportService.ts      # Monthly Financial Data Aggregations
│   │   ├── notifications.ts             # Low Stock Local Push Notifications
│   │   ├── payCustomerUtangService.ts   # Processes Utang Repayments
│   │   ├── pdfReport.ts                 # Core HTML-to-PDF Rendering Utility
│   │   ├── purchasePdf.ts               # PDF Generation for Kompra / Purchase Orders
│   │   ├── receiptService.ts            # Receipt Rendering & Printing via expo-print (58mm/80mm)
│   │   ├── receipt/                     # Receipt Composition Utilities
│   │   │   ├── receiptHtmlBuilder.ts    # HTML Template Builder for Printed Receipts
│   │   │   ├── receiptTextBuilder.ts    # Plain-Text / ESC-Style Layout Helpers
│   │   │   └── receiptTypes.ts          # Paper Size Specs & Receipt Data Contracts
│   │   ├── restoreService.ts            # Database Backup Restore & Table Wiping Logic
│   │   ├── stockPdf.ts                  # PDF Generation for Stock Inventories
│   │   ├── supabaseClient.ts            # Direct Supabase SDK Initialization (@supabase/supabase-js)
│   │   ├── trustedTime.ts               # Server Time Verification (Anti Clock-Tampering)
│   │   ├── utangPaymentService.ts       # Customer Credit Transactions
│   │   ├── utangReport.ts               # PDF Generation for Customer Credit Summaries
│   │   └── voidService.ts               # Transaction Cancellation & Stock Reversal Logic
│   │
│   ├── ui/                              # Theme System & Reusable Native UI Components
│   │   ├── ThemeContext.tsx             # Dynamic Color Theme Context Provider & Hook
│   │   ├── components.tsx               # Standard UI Primitives (Card, Button, Input, Modal, Badge)
│   │   └── theme.ts                     # Light/Dark Design Tokens & Color Palettes
│   │
│   └── utils/                           # Core Utilities & System Event Logging
│       └── auditLog.ts                  # BIR Immutable Audit Event Logger (RR 7-2024 Compliance)
│
├── components/                          # Reusable React Native UI Elements
├── constants/                           # Global Color Schemes, Fonts, & Styling Utilities
├── hooks/                               # Custom React Hooks (Theme Color Schemes)
├── assets/                              # Brand Logos, Fonts, & Cryptographic Keys
│   ├── license_public_keys.json         # Base64url Ed25519 Public Key Registry
│   ├── license_hashes.json              # License integrity hash catalog
│   └── images/                          # Brand logos, splash screen assets, app icons
├── package.json                         # Dependencies (Expo, SQLite, llama.rn, Supabase)
├── app.json                             # Expo Native App Configuration & Permissions
├── eas.json                             # Expo Application Services Build Profile Configuration
└── tsconfig.json                        # Strict TypeScript Rules & Path Aliases
```

---

## 2. Web Administration Dashboard (`baligya-dashboard`)

The administrative web portal is built with Next.js 15 App Router and maintained in its own repository (`baligya-dashboard`).

```text
baligya-dashboard/
├── app/                                 # Next.js App Router Pages & API Routes
│   ├── layout.tsx                       # Root Layout Wrapper
│   ├── page.tsx                         # Authentication & Landing Page
│   ├── globals.css                      # Global Custom CSS Stylesheet & Theme Design Tokens
│   ├── icon.png                         # Favicon Brand Icon
│   │
│   ├── dashboard/                       # Authenticated Web Portal Routes
│   │   ├── layout.tsx                   # Sidebar Navigation & Responsive Wrapper
│   │   ├── page.tsx                     # Main Financial Analytics Overview Dashboard
│   │   ├── admin/                       # View: Platform-Wide Store Administration & Diagnostics
│   │   ├── backups/                     # View: Cloud Backup Management (pos_backups bucket)
│   │   ├── expenses/                    # View: Daily Store Expenses Logs
│   │   ├── kompra/                      # View: Restocking & Supplier Purchases
│   │   ├── products/                    # View: Live Synced Product Catalog & Stock Mirror
│   │   ├── settings/                    # View: Store Information & Cloud Management
│   │   ├── shrinkage/                   # View: Itemized Stock Loss (Damage/Expired) Logs
│   │   ├── top-products/                # View: Top 10 Best-Selling Product Charts
│   │   └── utang/                       # View: Active Customer Credit Balances
│   │
│   ├── admin/                           # Standalone Dev Admin Access Portal
│   │   └── page.tsx                     # Passcode-protected dev admin interface
│   │
│   ├── context/                         # React Context Providers
│   │   └── StoreContext.tsx             # Global Store Session & Membership State
│   │
│   └── api/                             # Serverless Helper Endpoints (Route Handlers)
│       ├── invite/route.ts              # POST: Partner Invitation via Resend Email
│       ├── magic-link/route.ts          # POST: Passwordless Magic Login Dispatch
│       ├── members/route.ts             # GET: Store Members Directory (Auth-Enriched)
│       ├── members/[id]/route.ts        # DELETE/UPDATE: Remove or Modify a Member
│       ├── profile/route.ts             # POST: Update Display Name in Auth + store_members
│       └── admin/                       # Platform Administration Endpoints
│           ├── overview/route.ts        # GET: Platform Diagnostics & Global Metrics
│           ├── audit-logs/route.ts      # GET: Platform-Wide Audit Log Viewer
│           ├── stores/[id]/route.ts     # GET/PATCH: Individual Store Details & Management
│           └── stores/[id]/members/[memberId]/route.ts  # DELETE/PATCH: Store Member Administration
│
├── components/                          # Dashboard Components (Recharts Visualizations, Data Tables)
├── lib/                                 # Shared Libraries & Supabase Client Setup
├── public/                              # Static Public Assets
├── next.config.ts                       # Next.js Framework & Turbopack Configurations
├── package.json                         # Web Dependencies (Next 15, React 19, Recharts)
└── tsconfig.json                        # Strict TypeScript Configurations
```
