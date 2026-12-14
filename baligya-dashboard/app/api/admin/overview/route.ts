import { NextResponse } from 'next/server';
import { requireAdmin, createAdminDbClient, listAllAuthUsers } from '../../../../lib/adminAuth';

export async function GET(req: Request) {
  try {
    // ── SECURITY GATE (shared adminAuth helper) ─────────────────────
    // Access requires EITHER:
    //   A) the shared developer passcode (x-dev-passcode header), OR
    //   B) a valid Supabase session whose email is listed in the
    //      PLATFORM_ADMIN_EMAILS environment variable (comma-separated).
    //
    // SECURITY FIX: Previously, ANY authenticated user could read every
    // store's metadata, member roster, and owner emails here, because the
    // service-role client bypasses RLS entirely.
    const auth = await requireAdmin(
      req,
      'before refreshing admin diagnostics.',
      'overview-read',
      // Read-only diagnostics: short 1.5s burst guard so post-mutation
      // refreshes and immediate diagnostics clicks are never self-throttled.
      { windowMs: 1_500 }
    );
    if (!auth.ok) return auth.response;

    const { client: dbClient } = createAdminDbClient();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    // 1. Fetch stores
    const { data: rawStores, error: storesErr } = await dbClient
      .from('stores')
      .select('*')
      .order('created_at', { ascending: false });

    if (storesErr) {
      console.error('Error fetching stores:', storesErr);
      return NextResponse.json({ error: storesErr.message }, { status: 500 });
    }

    // 2. Fetch User Email/Suspension Map from Supabase Auth Admin if service key is present
    const userInfoMap = new Map<string, { email?: string; bannedUntil?: string | null }>();
    if (serviceRoleKey) {
      try {
        const allUsers = await listAllAuthUsers(dbClient);
        allUsers.forEach((u) => {
          if (u.id) {
            userInfoMap.set(u.id, {
              email: u.email || undefined,
              bannedUntil: u.banned_until || null
            });
          }
        });
      } catch (authErr) {
        console.warn('Could not fetch admin users for email mapping:', authErr);
      }
    }

    // 3. Fetch exact global counts (bypassing 1,000 row PostgREST limit)
    const [{ count: totalGlobalProductsCount }, { count: totalGlobalSummariesCount }] = await Promise.all([
      dbClient.from('cloud_products').select('*', { count: 'exact', head: true }),
      dbClient.from('daily_summaries').select('*', { count: 'exact', head: true })
    ]);

    // 4. Test storage bucket existence
    let storageBucketExists = false;
    try {
      const { data: bFiles, error: bErr } = await dbClient.storage.from('pos_backups').list('', { limit: 1 });
      if (!bErr && Array.isArray(bFiles)) {
        storageBucketExists = true;
      } else if (serviceRoleKey) {
        const { data: buckets } = await dbClient.storage.listBuckets();
        if (Array.isArray(buckets) && buckets.some((b: any) => b.name === 'pos_backups')) {
          storageBucketExists = true;
        }
      }
    } catch (e) {
      storageBucketExists = false;
    }

    // 5. Build telemetry per store accurately
    const storesList = await Promise.all(
      (rawStores || []).map(async (st: any) => {
        // Query per-store data with exact counts, members, and latest sync timestamps across all synced tables
        const [
          { data: rawMembers },
          { count: productCount, data: latestProduct },
          { count: closingsCount, data: latestSummary },
          { data: latestBir }
        ] = await Promise.all([
          dbClient.from('store_members').select('*').eq('store_id', st.id),
          dbClient.from('cloud_products').select('updated_at', { count: 'exact' }).eq('store_id', st.id).order('updated_at', { ascending: false }).limit(1),
          dbClient.from('daily_summaries').select('created_at, updated_at', { count: 'exact' }).eq('store_id', st.id).order('updated_at', { ascending: false }).limit(1),
          dbClient.from('store_bir_counters').select('updated_at').eq('store_id', st.id).limit(1)
        ]);

        const storeMembers = (rawMembers || []).map((m: any) => ({
          ...m,
          email: m.email || userInfoMap.get(m.user_id)?.email || m.user_id,
          banned_until: userInfoMap.get(m.user_id)?.bannedUntil || null
        }));

        const owner = storeMembers.find((m: any) => m.role === 'owner') || storeMembers[0];
        const ownerEmail = owner?.email || userInfoMap.get(owner?.user_id)?.email || owner?.user_id || 'Unknown Owner';

        // Check latest activity across store row, product syncs, daily closing summaries, and BIR counter syncs
        let latestSyncTs = st.last_synced_at ? new Date(st.last_synced_at).getTime() : 0;
        if (isNaN(latestSyncTs)) latestSyncTs = 0;

        if (latestProduct?.[0]?.updated_at) {
          const pTs = new Date(latestProduct[0].updated_at).getTime();
          if (!isNaN(pTs) && pTs > latestSyncTs) latestSyncTs = pTs;
        }

        if (latestSummary?.[0]?.updated_at || latestSummary?.[0]?.created_at) {
          const sTs = new Date(latestSummary[0].updated_at || latestSummary[0].created_at).getTime();
          if (!isNaN(sTs) && sTs > latestSyncTs) latestSyncTs = sTs;
        }

        if (latestBir?.[0]?.updated_at) {
          const bTs = new Date(latestBir[0].updated_at).getTime();
          if (!isNaN(bTs) && bTs > latestSyncTs) latestSyncTs = bTs;
        }

        return {
          id: st.id,
          store_name: st.store_name || 'Unnamed Store',
          store_code: st.store_code || null,
          created_at: st.created_at,
          last_synced_at: latestSyncTs > 0 ? new Date(latestSyncTs).toISOString() : st.last_synced_at,
          license_expiry_date: st.license_expiry_date || null,
          archived: st.archived === true,
          ownerEmail,
          memberCount: storeMembers.length,
          members: storeMembers,
          closingsCount: closingsCount || 0,
          productCount: productCount || 0,
          birSyncedAt: latestBir?.[0]?.updated_at || null,
          latestSummaryAt: latestSummary?.[0]?.updated_at || latestSummary?.[0]?.created_at || null,
        };
      })
    );

    const totalGlobalProducts = totalGlobalProductsCount ?? storesList.reduce((sum, s) => sum + s.productCount, 0);
    const totalGlobalSummaries = totalGlobalSummariesCount ?? storesList.reduce((sum, s) => sum + s.closingsCount, 0);

    const activeStoresCount = storesList.filter((s) => {
      if (!s.last_synced_at) return false;
      const syncTime = new Date(s.last_synced_at).getTime();
      if (isNaN(syncTime) || syncTime === 0) return false;
      const diffHours = (Date.now() - syncTime) / (1000 * 60 * 60);
      return diffHours >= -0.5 && diffHours < 24;
    }).length;

    // ── HEALTH ALERTS ("Needs Attention") ────────────────────────────
    // Purely additive computed field — existing consumers unaffected.
    const STALE_SYNC_HOURS = 72;      // >3 days without any sync
    const ZERO_CLOSING_DAYS = 7;      // registered >7d but never closed a day
    const BIR_STALE_HOURS = 168;      // BIR counters >7d behind summaries

    type Alert = {
      storeId: string;
      storeName: string;
      ownerEmail: string;
      code: 'never_synced' | 'stale_sync' | 'clock_skew' | 'zero_closings' | 'bir_not_backed_up' | 'bir_stale';
      severity: 'critical' | 'warning';
      message: string;
    };

    const alerts: Alert[] = [];

    for (const s of storesList) {
      if (s.archived) continue; // archived stores are intentionally retired

      const createdTs = s.created_at ? new Date(s.created_at).getTime() : 0;
      const ageDays = createdTs ? (Date.now() - createdTs) / (1000 * 60 * 60 * 24) : 0;

      if (!s.last_synced_at) {
        alerts.push({
          storeId: s.id,
          storeName: s.store_name,
          ownerEmail: s.ownerEmail,
          code: 'never_synced',
          severity: 'warning',
          message: 'Registered but has never synced to the cloud.'
        });
        continue;
      }

      const syncTs = new Date(s.last_synced_at).getTime();
      if (!isNaN(syncTs)) {
        const diffHours = (Date.now() - syncTs) / (1000 * 60 * 60);

        if (diffHours < -0.5) {
          alerts.push({
            storeId: s.id,
            storeName: s.store_name,
            ownerEmail: s.ownerEmail,
            code: 'clock_skew',
            severity: 'critical',
            message: `Device clock is skewed — last sync timestamp is ${Math.abs(Math.floor(diffHours))}h in the future.`
          });
        } else if (diffHours >= STALE_SYNC_HOURS) {
          alerts.push({
            storeId: s.id,
            storeName: s.store_name,
            ownerEmail: s.ownerEmail,
            code: 'stale_sync',
            severity: 'critical',
            message: `No sync for ${Math.floor(diffHours / 24)} days — device may be offline or sync is failing.`
          });
        }
      }

      if (s.closingsCount === 0 && ageDays >= ZERO_CLOSING_DAYS) {
        alerts.push({
          storeId: s.id,
          storeName: s.store_name,
          ownerEmail: s.ownerEmail,
          code: 'zero_closings',
          severity: 'warning',
          message: `Registered ${Math.floor(ageDays)} days ago but no daily closing has ever been recorded.`
        });
      }

      // BIR compliance monitoring
      const birTs = s.birSyncedAt ? new Date(s.birSyncedAt).getTime() : 0;
      const summaryTs = s.latestSummaryAt ? new Date(s.latestSummaryAt).getTime() : 0;

      if (s.closingsCount > 0 && !birTs) {
        alerts.push({
          storeId: s.id,
          storeName: s.store_name,
          ownerEmail: s.ownerEmail,
          code: 'bir_not_backed_up',
          severity: 'critical',
          message: `${s.closingsCount} closing record(s) exist but BIR counters have NEVER been backed up to the cloud.`
        });
      } else if (birTs && summaryTs && birTs < summaryTs) {
        const hoursBehind = (summaryTs - birTs) / (1000 * 60 * 60);
        if (hoursBehind >= BIR_STALE_HOURS) {
          alerts.push({
            storeId: s.id,
            storeName: s.store_name,
            ownerEmail: s.ownerEmail,
            code: 'bir_stale',
            severity: 'critical',
            message: `BIR counters are ${Math.floor(hoursBehind / 24)}+ days behind the latest daily summary.`
          });
        }
      }
    }

    // Critical first, then by store name.
    alerts.sort((a, b) =>
      (a.severity === b.severity)
        ? a.storeName.localeCompare(b.storeName)
        : (a.severity === 'critical' ? -1 : 1)
    );

    return NextResponse.json({
      success: true,
      hasServiceKey: !!serviceRoleKey,
      diagnostics: {
        dbPing: !storesErr,
        storageBucket: storageBucketExists,
        syncPipeline: totalGlobalSummaries > 0,
        totalSummariesCount: totalGlobalSummaries,
      },
      metrics: {
        totalStoresCount: storesList.length,
        totalGlobalProducts,
        totalGlobalSummaries,
        activeStoresCount,
      },
      alerts,
      stores: storesList,
    });
  } catch (err: any) {
    console.error('Admin Overview API error:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}

