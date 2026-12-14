# BaligyaPOS (`v1.0.95`)

**Baligya: A Mobile Point-of-Sale Application for Sari-Sari Store Management**

An offline-first Android Point-of-Sale (POS) application and cloud partner web dashboard built for Philippine sari-sari stores and micro-retail businesses.

- **Web Partner Dashboard:** [https://www.baligya.cloud/](https://www.baligya.cloud/)
- **Authors:** Marco Antonio V. Lledo, Louie Khen Guiritan
- **Institution:** Surigao del Norte State University (College of Computing & Information Sciences)

---

## System Overview

### 1. Mobile POS Application (`app/`, `src/`)
Built with **React Native**, **Expo SDK 54**, **TypeScript**, and **SQLite (`expo-sqlite`)**:
- **Offline-First POS & Inventory:** Barcode/SKU lookup, cart & checkout (`checkoutService`), integer-cents precision, SC/PWD discount math, and HTML-to-PDF receipt generation (`expo-print`).
- **Utang (Credit) & Store Ledgers:** Customer credit tracking, partial/full utang settlement, wholesale restocking (*Kompra*), operating expenses, shrinkage logs, and daily closing reconciliation.
- **On-Device Tagalog/Bisaya NLP Assistant (`src/services/nlp/`):** Offline query normalization, intent matching, and SQLite reporting without external LLM calls.
- **Data Integrity & Backups:** SQLite WAL mode, trusted clock guard, offline Ed25519 license verification (`tweetnacl`), local `.db` backups, and asynchronous Supabase cloud sync.

### 2. Cloud Partner Web Dashboard (`baligya-dashboard/`)
Built with **Next.js**, **Supabase**, and **Resend**:
- Real-time cloud views for daily sales trends, expenses, *kompra*, *utang* balances, top products, shrinkage logs, and backup snapshots.
- Email + password and magic-link authentication, role-based store memberships (`owner` / `viewer`), and server-side admin endpoints.

---

## Repository Structure

```text
├── app/                         # Expo Router mobile screens & tabs
├── src/
│   ├── infra/                   # SQLite schema, DB setup, repositories
│   ├── services/                # Checkout, utang, closings, sync, PDF, NLP
│   ├── ui/                      # Shared components & theme context
│   └── utils/                   # Audit logger
├── assets/                      # App icons, splash & public license keys
├── baligya-dashboard/           # Next.js partner web dashboard
├── docs/capstone_documentation/ # Architecture, DB dictionary, API & setup docs
└── scripts/                     # NLP audit suites & license utilities
```

---

## Local Setup

### Mobile App (Expo / Android)
```bash
npm install
npx expo start
# Build release APK:
npm run build:apk
```

### Web Dashboard (`baligya-dashboard/`)
```bash
cd baligya-dashboard
npm install
npm run dev
```

See [docs/capstone_documentation/7_installation_and_setup.md](docs/capstone_documentation/7_installation_and_setup.md) for required environment variables (`EXPO_PUBLIC_SUPABASE_*`, `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`) and database setup scripts in `docs/`.
