# Chapter 4: System Architecture and Technology Stack

## 4.1 Architectural Design
Baligya POS uses a Backend-as-a-Service (BaaS) architecture. Instead of routing traffic through a custom middle-tier API server, the offline mobile app and the web dashboard connect directly to Supabase when network access is available.

### 4.1.1 Core Subsystems
1. **Primary POS Node (Android):** Runs on the merchant's Android phone. Handles checkouts, inventory deductions, and daily cash reconciliations against an embedded SQLite database.
2. **Offline Licensing Engine:** Validates digital license tokens locally using Ed25519 public-key cryptography without calling an external authorization server.
3. **Cloud Backend (Supabase):** Stores daily closing summaries, catalog mirrors, expenses, and database backups in managed PostgreSQL with Row Level Security.
4. **Web Dashboard (Next.js 15):** Client-rendered React dashboard with serverless route handlers for store invitations, member permissions, and sales reports.

## 4.2 Technology Stack

### 4.2.1 Core Framework Versions

| Subsystem | Technology | Deployed Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Mobile Runtime** | React Native | `0.81.5` | Cross-platform mobile runtime |
| **Mobile Framework**| Expo SDK | `54.0.33` (SDK 54) | Native modules and file-based routing |
| **Mobile UI Library**| React | `19.1.0` | Mobile UI component rendering |
| **Local Database** | `expo-sqlite` | `~16.0.10` | SQLite engine with Write-Ahead Logging (WAL) |
| **Local Cryptography**| `tweetnacl` | `^1.0.3` | Detached Ed25519 signature checks |
| **On-Device AI** | `llama.rn` | `^0.11.4` | Offline GGUF language model runtime |
| **Cloud SDK** | `@supabase/supabase-js` | `^2.109.0` | PostgreSQL queries and auth |
| **Web Framework** | Next.js App Router | `15.5.23` | Serverless route handlers and dashboard shell |
| **Web UI Library** | React | `19.1.0` | Dashboard interface |
| **Data Visualization**| Recharts | `^3.10.1` | Financial analytics charts |
| **Email Service** | Resend SDK | `^6.21.0` | Partner invites and magic links |

### 4.2.2 Frontend Architecture
* **React Native & Expo Router (Mobile App):** Compiles to native Android APKs. Expo Router handles file-based navigation, modal sheets, and bottom tabs.
* **Next.js 15 App Router (Web Dashboard):** Uses client components (`'use client'`) styled with vanilla CSS custom properties, backed by serverless route handlers that interact with Supabase Auth and Resend.
* **Dashboard Data Fetching:** Queries Supabase with date-range filters (`.gte` / `.lte`) and displays loading skeleton states while awaiting data.

### 4.2.3 Backend and Cloud Services
* **Supabase (PostgreSQL & Auth):** Manages user sessions, relational data tables, and row-level access control.
* **Resend API:** Sends store invitations and magic login links through Next.js serverless route handlers (`app/api/invite` and `app/api/magic-link`).

### 4.2.4 Local Data Persistence
* **SQLite with WAL Mode:** Write-Ahead Logging (WAL) keeps the local database consistent if the device loses power during a checkout transaction.

## 4.3 Security & System Integrity

1. **Ed25519 Asymmetric Licensing:** The app validates signed license strings using TweetNaCl against the phone's hardware UUID (`deviceId.ts`), preventing the app and license key from being copied to another device.
2. **Clock Rollback Protection:** SQLite `app_meta` tracks the latest recorded calendar date (`last_app_open_date`). On startup, `licenseService.ts` checks if the current date is earlier than the recorded date; if so, it alerts the user and redirects to `app/expired.tsx`. Additionally, `dateGuard.ts` blocks database writes if the clock has moved backward.
3. **Tenant Data Isolation:** Supabase tables enforce a `store_id` foreign key and Row Level Security (RLS) policies so store members only read and write data belonging to their store.
4. **Local AI Privacy:** Inference runs directly on the device using `llama.rn`, so sales numbers and customer records never leave the phone.
