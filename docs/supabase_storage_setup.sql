-- Run this in your Supabase SQL Editor to set up the POS Backups bucket and security policies

-- 1. Create the pos_backups bucket (private)
INSERT INTO storage.buckets (id, name, public) 
VALUES ('pos_backups', 'pos_backups', false)
ON CONFLICT (id) DO NOTHING;

-- 2. Create the RLS Policy for secure access
-- This ensures that a user can only read, upload, or delete files if their 
-- auth.uid() is an owner/member of the store matching the folder name (which is the store_id).

CREATE POLICY "Store owners can manage their backups"
ON storage.objects FOR ALL
USING (
  bucket_id = 'pos_backups' AND
  (auth.uid() IN (
    SELECT user_id FROM public.store_members 
    WHERE store_id::text = (storage.foldername(name))[1]
  ))
);
