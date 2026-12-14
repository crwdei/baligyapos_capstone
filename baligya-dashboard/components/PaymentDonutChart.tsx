'use client';

import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

interface PieProps {
  cash: number;
  cashless: number;
  utang: number;
}

export default function PaymentDonutChart({ cash, cashless, utang }: PieProps) {
  const cashVal = (cash || 0) / 100;
  const cashlessVal = (cashless || 0) / 100;
  const utangVal = (utang || 0) / 100;
  const totalVal = cashVal + cashlessVal + utangVal;

  const data = [
    { name: 'Cash', value: cashVal, color: '#10b981' },
    { name: 'Cashless (GCash/Maya)', value: cashlessVal, color: '#3b82f6' },
    { name: 'Utang (Credit)', value: utangVal, color: '#f59e0b' },
  ].filter(d => d.value > 0);

  const fmt = (val: number) => `₱${val.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

  if (!data.length || totalVal === 0) {
    return (
      <div style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        No payment breakdown available
      </div>
    );
  }

  return (
    <div>
      {/* Donut Graphic */}
      <div style={{ width: '100%', height: 180, position: 'relative' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={75}
              paddingAngle={4}
              dataKey="value"
            >
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
              ))}
            </Pie>
            <Tooltip 
              contentStyle={{ 
                backgroundColor: 'var(--bg-surface)', 
                borderColor: 'var(--border)', 
                borderRadius: '8px', 
                color: 'var(--text-main)', 
                fontSize: '13px',
                fontWeight: '600'
              }}
              formatter={(value: any) => [`₱${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, 'Amount']}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Center Total Text */}
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          textAlign: 'center',
          pointerEvents: 'none'
        }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>Total</div>
          <div style={{ fontSize: '15px', fontWeight: '700', color: 'var(--text-main)' }}>₱{Math.round(totalVal).toLocaleString()}</div>
        </div>
      </div>

      {/* Easy-to-read Summary Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
        {cashVal > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: '8px',
            background: 'rgba(16, 185, 129, 0.1)',
            borderLeft: '4px solid #10b981',
            fontSize: '13px'
          }}>
            <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>💵 Cash</span>
            <span style={{ fontWeight: '700', color: '#10b981' }}>
              {fmt(cashVal)} <small style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 'normal' }}>({Math.round((cashVal / totalVal) * 100)}%)</small>
            </span>
          </div>
        )}

        {cashlessVal > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: '8px',
            background: 'rgba(59, 130, 246, 0.1)',
            borderLeft: '4px solid #3b82f6',
            fontSize: '13px'
          }}>
            <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>📱 GCash / E-Wallet</span>
            <span style={{ fontWeight: '700', color: '#3b82f6' }}>
              {fmt(cashlessVal)} <small style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 'normal' }}>({Math.round((cashlessVal / totalVal) * 100)}%)</small>
            </span>
          </div>
        )}

        {utangVal > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: '8px',
            background: 'rgba(245, 158, 11, 0.1)',
            borderLeft: '4px solid #f59e0b',
            fontSize: '13px'
          }}>
            <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>📝 Utang (Credit)</span>
            <span style={{ fontWeight: '700', color: '#d97706' }}>
              {fmt(utangVal)} <small style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 'normal' }}>({Math.round((utangVal / totalVal) * 100)}%)</small>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
