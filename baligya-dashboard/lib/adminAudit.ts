import { createClient } from '@supabase/supabase-js';

// ────────────────────────────────────────────────────────────────────
// Best-effort audit logging for Admin portal mutations.
//
// Design guarantee: a failed audit write NEVER breaks the main request —
// mutations succeed even if auditing fails, and the failure is surfaced
// via console + returned flag so routes can include it in their response.
// ────────────────────────────────────────────────────────────────────

export interface AdminAuditEntry {
  actorEmail: string;
  actorUserId?: string | null;
  action: string;          // e.g. 'store.rename', 'member.role_change'
  targetType: string;      // e.g. 'store' | 'store_member'
  targetId?: string | null;
  details?: Record<string, unknown>;
}

export async function logAdminAction(entry: AdminAuditEntry): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !serviceRoleKey) {
      console.warn('[admin-audit] Skipped: SUPABASE_SERVICE_ROLE_KEY not configured.', entry.action);
      return false;
    }

    const client = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    const { error } = await client.from('admin_audit_logs').insert({
      actor_email: entry.actorEmail,
      actor_user_id: entry.actorUserId ?? null,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      details: entry.details ?? {}
    });

    if (error) {
      console.error('[admin-audit] Insert failed:', error.message, entry.action);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('[admin-audit] Unexpected error:', err?.message || err, entry.action);
    return false;
  }
}
