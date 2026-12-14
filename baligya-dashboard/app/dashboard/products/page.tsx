'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { fetchAllRows, formatPhp } from '../../../lib/format';
import { useStore } from '../../context/StoreContext';
import { Package, Search, AlertCircle, CheckCircle, HelpCircle, XCircle, Tag, Layers, RefreshCw, ArrowUpDown, Download } from 'lucide-react';

export default function ProductsPage() {
  const { currentStoreId, currentStoreName, loading: storeLoading } = useStore();
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('name_asc');

  useEffect(() => {
    let alive = true;
    async function loadProducts() {
      if (storeLoading) return;
      if (!currentStoreId) {
        if (alive) setLoading(false);
        return;
      }

      const cacheKey = `dash:products:${currentStoreId}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setProducts(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      const { data, error } = await fetchAllRows<any>((from, to) =>
        supabase
          .from('cloud_products')
          .select('*')
          .eq('store_id', currentStoreId)
          .eq('is_active', 1)
          .order('name', { ascending: true })
          .range(from, to)
      );
      if (!alive) return;

      if (!error && data) {
        setProducts(data);
        setPageCache(cacheKey, data);
      } else if (!cached) {
        setProducts([]);
      }
      setLoading(false);
    }

    loadProducts();
    return () => { alive = false; };
  }, [currentStoreId, storeLoading]);

  const fmt = formatPhp;

  const csvCell = (val: unknown) => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportCSV = () => {
    if (!filteredProducts || filteredProducts.length === 0) return;

    const headers = ['Product Name', 'SKU/Barcode', 'Category', 'Selling Price (PHP)', 'Cost Price (PHP)', 'Margin %', 'Stock Qty', 'Unit', 'Track Stock', 'On Sale', 'Sale Price (PHP)'];
    const rows = filteredProducts.map(p => {
      const price = (p.selling_price_cents || 0) / 100;
      const cost = p.cost_price_cents != null && p.cost_price_cents > 0 ? (p.cost_price_cents / 100) : 0;
      const effectivePrice = p.is_on_sale === 1 && p.sale_price_cents != null ? (p.sale_price_cents / 100) : price;
      const margin = effectivePrice > 0 && cost > 0 ? Math.round(((effectivePrice - cost) / effectivePrice) * 100) : '';
      return [
        csvCell(p.name || ''),
        csvCell(p.barcode || ''),
        csvCell(p.category || 'General'),
        price.toFixed(2),
        cost > 0 ? cost.toFixed(2) : '0.00',
        margin !== '' ? `${margin}%` : 'N/A',
        p.track_stock === 1 ? p.current_stock : 'Unlimited',
        csvCell(p.unit || 'pc'),
        p.track_stock === 1 ? 'Yes' : 'No',
        p.is_on_sale === 1 ? 'Yes' : 'No',
        (p.is_on_sale === 1 && p.sale_price_cents != null) ? (p.sale_price_cents / 100).toFixed(2) : ''
      ].join(',');
    });

    const csvText = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${currentStoreName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_products.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Extract unique categories
  const categories = Array.from(new Set(products.map(p => p.category || 'General').filter(Boolean)));

  // Filter products based on search & category
  let filteredProducts = products.filter(p => {
    const matchesSearch = 
      (p.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.barcode || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.category || '').toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesCategory = selectedCategory === 'ALL' || (p.category || 'General') === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  // Sort filtered products (use effective sale price when on sale)
  filteredProducts = [...filteredProducts].sort((a, b) => {
    const aPrice = a.is_on_sale === 1 && a.sale_price_cents != null ? a.sale_price_cents : (a.selling_price_cents || 0);
    const bPrice = b.is_on_sale === 1 && b.sale_price_cents != null ? b.sale_price_cents : (b.selling_price_cents || 0);
    const aStock = Number(a.current_stock || 0);
    const bStock = Number(b.current_stock || 0);

    const aMargin = aPrice > 0 && a.cost_price_cents > 0 ? ((aPrice - a.cost_price_cents) / aPrice) : -Infinity;
    const bMargin = bPrice > 0 && b.cost_price_cents > 0 ? ((bPrice - b.cost_price_cents) / bPrice) : -Infinity;

    switch (sortBy) {
      case 'name_desc':
        return (b.name || '').localeCompare(a.name || '');
      case 'stock_asc':
        return aStock - bStock;
      case 'stock_desc':
        return bStock - aStock;
      case 'price_desc':
        return bPrice - aPrice;
      case 'price_asc':
        return aPrice - bPrice;
      case 'margin_desc':
        return bMargin - aMargin;
      case 'name_asc':
      default:
        return (a.name || '').localeCompare(b.name || '');
    }
  });

  // Calculate metrics
  const totalProducts = products.length;
  
  // Total Inventory Value = sum(max(0, stock_qty) * cost_price_cents) strictly for track_stock === 1 items with cost > 0 (matches Mobile stockPdf)
  const totalInventoryValueCents = products.reduce((sum, p) => {
    if (p.track_stock === 1 && p.cost_price_cents != null && p.cost_price_cents > 0) {
      return sum + (Math.max(0, Number(p.current_stock || 0)) * p.cost_price_cents);
    }
    return sum;
  }, 0);

  // Stock warnings: low stock (0 < current_stock <= reorder_level) and out of stock (current_stock <= 0) for track_stock = 1
  const lowStockCount = products.filter(p => p.track_stock === 1 && p.current_stock > 0 && p.reorder_level != null && p.current_stock <= p.reorder_level).length;
  const outOfStockCount = products.filter(p => p.track_stock === 1 && p.current_stock <= 0).length;
  const stockWarningCount = lowStockCount + outOfStockCount;

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Package size={26} color="var(--accent-primary)" />
            Products & Inventory Catalog
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            Manage stock health, pricing, and profit margins for <strong style={{ color: 'var(--text-main)' }}>{currentStoreName}</strong>
          </p>
        </div>

        {/* Search, Category & Sort Dropdowns */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', width: '100%', maxWidth: '600px' }}>
          {/* Sort Dropdown */}
          <div style={{ flex: '1 1 160px', position: 'relative' }}>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '13px',
                height: '38px',
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              <option value="name_asc">Sort: Name (A-Z)</option>
              <option value="name_desc">Sort: Name (Z-A)</option>
              <option value="stock_asc">Sort: Stock (Lowest First)</option>
              <option value="stock_desc">Sort: Stock (Highest First)</option>
              <option value="price_desc">Sort: Price (Highest First)</option>
              <option value="price_asc">Sort: Price (Lowest First)</option>
              <option value="margin_desc">Sort: Margin % (Highest First)</option>
            </select>
          </div>

          {/* Category Dropdown */}
          <div style={{ flex: '1 1 140px', position: 'relative' }}>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '13px',
                height: '38px',
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              <option value="ALL">All Categories ({totalProducts})</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Search Box */}
          <div style={{ flex: '1 1 180px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input 
              type="text" 
              placeholder="Search by name, barcode..." 
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px 8px 36px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '13px',
                height: '38px',
                outline: 'none'
              }}
            />
          </div>

          {/* Export CSV Button */}
          <button
            onClick={handleExportCSV}
            title="Export filtered catalog to CSV spreadsheet"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
              fontSize: '13px',
              fontWeight: '600',
              height: '38px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.2s'
            }}
          >
            <Download size={15} color="var(--accent-primary)" />
            Export CSV
          </button>
        </div>
      </header>

      {loading ? (
        <ProductsSkeleton />
      ) : (
        <>
          {/* Metric Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Total Active Products
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: 'var(--text-main)', marginTop: '6px' }}>
                {totalProducts}
              </div>
            </div>

            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Estimated Stock Value
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: 'var(--success)', marginTop: '6px' }}>
                {fmt(totalInventoryValueCents)}
              </div>
            </div>

            <div className="panel" style={{ padding: '20px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Stock Warnings
              </div>
              <div style={{ fontSize: '26px', fontWeight: '700', color: outOfStockCount > 0 ? 'var(--danger)' : lowStockCount > 0 ? '#f59e0b' : 'var(--text-main)', marginTop: '6px' }}>
                {stockWarningCount} <span style={{ fontSize: '13px', fontWeight: '500', color: 'var(--text-muted)' }}>
                  items{stockWarningCount > 0 ? ` (${outOfStockCount} out · ${lowStockCount} low)` : ''}
                </span>
              </div>
            </div>
          </div>

          {/* Products Table */}
          <div className="panel table-responsive">
            <table style={{ width: '100%', minWidth: '750px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '13px' }}>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Product Name</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600' }}>Category</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Price</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Cost</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Margin %</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'center' }}>Stock Qty</th>
                  <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'center' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.length > 0 ? (
                  filteredProducts.map((p) => {
                    const price = p.selling_price_cents || 0;
                    const cost = p.cost_price_cents != null && p.cost_price_cents > 0 ? p.cost_price_cents : null;
                    const isOnSale = p.is_on_sale === 1 && p.sale_price_cents != null;
                    const effectivePrice = isOnSale ? p.sale_price_cents : price;
                    const margin = effectivePrice > 0 && cost !== null ? Math.round(((effectivePrice - cost) / effectivePrice) * 100) : null;
                    const stock = Number(p.current_stock || 0);

                    // Determine Badge Status
                    let statusLabel = 'In Stock';
                    let statusBg = 'rgba(16, 185, 129, 0.15)';
                    let statusColor = 'var(--success)';
                    let IconComponent = CheckCircle;

                    if (p.track_stock === 0) {
                      statusLabel = 'Untracked';
                      statusBg = 'var(--bg-elevated)';
                      statusColor = 'var(--text-muted)';
                      IconComponent = HelpCircle;
                    } else if (stock <= 0) {
                      statusLabel = 'Out of Stock';
                      statusBg = 'rgba(239, 68, 68, 0.15)';
                      statusColor = 'var(--danger)';
                      IconComponent = XCircle;
                    } else if (p.reorder_level != null && stock <= p.reorder_level) {
                      statusLabel = 'Low Stock';
                      statusBg = 'rgba(245, 158, 11, 0.15)';
                      statusColor = '#f59e0b';
                      IconComponent = AlertCircle;
                    }

                    return (
                      <tr key={p.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        {/* Name & Barcode */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: '600', color: 'var(--text-main)' }}>{p.name}</div>
                          {p.barcode && (
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              SKU: {p.barcode}
                            </div>
                          )}
                        </td>

                        {/* Category */}
                        <td style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>
                          <span style={{ 
                            background: 'var(--bg-elevated)', 
                            padding: '4px 8px', 
                            borderRadius: '6px', 
                            fontSize: '12px', 
                            fontWeight: '500' 
                          }}>
                            {p.category || 'General'}
                          </span>
                        </td>

                        {/* Selling Price */}
                        <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: '600', color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                          {isOnSale ? (
                            <div>
                              <span style={{ color: 'var(--danger)', fontWeight: '700' }}>{fmt(p.sale_price_cents)}</span>
                              <span style={{ textDecoration: 'line-through', color: 'var(--text-muted)', fontSize: '12px', marginLeft: '6px' }}>{fmt(price)}</span>
                              <span style={{ display: 'inline-block', marginLeft: '6px', background: 'rgba(239, 68, 68, 0.15)', color: 'var(--danger)', fontSize: '10px', padding: '2px 6px', borderRadius: '4px', fontWeight: '700' }}>SALE</span>
                            </div>
                          ) : (
                            fmt(price)
                          )}
                        </td>

                        {/* Cost Price */}
                        <td style={{ padding: '12px 16px', textAlign: 'right', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {cost !== null ? fmt(cost) : '-'}
                        </td>

                        {/* Profit Margin */}
                        <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: '600', color: margin !== null && margin > 0 ? 'var(--success)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {margin !== null ? `${margin}%` : '-'}
                        </td>

                        {/* Stock Qty */}
                        <td style={{ padding: '12px 16px', textAlign: 'center', fontWeight: '600', color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                          {p.track_stock === 1 ? `${stock} ${p.unit || 'pc'}` : '∞'}
                        </td>

                        {/* Stock Health Badge */}
                        <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                          <span style={{ 
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            background: statusBg, 
                            color: statusColor,
                            padding: '4px 10px', 
                            borderRadius: '6px', 
                            fontSize: '12px',
                            fontWeight: '600'
                          }}>
                            <IconComponent size={13} />
                            {statusLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      {searchTerm || selectedCategory !== 'ALL' 
                        ? "No products match your search/filter parameters." 
                        : "No products synced yet for this store."}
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

function ProductsSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {[1, 2, 3].map(i => (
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
