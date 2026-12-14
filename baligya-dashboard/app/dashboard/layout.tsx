'use client';
import { AlertCircle, AlertTriangle, Calendar, CheckCircle2, ChevronDown, Database, LayoutDashboard, LogOut, Menu, Moon, Package, ShoppingBag, Store as StoreIcon, Sun, UserPlus, Users, Wallet, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { clearPageCache } from '../../lib/pageCache';
import { StoreProvider, useStore } from '../context/StoreContext';

function clearClientSessionState() {
  localStorage.removeItem('baligya_last_active');
  localStorage.removeItem('baligya_synced_name');
  localStorage.removeItem('baligya_selected_store_id');
  clearPageCache();
}

// Format a YYYY-MM-DD closing date (e.g. '2026-08-24' -> 'Aug 24')
function formatClosingDate(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleString('en-US', { month: 'short', day: 'numeric' });
}

function SyncPulseBadge() {
  const { lastSyncedAt, currentStoreId } = useStore();
  const [now, setNow] = useState(Date.now());
  const [dataThrough, setDataThrough] = useState<string | null>(null);
  const [freshnessLoaded, setFreshnessLoaded] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // ── Freshness indicator ──────────────────────────────────────────
  // Shows how complete this store's cloud data is (latest closing_date).
  // Read-only; silently hides itself on any error — never blocks the UI.
  useEffect(() => {
    let alive = true;
    async function loadDataThrough() {
      if (!currentStoreId) {
        if (alive) setFreshnessLoaded(true);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('daily_summaries')
          .select('closing_date')
          .eq('store_id', currentStoreId)
          .order('closing_date', { ascending: false })
          .limit(1);
        if (!alive) return;
        if (!error && data && data.length > 0) setDataThrough(data[0].closing_date);
        else setDataThrough(null);
      } catch {
        if (alive) setDataThrough(null);
      } finally {
        if (alive) setFreshnessLoaded(true);
      }
    }
    loadDataThrough();
    return () => { alive = false; };
  }, [currentStoreId]);

  // Staleness: days between latest closing_date and today (≥2 days → amber)
  let daysBehind = 0;
  let isStale = false;
  if (dataThrough) {
    const [y, m, d] = dataThrough.split('-').map(Number);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      const through = new Date(y, m - 1, d);
      through.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      daysBehind = Math.floor((today.getTime() - through.getTime()) / 86400000);
      isStale = daysBehind >= 2;
    }
  }

  const freshnessChip = freshnessLoaded ? (
    <div style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      fontSize: '11px',
      color: isStale ? '#f59e0b' : 'var(--text-muted)',
      marginTop: '4px'
    }}>
      <Calendar size={11} />
      {dataThrough
        ? <>Data current through {formatClosingDate(dataThrough)}{isStale ? ` · ${daysBehind}d behind` : ''}</>
        : 'No synced days yet'}
    </div>
  ) : null;

  if (!lastSyncedAt) {
    return (
      <div style={{ marginTop: '6px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#9ca3af', display: 'inline-block' }} />
          No Sync Recorded
        </div>
        {freshnessChip}
      </div>
    );
  }

  const syncTime = new Date(lastSyncedAt).getTime();
  if (isNaN(syncTime) || syncTime === 0) {
    return (
      <div style={{ marginTop: '6px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#9ca3af', display: 'inline-block' }} />
          No Sync Recorded
        </div>
        {freshnessChip}
      </div>
    );
  }

  const diffMs = now - syncTime;
  const diffMinutes = diffMs / (1000 * 60);
  const diffHours = diffMs / (1000 * 60 * 60);

  let pulseColor = '#10b981'; // Green
  let statusText = 'Synced Today';

  if (diffMinutes < 2) {
    statusText = 'Synced Just Now';
  } else if (diffMinutes < 60) {
    statusText = `Synced ${Math.floor(diffMinutes)}m ago`;
  } else if (diffHours < 24) {
    statusText = `Synced ${Math.floor(diffHours)}h ago`;
  } else if (diffHours < 48) {
    pulseColor = '#f59e0b'; // Yellow
    statusText = 'Synced Yesterday';
  } else {
    pulseColor = '#ef4444'; // Red
    statusText = `Synced ${Math.floor(diffHours / 24)}d ago`;
  }

  return (
    <div style={{ marginTop: '6px' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: '500', color: pulseColor }}>
        <span style={{
          width: '7px',
          height: '7px',
          borderRadius: '50%',
          background: pulseColor,
          boxShadow: `0 0 6px ${pulseColor}`,
          display: 'inline-block'
        }} />
        {statusText}
      </div>
      {freshnessChip}
    </div>
  );
}

