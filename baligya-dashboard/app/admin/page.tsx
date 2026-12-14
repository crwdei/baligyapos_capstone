'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { confirmDialog } from '../../components/ConfirmDialog';
import { 
  ShieldCheck, 
  Store, 
  Package, 
  Activity, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle, 
  Users, 
  ChevronRight, 
  X, 
  Clock, 
  KeyRound, 
  Zap,
  Lock,
  Moon,
  Sun,
  Info,
  LogOut,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  RotateCcw,
  Trash2,
  Pencil,
  ScrollText,
  UserX,
  UserCheck
} from 'lucide-react';

interface StoreData {
  id: string;
  store_name: string;
  store_code?: string | null;
  created_at: string;
  last_synced_at?: string | null;
  license_expiry_date?: string | null;
  archived?: boolean;
  ownerEmail: string;
  memberCount: number;
  members: any[];
  closingsCount: number;
  productCount: number;
}

interface AdminAlert {
  storeId: string;
  storeName: string;
  ownerEmail: string;
  code: string;
  severity: 'critical' | 'warning';
  message: string;
}

export default function DevAdminStandalonePage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [passError, setPassError] = useState(false);
  const [passErrorMessage, setPassErrorMessage] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [shakeError, setShakeError] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ title?: string; text: string; type: 'success' | 'info' | 'error'; leaving?: boolean } | null>(null);
  const [modalClosing, setModalClosing] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const [stores, setStores] = useState<StoreData[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStore, setSelectedStore] = useState<StoreData | null>(null);
  const [hasServiceKey, setHasServiceKey] = useState<boolean>(true);

  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResults, setDiagResults] = useState<{
    auth: boolean;
    dbPing: boolean;
    storageBucket: boolean;
    syncPipeline: boolean;
    totalRecordsCount: number;
  } | null>(null);

  // ── Tier-1 feature state ──────────────────────────────────────────
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);   // store-level action in flight
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null); // member-level action in flight
  const [renameValue, setRenameValue] = useState('');                  // rename input inside inspector
  const [deleteConfirmText, setDeleteConfirmText] = useState('');      // typed confirmation for hard delete
  const [wipePanelOpen, setWipePanelOpen] = useState(false);           // Platform Danger Zone toggle
  const [wipeConfirmText, setWipeConfirmText] = useState('');          // typed confirmation for full wipe
  const [wipingAll, setWipingAll] = useState(false);                   // full wipe in flight

  // One-shot flag: set when the unlock probe already delivered a fresh
  // overview payload, so the auth effect skips the redundant reload.
  const hasFreshOverviewRef = useRef(false);

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
      setIsDark(true);
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    const devSession = sessionStorage.getItem('baligya_dev_unlocked');
    const expiresAtStr = sessionStorage.getItem('baligya_dev_expires_at');
    const expiresAt = expiresAtStr ? parseInt(expiresAtStr, 10) : 0;

    if (devSession === 'true' && expiresAt > Date.now()) {
      setIsAuthenticated(true);
    } else {
      sessionStorage.removeItem('baligya_dev_unlocked');
      sessionStorage.removeItem('baligya_dev_passcode');
      sessionStorage.removeItem('baligya_dev_expires_at');
      setIsAuthenticated(false);
    }
    setIsCheckingAuth(false);

    // Track small viewports so dense layouts (tables, headers)
    // can degrade to stacked/mobile-friendly variants.
    const viewportMq = window.matchMedia('(max-width: 640px)');
    const applyViewport = () => setIsMobile(viewportMq.matches);
    applyViewport();
    viewportMq.addEventListener('change', applyViewport);
    return () => viewportMq.removeEventListener('change', applyViewport);
  }, []);

  function triggerToast(text: string, title?: string, type: 'success' | 'info' | 'error' = 'info') {
    setToastMessage({ text, title, type, leaving: false });
    // Play the exit animation shortly before unmounting.
    setTimeout(() => {
      setToastMessage((current) => (current ? { ...current, leaving: true } : current));
    }, 3550);
    setTimeout(() => {
      setToastMessage(null);
    }, 3800);
  }

  // Animated close for the inspector modal (fade/slide-out before unmount).
  function closeInspector() {
    setModalClosing(true);
    setTimeout(() => {
      setSelectedStore(null);
      setModalClosing(false);
    }, 160);
  }

  // While the inspector modal is open: ESC closes it and background
  // scrolling is locked. Cleanup always restores scroll.
  useEffect(() => {
    if (!selectedStore) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modalClosing) closeInspector();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStore]);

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

  function handleLogout() {
    sessionStorage.removeItem('baligya_dev_unlocked');
    sessionStorage.removeItem('baligya_dev_passcode');
    sessionStorage.removeItem('baligya_dev_expires_at');
    setIsAuthenticated(false);
    setPasscode('');
    setGlobalMetrics(null);
    setStores([]);
    triggerToast('Developer portal session locked.', 'Session Locked', 'info');
  }

  async function handlePasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const entered = passcode.trim();
    if (!entered || isLoggingIn) return;

    setIsLoggingIn(true);
    setPassError(false);
    setPassErrorMessage(null);
    setShakeError(false);

    try {
      const res = await fetch('/api/admin/overview', {
        headers: { 'x-dev-passcode': entered }
      });
      if (res.ok) {
        // The probe response IS a full overview payload — apply it now so
        // the post-unlock load doesn't need another /overview request.
        try {
          const json = await res.json();
          applyOverviewJson(json);
          hasFreshOverviewRef.current = true;
          // Data is already applied — clear the table spinner immediately.
          // (loading starts as `true` and is normally cleared by the loader
          // we're about to skip.)
          setLoading(false);
        } catch {
          /* payload parsing is best-effort; the effect reload covers it */
        }
        const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours TTL
        sessionStorage.setItem('baligya_dev_unlocked', 'true');
        sessionStorage.setItem('baligya_dev_passcode', entered);
        sessionStorage.setItem('baligya_dev_expires_at', (Date.now() + SESSION_TTL_MS).toString());
        
        setIsAuthenticated(true);
        setIsLoggingIn(false);
        triggerToast('Developer portal unlocked successfully!', 'Access Granted', 'success');
      } else {
        const json = await res.json().catch(() => ({}));
        setIsLoggingIn(false);
        setPassError(true);
        setShakeError(true);
        setPassErrorMessage(json.error || 'Incorrect developer passcode. Try again.');
        setTimeout(() => setShakeError(false), 500);
      }
    } catch (err) {
      setIsLoggingIn(false);
      setPassError(true);
      setShakeError(true);
      setPassErrorMessage('Network error attempting to unlock developer portal.');
      setTimeout(() => setShakeError(false), 500);
    }
  }

  const [globalMetrics, setGlobalMetrics] = useState<{
    totalStoresCount: number;
    totalGlobalProducts: number;
    totalGlobalSummaries: number;
    activeStoresCount: number;
  } | null>(null);

  async function loadGlobalStoresData() {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const storedPass = sessionStorage.getItem('baligya_dev_passcode') || passcode;
      const headers: Record<string, string> = {};
      if (storedPass) {
        headers['x-dev-passcode'] = storedPass;
      }
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }

      const res = await fetch('/api/admin/overview', { headers });
      if (res.status === 401) {
        sessionStorage.removeItem('baligya_dev_unlocked');
        sessionStorage.removeItem('baligya_dev_passcode');
        sessionStorage.removeItem('baligya_dev_expires_at');
        setIsAuthenticated(false);
        setPassError(true);
        return;
      }

      // Rate-limited: surface it instead of failing silently.
      if (res.status === 429) {
        triggerToast('Overview refresh was rate-limited — try again in a few seconds.', 'Slow Down', 'info');
        return;
      }

      const json = await res.json();
      applyOverviewJson(json);
    } catch (err) {
      console.error('Error fetching admin data:', err);
    } finally {
      setLoading(false);
    }
  }

  // ── Shared applier for /api/admin/overview payloads ────────────────
  // Used by both the unlock probe and loadGlobalStoresData. Also re-syncs
  // the inspector modal with fresh store data so role changes, renames,
  // archive toggles, etc. are never shown stale.
  function applyOverviewJson(json: any) {
    if (json.hasServiceKey !== undefined) {
      setHasServiceKey(json.hasServiceKey);
    }

    if (json.metrics) {
      setGlobalMetrics(json.metrics);
    }

    setAlerts(Array.isArray(json.alerts) ? json.alerts : []);

    if (json.diagnostics) {
      setDiagResults({
        auth: true,
        dbPing: json.diagnostics.dbPing,
        storageBucket: json.diagnostics.storageBucket,
        syncPipeline: json.diagnostics.syncPipeline,
        totalRecordsCount: json.diagnostics.totalSummariesCount || 0,
      });
    }

    if (json.success && Array.isArray(json.stores)) {
      setStores(json.stores);
      // Keep the inspector modal in sync with the refreshed list.
      // If the inspected store no longer exists (deleted), close the modal.
      setSelectedStore((prev) => {
        if (!prev) return prev;
        return json.stores.find((s: StoreData) => s.id === prev.id) ?? null;
      });
    }
  }

  useEffect(() => {
    if (isAuthenticated) {
      // Skip the immediate reload when the unlock probe already delivered
      // a fresh payload — avoids a self-inflicted 429 inside the window.
      if (hasFreshOverviewRef.current) {
        hasFreshOverviewRef.current = false;
      } else {
        loadGlobalStoresData();
      }
      loadAuditLogs();
    }
  }, [isAuthenticated]);

  // ── Shared auth headers for admin mutation calls ───────────────────
  async function getAdminHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    const storedPass = sessionStorage.getItem('baligya_dev_passcode') || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (storedPass) headers['x-dev-passcode'] = storedPass;
    if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
    return headers;
  }

  // ── Store-level actions (rename / reset_sync / archive) ───────────
  async function handleStoreAction(store: StoreData, body: Record<string, unknown>) {
    const actionKey = `${body.action}-${store.id}`;
    setActionBusy(actionKey);
    try {
      const res = await fetch(`/api/admin/stores/${store.id}`, {
        method: 'PATCH',
        headers: await getAdminHeaders(),
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Action failed.');
      triggerToast(json.message || 'Action completed.', 'Success', 'success');
      await loadGlobalStoresData();
      // selectedStore is re-synced from fresh data inside applyOverviewJson.
    } catch (err: any) {
      triggerToast(err.message || 'Network error.', 'Action Failed', 'error');
    } finally {
      setActionBusy(null);
    }
  }

  // ── Hard delete (Danger Zone — typed confirmation required) ───────
  async function handleDeleteStore(store: StoreData) {
    if (deleteConfirmText.trim() !== store.store_name) return;
    setActionBusy(`delete-${store.id}`);
    try {
      const res = await fetch(
        `/api/admin/stores/${store.id}?confirmName=${encodeURIComponent(deleteConfirmText.trim())}`,
        { method: 'DELETE', headers: await getAdminHeaders() }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Delete failed.');
      triggerToast(json.message || 'Store deleted.', 'Store Deleted', 'success');
      setSelectedStore(null);
      setDeleteConfirmText('');
      await Promise.all([loadGlobalStoresData(), loadAuditLogs()]);
    } catch (err: any) {
      triggerToast(err.message || 'Network error.', 'Delete Failed', 'error');
    } finally {
      setActionBusy(null);
    }
  }

  // ── Full platform wipe (Platform Danger Zone) ─────────────────────
  async function handleWipeAllData() {
    if (wipeConfirmText.trim() !== 'WIPE ALL DATA' || wipingAll) return;
    const ok = await confirmDialog({
      title: 'Wipe ALL Cloud Data?',
      message:
        'This will permanently delete ALL registered stores, synced products, daily summaries, BIR counters, cloud backup files, and tenant Auth accounts. This cannot be undone.',
      confirmText: 'Yes, Wipe Everything',
      danger: true,
    });
    if (!ok) return;

    setWipingAll(true);
    try {
      const res = await fetch('/api/admin/wipe', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify({ confirmPhrase: wipeConfirmText.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Wipe failed.');
      triggerToast(json.message || 'All platform data wiped.', 'Platform Wiped', 'success');
      setSelectedStore(null);
      setWipeConfirmText('');
      setWipePanelOpen(false);
      await Promise.all([loadGlobalStoresData(), loadAuditLogs()]);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Network error.';
      triggerToast(message, 'Wipe Failed', 'error');
    } finally {
      setWipingAll(false);
    }
  }

  // ── Member override actions (role change / remove) ─────────────────
  async function handleMemberAction(memberId: string, method: 'PATCH' | 'DELETE', payload?: Record<string, unknown>) {
    if (!selectedStore) return;
    setMemberBusyId(`${method}-${memberId}`);
    try {
      const res = await fetch(`/api/admin/stores/${selectedStore.id}/members/${memberId}`, {
        method,
        headers: await getAdminHeaders(),
        body: method === 'PATCH' ? JSON.stringify(payload || {}) : undefined
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Member action failed.');
      triggerToast(json.message || 'Member updated.', 'Success', 'success');
      await loadGlobalStoresData();
    } catch (err: any) {
      triggerToast(err.message || 'Network error.', 'Action Failed', 'error');
    } finally {
      setMemberBusyId(null);
    }
  }

  // ── Audit trail ────────────────────────────────────────────────────
  async function loadAuditLogs() {
    setLoadingAudit(true);
    try {
      const headers = await getAdminHeaders();
      delete headers['Content-Type'];
      const res = await fetch('/api/admin/audit-logs?limit=50', { headers });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.logs)) {
        setAuditLogs(json.logs);
        setAuditTotal(json.total || json.logs.length);
      } else {
        setAuditLogs([]);
        setAuditTotal(0);
        // Surface the failure — e.g. migration 002 not yet applied.
        if (!res.ok) {
          triggerToast(json.error || `Audit trail unavailable (HTTP ${res.status}).`, 'Audit Trail', 'error');
        }
      }
    } catch {
      setAuditLogs([]);
      setAuditTotal(0);
    } finally {
      setLoadingAudit(false);
    }
  }

  async function runCloudDiagnostics() {
    setDiagLoading(true);
    try {
      await loadGlobalStoresData();
    } finally {
      setDiagLoading(false);
    }
  }

  const filteredStores = useMemo(() => {
    if (!searchQuery.trim()) return stores;
    const q = searchQuery.toLowerCase();
    return stores.filter(
      (s) =>
        s.store_name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.ownerEmail.toLowerCase().includes(q)
    );
  }, [stores, searchQuery]);

  const totalGlobalProducts = globalMetrics ? globalMetrics.totalGlobalProducts : stores.reduce((sum, s) => sum + s.productCount, 0);
  const activeSyncingStoresCount = globalMetrics ? globalMetrics.activeStoresCount : stores.filter((s) => {
    if (!s.last_synced_at) return false;
    const diffHours = (Date.now() - new Date(s.last_synced_at).getTime()) / (1000 * 60 * 60);
    return diffHours >= 0 && diffHours < 24;
  }).length;

  if (isCheckingAuth) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-base)' }}>
        <div className="spinner" style={{ width: 28, height: 28 }} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-base)', padding: '20px' }}>
        <div 
          className="panel" 
          style={{ 
            maxWidth: '420px', 
            width: '100%', 
            padding: '36px', 
            textAlign: 'center',
            borderRadius: '20px',
            transform: shakeError ? 'translateX(8px)' : 'none',
            transition: 'all 0.2s ease',
            boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.2)',
            animation: 'card-enter 0.4s ease-out'
          }}
        >
          <div style={{
            width: '60px',
            height: '60px',
                borderRadius: '16px',
                background: 'rgba(59, 130, 246, 0.1)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px'
              }}>
                <Lock size={30} />
              </div>

              <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '6px' }}>Developer Control Portal</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '24px', lineHeight: '1.5' }}>
                Enter developer passcode to access tenant controls & system diagnostics.
              </p>

              <form onSubmit={handlePasscodeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <input 
                  type="password"
                  placeholder="Enter Developer Passcode"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  disabled={isLoggingIn}
                  className="input-field"
                  style={{ textAlign: 'center', fontSize: '16px', letterSpacing: '2px' }}
                  autoFocus
                />

                {passError && (
                  <div style={{ color: 'var(--danger)', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textAlign: 'center', lineHeight: '1.4' }}>
                    <AlertCircle size={14} style={{ flexShrink: 0 }} />
                    <span>{passErrorMessage || 'Incorrect developer passcode. Try again.'}</span>
                  </div>
                )}

                <button 
                  type="submit" 
                  className="btn-primary" 
                  disabled={isLoggingIn}
                  style={{
                    width: '100%',
                    marginTop: '6px',
                    height: '42px',
                    fontSize: '14px',
                    fontWeight: '600',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    opacity: isLoggingIn ? 0.75 : 1,
                    cursor: isLoggingIn ? 'not-allowed' : 'pointer'
                  }}
                >
                  {isLoggingIn ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16, borderTopColor: '#ffffff' }} />
                      <span>Authenticating...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound size={16} />
                      <span>Unlock Developer Portal</span>
                    </>
                  )}
                </button>
              </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-base)', padding: '32px 24px', position: 'relative' }}>
      {/* Toast Feedback Notification Banner */}
      {toastMessage && (
        <div
          className={toastMessage.leaving ? 'toast-exit' : undefined}
          style={{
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
          boxShadow: toastMessage.type === 'success' ? '0 12px 35px -5px rgba(16, 185, 129, 0.4)' : '0 10px 30px -5px rgba(0, 0, 0, 0.3)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          animation: toastMessage.leaving ? undefined : 'slideUpToast 0.35s cubic-bezier(0.16, 1, 0.3, 1)'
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
            {toastMessage.type === 'info' && <Lock size={22} color="#ffffff" />}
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

      <div className="page-container">
        
        {/* Header */}
        <header style={{ 
          display: 'flex', 
          flexWrap: 'wrap', 
          alignItems: 'center', 
          justifyContent: 'space-between', 
          gap: '16px', 
          marginBottom: '24px' 
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
              <ShieldCheck size={isMobile ? 22 : 28} color="var(--accent-primary)" />
              <h1 style={{ fontSize: isMobile ? '19px' : '24px', fontWeight: '700' }}>Developer & Admin Command Center</h1>
            </div>
            {!isMobile && (
              <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>
                Global multi-tenant store oversight, live database telemetry, and cloud diagnostics.
              </p>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={toggleTheme}
              style={{
                padding: '10px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                cursor: 'pointer'
              }}
            >
              {isDark ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <button 
              onClick={loadGlobalStoresData}
              disabled={loading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '13px',
                fontWeight: '600',
                cursor: loading ? 'not-allowed' : 'pointer'
              }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {loading ? 'Refreshing...' : 'Refresh Stores'}
            </button>

            <button
              onClick={handleLogout}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 16px',
                borderRadius: '8px',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                background: 'rgba(239, 68, 68, 0.08)',
                color: 'var(--danger)',
                fontSize: '13px',
                fontWeight: '600',
                cursor: 'pointer'
              }}
              title="Lock Developer Portal and clear active session"
            >
              <LogOut size={14} />
              Lock Portal
            </button>
          </div>
        </header>

        {/* Needs Attention — Health Alerts */}
        {alerts.length > 0 && (
          <div className="panel" style={{
            padding: '18px 20px',
            marginBottom: '24px',
            background: 'rgba(239, 68, 68, 0.05)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            borderRadius: '12px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <AlertTriangle size={18} color="#ef4444" />
              <h3 style={{ fontSize: '15px', fontWeight: '700', margin: 0, color: 'var(--text-main)' }}>
                Needs Attention ({alerts.length})
              </h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {alerts.slice(0, 8).map((a, i) => {
                const isCritical = a.severity === 'critical';
                return (
                  <button
                    key={`${a.storeId}-${a.code}-${i}`}
                    onClick={() => {
                      const target = stores.find((s) => s.id === a.storeId);
                      if (target) setSelectedStore(target);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      textAlign: 'left',
                      cursor: 'pointer',
                      background: isCritical ? 'rgba(239, 68, 68, 0.08)' : 'rgba(245, 158, 11, 0.08)'
                    }}
                  >
                    <span style={{
                      width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0,
                      background: isCritical ? '#ef4444' : '#f59e0b'
                    }} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>
                        {a.storeName}
                        <span style={{
                          marginLeft: '8px', fontSize: '10px', fontWeight: '700', padding: '2px 6px', borderRadius: '4px',
                          background: isCritical ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                          color: isCritical ? '#ef4444' : '#f59e0b', textTransform: 'uppercase'
                        }}>
                          {a.code.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{a.message}</div>
                    </div>
                  </button>
                );
              })}
              {alerts.length > 8 && (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '4px 14px' }}>
                  +{alerts.length - 8} more alert{alerts.length - 8 !== 1 ? 's' : ''} not shown
                </div>
              )}
            </div>
          </div>
        )}

        {/* Global Operational Stat Cards */}
        <div className="stat-grid" style={{ marginBottom: '28px' }}>
          <AdminStatCard 
            title="Total Registered Stores" 
            value={(globalMetrics ? globalMetrics.totalStoresCount : stores.length).toString()} 
            icon={Store} 
            color="var(--accent-primary)" 
            subtitle="Tenant instances in database" 
          />
          <AdminStatCard 
            title="Global Catalog Products" 
            value={totalGlobalProducts.toString()} 
            icon={Package} 
            color="#8b5cf6" 
            subtitle="Total synced inventory items" 
          />
          <AdminStatCard 
            title="Active Syncing Stores" 
            value={`${activeSyncingStoresCount} / ${globalMetrics ? globalMetrics.totalStoresCount : stores.length}`} 
            icon={Activity} 
            color="#f59e0b" 
            subtitle="Synced within last 24 hours" 
          />
        </div>

        {/* Service Key Notice if SUPABASE_SERVICE_ROLE_KEY is missing */}
        {!hasServiceKey && (
          <div className="panel" style={{
            padding: '16px 20px',
            marginBottom: '24px',
            background: 'rgba(245, 158, 11, 0.08)',
            border: '1px solid rgba(245, 158, 11, 0.3)',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}>
            <Info size={20} color="#f59e0b" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '13px', lineHeight: '1.5' }}>
              <strong style={{ color: 'var(--text-main)', display: 'block', marginBottom: '2px' }}>
                Note: SUPABASE_SERVICE_ROLE_KEY Not Set in .env.local
              </strong>
              Currently querying stores via current user session permissions. To unlock full multi-tenant query access across all store owners, add <code>SUPABASE_SERVICE_ROLE_KEY=your_key</code> in <code>.env.local</code>.
            </div>
          </div>
        )}

        {/* Cloud Diagnostics Section */}
        <div className="panel" style={{ padding: '24px', marginBottom: '32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Zap size={18} color="var(--accent-primary)" />
                Supabase Cloud System Diagnostics
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Run instant health check for Supabase DB connectivity, RLS access policies, storage buckets, and sync telemetry.
              </p>
            </div>

            <button
              onClick={runCloudDiagnostics}
              disabled={diagLoading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--accent-primary)',
                color: '#fff',
                fontSize: '13px',
                fontWeight: '600',
                cursor: diagLoading ? 'not-allowed' : 'pointer',
                opacity: diagLoading ? 0.7 : 1
              }}
            >
              <RefreshCw size={14} className={diagLoading ? 'spin' : ''} />
              {diagLoading ? 'Testing Cloud...' : 'Run Diagnostics'}
            </button>
          </div>

          {diagResults && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginTop: '16px' }}>
              <DiagnosticTile title="Developer Authorization" status={diagResults.auth} detail="Unlocked via Passcode" />
              <DiagnosticTile title="Database Ping (Supabase)" status={diagResults.dbPing} detail={diagResults.dbPing ? 'Database Responding' : 'DB Offline'} />
              <DiagnosticTile title="Backup Storage Bucket" status={diagResults.storageBucket} detail={diagResults.storageBucket ? 'Bucket pos_backups Ready' : 'Bucket Missing (Create in Supabase)'} />
              <DiagnosticTile title="Data Sync Telemetry" status={diagResults.syncPipeline} detail={`${diagResults.totalRecordsCount} Summaries Recorded`} />
            </div>
          )}
        </div>

        {/* Global Stores Table & Search */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: '700', color: 'var(--text-main)' }}>
            Registered Stores Directory ({filteredStores.length})
          </h2>

          <div className="search-wrap" style={{ position: 'relative' }}>
            <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
            <input 
              type="text"
              placeholder="Search by store name, ID, email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px 8px 36px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '13px',
                outline: 'none'
              }}
            />
          </div>
        </div>

        <div className="panel table-responsive" style={{ marginBottom: '32px' }}>
          {loading ? (
            <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <div className="spinner" style={{ margin: '0 auto 12px', width: 24, height: 24 }} />
              Loading tenant stores and sync data...
            </div>
          ) : filteredStores.length > 0 ? (
            isMobile ? (
              <div>
                {filteredStores.map((st) => {
                  const syncBadge = getSyncBadge(st.last_synced_at);
                  const licenseBadge = getLicenseBadge(st.license_expiry_date);
                  return (
                    <div
                      key={st.id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        padding: '14px 16px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: '600', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {st.store_name}
                            {st.archived && (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                fontSize: '10px', fontWeight: '700', padding: '2px 7px', borderRadius: '10px',
                                background: 'rgba(156, 163, 175, 0.15)', color: '#9ca3af', textTransform: 'uppercase'
                              }}>
                                <Archive size={9} /> Archived
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                            {st.id}
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: '600',
                            flexShrink: 0,
                            background: syncBadge.bg,
                            color: syncBadge.color
                          }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: syncBadge.color }} />
                            {syncBadge.label}
                          </span>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '2px 8px',
                            borderRadius: '10px',
                            fontSize: '10px',
                            fontWeight: '600',
                            flexShrink: 0,
                            background: licenseBadge.bg,
                            color: licenseBadge.color
                          }}>
                            <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: licenseBadge.color }} />
                            {licenseBadge.label}
                          </span>
                        </div>
                      </div>

                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <Users size={13} style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.ownerEmail}</span>
                        </div>
                        <div>
                          {st.memberCount} member{st.memberCount !== 1 ? 's' : ''}
                          {' · '}
                          {st.productCount} product{st.productCount !== 1 ? 's' : ''}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={12} />
                          {st.last_synced_at ? new Date(st.last_synced_at).toLocaleString('en-US', {
                            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                          }) : 'Never Synced'}
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          setSelectedStore(st);
                          setRenameValue(st.store_name);
                          setDeleteConfirmText('');
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '4px',
                          padding: '8px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          background: 'var(--bg-elevated)',
                          color: 'var(--text-main)',
                          fontSize: '12px',
                          fontWeight: '500',
                          cursor: 'pointer'
                        }}
                      >
                        Inspect <ChevronRight size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
            <table className="data-table" style={{ width: '100%', minWidth: '700px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>Store Name & ID</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>Owner / Account</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>Catalog Items</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>License Expiry</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>Sync Activity</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500' }}>Sync Status</th>
                  <th style={{ padding: '12px 16px', fontWeight: '500', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredStores.map((st) => {
                  const syncBadge = getSyncBadge(st.last_synced_at);
                  const licenseBadge = getLicenseBadge(st.license_expiry_date);

                  return (
                    <tr key={st.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: '600', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {st.store_name}
                          {st.archived && (
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: '3px',
                              fontSize: '10px', fontWeight: '700', padding: '2px 7px', borderRadius: '10px',
                              background: 'rgba(156, 163, 175, 0.15)', color: '#9ca3af', textTransform: 'uppercase'
                            }}>
                              <Archive size={9} /> Archived
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                          {st.id}
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Users size={14} color="var(--text-muted)" />
                          <span>{st.ownerEmail}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {st.memberCount} member{st.memberCount !== 1 ? 's' : ''}
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px', fontWeight: '600', color: 'var(--text-main)' }}>
                        {st.productCount} product{st.productCount !== 1 ? 's' : ''}
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '3px 8px',
                            borderRadius: '10px',
                            fontSize: '11px',
                            fontWeight: '600',
                            width: 'fit-content',
                            background: licenseBadge.bg,
                            color: licenseBadge.color
                          }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: licenseBadge.color }} />
                            {licenseBadge.label}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {licenseBadge.sub}
                          </span>
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={12} color="var(--text-muted)" />
                          {st.last_synced_at ? new Date(st.last_synced_at).toLocaleString('en-US', {
                            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                          }) : 'Never Synced'}
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 10px',
                          borderRadius: '12px',
                          fontSize: '11px',
                          fontWeight: '600',
                          background: syncBadge.bg,
                          color: syncBadge.color
                        }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: syncBadge.color }} />
                          {syncBadge.label}
                        </span>
                      </td>

                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <button
                          onClick={() => {
                            setSelectedStore(st);
                            setRenameValue(st.store_name);
                            setDeleteConfirmText('');
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '6px 12px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--bg-elevated)',
                            color: 'var(--text-main)',
                            fontSize: '12px',
                            fontWeight: '500',
                            cursor: 'pointer'
                          }}
                        >
                          Inspect <ChevronRight size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            )
          ) : (
            <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No stores match your search criteria.
            </div>
          )}
        </div>

        {/* Audit Trail */}
        <div className="panel" style={{ padding: '24px', marginBottom: '32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ScrollText size={18} color="var(--accent-primary)" />
                Admin Audit Trail {auditTotal > 0 && <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-muted)' }}>({auditTotal} total)</span>}
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Every mutation performed through this portal is recorded — who, what, and before/after values.
              </p>
            </div>
            <button
              onClick={loadAuditLogs}
              disabled={loadingAudit}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '12px',
                fontWeight: '600',
                cursor: loadingAudit ? 'not-allowed' : 'pointer'
              }}
            >
              <RefreshCw size={12} className={loadingAudit ? 'spin' : ''} />
              {loadingAudit ? 'Loading...' : 'Refresh Log'}
            </button>
          </div>

          {loadingAudit ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <div className="spinner" style={{ margin: '0 auto 10px', width: 18, height: 18 }} />
              Loading audit trail...
            </div>
          ) : auditLogs.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
              No audit entries yet. Actions you take (rename, archive, role changes, deletions) will appear here.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%', minWidth: '600px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '8px 12px', fontWeight: '500' }}>When</th>
                    <th style={{ padding: '8px 12px', fontWeight: '500' }}>Action</th>
                    <th style={{ padding: '8px 12px', fontWeight: '500' }}>By</th>
                    <th style={{ padding: '8px 12px', fontWeight: '500' }}>Target</th>
                    <th style={{ padding: '8px 12px', fontWeight: '500' }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => {
                    const actionName = String(log.action || '');
                    const isError = actionName.endsWith('.delete') || actionName.endsWith('.wipe_all');
                    return (
                      <tr key={log.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '8px 12px', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                          {log.created_at ? new Date(log.created_at).toLocaleString('en-US', {
                            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                          }) : '—'}
                        </td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{
                            fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '4px',
                            background: isError ? 'rgba(239, 68, 68, 0.12)' : 'rgba(59, 130, 246, 0.1)',
                            color: isError ? '#ef4444' : 'var(--accent-primary)',
                            fontFamily: 'monospace'
                          }}>
                            {log.action}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', color: 'var(--text-main)' }}>{log.actor_email}</td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{ fontFamily: 'monospace', fontSize: '11px', color: 'var(--text-muted)' }}>
                            {log.target_type}{log.target_id ? `:${String(log.target_id).substring(0, 8)}…` : ''}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', fontSize: '11px', color: 'var(--text-muted)', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {log.details ? JSON.stringify(log.details) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Platform Danger Zone — Full Database Wipe */}
        <div
          className="panel"
          style={{
            padding: '20px 24px',
            marginBottom: '32px',
            background: 'rgba(239, 68, 68, 0.04)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '12px'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#ef4444', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={18} />
                Platform Danger Zone
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Wipe all Supabase cloud data, backup files, and tenant Auth accounts for a clean reset.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setWipePanelOpen((prev) => !prev);
                setWipeConfirmText('');
              }}
              disabled={!hasServiceKey || wipingAll}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                background: wipePanelOpen ? 'var(--bg-surface)' : 'rgba(239, 68, 68, 0.1)',
                color: '#ef4444',
                fontSize: '12px',
                fontWeight: '600',
                cursor: !hasServiceKey || wipingAll ? 'not-allowed' : 'pointer',
                opacity: !hasServiceKey ? 0.5 : 1
              }}
            >
              {wipePanelOpen ? 'Hide Wipe Controls' : 'Show Wipe Controls'}
            </button>
          </div>

          {wipePanelOpen && (
            <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(239, 68, 68, 0.2)' }}>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 12px', lineHeight: 1.5 }}>
                Deletes <strong>every store</strong>, synced catalog, daily closing summary, BIR counter, expense/kompra/utang record,
                {' '}<code>pos_backups</code> file, and all non-admin Supabase Auth accounts. Active POS devices will fail future cloud syncs
                until signed out and re-registered. This cannot be undone.
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={wipeConfirmText}
                  onChange={(e) => setWipeConfirmText(e.target.value)}
                  disabled={wipingAll}
                  placeholder='Type "WIPE ALL DATA" to unlock'
                  style={{
                    flex: '1 1 240px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-main)',
                    fontSize: '13px',
                    outline: 'none'
                  }}
                />
                <button
                  type="button"
                  onClick={handleWipeAllData}
                  disabled={wipeConfirmText.trim() !== 'WIPE ALL DATA' || wipingAll}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#ef4444',
                    color: '#fff',
                    fontSize: '13px',
                    fontWeight: '700',
                    cursor: wipeConfirmText.trim() !== 'WIPE ALL DATA' || wipingAll ? 'not-allowed' : 'pointer',
                    opacity: wipeConfirmText.trim() !== 'WIPE ALL DATA' || wipingAll ? 0.5 : 1
                  }}
                >
                  <Trash2 size={14} />
                  {wipingAll ? 'Wiping All Data...' : 'Wipe All Cloud Data'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Store Detail Operational Modal */}
        {selectedStore && (
          <div
            className={`modal-backdrop${modalClosing ? ' modal-closing' : ''}`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !modalClosing) closeInspector();
            }}
          >
            <div
              className={`modal-card${modalClosing ? ' modal-closing' : ''}`}
              style={{ maxWidth: '540px' }}
              role="dialog"
              aria-modal="true"
              aria-label={selectedStore.store_name}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: '700', marginBottom: '4px' }}>{selectedStore.store_name}</h3>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>Store ID: {selectedStore.id}</p>
                </div>
                <button
                  onClick={closeInspector}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <ModalMetricCard title="Catalog Products" value={`${selectedStore.productCount} items`} icon={Package} color="#8b5cf6" />
              </div>

              {/* ── License & Subscription Status Card ── */}
              <div style={{
                marginBottom: '20px',
                padding: '14px',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <KeyRound size={14} color="var(--accent-primary)" />
                    License Status
                  </div>
                  {(() => {
                    const lb = getLicenseBadge(selectedStore.license_expiry_date);
                    return (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        fontSize: '11px',
                        fontWeight: '600',
                        background: lb.bg,
                        color: lb.color
                      }}>
                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: lb.color }} />
                        {lb.label}
                      </span>
                    );
                  })()}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-main)', marginTop: '6px' }}>
                  {selectedStore.license_expiry_date ? (
                    <div>
                      <div style={{ fontWeight: '600' }}>
                        Expires: {new Date(selectedStore.license_expiry_date).toLocaleString('en-US', {
                          month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                        })}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        Store Code: <code style={{ fontFamily: 'monospace' }}>{selectedStore.store_code || '—'}</code>
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                      No license expiration record synced from mobile POS yet.
                    </div>
                  )}
                </div>
              </div>

              {/* ── Admin Store Actions ── */}
              <div style={{
                marginBottom: '20px',
                padding: '14px',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)'
              }}>
                <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '12px' }}>
                  Admin Actions
                </div>

                {/* Rename */}
                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    placeholder="Store name"
                    maxLength={120}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-main)',
                      fontSize: '13px',
                      outline: 'none'
                    }}
                  />
                  <button
                    onClick={() => handleStoreAction(selectedStore, { action: 'rename', store_name: renameValue })}
                    disabled={
                      actionBusy === `rename-${selectedStore.id}` ||
                      !renameValue.trim() ||
                      renameValue.trim() === selectedStore.store_name
                    }
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px',
                      padding: '8px 14px', borderRadius: '6px', border: 'none',
                      background: 'var(--accent-primary)', color: '#fff',
                      fontSize: '12px', fontWeight: '600', cursor: 'pointer',
                      opacity: actionBusy === `rename-${selectedStore.id}` ? 0.7 : 1
                    }}
                  >
                    <Pencil size={12} /> {actionBusy === `rename-${selectedStore.id}` ? 'Saving...' : 'Rename'}
                  </button>
                </div>

                {/* Reset Sync / Archive */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => handleStoreAction(selectedStore, { action: 'reset_sync' })}
                    disabled={actionBusy === `reset_sync-${selectedStore.id}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px',
                      padding: '8px 14px', borderRadius: '6px',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-surface)', color: 'var(--text-main)',
                      fontSize: '12px', fontWeight: '600', cursor: 'pointer',
                      opacity: actionBusy === `reset_sync-${selectedStore.id}` ? 0.7 : 1
                    }}
                    title="Clears last_synced_at so a stuck device reports fresh on next sync"
                  >
                    <RotateCcw size={12} /> {actionBusy === `reset_sync-${selectedStore.id}` ? 'Resetting...' : 'Reset Sync'}
                  </button>
                  <button
                    onClick={() => handleStoreAction(selectedStore, { action: 'archive', archived: !selectedStore.archived })}
                    disabled={actionBusy === `archive-${selectedStore.id}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px',
                      padding: '8px 14px', borderRadius: '6px',
                      border: '1px solid rgba(245, 158, 11, 0.4)',
                      background: selectedStore.archived ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
                      color: selectedStore.archived ? '#10b981' : '#f59e0b',
                      fontSize: '12px', fontWeight: '600', cursor: 'pointer',
                      opacity: actionBusy === `archive-${selectedStore.id}` ? 0.7 : 1
                    }}
                    title="Soft archive — hides nothing from the tenant; dashboard-side flag only. Device sync is NOT affected."
                  >
                    {selectedStore.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                    {actionBusy === `archive-${selectedStore.id}`
                      ? 'Working...'
                      : selectedStore.archived ? 'Unarchive' : 'Archive'}
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Store Members ({selectedStore.members.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {selectedStore.members.map((m: any) => {
                    const name = m.full_name || m.name || null;
                    const ownerCount = selectedStore.members.filter((x: any) => (x.role || '').toLowerCase() === 'owner').length;
                    const isLastOwner = (m.role || '').toLowerCase() === 'owner' && ownerCount <= 1;
                    const isSuspended = !!m.banned_until && new Date(m.banned_until).getTime() > Date.now();
                    return (
                      <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-elevated)', fontSize: '13px' }}>
                        <div>
                          {name ? (
                            <div>
                              <div style={{ fontWeight: '600', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                {name}
                                {isSuspended && (
                                  <span style={{
                                    fontSize: '10px', fontWeight: '700', padding: '2px 7px', borderRadius: '10px',
                                    background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', textTransform: 'uppercase'
                                  }}>
                                    Suspended
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.email || m.user_id}</div>
                            </div>
                          ) : (
                            <span>{m.email || m.user_id}</span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <span style={{
                            fontSize: '11px', fontWeight: '600', padding: '2px 8px', borderRadius: '4px',
                            background: (m.role || '').toLowerCase() === 'owner' ? 'rgba(59, 130, 246, 0.1)' : 'var(--bg-surface)',
                            color: (m.role || '').toLowerCase() === 'owner' ? '#3b82f6' : 'var(--text-muted)'
                          }}>
                            {(m.role || 'viewer').toUpperCase()}
                          </span>
                          <button
                            onClick={async () => {
                              const email = m.email || m.user_id;
                              const ok = await confirmDialog(
                                isSuspended
                                  ? {
                                      title: 'Unsuspend account?',
                                      message: `${email} will be able to sign in to the dashboard again.`,
                                      confirmText: 'Unsuspend',
                                    }
                                  : {
                                      title: 'Suspend account?',
                                      message: `${email} will be signed out within ~1 hour and cannot log in until unsuspended. Their data is not affected.`,
                                      confirmText: 'Suspend',
                                      danger: true,
                                    }
                              );
                              if (ok) handleMemberAction(m.id, 'PATCH', { suspended: !isSuspended });
                            }}
                            disabled={(isLastOwner && !isSuspended) || memberBusyId === `PATCH-${m.id}`}
                            title={
                              isLastOwner && !isSuspended
                                ? 'Cannot suspend the last owner of a store'
                                : isSuspended ? 'Unsuspend this account' : 'Suspend this account'
                            }
                            style={{
                              display: 'inline-flex', alignItems: 'center',
                              padding: '5px 7px', borderRadius: '4px',
                              border: isSuspended
                                ? '1px solid rgba(16, 185, 129, 0.4)'
                                : '1px solid rgba(245, 158, 11, 0.4)',
                              background: isSuspended
                                ? 'rgba(16, 185, 129, 0.08)'
                                : 'rgba(245, 158, 11, 0.08)',
                              color: isSuspended ? '#10b981' : '#f59e0b',
                              cursor: (isLastOwner && !isSuspended) ? 'not-allowed' : 'pointer',
                              opacity: (isLastOwner && !isSuspended) ? 0.35 : 1
                            }}
                          >
                            {isSuspended ? <UserCheck size={12} /> : <UserX size={12} />}
                          </button>
                          <button
                            onClick={async () => {
                              const email = m.email || m.user_id;
                              const ok = await confirmDialog({
                                title: 'Remove member?',
                                message: `${email} will lose access to this store. Their account is not deleted and can be re-invited later.`,
                                confirmText: 'Remove',
                                danger: true,
                              });
                              if (ok) handleMemberAction(m.id, 'DELETE');
                            }}
                            disabled={isLastOwner || memberBusyId === `DELETE-${m.id}`}
                            title={isLastOwner ? 'Cannot remove the last owner of a store' : 'Remove this member from the store'}
                            style={{
                              display: 'inline-flex', alignItems: 'center',
                              padding: '5px 7px', borderRadius: '4px',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              background: 'rgba(239, 68, 68, 0.08)',
                              color: '#ef4444',
                              cursor: isLastOwner ? 'not-allowed' : 'pointer',
                              opacity: isLastOwner ? 0.35 : 1
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ── Danger Zone: Hard Delete ── */}
              <div style={{
                marginTop: '20px',
                padding: '14px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.05)',
                border: '1px solid rgba(239, 68, 68, 0.3)'
              }}>
                <div style={{ fontSize: '12px', fontWeight: '700', color: '#ef4444', textTransform: 'uppercase', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={13} /> Danger Zone
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.5 }}>
                  Permanently deletes this store <strong>and all cloud data tied to it</strong> (BIR counters,
                  daily summaries, catalog, backups, members, and orphaned Auth accounts). The shop owner&apos;s device will fail future syncs.
                  Prefer <strong>Archive</strong> for retiring a store. This cannot be undone.
                </p>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder={`Type "${selectedStore.store_name}" to confirm`}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-main)',
                      fontSize: '12px',
                      outline: 'none'
                    }}
                  />
                  <button
                    onClick={() => handleDeleteStore(selectedStore)}
                    disabled={deleteConfirmText.trim() !== selectedStore.store_name || actionBusy === `delete-${selectedStore.id}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '5px',
                      padding: '8px 14px', borderRadius: '6px', border: 'none',
                      background: '#ef4444', color: '#fff',
                      fontSize: '12px', fontWeight: '700', cursor: 'pointer'
                    }}
                  >
                    <Trash2 size={12} /> {actionBusy === `delete-${selectedStore.id}` ? 'Deleting...' : 'Delete Forever'}
                  </button>
                </div>
              </div>

              <button
                onClick={closeInspector}
                className="btn-primary"
                style={{ width: '100%', marginTop: '20px' }}
              >
                Close Inspector
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AdminStatCard({ title, value, icon: Icon, color, subtitle }: any) {
  return (
    <div className="panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Icon size={16} color={color} />
        <span style={{ fontSize: '13px', fontWeight: '500', color: 'var(--text-muted)' }}>{title}</span>
      </div>
      <div style={{ fontSize: '22px', fontWeight: '700' }}>{value}</div>
      {subtitle && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{subtitle}</div>}
    </div>
  );
}

function ModalMetricCard({ title, value, icon: Icon, color }: any) {
  return (
    <div style={{ padding: '12px 14px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Icon size={12} color={color} />
        {title}
      </div>
      <div style={{ fontSize: '16px', fontWeight: '700' }}>{value}</div>
    </div>
  );
}

function DiagnosticTile({ title, status, detail }: { title: string; status: boolean; detail: string }) {
  return (
    <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: '10px' }}>
      {status ? <CheckCircle2 size={18} color="#10b981" /> : <AlertCircle size={18} color="#ef4444" />}
      <div>
        <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>{title}</div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{detail}</div>
      </div>
    </div>
  );
}

function getSyncBadge(lastSyncedAt?: string | null) {
  if (!lastSyncedAt) {
    return { label: 'Never Synced', bg: 'rgba(156, 163, 175, 0.1)', color: '#9ca3af' };
  }
  const syncTime = new Date(lastSyncedAt).getTime();
  if (isNaN(syncTime) || syncTime === 0) {
    return { label: 'Never Synced', bg: 'rgba(156, 163, 175, 0.1)', color: '#9ca3af' };
  }

  const diffMs = Date.now() - syncTime;
  const diffMinutes = diffMs / (1000 * 60);
  const diffHours = diffMs / (1000 * 60 * 60);

  // Allow a 10-minute tolerance for minor server/device clock drift
  if (diffMinutes < -10) {
    return { label: 'Time Skewed', bg: 'rgba(239, 68, 68, 0.1)', color: '#ef4444' };
  }
  if (diffMinutes < 1) {
    return { label: 'Synced Just Now', bg: 'rgba(16, 185, 129, 0.1)', color: '#10b981' };
  }
  if (diffMinutes < 60) {
    return { label: `Synced ${Math.floor(diffMinutes)}m ago`, bg: 'rgba(16, 185, 129, 0.1)', color: '#10b981' };
  }
  if (diffHours < 24) {
    return { label: `Synced ${Math.floor(diffHours)}h ago`, bg: 'rgba(16, 185, 129, 0.1)', color: '#10b981' };
  }
  if (diffHours < 48) {
    return { label: 'Synced Yesterday', bg: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b' };
  }
  return { label: `Offline (${Math.floor(diffHours / 24)}d ago)`, bg: 'rgba(239, 68, 68, 0.1)', color: '#ef4444' };
}

function getLicenseBadge(licenseExpiryDate?: string | null) {
  if (!licenseExpiryDate) {
    return { label: 'Unregistered / Trial', sub: 'No license synced', bg: 'rgba(156, 163, 175, 0.1)', color: '#9ca3af', daysLeft: null, expired: false };
  }
  const expTime = new Date(licenseExpiryDate).getTime();
  if (isNaN(expTime) || expTime === 0) {
    return { label: 'Unknown Expiry', sub: 'Invalid timestamp', bg: 'rgba(156, 163, 175, 0.1)', color: '#9ca3af', daysLeft: null, expired: false };
  }

  const now = Date.now();
  const diffDays = Math.ceil((expTime - now) / (1000 * 60 * 60 * 24));
  const expFormatted = new Date(expTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  if (diffDays < 0) {
    return {
      label: `Expired (${Math.abs(diffDays)}d ago)`,
      sub: `Expired on ${expFormatted}`,
      bg: 'rgba(239, 68, 68, 0.12)',
      color: '#ef4444',
      daysLeft: diffDays,
      expired: true
    };
  }
  if (diffDays === 0) {
    return {
      label: 'Expires Today',
      sub: expFormatted,
      bg: 'rgba(239, 68, 68, 0.12)',
      color: '#ef4444',
      daysLeft: 0,
      expired: false
    };
  }
  if (diffDays <= 7) {
    return {
      label: `${diffDays} day${diffDays === 1 ? '' : 's'} left (Critical)`,
      sub: `Expires on ${expFormatted}`,
      bg: 'rgba(245, 158, 11, 0.12)',
      color: '#f59e0b',
      daysLeft: diffDays,
      expired: false
    };
  }
  if (diffDays <= 30) {
    return {
      label: `${diffDays} days left`,
      sub: `Expires on ${expFormatted}`,
      bg: 'rgba(234, 179, 8, 0.12)',
      color: '#eab308',
      daysLeft: diffDays,
      expired: false
    };
  }
  return {
    label: `Active (${diffDays}d left)`,
    sub: `Expires on ${expFormatted}`,
    bg: 'rgba(16, 185, 129, 0.12)',
    color: '#10b981',
    daysLeft: diffDays,
    expired: false
  };
}

