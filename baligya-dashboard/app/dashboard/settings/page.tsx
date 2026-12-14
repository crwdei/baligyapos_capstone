'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../../../lib/supabase';
import { useStore } from '../../context/StoreContext';
import { confirmDialog } from '../../../components/ConfirmDialog';
import { useToast } from '../../../components/Toast';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { UserPlus, Trash2, Mail, ShieldCheck, AlertCircle, CheckCircle2, RefreshCw, Activity } from 'lucide-react';

export default function SettingsPage() {
  const { currentStoreId, currentRole, loading: storeLoading } = useStore();
  const toast = useToast();
  const [members, setMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResults, setDiagResults] = useState<{
    auth: boolean;
    store: boolean;
    storage: boolean;
    sync: boolean;
  } | null>(null);

  async function runDiagnostics() {
    setDiagLoading(true);
    setDiagResults(null);

    const res = { auth: false, store: false, storage: false, sync: false };

    try {
      // 1. Auth check
      const { data: { session } } = await supabase.auth.getSession();
      res.auth = !!session;

      // 2. Store membership & RLS check
      if (currentStoreId) {
        const { data: storeData } = await supabase.from('stores').select('id, last_synced_at').eq('id', currentStoreId).single();
        res.store = !!storeData;
        res.sync = !!storeData?.last_synced_at;
      }

      // 3. Storage bucket access check
      if (currentStoreId) {
        const { error: storageErr } = await supabase.storage.from('pos_backups').list(currentStoreId, { limit: 1 });
        res.storage = !storageErr;
      } else {
        const { data: buckets } = await supabase.storage.listBuckets();
        res.storage = Array.isArray(buckets) && buckets.some(b => b.name === 'pos_backups');
      }
    } catch (e) {
      console.error(e);
    }

    setDiagResults(res);
    setDiagLoading(false);
  }

  const loadMembersReqIdRef = useRef(0);

  const loadMembers = useCallback(async () => {
    const reqId = ++loadMembersReqIdRef.current;
    if (storeLoading) return;
    if (!currentStoreId) {
      setLoading(false);
      return;
    }

    const cachedMembers = getPageCache<any[]>(`dash:members:${currentStoreId}`);
    if (cachedMembers) {
      // Stale-while-revalidate: render cached roster instantly, refresh below.
      setMembers(cachedMembers);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      let { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        session = refreshed.session;
      }
      if (reqId !== loadMembersReqIdRef.current) return;
      const headers: Record<string, string> = {};
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }

      const res = await fetch(`/api/members?storeId=${currentStoreId}`, { headers });
      const json = await res.json();
      if (reqId !== loadMembersReqIdRef.current) return;
      if (json.members && Array.isArray(json.members)) {
        setMembers(json.members);
        setPageCache(`dash:members:${currentStoreId}`, json.members);
      } else {
        const { data } = await supabase.from('store_members').select('*').eq('store_id', currentStoreId);
        if (reqId !== loadMembersReqIdRef.current) return;
        setMembers(data || []);
        setPageCache(`dash:members:${currentStoreId}`, data || []);
      }
    } catch {
      const { data } = await supabase.from('store_members').select('*').eq('store_id', currentStoreId);
      if (reqId !== loadMembersReqIdRef.current) return;
      setMembers(data || []);
    } finally {
      if (reqId === loadMembersReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentStoreId, storeLoading]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !currentStoreId) return;

    setInviting(true);
    setMessage(null);

    try {
      let { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        session = refreshed.session;
      }

      if (!session?.access_token) {
        throw new Error('Your session token is missing or expired. Please refresh or re-login.');
      }

      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ email, storeId: currentStoreId }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send invite');

      setMessage({ type: 'success', text: json.message || `Invitation sent to ${email}!` });
      setEmail('');
      loadMembers();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Something went wrong.' });
    } finally {
      setInviting(false);
    }
  }

  async function removeMember(id: string) {
    const target = members.find((m) => m.id === id);
    const targetEmail = target?.email || 'this member';

    const ok = await confirmDialog({
      title: 'Remove member?',
      message: `${targetEmail} will lose access to this store. Their account is not deleted and can be re-invited later.`,
      confirmText: 'Remove',
      danger: true,
    });
    if (!ok) return;
    
    try {
      let { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        session = refreshed.session;
      }
      
      if (!session?.access_token) {
        throw new Error('Your session token is missing or expired. Please re-login.');
      }
      
      const res = await fetch(`/api/members/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });
      
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to remove member');
      
      toast(`${targetEmail} removed from the store.`, 'Member Removed', 'success');
      loadMembers();
    } catch (err: any) {
      toast(err.message || 'Something went wrong removing the member.', 'Error', 'error');
    }
  }

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <header style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '4px' }}>Team & Invites</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>Manage partner access to your store dashboard</p>
      </header>

      {/* Invite Box - Only visible to owners */}
      {(currentRole || '').toLowerCase() === 'owner' && (
        <div className="panel" style={{ padding: '20px', marginBottom: '24px' }}>
          <h2 style={{ fontSize: '15px', fontWeight: '600', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UserPlus size={18} color="var(--accent-primary)" />
          Invite a Business Partner
        </h2>

        <form onSubmit={handleInvite} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ flex: '1 1 240px', position: 'relative' }}>
            <Mail size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)' }} />
            <input 
              type="email" 
              placeholder="partner@gmail.com" 
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '10px 12px 10px 40px',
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
            disabled={inviting}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              background: 'var(--accent-primary)',
              color: '#ffffff',
              fontWeight: '600',
              fontSize: '14px',
              cursor: inviting ? 'not-allowed' : 'pointer',
              opacity: inviting ? 0.7 : 1,
              flex: '0 0 auto'
            }}
          >
            {inviting ? 'Inviting...' : 'Send Invite'}
          </button>
        </form>

        {message && (
          <div style={{
            marginTop: '16px',
            padding: '12px 16px',
            borderRadius: '8px',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: message.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            color: message.type === 'success' ? 'var(--success)' : 'var(--danger)',
            border: `1px solid ${message.type === 'success' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`
          }}>
            {message.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            {message.text}
          </div>
        )}
      </div>
      )}

      {/* Member List */}
      <h2 style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '12px' }}>Current Members</h2>
      <div className="panel table-responsive">
        {loading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>Loading team members...</div>
        ) : members.length > 0 ? (
          <table className="data-table" style={{ width: '100%', minWidth: '400px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '12px 16px', fontWeight: '500' }}>Member Profile</th>
                <th style={{ padding: '12px 16px', fontWeight: '500' }}>Role</th>
                <th style={{ padding: '12px 16px', fontWeight: '500', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const memberName = m.full_name || m.name || null;

                return (
                  <tr key={m.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '12px 16px' }}>
                      {memberName ? (
                        <div>
                          <div style={{ fontWeight: '600', color: 'var(--text-main)' }}>{memberName}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.email || m.user_id}</div>
                        </div>
                      ) : (
                        <div style={{ fontWeight: '500', color: 'var(--text-main)' }}>{m.email || m.user_id}</div>
                      )}
                    </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: '600',
                      background: m.role === 'owner' ? 'rgba(59, 130, 246, 0.1)' : 'var(--bg-elevated)',
                      color: m.role === 'owner' ? '#3b82f6' : 'var(--text-muted)'
                    }}>
                      <ShieldCheck size={12} />
                      {m.role ? m.role.toUpperCase() : 'VIEWER'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    {(currentRole || '').toLowerCase() === 'owner' && (m.role || '').toLowerCase() !== 'owner' && (
                      <button 
                        onClick={() => removeMember(m.id)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--danger)',
                          cursor: 'pointer',
                          padding: '4px 8px'
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>No extra team members added yet.</div>
        )}
      </div>

      {/* Cloud System Diagnostics Card */}
      <h2 style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', marginTop: '16px', marginBottom: '12px' }}>System Diagnostics</h2>
      <div className="panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Activity size={18} color="var(--accent-primary)" />
              Cloud Health & Connection Check
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '4px 0 0' }}>
              Run an instant self-diagnostic to test authentication, RLS store permissions, storage buckets, and sync activity.
            </p>
          </div>

          <button
            onClick={runDiagnostics}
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
            {diagLoading ? 'Testing...' : 'Run Diagnostics'}
          </button>
        </div>

        {diagResults && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginTop: '16px' }}>
            <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: '10px' }}>
              {diagResults.auth ? <CheckCircle2 size={18} color="#10b981" /> : <AlertCircle size={18} color="#ef4444" />}
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>Authentication</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{diagResults.auth ? 'Session Active' : 'No Active Session'}</div>
              </div>
            </div>

            <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: '10px' }}>
              {diagResults.store ? <CheckCircle2 size={18} color="#10b981" /> : <AlertCircle size={18} color="#ef4444" />}
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>Store Permissions (RLS)</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{diagResults.store ? 'Store Access Granted' : 'Store Access Failed'}</div>
              </div>
            </div>

            <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: '10px' }}>
              {diagResults.storage ? <CheckCircle2 size={18} color="#10b981" /> : <AlertCircle size={18} color="#ef4444" />}
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>Backup Storage</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{diagResults.storage ? 'Bucket Connected' : 'Bucket Missing'}</div>
              </div>
            </div>

            <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: '10px' }}>
              {diagResults.sync ? <CheckCircle2 size={18} color="#10b981" /> : <AlertCircle size={18} color="#f59e0b" />}
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>Sync History</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{diagResults.sync ? 'Active POS Sync' : 'No Sync Recorded'}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
