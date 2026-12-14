-- Create cloud_products table in Supabase for Multi-Store Products & Inventory Sync
CREATE TABLE IF NOT EXISTS public.cloud_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'General',
    barcode TEXT,
    pricing_mode TEXT NOT NULL DEFAULT 'FIXED',
    unit TEXT NOT NULL DEFAULT 'pc',
    selling_price_cents BIGINT NOT NULL DEFAULT 0,
    cost_price_cents BIGINT,
    reorder_level INT DEFAULT 5,
    track_stock INT NOT NULL DEFAULT 1,
    current_stock NUMERIC(10,3) NOT NULL DEFAULT 0,
    is_on_sale INT NOT NULL DEFAULT 0,
    sale_price_cents BIGINT,
    is_active INT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(store_id, product_id)
);

-- Safe migrations for existing table deployments
ALTER TABLE public.cloud_products ADD COLUMN IF NOT EXISTS is_on_sale INT DEFAULT 0;
ALTER TABLE public.cloud_products ADD COLUMN IF NOT EXISTS sale_price_cents BIGINT;
ALTER TABLE public.cloud_products ALTER COLUMN cost_price_cents DROP DEFAULT;
ALTER TABLE public.cloud_products ALTER COLUMN reorder_level DROP NOT NULL;

-- Enable Row Level Security
ALTER TABLE public.cloud_products ENABLE ROW LEVEL SECURITY;

-- Drop existing policy if any
DROP POLICY IF EXISTS "Allow store members to access store products" ON public.cloud_products;

-- Create policy allowing store members access to products for their store
CREATE POLICY "Allow store members to access store products" ON public.cloud_products
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.store_members
            WHERE store_members.store_id = cloud_products.store_id
            AND store_members.user_id = auth.uid()
        )
    );
