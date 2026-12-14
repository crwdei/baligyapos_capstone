'use client';
import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../../lib/format';
import { useStore } from '../../context/StoreContext';

export default function UtangPage() {
  const { currentStoreId, loading: storeLoading } = useStore();
  const [utangs, setUtangs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function loadData() {
      if (storeLoading) return;
      if (!currentStoreId) {
        if (alive) setLoading(false);
        return;
      }

      const cacheKey = `dash:utang:${currentStoreId}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setUtangs(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      const { data: latestDate } = await supabase
        .from('utang_snapshots')
        .select('snapshot_date')
        .eq('store_id', currentStoreId)
        .order('snapshot_date', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!alive) return;

      if (latestDate) {
        const { data, error } = await fetchAllRows<any>((from, to) =>
          supabase
            .from('utang_snapshots')
            .select('*')
            .eq('store_id', currentStoreId)
            .eq('snapshot_date', latestDate.snapshot_date)
            .order('balance_cents', { ascending: false })
            .range(from, to)
        );
        if (!alive) return;

        if (!error && data) {
          setUtangs(data);
          setPageCache(cacheKey, data);
        }
      } else if (!cached) {
        setUtangs([]);
      }
      setLoading(false);
    }
    loadData();
    return () => { alive = false; };
  }, [currentStoreId, storeLoading]);

  const fmt = formatPhp;
  const totalUtang = utangs.reduce((sum, u) => sum + (u.balance_cents || 0), 0);

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <header style={{ marginBottom: '32px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', marginBottom: '4px' }}>Utang Records</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>Current customer balances</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: '500', marginBottom: '2px' }}>Total Collectibles</div>
          <div style={{ fontSize: '20px', fontWeight: '700', color: 'var(--danger)' }}>{fmt(totalUtang)}</div>
        </div>
      </header>

      {loading ? (
        <UtangSkeleton />
      ) : utangs.length > 0 ? (
        <div className="panel table-responsive">
          <table style={{ width: '100%', minWidth: '400px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '16px', fontWeight: '500' }}>Customer Name</th>
                <th style={{ padding: '16px', fontWeight: '500', textAlign: 'right' }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {utangs.map((u, idx) => (
                <tr key={u.id ?? `${u.customer_name}-${idx}`} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '16px', fontWeight: '500', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Users size={14} color="var(--accent-primary)" />
                      {u.customer_name}
                    </div>
                  </td>
                  <td style={{ padding: '16px', fontWeight: '600', color: 'var(--danger)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {fmt(u.balance_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel" style={{ padding: '48px', textAlign: 'center' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>🎉</div>
          <h3 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '4px' }}>Zero Utang!</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>No recorded credit balances found.</p>
        </div>
      )}
    </div>
  );
}

function UtangSkeleton() {
  return (
    <div className="panel" style={{ padding: '20px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="skeleton" style={{ width: '100%', height: '24px' }} />
        <div className="skeleton" style={{ width: '100%', height: '24px' }} />
        <div className="skeleton" style={{ width: '100%', height: '24px' }} />
      </div>
    </div>
  );
}

