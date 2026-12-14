'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../../lib/format';
import { useStore } from '../../context/StoreContext';
import { AlertTriangle, Search, ChevronLeft, ChevronRight, PackageX, Calendar } from 'lucide-react';

export default function ShrinkagePage() {
  const { currentStoreId, loading: storeLoading } = useStore();
  const [allShrinkage, setAllShrinkage] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const today = new Date();
  const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);

  useEffect(() => {
    let alive = true;
    async function loadData() {
      if (storeLoading) return;
      if (!currentStoreId) {
        if (alive) setLoading(false);
        return;
      }

      const cacheKey = `dash:shrinkage:${currentStoreId}:${selectedMonth}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setAllShrinkage(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      const startDate = `${selectedMonth}-01`;
      const [y, m] = selectedMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

      const { data, error } = await fetchAllRows<any>((from, to) =>
        supabase
          .from('cloud_shrinkage')
          .select('*')
          .eq('store_id', currentStoreId)
          .gte('shrinkage_date', startDate)
          .lte('shrinkage_date', endDate)
          .order('shrinkage_date', { ascending: false })
          .range(from, to)
      );
      if (!alive) return;

      if (!error && data) {
        setAllShrinkage(data);
        setPageCache(cacheKey, data);
      } else if (!cached) {
        setAllShrinkage([]);
      }
      setLoading(false);
    }
    loadData();
    return () => { alive = false; };
  }, [currentStoreId, selectedMonth, storeLoading]);

  const formatMonthLabel = (mStr: string) => {
    const [y, m] = mStr.split('-').map(Number);
    const date = new Date(y, m - 1, 1);
    return date.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  };

  const handlePrevMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const fmt = formatPhp;

  const filteredShrinkage = allShrinkage.filter(s => 
    (s.product_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (s.reason || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (s.note || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (s.shrinkage_date || '').includes(searchTerm)
  );

  const totalFilteredCents = filteredShrinkage.reduce((sum, s) => sum + (s.total_loss_cents || 0), 0);
  const damageCents = filteredShrinkage.filter(s => s.reason === 'DAMAGE').reduce((sum, s) => sum + (s.total_loss_cents || 0), 0);
  const expiredCents = filteredShrinkage.filter(s => s.reason === 'EXPIRED').reduce((sum, s) => sum + (s.total_loss_cents || 0), 0);

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={24} color="#f59e0b" />
            Shrinkage & Spoilage Logs
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            Itemized breakdown of inventory losses due to damage or expiration.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-elevated)', padding: '4px 8px', borderRadius: '8px', height: '36px' }}>
            <button onClick={handlePrevMonth} style={{ background: 'transparent', border: 'none', color: 'var(--text-main)', cursor: 'pointer', padding: '4px' }}>
              <ChevronLeft size={18} />
            </button>
            
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: '600', minWidth: '110px', textAlign: 'center', cursor: 'pointer' }}>
                {formatMonthLabel(selectedMonth)}
              </span>
              <input 
                type="month" 
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  opacity: 0,
                  cursor: 'pointer'
                }}
                title="Click to jump to any Month & Year"
              />
            </div>

            <button onClick={handleNextMonth} style={{ background: 'transparent', border: 'none', color: 'var(--text-main)', cursor: 'pointer', padding: '4px' }}>
              <ChevronRight size={18} />
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input 
              type="text" 
              placeholder="Search product, reason, note..." 
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{
                padding: '8px 12px 8px 36px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '14px',
                width: '250px',
                height: '36px'
              }}
            />
          </div>
        </div>
      </header>

      {loading ? (
        <ShrinkageSkeleton />
      ) : (
        <>
          {/* Metric Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Total Shrinkage Loss
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: '#f59e0b', marginTop: '6px' }}>
                {fmt(totalFilteredCents)}
              </div>
            </div>

            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Damaged Loss
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: 'var(--danger)', marginTop: '6px' }}>
                {fmt(damageCents)}
              </div>
            </div>

            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Expired Loss
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: '#a855f7', marginTop: '6px' }}>
                {fmt(expiredCents)}
              </div>
            </div>

            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Total Records
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: 'var(--text-main)', marginTop: '6px' }}>
                {filteredShrinkage.length}
              </div>
            </div>
          </div>

          <div className="panel table-responsive">
            <table style={{ width: '100%', minWidth: '700px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '13px' }}>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Date</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Product</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Qty</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Reason</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Cost / Unit</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Total Loss</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {filteredShrinkage.length > 0 ? (
                  filteredShrinkage.map((s, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '12px 16px', fontWeight: '500', whiteSpace: 'nowrap' }}>{s.shrinkage_date}</td>
                      <td style={{ padding: '12px 16px', fontWeight: '600', color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                        {s.product_name}
                      </td>
                      <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                        {s.qty} {s.unit || 'pc'}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ 
                          background: s.reason === 'DAMAGE' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(168, 85, 247, 0.15)', 
                          color: s.reason === 'DAMAGE' ? '#ef4444' : '#c084fc',
                          padding: '4px 8px', 
                          borderRadius: '4px', 
                          fontSize: '12px',
                          fontWeight: '600'
                        }}>
                          {s.reason}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {fmt(s.cost_per_unit_cents)}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: '600', color: '#f59e0b', whiteSpace: 'nowrap' }}>
                        {fmt(s.total_loss_cents)}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-muted)', fontSize: '13px' }}>
                        {s.note || '-'}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      {searchTerm ? "No shrinkage logs match your search." : "No shrinkage logs found for this period."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function ShrinkageSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="skeleton" style={{ width: '60%', height: '14px' }} />
            <div className="skeleton" style={{ width: '80%', height: '26px' }} />
          </div>
        ))}
      </div>
      <div className="panel" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
        </div>
      </div>
    </div>
  );
}