function StoreSwitcher() {
  const { stores, currentStoreId, setCurrentStoreId } = useStore();

  if (!stores || stores.length === 0) return null;

  return (
    <div style={{ padding: '0 8px 20px 8px' }}>
      <div style={{ fontSize: '11px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px', letterSpacing: '0.5px' }}>
        Active Store
      </div>
      <div style={{ position: 'relative' }}>
        <select
          value={currentStoreId || ''}
          onChange={(e) => setCurrentStoreId(e.target.value)}
          style={{
            width: '100%',
            padding: '8px 28px 8px 30px',
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-main)',
            fontSize: '13px',
            fontWeight: '600',
            cursor: stores.length > 1 ? 'pointer' : 'default',
            outline: 'none',
            appearance: 'none',
            WebkitAppearance: 'none',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden'
          }}
          disabled={stores.length <= 1}
        >
          {stores.map((s) => (
            <option key={s.store_id} value={s.store_id}>
              {s.stores?.store_name || 'Store'} ({s.role ? s.role.toUpperCase() : 'VIEWER'})
            </option>
          ))}
        </select>
        <StoreIcon size={14} color="var(--accent-primary)" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        {stores.length > 1 && (
          <ChevronDown size={14} color="var(--text-muted)" style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        )}
      </div>
      <SyncPulseBadge />
    </div>
  );
}

