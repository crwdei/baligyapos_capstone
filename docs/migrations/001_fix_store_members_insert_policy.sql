-- ============================================================================
-- Migration: 001_fix_store_members_insert_policy.sql
-- Purpose:   Close cross-store privilege-escalation vector on store_members
-- Context:   The original baseline DDL included a blanket self-insert policy
--            on store_members that allowed ANY authenticated user to join ANY
--            store with ANY role. This migration replaces that policy with an
--            ownership-verified INSERT policy.
-- Applied:   Production Supabase project (post-initial deployment)
-- ============================================================================

-- Step 1: Drop the original blanket self-insert policy (if it exists)
-- The original policy allowed: auth.uid() = user_id (any authenticated user
-- could insert themselves into any store with any role)
DROP POLICY IF EXISTS "allow_self_insert" ON store_members;
DROP POLICY IF EXISTS "members_insert_self" ON store_members;

-- Step 2: Create ownership-verified INSERT policy
-- Only store owners can add new members to their stores
CREATE POLICY "owner_insert_members" ON store_members
  FOR INSERT
  WITH CHECK (
    store_id IN (
      SELECT id FROM stores WHERE owner_id = auth.uid()
    )
  );

-- Step 3: Ensure the existing owner ALL policy still covers UPDATE/DELETE
-- (No change needed — "owner_manage_members" FOR ALL already handles this)
-- Verify with: SELECT * FROM pg_policies WHERE tablename = 'store_members';
