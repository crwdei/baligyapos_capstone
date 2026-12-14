import { NextResponse } from 'next/server';
import {
  requireAdmin,
  createAdminDbClient,
  clearBackupFolder,
  isProtectedAdminUser,
} from '../../../../lib/adminAuth';
import { logAdminAction } from '../../../../lib/adminAudit';

// ────────────────────────────────────────────────────────────────────
// POST /api/admin/wipe
// Body: { confirmPhrase: 'WIPE ALL DATA' }
//
// Full platform reset (for staging/testing or starting fresh):
//   1. Empties all files in the `pos_backups` storage bucket (bucket kept)
//   2. Deletes all rows from all cloud sync & store tables + old audit logs
//   3. Deletes all non-platform-admin Supabase Auth users
//   4. Writes a fresh `platform.wipe_all` entry to `admin_audit_logs`
// ────────────────────────────────────────────────────────────────────

const REQUIRED_PHRASE = 'WIPE ALL DATA';

const CHILD_TABLES = [
  'cloud_shrinkage',
  'cloud_purchases',
  'cloud_expenses',
  'utang_snapshots',
  'daily_top_products',
  'daily_summaries',
  'cloud_products',
  'store_bir_counters',
  'store_members',
] as const;

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req, 'before running another platform wipe.', 'platform-wipe');
    if (!auth.ok) return auth.response;

    const { client, hasServiceKey } = createAdminDbClient();
    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required to wipe platform data.'
      }, { status: 503 });
    }

    const body = await req.json().catch(() => null);
    const confirmPhrase = typeof body?.confirmPhrase === 'string' ? body.confirmPhrase.trim() : '';
    if (confirmPhrase !== REQUIRED_PHRASE) {
      return NextResponse.json({
        error: `Confirmation failed. Supply { confirmPhrase: "${REQUIRED_PHRASE}" } to wipe all data.`
      }, { status: 400 });
    }

    const { count: storesBefore } = await client
      .from('stores')
      .select('*', { count: 'exact', head: true });

    // 1. Empty `pos_backups` bucket contents (keep bucket itself)
    const { filesDeleted, foldersCleared } = await clearBackupFolder(client, '');

    // 2. Delete child tables first (note: store_members.invited_by has no ON DELETE CASCADE),
    //    then stores, then old audit logs.
    const warnings: string[] = [];
    for (const table of CHILD_TABLES) {
      const { error } = await client.from(table).delete().not('store_id', 'is', null);
      if (error) {
        console.warn(`[Admin Wipe] Table ${table} delete warning:`, error.message);
        warnings.push(`${table}: ${error.message}`);
      }
    }

    const { error: storesDelErr } = await client.from('stores').delete().not('id', 'is', null);
    if (storesDelErr) {
      return NextResponse.json({ error: `Failed to delete stores: ${storesDelErr.message}` }, { status: 500 });
    }

    const { error: auditDelErr } = await client.from('admin_audit_logs').delete().not('id', 'is', null);
    if (auditDelErr) {
      console.warn('[Admin Wipe] admin_audit_logs delete warning:', auditDelErr.message);
      warnings.push(`admin_audit_logs: ${auditDelErr.message}`);
    }

    // 3. Delete all non-admin Supabase Auth users across all pages
    let deletedUsersCount = 0;
    const perPage = 1000;
    const MAX_ITERATIONS = 50;
    for (let page = 1, iter = 0; iter < MAX_ITERATIONS; page++, iter++) {
      const { data: usersData, error: listErr } = await client.auth.admin.listUsers({ page, perPage });
      if (listErr) {
        warnings.push(`listUsers(page ${page}): ${listErr.message}`);
        break;
      }
      const users = usersData?.users || [];
      if (users.length === 0) break;

      const usersToDelete = users.filter((u) => !isProtectedAdminUser(u.id, u.email, auth.actor.userId));
      let deletedInPage = 0;
      for (const u of usersToDelete) {
        const { error: delUserErr } = await client.auth.admin.deleteUser(u.id);
        if (!delUserErr) {
          deletedUsersCount++;
          deletedInPage++;
        } else {
          console.warn('[Admin Wipe] Could not delete user:', u.email, delUserErr.message);
          warnings.push(`deleteUser(${u.email || u.id}): ${delUserErr.message}`);
        }
      }

      if (users.length < perPage) break;
      // Re-query the same page when users were removed (list shifts); advance only if none were removed.
      if (deletedInPage > 0) page--;
    }

    // 4. Record fresh audit log entry
    const logged = await logAdminAction({
      actorEmail: auth.actor.email,
      actorUserId: auth.actor.userId,
      action: 'platform.wipe_all',
      targetType: 'platform',
      targetId: 'all',
      details: {
        stores_deleted: storesBefore || 0,
        auth_users_deleted: deletedUsersCount,
        backup_files_deleted: filesDeleted,
        backup_folders_cleared: foldersCleared,
        ...(warnings.length > 0 ? { warnings } : {}),
      }
    });

    return NextResponse.json({
      success: true,
      message:
        warnings.length > 0
          ? `Wiped ${storesBefore || 0} store(s), ${deletedUsersCount} Auth account(s), and ${filesDeleted} backup file(s) with ${warnings.length} warning(s).`
          : `Wiped ${storesBefore || 0} store(s), ${deletedUsersCount} Auth account(s), and ${filesDeleted} backup file(s).`,
      deleted: {
        stores: storesBefore || 0,
        authUsers: deletedUsersCount,
        backupFiles: filesDeleted,
        backupFolders: foldersCleared,
      },
      ...(warnings.length > 0 ? { warnings } : {}),
      auditLogged: logged,
    });
  } catch (err: unknown) {
    console.error('Admin wipe POST error:', err);
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
