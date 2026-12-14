# Baligya POS — Partner Cloud Dashboard

The **Baligya Partner Dashboard** is a web reporting application built with Next.js, Supabase, and CSS styling. It gives store owners and business partners real-time visibility into daily sales summaries, expenses, inventory acquisitions (Kompra), customer credit balances (Utang), top-performing products, and spoilage/shrinkage logs.

---

## 🌟 Key Features & Recent Optimizations

### ⚡ 1. Database-Level Date Range Filtering
* **Server-Side Bounds:** Queries across all modules (`Overview`, `Expenses`, `Kompra`, `Top Products`, `Shrinkage`) filter records directly at the Supabase database level using `.gte()` and `.lte()` date range parameters.
* **Payload Reduction:** Prevents loading years of historical transactions over the network, maintaining fast page loads as data scales.

### 🎨 2. Shimmer Skeleton Loading States
* **UX Enhancements:** Replaced generic loading spinners with CSS shimmer animations across stat cards, financial metrics, and data tables on every dashboard sub-page.

### 📅 3. Native Month & Year Navigation
* **Quick Month Jump:** Interactive hidden HTML `<input type="month">` overlays on date headers allow owners to jump directly to any month and year in a single click.

### 🪶 4. Asset Compression & Speed Optimization
* **Favicon Optimization:** Compressed `icon.png` from **496 KB down to 23.5 KB** (95% reduction) for fast initial browser load times.

### 🔑 5. Login Input Normalization
* **Authentication Hygiene:** Email submissions automatically apply `.trim().toLowerCase()` sanitization to resolve mobile keyboard auto-correct and whitespace mismatch issues.

### 🌐 6. OpenGraph & SEO Metadata
* **Social Sharing:** Configured `metadataBase`, OpenGraph preview cards, `themeColor: #16a34a`, and responsive viewport properties in `app/layout.tsx`.

### 🛡️ 7. Client/Server Security Isolation
* **API Key Protection:** `RESEND_API_KEY` is restricted strictly to server-side Next.js API routes (`app/api/*`). Browser requests interact safely with Supabase via Row-Level Security (RLS) policies using the public anon key.

---

## 🛠️ Project Structure

```
baligya-dashboard/
├── app/
│   ├── api/
│   │   ├── admin/             # Platform admin diagnostics, store management & full wipe
│   │   ├── forgot-password/   # Owner self-service password reset email (Resend)
│   │   ├── invite/            # Store team invitation endpoint (Resend integration)
│   │   └── magic-link/        # Magic link authentication endpoint
│   ├── dashboard/
│   │   ├── page.tsx           # Overview sales & monthly summary dashboard
│   │   ├── expenses/          # Operating expense logs & filters
│   │   ├── kompra/            # Inventory purchase & resupply records
│   │   ├── utang/             # Customer credit balance snapshots
│   │   ├── top-products/      # Best-selling item analytics
│   │   ├── shrinkage/         # Damaged & expired goods loss logs
│   │   └── settings/          # Team & store settings
│   ├── globals.css            # Dark theme system & skeleton shimmer keyframes
│   ├── layout.tsx             # Root layout with OpenGraph & theme metadata
│   ├── reset-password/        # New-password form opened from the reset email
│   └── page.tsx               # Login page with magic link & email sanitization
├── lib/
│   └── supabase.ts            # Supabase BaaS client initializer
└── public/
    └── icon.png               # Compressed brand logo asset (23.5 KB)
```

---

## 🚀 Deployment

Deploy changes to Vercel production:

```bash
npx vercel --prod
```
