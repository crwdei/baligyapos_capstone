import { NextResponse } from 'next/server';
import { requireAdmin, createAdminDbClient } from '../../../../lib/adminAuth';

// GET /api/admin/audit-logs?limit=50&offset=0&action=<prefix>&targetId=<id>
// Paginated read of the admin audit trail. Read-only; same security gate
// as all other admin routes.

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(
      req,
      'before reading the audit trail again.',
      'audit-read',
      // Audit trail reads are a single cheap query — exempt from rate
      // limiting so manual "Refresh Log" clicks are never blocked.
      { skipRateLimit: true }
    );
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const rawLimit = parseInt(searchParams.get('limit') || '50', 10);
    const rawOffset = parseInt(searchParams.get('offset') || '0', 10);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 50, 1), 200);
    const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);
    const actionFilter = (searchParams.get('action') || '').trim();
    const targetIdFilter = (searchParams.get('targetId') || '').trim();

    const { client, hasServiceKey } = createAdminDbClient();

    if (!hasServiceKey) {
      return NextResponse.json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is required to read the audit trail.',
        logs: [],
        total: 0,
        hasServiceKey: false
      }, { status: 503 });
    }

    let query = client
      .from('admin_audit_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (actionFilter) query = query.ilike('action', `${actionFilter}%`);
    if (targetIdFilter) query = query.eq('target_id', targetIdFilter);

    const { data: logs, error, count } = await query;

    if (error) {
      // Table may not exist yet if migration 002 hasn't been run.
      console.error('Audit logs fetch error:', error.message);
      return NextResponse.json({
        error: `Could not read audit trail (${error.message}). Has migration 002_admin_features.sql been run?`,
        logs: [],
        total: 0
      }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      logs: logs || [],
      total: count || 0,
      limit,
      offset
    });
  } catch (err: any) {
    console.error('Audit logs API error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
