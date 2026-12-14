import { NextResponse } from 'next/server';
import { requireAdmin, createAdminDbClient, isProtectedAdminUser } from '../../../../../../../lib/adminAuth';
import { logAdminAction } from '../../../../../../../lib/adminAudit';

// ────────────────────────────────────────────────────────────────────
// Platform-admin member actions.
//
//   PATCH  /api/admin/stores/[storeId]/members/[memberId]
//          body: { suspended: boolean }
//          Suspends (bans) or unsuspends the member's AUTH ACCOUNT via
//          the Supabase admin API. Membership rows are untouched.
//
//   DELETE /api/admin/stores/[storeId]/members/[memberId]
//
// Unlike /api/members/[id] (which requires the caller to be a store
// OWNER), these routes run under the platform-admin gate.
//
// DESIGN NOTES:
//   * Role changes are intentionally NOT supported here — ownership must
//     only come from store creation (DB constraint: role IN ('owner','viewer')).
//   * Suspension uses Supabase Auth ban: blocks new logins immediately;
//     existing sessions die naturally at JWT expiry (~1h). No RLS changes.
//
// SAFETY GUARDS:
//   * Target member must belong to the given store.
//   * Cannot suspend your own admin account.
//   * Cannot suspend the LAST OWNER of a store (would orphan it).
//   * Every mutation is audit-logged.
// ────────────────────────────────────────────────────────────────────

// ~100 years — effectively permanent until manually unsuspended.
const SUSPEND_BAN_DURATION = '876000h';

async function resolveTarget(client: any, memberId: string, storeId: string) {
  const { data: member, error } = await client
    .from('store_members')
    .select('*')
    .eq('id', memberId)
    .eq('store_id', storeId)
    .single();
  return { member, error };
}

async function countOwners(client: any, storeId: string): Promise<number> {
  const { data: owners } = await client
    .from('store_members')
    .select('id')
    .eq('store_id', storeId)
    .eq('role', 'owner');
  return owners?.length || 0;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; memberId: string }> }) {
  try {
    const auth = await requireAdmin(req, 'before another suspend action.', 'member-actions');
    if (!auth.ok) return auth.response;

    const resolvedParams = await params;
    // Route folder is [id], so Next.js supplies `id` (the store id), not `storeId`.
    const { id: storeId, memberId } = resolvedParams;
    if (!storeId || !memberId) {
      return NextResponse.json({ error: 'Store ID and Member ID are required.' }, { status: 400 });
    }

    const { client, hasServiceKey } = createAdminDbClient();
    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required for admin member actions.'
      }, { status: 503 });
    }

    const body = await req.json().catch(() => null);
    if (typeof body?.suspended !== 'boolean') {
      return NextResponse.json({ error: 'Body must be { suspended: boolean }.' }, { status: 400 });
    }
    const suspend = body.suspended;

    const { member: target, error: fetchError } = await resolveTarget(client, memberId, storeId);
    if (fetchError || !target) {
      return NextResponse.json({ error: 'Member not found in this store.' }, { status: 404 });
    }

    // Guard: never suspend your own account or another platform administrator.
    if (suspend) {
      const { data: authUserRes } = await client.auth.admin.getUserById(target.user_id);
      const targetEmail = authUserRes?.user?.email || target.email || null;
      if (isProtectedAdminUser(target.user_id, targetEmail, auth.actor.userId)) {
        return NextResponse.json(
          { error: 'Forbidden: Cannot suspend your own account or a platform administrator.' },
          { status: 403 }
        );
      }
    }

    // Guard: cannot suspend the LAST owner (would orphan the store).
    if (suspend && (target.role || '').toLowerCase() === 'owner') {
      const owners = await countOwners(client, storeId);
      if (owners <= 1) {
        return NextResponse.json({
          error: 'Forbidden: Cannot suspend the last owner of the store.'
        }, { status: 403 });
      }
    }

    // Suspend = ban the AUTH account. Membership row is untouched, so
    // unsuspending fully restores access (data, history, everything).
    const { error: banError } = await client.auth.admin.updateUserById(
      target.user_id,
      { ban_duration: suspend ? SUSPEND_BAN_DURATION : 'none' }
    );

    if (banError) {
      return NextResponse.json({ error: banError.message }, { status: 500 });
    }

    const logged = await logAdminAction({
      actorEmail: auth.actor.email,
      actorUserId: auth.actor.userId,
      action: suspend ? 'member.suspend' : 'member.unsuspend',
      targetType: 'store_member',
      targetId: memberId,
      details: {
        store_id: storeId,
        member_email: target.email || target.user_id,
        user_id: target.user_id,
        method: 'supabase_auth_ban',
        note: suspend
          ? 'Auth account banned; existing sessions expire within ~1h. Membership and data intact.'
          : 'Auth ban lifted; account can sign in again.'
      }
    });

    return NextResponse.json({
      success: true,
      message: suspend
        ? `${target.email || target.user_id} suspended. Existing sessions expire within ~1 hour.`
        : `${target.email || target.user_id} unsuspended and can sign in again.`,
      auditLogged: logged
    });
  } catch (err: any) {
    console.error('Admin member PATCH error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; memberId: string }> }) {
  try {
    const auth = await requireAdmin(req, 'before removing another member.', 'member-actions');
    if (!auth.ok) return auth.response;

    const resolvedParams = await params;
    // Route folder is [id], so Next.js supplies `id` (the store id), not `storeId`.
    const { id: storeId, memberId } = resolvedParams;
    if (!storeId || !memberId) {
      return NextResponse.json({ error: 'Store ID and Member ID are required.' }, { status: 400 });
    }

    const { client, hasServiceKey } = createAdminDbClient();
    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required for admin member actions.'
      }, { status: 503 });
    }

    const { member: target, error: fetchError } = await resolveTarget(client, memberId, storeId);
    if (fetchError || !target) {
      return NextResponse.json({ error: 'Member not found in this store.' }, { status: 404 });
    }

    // Guard: never remove your own membership from the admin panel.
    if (auth.actor.userId && target.user_id === auth.actor.userId) {
      return NextResponse.json({ error: 'Forbidden: You cannot remove your own store membership.' }, { status: 403 });
    }

    // Guard: cannot remove the LAST owner.
    if ((target.role || '').toLowerCase() === 'owner') {
      const owners = await countOwners(client, storeId);
      if (owners <= 1) {
        return NextResponse.json({
          error: 'Forbidden: Cannot remove the last owner of the store.'
        }, { status: 403 });
      }
    }

    // Note: the Supabase AUTH user itself is intentionally left untouched —
    // only this user's membership of THIS store is removed. The user may
    // still be a member of other stores.
    const { error: deleteError } = await client
      .from('store_members')
      .delete()
      .eq('id', memberId);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    const logged = await logAdminAction({
      actorEmail: auth.actor.email,
      actorUserId: auth.actor.userId,
      action: 'member.remove',
      targetType: 'store_member',
      targetId: memberId,
      details: {
        store_id: storeId,
        removed_member: {
          email: target.email || target.user_id,
          user_id: target.user_id,
          role: target.role
        },
        note: 'Only membership removed; Supabase Auth account untouched.'
      }
    });

    return NextResponse.json({
      success: true,
      message: `Member ${target.email || target.user_id} removed from the store.`,
      auditLogged: logged
    });
  } catch (err: any) {
    console.error('Admin member DELETE error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
