'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../../lib/format';
import { useStore } from '../../context/StoreContext';
import { Package, ChevronLeft, ChevronRight } from 'lucide-react';

export default function TopProductsPage() {
  const { currentStoreId, loading: storeLoading } = useStore();
  const [allData, setAllData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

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

      const cacheKey = `dash:top-products:${currentStoreId}:${selectedMonth}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setAllData(cached);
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
          .from('daily_top_products')
          .select('*')
          .eq('store_id', currentStoreId)
          .gte('closing_date', startDate)
          .lte('closing_date', endDate)
          .range(from, to)
      );
      if (!alive) return;

      if (!error && data) {
        setAllData(data);
        setPageCache(cacheKey, data);
      } else if (!cached) {
        setAllData([]);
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

  // Aggregate based on selected month data
  const aggregated = allData.reduce((acc: any, row: any) => {
    if (!acc[row.product_name]) {
      acc[row.product_name] = {
        product_name: row.product_name,
        unit: row.unit,
        total_qty: 0,
        total_sales_cents: 0
      };
    }
    acc[row.product_name].total_qty += row.total_qty;
    acc[row.product_name].total_sales_cents += row.total_sales_cents;
    return acc;
  }, {});

  const products = (Object.values(aggregated) as any[]).sort((a: any, b: any) => b.total_qty - a.total_qty);

  const fmt = formatPhp;

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <header style={{ marginBottom: '32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', marginBottom: '4px' }}>Top Products</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>Best-selling items for the month</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-elevated)', padding: '4px 8px', borderRadius: '8px' }}>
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
      </header>

      {loading ? (
        <TopProductsSkeleton />
      ) : products.length > 0 ? (
        <div className="panel table-responsive">
          <table style={{ width: '100%', minWidth: '550px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '16px', fontWeight: '500', width: '60px' }}>#</th>
                <th style={{ padding: '16px', fontWeight: '500' }}>Product</th>
                <th style={{ padding: '16px', fontWeight: '500' }}>Qty Sold</th>
                <th style={{ padding: '16px', fontWeight: '500', textAlign: 'right' }}>Total Sales</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p, i) => (
                <tr key={p.product_name} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '16px', color: 'var(--text-muted)' }}>{i + 1}</td>
                  <td style={{ padding: '16px', fontWeight: '500', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Package size={14} color="var(--accent-primary)" />
                      {p.product_name}
                    </div>
                  </td>
                  <td style={{ padding: '16px', whiteSpace: 'nowrap' }}>{p.total_qty} <span style={{ color: 'var(--text-muted)' }}>{p.unit}</span></td>
                  <td style={{ padding: '16px', color: 'var(--success)', fontWeight: '600', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {fmt(p.total_sales_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel" style={{ padding: '48px', textAlign: 'center' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>📦</div>
          <h3 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '4px' }}>No Products</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>Sync data from POS to see top products here.</p>
        </div>
      )}
    </div>
  );
}

function TopProductsSkeleton() {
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

