import { NextResponse } from 'next/server';
import {
  requireAdmin,
  createAdminDbClient,
  clearBackupFolder,
  isProtectedAdminUser,
} from '../../../../../lib/adminAuth';
import { logAdminAction } from '../../../../../lib/adminAudit';

// ────────────────────────────────────────────────────────────────────
// Platform-admin store actions.
//
//   PATCH  /api/admin/stores/[id]
//          body: { action: 'rename' | 'reset_sync' | 'archive',
//                  store_name?, business_address?, archived? }
//
//   DELETE /api/admin/stores/[id]?confirmName=<exact current store_name>
//
// SAFETY DESIGN:
//   * Archive is SOFT — it only sets stores.archived for dashboard
//     visibility. No RLS policy references it, so tenant device sync is
//     never affected. This is the recommended way to retire a store.
//   * Reset Sync clears last_synced_at so a stuck device re-reports.
//   * DELETE is a HARD delete and cascades BIR counters + financial
//     history (per FK ON DELETE CASCADE). It requires the EXACT current
//     store name as confirmation and is fully audit-logged. Supabase
//     Auth users are NEVER deleted here.
// ────────────────────────────────────────────────────────────────────

async function fetchStore(client: any, storeId: string) {
  return client.from('stores').select('*').eq('id', storeId).single();
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAdmin(req, 'before another store action.', 'store-actions');
    if (!auth.ok) return auth.response;

    const resolvedParams = await params;
    const storeId = resolvedParams.id;
    if (!storeId) {
      return NextResponse.json({ error: 'Store ID is required.' }, { status: 400 });
    }

    const { client, hasServiceKey } = createAdminDbClient();
    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required for admin store actions.'
      }, { status: 503 });
    }

    const body = await req.json().catch(() => null);
    const action = typeof body?.action === 'string' ? body.action.trim() : '';

    const { data: store, error: fetchError } = await fetchStore(client, storeId);
    if (fetchError || !store) {
      return NextResponse.json({ error: 'Store not found.' }, { status: 404 });
    }

    let updatePayload: Record<string, unknown> | null = null;
    let auditAction = '';
    let details: Record<string, unknown> = {};

    if (action === 'rename') {
      const newName = typeof body?.store_name === 'string' ? body.store_name.trim() : '';
      if (!newName || newName.length > 120) {
        return NextResponse.json({ error: 'store_name must be between 1 and 120 characters.' }, { status: 400 });
      }
      const address = typeof body?.business_address === 'string' ? body.business_address.trim() : null;
      const nameChanged = newName !== store.store_name;
      const addressChanged = address !== null && address !== (store.business_address || '');

      if (!nameChanged && !addressChanged) {
        return NextResponse.json({ success: true, message: 'Store details unchanged.' });
      }

      updatePayload = {};
      const beforeDetails: Record<string, unknown> = {};
      const afterDetails: Record<string, unknown> = {};
      if (nameChanged) {
        updatePayload.store_name = newName;
        beforeDetails.store_name = store.store_name;
        afterDetails.store_name = newName;
      }
      if (addressChanged) {
        updatePayload.business_address = address || null;
        beforeDetails.business_address = store.business_address || null;
        afterDetails.business_address = address || null;
      }
      auditAction = 'store.rename';
      details = { before: beforeDetails, after: afterDetails };
    } else if (action === 'reset_sync') {
      updatePayload = { last_synced_at: null };
      auditAction = 'store.reset_sync';
      details = { cleared_last_synced_at: store.last_synced_at };
    } else if (action === 'archive') {
      const archived = !!body?.archived;
      if (!!store.archived === archived) {
        return NextResponse.json({ success: true, message: archived ? 'Store already archived.' : 'Store is not archived.' });
      }
      updatePayload = { archived };
      auditAction = archived ? 'store.archive' : 'store.unarchive';
      details = {
        store_name: store.store_name,
        note: archived
          ? 'Soft archive — dashboard visibility only; tenant sync unaffected.'
          : 'Store restored to active visibility.'
      };
    } else {
      return NextResponse.json({
        error: `Unknown action "${action}". Allowed: rename, reset_sync, archive.`
      }, { status: 400 });
    }

    const { error: updateError } = await client
      .from('stores')
      .update(updatePayload)
      .eq('id', storeId);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    const logged = await logAdminAction({
      actorEmail: auth.actor.email,
      actorUserId: auth.actor.userId,
      action: auditAction,
      targetType: 'store',
      targetId: storeId,
      details: { ...details, store_name: store.store_name }
    });

    return NextResponse.json({
      success: true,
      message:
        action === 'rename' ? 'Store renamed successfully.'
        : action === 'reset_sync' ? 'Sync timestamp reset. The device will report fresh on next sync.'
        : updatePayload?.archived ? 'Store archived (soft — tenant sync unaffected).'
        : 'Store unarchived.',
      auditLogged: logged
    });
  } catch (err: any) {
    console.error('Admin store PATCH error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAdmin(req, 'before another store deletion.', 'store-actions');
    if (!auth.ok) return auth.response;

    const resolvedParams = await params;
    const storeId = resolvedParams.id;
    if (!storeId) {
      return NextResponse.json({ error: 'Store ID is required.' }, { status: 400 });
    }

    const { client, hasServiceKey } = createAdminDbClient();
    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required for admin store actions.'
      }, { status: 503 });
    }

    const { data: store, error: fetchError } = await fetchStore(client, storeId);
    if (fetchError || !store) {
      return NextResponse.json({ error: 'Store not found.' }, { status: 404 });
    }

    // Confirmation gate: caller must supply the EXACT current store name.
    const { searchParams } = new URL(req.url);
    const confirmName = (searchParams.get('confirmName') || '').trim();
    if (!confirmName || confirmName !== (store.store_name || '')) {
      return NextResponse.json({
        error: 'Confirmation failed. Supply ?confirmName=<exact current store name> to hard-delete a store.'
      }, { status: 400 });
    }

    // Collect member user_ids before cascade delete so orphaned Auth accounts
    // can be removed afterwards (freeing their emails for re-registration).
    const { data: storeMembers } = await client
      .from('store_members')
      .select('user_id')
      .eq('store_id', storeId);

    const candidateUserIds = Array.from(
      new Set(
        [
          store.owner_id as string | null,
          ...((storeMembers || []).map((m: { user_id: string | null }) => m.user_id)),
        ].filter((uid): uid is string => Boolean(uid))
      )
    );

    // Hard delete — cascades to dependent rows per FK ON DELETE CASCADE.
    const { error: deleteError } = await client
      .from('stores')
      .delete()
      .eq('id', storeId);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    // Clean up this store's backup files in `pos_backups/<storeId>`
    const { filesDeleted: backupFilesDeleted } = await clearBackupFolder(client, storeId);

    // Delete any Auth accounts that now have zero store memberships / ownerships
    let deletedAuthUsers = 0;
    for (const uid of candidateUserIds) {
      const [
        { count: remainingMemberships, error: memErr },
        { count: remainingOwnedStores, error: ownErr },
      ] = await Promise.all([
        client.from('store_members').select('*', { count: 'exact', head: true }).eq('user_id', uid),
        client.from('stores').select('*', { count: 'exact', head: true }).eq('owner_id', uid),
      ]);
      // Fail safe: if either count query errored or returned null, do NOT delete the Auth user.
      if (memErr || ownErr || remainingMemberships === null || remainingOwnedStores === null) {
        console.warn('[Admin Store Delete] Skipping orphan check due to DB error:', uid, memErr?.message || ownErr?.message);
        continue;
      }
      if (remainingMemberships > 0 || remainingOwnedStores > 0) continue;

      const { data: userRes, error: getUserErr } = await client.auth.admin.getUserById(uid);
      if (getUserErr) {
        console.warn('[Admin Store Delete] Skipping user delete (getUserById failed):', uid, getUserErr.message);
        continue;
      }
      if (isProtectedAdminUser(uid, userRes?.user?.email, auth.actor.userId)) continue;

      const { error: delUserErr } = await client.auth.admin.deleteUser(uid);
      if (!delUserErr) {
        deletedAuthUsers++;
      } else {
        console.warn('[Admin Store Delete] Could not delete orphaned user:', uid, delUserErr.message);
      }
    }

    const logged = await logAdminAction({
      actorEmail: auth.actor.email,
      actorUserId: auth.actor.userId,
      action: 'store.delete',
      targetType: 'store',
      targetId: storeId,
      details: {
        store_name: store.store_name,
        backup_files_deleted: backupFilesDeleted,
        orphaned_auth_users_deleted: deletedAuthUsers,
        warning: 'HARD DELETE with cascade of BIR counters, backups, orphaned Auth users, and financial history.',
        deleted_store_row: store
      }
    });

    return NextResponse.json({
      success: true,
      message: `Store "${store.store_name}" permanently deleted (${backupFilesDeleted} backup file(s), ${deletedAuthUsers} Auth account(s) removed).`,
      auditLogged: logged
    });
  } catch (err: any) {
    console.error('Admin store DELETE error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
