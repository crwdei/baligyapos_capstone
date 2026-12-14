'use client';

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatPhp } from '../lib/format';

interface ChartProps {
  data: {
    closing_date: string;
    total_sales_cents: number;
    net_profit_cents: number;
    total_expenses_cents?: number;
    total_purchases_cents?: number;
    total_shrinkage_cents?: number;
    total_discount_cents?: number;
  }[];
}

export default function SalesTrendChart({ data }: ChartProps) {
  // Sort by date ascending and format data
  const formattedData = [...data]
    .sort((a, b) => new Date(a.closing_date).getTime() - new Date(b.closing_date).getTime())
    .map(item => ({
      date: item.closing_date.split('-').slice(1).join('/'), // MM/DD
      sales: (item.total_sales_cents || 0) / 100,
      profit: (item.net_profit_cents || 0) / 100,
      // Outflow matches cloudSyncService net_profit formula (Expenses + Kompra);
      // discounts are already netted out of total_sales_cents.
      expenses: (
        (item.total_expenses_cents || 0) +
        (item.total_purchases_cents || 0)
      ) / 100,
    }));

  if (!formattedData.length) {
    return (
      <div style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        No trend data available for this period
      </div>
    );
  }

  return (
    <div>
      {/* Legend Box */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '16px',
        marginBottom: '16px',
        padding: '10px 14px',
        background: 'var(--bg-elevated)',
        borderRadius: '8px',
        fontSize: '13px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#3b82f6', display: 'inline-block' }}></span>
          <span><strong style={{ color: 'var(--text-main)' }}>Bar:</strong> Gross Sales</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '12px', height: '3px', borderRadius: '1px', background: '#10b981', display: 'inline-block' }}></span>
          <span><strong style={{ color: 'var(--text-main)' }}>Line:</strong> Net Profit</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '12px', height: '3px', borderRadius: '1px', background: '#ef4444', display: 'inline-block' }}></span>
          <span><strong style={{ color: 'var(--text-main)' }}>Line:</strong> Outflow (Expenses+Kompra)</span>
        </div>
      </div>

      {/* Composed Chart - Bar + Lines */}
      <div style={{ width: '100%', height: 250 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={formattedData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={13} fontWeight="500" tickLine={false} axisLine={false} />
            <YAxis
              stroke="var(--text-muted)"
              fontSize={12}
              tickLine={false}
              axisLine={false}
              tickFormatter={(val: number) => {
                const sign = val < 0 ? '-' : '';
                const abs = Math.abs(val);
                return `${sign}₱${abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs}`;
              }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                borderRadius: '10px',
                color: 'var(--text-main)',
                fontSize: '14px',
                fontWeight: '600',
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
              }}
              formatter={(value: any, name: any) => [
                formatPhp(Math.round(Number(value) * 100)),
                name === 'sales' ? 'Gross Sales' : name === 'profit' ? 'Net Profit (Kita)' : 'Total Outflow'
              ]}
            />
            <Bar dataKey="sales" name="sales" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
            <Line type="monotone" dataKey="profit" name="profit" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
            <Line type="monotone" dataKey="expenses" name="expenses" stroke="#ef4444" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Helpful Hint */}
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px', textAlign: 'center' }}>
        Tip: Hover or tap on any bar to see exact peso figures.
      </p>
    </div>
  );
}
