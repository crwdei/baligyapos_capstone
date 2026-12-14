'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../../lib/format';
import { useStore } from '../../context/StoreContext';
import { Wallet, Search, ChevronLeft, ChevronRight } from 'lucide-react';

export default function ExpensesPage() {
  const { currentStoreId, loading: storeLoading } = useStore();
  const [allExpenses, setAllExpenses] = useState<any[]>([]);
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

      const cacheKey = `dash:expenses:${currentStoreId}:${selectedMonth}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setAllExpenses(cached);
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
          .from('cloud_expenses')
          .select('*')
          .eq('store_id', currentStoreId)
          .gte('expense_date', startDate)
          .lte('expense_date', endDate)
          .order('expense_date', { ascending: false })
          .range(from, to)
      );
      if (!alive) return;

      if (!error && data) {
        setAllExpenses(data);
        setPageCache(cacheKey, data);
      } else if (!cached) {
        setAllExpenses([]);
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

  const filteredExpenses = allExpenses.filter(e => 
    (e.description || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (e.category || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (e.expense_date || '').includes(searchTerm)
  );

  const totalFilteredCents = filteredExpenses.reduce((sum, e) => sum + (e.amount_cents || 0), 0);

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Wallet size={24} color="var(--danger)" />
            Store Expenses
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            Detailed log of all your operating costs.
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
              placeholder="Search expenses..." 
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
        <SubPageSkeleton />
      ) : (
        <>
          <div className="panel" style={{ padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Total Filtered Expenses
              </div>
              <div style={{ fontSize: '28px', fontWeight: '700', color: 'var(--danger)', marginTop: '4px' }}>
                {fmt(totalFilteredCents)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>
                Records Count
              </div>
              <div style={{ fontSize: '20px', fontWeight: '700', color: 'var(--text-main)', marginTop: '4px' }}>
                {filteredExpenses.length}
              </div>
            </div>
          </div>

          <div className="panel table-responsive">
            <table style={{ width: '100%', minWidth: '600px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '13px' }}>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Date</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Category</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Description</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredExpenses.length > 0 ? (
                  filteredExpenses.map((e, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '12px 16px', fontWeight: '500', whiteSpace: 'nowrap' }}>{e.expense_date}</td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ 
                          background: 'var(--bg-elevated)', 
                          padding: '4px 8px', 
                          borderRadius: '4px', 
                          fontSize: '12px',
                          color: 'var(--text-muted)'
                        }}>
                          {e.category}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>{e.description || '-'}</td>
                      <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: '600', color: 'var(--danger)', whiteSpace: 'nowrap' }}>
                        {fmt(e.amount_cents)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      {searchTerm ? "No expenses match your search." : "No expense records found."}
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

function SubPageSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="panel" style={{ padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '200px' }}>
          <div className="skeleton" style={{ width: '60%', height: '14px' }} />
          <div className="skeleton" style={{ width: '100%', height: '28px' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100px', alignItems: 'flex-end' }}>
          <div className="skeleton" style={{ width: '80%', height: '14px' }} />
          <div className="skeleton" style={{ width: '50%', height: '20px' }} />
        </div>
      </div>
      <div className="panel" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
          <div className="skeleton" style={{ width: '100%', height: '24px' }} />
        </div>
      </div>
    </div>
  );
}

