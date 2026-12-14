'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { getPageCache, setPageCache } from '../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../lib/format';
import { useStore } from '../context/StoreContext';
import { TrendingUp, Banknote, CreditCard, Receipt, ChevronLeft, ChevronRight, BarChart3, Wallet, ShoppingBag, Calendar } from 'lucide-react';
import SalesTrendChart from '../../components/SalesTrendChart';
import PaymentDonutChart from '../../components/PaymentDonutChart';

export default function OverviewPage() {
  const { currentStoreId, currentStoreName, loading: storeLoading } = useStore();
  const [summaries, setSummaries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState<string>('Unknown');
  const [totalCollectable, setTotalCollectable] = useState(0);
  const [collectableAsOf, setCollectableAsOf] = useState<string | null>(null);

  // Month navigation: 'YYYY-MM'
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

      const cacheKey = `dash:overview:${currentStoreId}:${selectedMonth}`;
      const cached = getPageCache<{ summaries: any[]; totalCollectable: number; collectableAsOf: string | null }>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setSummaries(cached.summaries);
        setTotalCollectable(cached.totalCollectable);
        setCollectableAsOf(cached.collectableAsOf);
        setLoading(false);
      } else {
        setLoading(true);
      }
      const { data: storeData } = await supabase.from('stores').select('store_name, last_synced_at').eq('id', currentStoreId).single();
      if (!alive) return;
      if (storeData) {
        if (storeData.last_synced_at) {
          setLastSync(new Date(storeData.last_synced_at).toLocaleString('en-US', { 
            month: 'short', day: 'numeric', year: 'numeric',
            hour: 'numeric', minute: '2-digit', hour12: true 
          }));
        } else {
          setLastSync('Unknown');
        }
      }

      // Smart DB-level query: Only fetch records for the selected month
      const startDate = `${selectedMonth}-01`;
      const [y, m] = selectedMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

      const { data } = await supabase
        .from('daily_summaries')
        .select('*')
        .eq('store_id', currentStoreId)
        .gte('closing_date', startDate)
        .lte('closing_date', endDate)
        .order('closing_date', { ascending: false });
      if (!alive) return;
        
      if (data && data.length > 0) {
        setSummaries(data);
        
        if (!storeData?.last_synced_at) {
          let latestSync = 0;
          data.forEach((row: any) => {
            const t = new Date(row.updated_at || row.created_at || 0).getTime();
            if (t > latestSync) latestSync = t;
          });
          
          if (latestSync > 0) {
            setLastSync(new Date(latestSync).toLocaleString('en-US', { 
              month: 'short', day: 'numeric', year: 'numeric',
              hour: 'numeric', minute: '2-digit', hour12: true 
            }));
          }
        }
      } else {
        setSummaries([]);
      }
      
      // Fetch latest running utang snapshot across all dates (intentionally NOT scoped to selectedMonth)
      let collectable = 0;
      let asOf: string | null = null;
      const { data: dateData } = await supabase
        .from('utang_snapshots')
        .select('snapshot_date')
        .eq('store_id', currentStoreId)
        .order('snapshot_date', { ascending: false })
        .limit(1);
      if (!alive) return;

      if (dateData && dateData.length > 0) {
        const latestDate = dateData[0].snapshot_date;
        const { data: snapshotData, error: snapErr } = await fetchAllRows<{ balance_cents: number | null }>((from, to) =>
          supabase
            .from('utang_snapshots')
            .select('balance_cents')
            .eq('store_id', currentStoreId)
            .eq('snapshot_date', latestDate)
            .range(from, to)
        );
        if (!alive) return;
          
        if (!snapErr && snapshotData) {
          collectable = snapshotData.reduce((sum, r) => sum + (r.balance_cents || 0), 0);
          asOf = latestDate;
        }
      }
      setTotalCollectable(collectable);
      setCollectableAsOf(asOf);

      // Cache the full payload for instant re-navigation (SWR pattern).
      setPageCache(cacheKey, {
        summaries: data && data.length > 0 ? data : [],
        totalCollectable: collectable,
        collectableAsOf: asOf,
      });
      
      setLoading(false);
    }

    loadData();
    return () => { alive = false; };
  }, [currentStoreId, selectedMonth, storeLoading]);

  // Calculate Monthly Totals for the current month's summaries
  const monthTotals = summaries.reduce(
    (acc, curr) => ({
      totalSales: acc.totalSales + (curr.total_sales_cents || 0),
      totalExpenses: acc.totalExpenses + (curr.total_expenses_cents || 0),
      totalPurchases: acc.totalPurchases + (curr.total_purchases_cents || 0),
      netProfit: acc.netProfit + (curr.net_profit_cents || 0),
      actualCash: acc.actualCash + (curr.actual_cash_cents || 0),
      totalUtang: acc.totalUtang + (curr.total_utang_cents || 0),
      totalCash: acc.totalCash + (curr.total_cash_cents || 0),
      totalCashless: acc.totalCashless + (curr.total_cashless_cents || 0),
      totalUtangCollected: acc.totalUtangCollected + (curr.utang_payments_cents || 0) + (curr.utang_payments_cashless_cents || 0),
    }),
    { totalSales: 0, totalExpenses: 0, totalPurchases: 0, netProfit: 0, actualCash: 0, totalUtang: 0, totalCash: 0, totalCashless: 0, totalUtangCollected: 0 }
  );

  const fmt = formatPhp;

  // Format a YYYY-MM-DD snapshot date (e.g. '2026-03-24' -> 'Mar 24, 2026')
  const formatSnapshotDate = (d: string) => {
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  // Format month string (e.g. '2026-03' -> 'March 2026')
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

  return (
    <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
      
      {/* Header & Month Selector */}
      <header style={{ 
        display: 'flex', 
        flexWrap: 'wrap', 
        alignItems: 'center', 
        justifyContent: 'space-between', 
        gap: '16px', 
        marginBottom: '24px' 
      }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '4px' }}>Monthly Business Report</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>Store report for <strong style={{ color: 'var(--text-main)', fontWeight: '600' }}>{currentStoreName}</strong></span>
            {lastSync !== 'Unknown' && (
              <>
                <span style={{ color: 'var(--border)' }}>|</span>
                <span style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--success)' }}></span>
                  Last Synced: {lastSync}
                </span>
              </>
            )}
          </p>
        </div>

        {/* Month Selector Navigation & Direct Month Picker */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: 'var(--bg-surface)',
          padding: '6px 12px',
          borderRadius: '10px',
          border: '1px solid var(--border)'
        }}>
          <button
            onClick={handlePrevMonth}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-main)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              padding: '4px'
            }}
            title="Previous Month"
          >
            <ChevronLeft size={18} />
          </button>
          
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <span style={{ fontSize: '14px', fontWeight: '600', minWidth: '120px', textAlign: 'center', cursor: 'pointer' }}>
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

          <button
            onClick={handleNextMonth}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-main)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              padding: '4px'
            }}
            title="Next Month"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </header>

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {/* Monthly Stat Cards — Row 1: where the money went | Row 2: results */}
          <div className="stat-grid" style={{ marginBottom: '24px' }}>
            <StatCard
              title="Total Sales"
              value={fmt(monthTotals.totalSales)}
              icon={Receipt}
              color="var(--accent-primary)"
              subtitle="Monthly Gross Revenue"
            />
            <StatCard
              title="Total Expenses"
              value={fmt(monthTotals.totalExpenses)}
              icon={Wallet}
              color="var(--danger)"
              subtitle="Store Operating Costs"
            />
            <StatCard
              title="Total Kompra"
              value={fmt(monthTotals.totalPurchases)}
              icon={ShoppingBag}
              color="#3b82f6"
              subtitle="Inventory Purchases"
            />
            <StatCard
              title="Net Profit (Kita)"
              value={fmt(monthTotals.netProfit)}
              icon={TrendingUp}
              color="var(--success)"
              subtitle="Monthly Take Home Profit"
            />
            <StatCard
              title="Utang Issued"
              value={fmt(monthTotals.totalUtang)}
              icon={CreditCard}
              color="#f59e0b"
              subtitle="Customer Credit Given"
            />
            <StatCard
              title="Utang Collected"
              value={fmt(monthTotals.totalUtangCollected)}
              icon={Banknote}
              color="#10b981"
              subtitle="Utang Payments Received"
            />
          </div>

          {/* ── Total Collectable — running unpaid-utang balance. Intentionally
              NOT scoped to the selected month; broken out of the stat grid
              (distinct shape + color) so users don't read it as monthly. ── */}
          <div className="panel" style={{
            padding: '16px 20px',
            marginBottom: '24px',
            borderLeft: '4px solid #ef4444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Wallet size={22} color="#ef4444" />
              <div>
                <div style={{ fontSize: '14px', fontWeight: '600', color: 'var(--text-main)' }}>Total Collectable</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {collectableAsOf
                    ? `Unpaid customer utang as of ${formatSnapshotDate(collectableAsOf)} · stays the same across months`
                    : 'No utang records synced yet'}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '24px', fontWeight: '700', color: '#ef4444' }}>{fmt(totalCollectable)}</div>
          </div>

          {/* Monthly Financial Audit Breakdown Panel */}
          <div className="panel" style={{ padding: '20px', marginBottom: '24px' }}>
            <div style={{ fontSize: '15px', fontWeight: '600', marginBottom: '16px', color: 'var(--text-main)' }}>
              Monthly Financial Summary — {formatMonthLabel(selectedMonth)}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-muted)' }}>Gross Store Sales</span>
                <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>{fmt(monthTotals.totalSales)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-muted)' }}>− Inventory Purchases (Kompra)</span>
                <span style={{ fontWeight: '600', color: '#3b82f6' }}>− {fmt(monthTotals.totalPurchases)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-muted)' }}>− Store Expenses</span>
                <span style={{ fontWeight: '600', color: 'var(--danger)' }}>− {fmt(monthTotals.totalExpenses)}</span>
              </div>

              <div style={{ height: '1px', background: 'var(--border)', margin: '4px 0' }} />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: '700', fontSize: '15px' }}>= Take-Home Net Profit (Kita)</span>
                <span style={{ fontWeight: '700', fontSize: '18px', color: monthTotals.netProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                  {fmt(monthTotals.netProfit)}
                </span>
              </div>
            </div>
          </div>

          {summaries.length > 0 ? (
            <>
              {/* Charts Grid */}
              <div className="charts-grid" style={{ marginBottom: '24px' }}>
                <div className="panel" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '15px', fontWeight: '600', marginBottom: '16px', color: 'var(--text-main)' }}>
                    Sales & Profit Trend ({formatMonthLabel(selectedMonth)})
                  </div>
                  <SalesTrendChart data={summaries} />
                </div>

                <div className="panel" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '15px', fontWeight: '600', marginBottom: '16px', color: 'var(--text-main)' }}>
                    Payment Methods Split
                  </div>
                  <PaymentDonutChart 
                    cash={monthTotals.totalCash} 
                    cashless={monthTotals.totalCashless} 
                    utang={monthTotals.totalUtang} 
                  />
                </div>
              </div>

              {/* Daily Records Table for the Selected Month */}
              <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '12px' }}>
                Daily Closings for {formatMonthLabel(selectedMonth)} ({summaries.length} Records)
              </div>
              
              <div className="panel table-responsive">
                <table style={{ width: '100%', minWidth: '500px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                      <th style={{ padding: '12px 16px', fontWeight: '500' }}>Date</th>
                      <th style={{ padding: '12px 16px', fontWeight: '500' }}>Sales</th>
                      <th style={{ padding: '12px 16px', fontWeight: '500', color: '#3b82f6' }}>Kompra</th>
                      <th style={{ padding: '12px 16px', fontWeight: '500' }}>Expenses</th>
                      <th style={{ padding: '12px 16px', fontWeight: '500' }}>Net Profit</th>
                      <th style={{ padding: '12px 16px', fontWeight: '500' }}>Cash Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.map((s) => (
                      <tr key={s.closing_date} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '12px 16px', fontWeight: '500', whiteSpace: 'nowrap' }}>{s.closing_date}</td>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{fmt(s.total_sales_cents)}</td>
                        <td style={{ padding: '12px 16px', color: '#3b82f6', whiteSpace: 'nowrap' }}>{fmt(s.total_purchases_cents || 0)}</td>
                        <td style={{ padding: '12px 16px', color: s.total_expenses_cents > 0 ? 'var(--danger)' : 'inherit', whiteSpace: 'nowrap' }}>
                          {fmt(s.total_expenses_cents)}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: '600', color: s.net_profit_cents >= 0 ? 'var(--success)' : 'var(--danger)', whiteSpace: 'nowrap' }}>
                          {fmt(s.net_profit_cents)}
                        </td>
                        <td style={{ padding: '12px 16px', color: s.difference_cents < 0 ? 'var(--danger)' : s.difference_cents > 0 ? 'var(--success)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {fmt(s.difference_cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="panel" style={{ padding: '36px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <BarChart3 size={32} color="var(--text-muted)" style={{ marginBottom: '12px' }} />
              <h3 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '4px' }}>No Data for {formatMonthLabel(selectedMonth)}</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No closing records found for this month.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatCard({ title, value, icon: Icon, color, subtitle }: any) {
  return (
    <div className="panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Icon size={14} color={color} />
        <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-muted)' }}>{title}</span>
      </div>
      <div style={{ fontSize: '20px', fontWeight: '700' }}>{value}</div>
      {subtitle && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{subtitle}</div>}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div>
      {/* Stat Cards Skeleton */}
      <div className="stat-grid" style={{ marginBottom: '24px' }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="skeleton" style={{ width: '60%', height: '14px' }} />
            <div className="skeleton" style={{ width: '80%', height: '24px' }} />
            <div className="skeleton" style={{ width: '40%', height: '10px' }} />
          </div>
        ))}
      </div>

      {/* Audit Panel Skeleton */}
      <div className="panel" style={{ padding: '20px', marginBottom: '24px' }}>
        <div className="skeleton" style={{ width: '40%', height: '18px', marginBottom: '16px' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="skeleton" style={{ width: '100%', height: '16px' }} />
          <div className="skeleton" style={{ width: '100%', height: '16px' }} />
          <div className="skeleton" style={{ width: '100%', height: '16px' }} />
        </div>
      </div>

      {/* Table Skeleton */}
      <div className="panel" style={{ padding: '20px' }}>
        <div className="skeleton" style={{ width: '30%', height: '16px', marginBottom: '16px' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
        </div>
      </div>
    </div>
  );
}