function DashboardContent({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(true);
  const [isDark, setIsDark] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [needsNamePrompt, setNeedsNamePrompt] = useState(false);
  const [userProfile, setUserProfile] = useState<{ email: string; name: string }>({ email: '', name: '' });
  const [inputName, setInputName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');
  const [toastMessage, setToastMessage] = useState<{ title?: string; text: string; type: 'success' | 'info' | 'error' } | null>(null);

  useEffect(() => {
    const justLoggedIn = sessionStorage.getItem('baligya_just_logged_in');
    if (justLoggedIn === 'true') {
      sessionStorage.removeItem('baligya_just_logged_in');
      setToastMessage({
        title: 'Access Granted',
        text: 'Welcome back to your Baligya Partner Dashboard!',
        type: 'success'
      });
      const timer = setTimeout(() => {
        setToastMessage(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
      setIsDark(true);
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  function toggleTheme() {
    const next = !isDark;
    setIsDark(next);
    if (next) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  }

  useEffect(() => {
    const INACTIVITY_LIMIT_MS = 60 * 60 * 1000; // 1 hour timeout

    function updateActivity() {
      localStorage.setItem('baligya_last_active', Date.now().toString());
    }

    async function checkAuthAndInactivity() {
      // Exchange PKCE code from magic link before checking session
      const urlParams = new URLSearchParams(window.location.search);
      const code = urlParams.get('code');
      if (code) {
        const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeErr) {
          console.warn('Code exchange failed:', exchangeErr.message);
        } else {
          // Strip only the one-time PKCE `code` param while preserving `?store_id=...`
          // so StoreContext can land invited multi-store members on the target store.
          urlParams.delete('code');
          const remaining = urlParams.toString();
          const cleanUrl = remaining ? `${window.location.pathname}?${remaining}` : window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
          sessionStorage.setItem('baligya_just_logged_in', 'true');
        }
      }

      // Detect auth-callback errors (e.g. an already-consumed magic link).
      // GoTrue may return these in the query string OR the URL fragment.
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const authError = urlParams.get('error') || hashParams.get('error');
      const authErrorDesc = urlParams.get('error_description') || hashParams.get('error_description');
      if (authError) {
        console.warn('[Auth] Auth callback error:', authError, authErrorDesc || '(no description)');
        window.history.replaceState({}, document.title, window.location.pathname);
        router.push('/?used_link=true');
        return;
      }

      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        clearClientSessionState();
        // Only attempt sign-out when Supabase reported an actual error (stale
        // state worth clearing). A plain "no session" (e.g. a consumed magic
        // link, or a first visit while logged out) has nothing to sign out of.
        if (sessionError) await supabase.auth.signOut();
        router.push('/?expired=true');
        return;
      }

      // Check token expiration & attempt auto-refresh
      if (session.expires_at && (session.expires_at * 1000 <= Date.now())) {
        const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
        if (refreshErr || !refreshed.session) {
          console.log('[Auth] Token expired and refresh failed. Auto logging out.');
          clearClientSessionState();
          await supabase.auth.signOut();
          router.push('/?expired=true');
          return;
        }
      }

      const user = session.user;
      const fullName = user.user_metadata?.full_name || user.user_metadata?.name || '';
      setUserProfile({
        email: user.email || '',
        name: fullName
      });

      if (!fullName || !fullName.trim()) {
        setNeedsNamePrompt(true);
      } else {
        // Automatically ensure store_members table is in sync with Auth metadata
        const lastSyncedName = localStorage.getItem('baligya_synced_name');
        if (lastSyncedName !== fullName) {
          fetch('/api/profile', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ name: fullName })
          })
          .then(res => { if (res.ok) localStorage.setItem('baligya_synced_name', fullName); })
          .catch((err) => console.warn('Background profile sync error:', err));
        }
      }

      // Check Inactivity
      const lastActiveStr = localStorage.getItem('baligya_last_active');
      const now = Date.now();
      if (lastActiveStr) {
        const lastActive = parseInt(lastActiveStr, 10);
        if (!isNaN(lastActive) && (now - lastActive > INACTIVITY_LIMIT_MS)) {
          console.log('[Auth] Session expired due to 1 hour of inactivity.');
          clearClientSessionState();
          await supabase.auth.signOut();
          router.push('/?expired=true');
          return;
        }
      }

      // Initialize active timestamp
      localStorage.setItem('baligya_last_active', now.toString());

      // Check if user is actually an active member of any store
      const { data: memberships, error: membershipError } = await supabase
        .from('store_members')
        .select('id')
        .eq('user_id', user.id);

      if (membershipError) {
        // Transient DB/network failure — do NOT falsely sign out the user as revoked.
        console.warn('[Auth] Membership check failed (transient error):', membershipError.message);
      } else if (!memberships || memberships.length === 0) {
        clearClientSessionState();
        await supabase.auth.signOut({ scope: 'local' });
        // Redirect with a flag — the login page shows a styled notice
        // (replaces the old blocking alert()).
        router.push('/?revoked=true');
        return;
      }

      setLoading(false);
    }

    checkAuthAndInactivity();

    // Listen for Supabase Auth state changes (auto logout on signed out)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (event === 'TOKEN_REFRESHED' && !session)) {
        clearClientSessionState();
        router.push('/?expired=true');
      }
    });

    // Listen for user interactions to refresh active timestamp (throttled)
    let throttleTimer: ReturnType<typeof setTimeout> | null = null;
    const handleUserInteraction = () => {
      if (!throttleTimer) {
        throttleTimer = setTimeout(() => {
          updateActivity();
          throttleTimer = null;
        }, 10000); // Throttle updates to once every 10 seconds
      }
    };

    window.addEventListener('mousemove', handleUserInteraction);
    window.addEventListener('keydown', handleUserInteraction);
    window.addEventListener('click', handleUserInteraction);
    window.addEventListener('scroll', handleUserInteraction);
    window.addEventListener('touchstart', handleUserInteraction);

    // Interval to check session & inactivity every 30 seconds
    const intervalId = setInterval(async () => {
      const lastActiveStr = localStorage.getItem('baligya_last_active');
      const now = Date.now();
      if (lastActiveStr) {
        const lastActive = parseInt(lastActiveStr, 10);
        if (!isNaN(lastActive) && (now - lastActive > INACTIVITY_LIMIT_MS)) {
          console.log('[Auth] Session auto logged out due to inactivity.');
          clearClientSessionState();
          await supabase.auth.signOut();
          router.push('/?expired=true');
          return;
        }
      }

      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session) {
        console.log('[Auth] Invalid session detected, logging out.');
        clearClientSessionState();
        await supabase.auth.signOut();
        router.push('/?expired=true');
        return;
      }

      if (session.expires_at && (session.expires_at * 1000 <= now)) {
        const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
        if (refreshErr || !refreshed.session) {
          console.log('[Auth] Token refresh failed, logging out.');
          clearClientSessionState();
          await supabase.auth.signOut();
          router.push('/?expired=true');
        }
      }
    }, 30000);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener('mousemove', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('click', handleUserInteraction);
      window.removeEventListener('scroll', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      if (throttleTimer) clearTimeout(throttleTimer);
      clearInterval(intervalId);
    };
  }, [router]);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = inputName.trim();
    if (!trimmed) {
      setNameError('Please enter your full name');
      return;
    }

    setSavingName(true);
    setNameError('');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      // 1. Call API route with admin privileges to update store_members & auth metadata
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: trimmed })
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save profile name');

      // 2. Also update local Auth session state
      await supabase.auth.updateUser({
        data: { full_name: trimmed }
      });

      setUserProfile(prev => ({ ...prev, name: trimmed }));
      setNeedsNamePrompt(false);
    } catch (err: any) {
      setNameError(err.message || 'Failed to save name.');
    } finally {
      setSavingName(false);
    }
  }

  async function handleLogout() {
    clearClientSessionState();
    await supabase.auth.signOut();
    router.push('/');
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <div className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  const links = [
    { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { href: '/dashboard/products', label: 'Products Catalog', icon: Package },
    { href: '/dashboard/top-products', label: 'Top Products', icon: Package },
    { href: '/dashboard/kompra', label: 'Kompra Details', icon: ShoppingBag },
    { href: '/dashboard/expenses', label: 'Expenses', icon: Wallet },
    { href: '/dashboard/shrinkage', label: 'Shrinkage & Loss', icon: AlertTriangle },
    { href: '/dashboard/utang', label: 'Utang Records', icon: Users },
    { href: '/dashboard/backups', label: 'Backups & Recovery', icon: Database },
    { href: '/dashboard/settings', label: 'Team & Invites', icon: UserPlus },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>

      {/* Mobile Top Navigation Header */}
      <header className="mobile-header" style={{
        display: 'none',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 16px',
        background: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border)',
        position: 'sticky',
        top: 0,
        zIndex: 50
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img src="/logo.png" alt="Baligya Logo" style={{ width: '32px', height: '32px', objectFit: 'contain', borderRadius: '6px' }} />
          <span style={{ fontSize: '15px', fontWeight: '700' }}>Baligya</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={toggleTheme}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              padding: '6px',
              cursor: 'pointer'
            }}
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-main)',
              padding: '6px',
              cursor: 'pointer'
            }}
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </header>

      {/* Main Layout Container */}
      <div style={{ display: 'flex', flex: 1, position: 'relative', minHeight: 0 }}>

        {/* Desktop Sidebar & Mobile Drawer */}
        <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`} style={{
          width: '240px',
          background: 'var(--bg-surface)',
          borderRight: '1px solid var(--border)',
          padding: '24px 16px',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 40
        }}>
          <div className="desktop-logo" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 8px 24px' }}>
            <img src="/logo.png" alt="Baligya Logo" style={{ width: '38px', height: '38px', objectFit: 'contain', borderRadius: '8px' }} />
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: '600' }}>Baligya</h2>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Cloud Dashboard</p>
            </div>
          </div>

          {/* Store Switcher */}
          <StoreSwitcher />

          <nav style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px', overflowY: 'auto' }}>
            {links.map(link => {
              const isActive = pathname === link.href;
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: isActive ? 'var(--bg-elevated)' : 'transparent',
                    color: isActive ? 'var(--text-main)' : 'var(--text-muted)',
                    fontWeight: isActive ? '500' : '400',
                    fontSize: '14px',
                    textDecoration: 'none'
                  }}
                >
                  <Icon size={16} />
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '16px' }}>
            {userProfile.email && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                marginBottom: '4px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  background: 'var(--accent-primary)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: '700',
                  fontSize: '13px',
                  flexShrink: 0
                }}>
                  {(userProfile.name || userProfile.email || 'U').charAt(0).toUpperCase()}
                </div>
                <div style={{ overflow: 'hidden' }}>
                  <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                    {userProfile.name || 'User Profile'}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                    {userProfile.email}
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={toggleTheme}
              className="desktop-theme-btn"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'transparent',
                color: 'var(--text-muted)',
                border: 'none',
                fontSize: '14px',
                fontWeight: '500',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
              {isDark ? 'Light Mode' : 'Dark Mode'}
            </button>

            <button
              onClick={handleLogout}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'transparent',
                color: 'var(--danger)',
                border: 'none',
                fontSize: '14px',
                fontWeight: '500',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <LogOut size={16} />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Mobile Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.5)',
              zIndex: 35
            }}
          />
        )}

        {/* Main Content */}
        <main className="main-content" style={{ flex: 1, padding: '32px 48px', overflowY: 'auto' }}>
          {children}
        </main>
      </div>

      {/* Mandatory Name Setup Modal */}
      {needsNamePrompt && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.85)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div className="panel" style={{
            width: '100%',
            maxWidth: '440px',
            padding: '32px',
            borderRadius: '16px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
            border: '1px solid var(--border)'
          }}>
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <div style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: 'rgba(16, 185, 129, 0.15)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px'
              }}>
                <UserPlus size={28} />
              </div>
              <h2 style={{ fontSize: '20px', fontWeight: '700', color: 'var(--text-main)', marginBottom: '8px' }}>
                Welcome to Baligya! 👋
              </h2>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                Please enter your full name to complete your profile setup. This will identify you to your store team members.
              </p>
            </div>

            {nameError && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                background: 'rgba(239, 68, 68, 0.1)',
                color: 'var(--danger)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <AlertTriangle size={16} />
                {nameError}
              </div>
            )}

            <form onSubmit={handleSaveName} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label className="label" style={{ fontWeight: '600', marginBottom: '6px', display: 'block' }}>
                  Full Name <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Maria Santos"
                  value={inputName}
                  onChange={(e) => setInputName(e.target.value)}
                  disabled={savingName}
                  required
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-base)',
                    color: 'var(--text-main)',
                    fontSize: '14px',
                    outline: 'none'
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={savingName || !inputName.trim()}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'var(--accent-primary)',
                  color: '#ffffff',
                  fontWeight: '600',
                  fontSize: '14px',
                  cursor: (savingName || !inputName.trim()) ? 'not-allowed' : 'pointer',
                  opacity: (savingName || !inputName.trim()) ? 0.7 : 1,
                  marginTop: '8px'
                }}
              >
                {savingName ? 'Saving Profile...' : 'Save & Continue'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Access Granted Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          bottom: '28px',
          right: '28px',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          padding: '14px 20px',
          borderRadius: '14px',
          background: toastMessage.type === 'success' 
            ? 'rgba(16, 185, 129, 0.95)' 
            : toastMessage.type === 'error'
            ? 'rgba(239, 68, 68, 0.95)'
            : 'rgba(30, 41, 59, 0.95)',
          color: '#ffffff',
          boxShadow: '0 12px 35px -5px rgba(16, 185, 129, 0.4), 0 4px 12px rgba(0,0,0,0.15)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          animation: 'slideUpToast 0.35s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          <div style={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            {toastMessage.type === 'success' && <CheckCircle2 size={22} color="#ffffff" />}
            {toastMessage.type === 'error' && <AlertCircle size={22} color="#ffffff" />}
          </div>
          <div>
            {toastMessage.title && (
              <div style={{ fontSize: '14px', fontWeight: '700', color: '#ffffff', lineHeight: '1.2' }}>
                {toastMessage.title}
              </div>
            )}
            <div style={{ fontSize: '13px', fontWeight: '500', color: 'rgba(255, 255, 255, 0.95)', marginTop: toastMessage.title ? '2px' : '0' }}>
              {toastMessage.text}
            </div>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{
        __html: `
        @keyframes slideUpToast {
          from {
            opacity: 0;
            transform: translateY(20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        @media (max-width: 768px) {
          .mobile-header {
            display: flex !important;
          }
          .sidebar {
            position: fixed;
            top: 57px;
            bottom: 0;
            left: 0;
            transform: translateX(-100%);
            transition: transform 0.25s ease-in-out;
            box-shadow: 4px 0 12px rgba(0,0,0,0.15);
          }
          .sidebar.open {
            transform: translateX(0);
          }
          .desktop-logo {
            display: none !important;
          }
          .desktop-theme-btn {
            display: none !important;
          }
          .main-content {
            padding: 16px 16px 32px 16px !important;
          }
        }
      `}} />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <DashboardContent>{children}</DashboardContent>
    </StoreProvider>
  );
}
