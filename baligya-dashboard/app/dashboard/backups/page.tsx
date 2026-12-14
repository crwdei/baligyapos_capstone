'use client';

import { AlertTriangle, Database, Download, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../../../components/Toast';
import { getPageCache, setPageCache } from '../../../lib/pageCache';
import { supabase } from '../../../lib/supabase';
import { useStore } from '../../context/StoreContext';

export default function BackupsPage() {
  const { currentStoreId, loading: storeLoading } = useStore();
  const toast = useToast();
  const [backups, setBackups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function loadBackups() {
      if (storeLoading) return;
      if (!currentStoreId) {
        if (alive) setLoading(false);
        return;
      }

      const cacheKey = `dash:backups:${currentStoreId}`;
      const cached = getPageCache<any[]>(cacheKey);
      if (cached) {
        // Stale-while-revalidate: render cached data instantly, refresh below.
        setBackups(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      // Fetch files from Supabase Storage (filter out folder placeholders)
      const { data, error } = await supabase.storage.from('pos_backups').list(currentStoreId, {
        limit: 1000,
        sortBy: { column: 'created_at', order: 'desc' }
      });
      if (!alive) return;

      if (!error && data) {
        const filesOnly = data.filter((f) => f.id !== null && f.name !== '.emptyFolderPlaceholder');
        setBackups(filesOnly);
        setPageCache(cacheKey, filesOnly);
      } else if (!cached) {
        setBackups([]);
      }
      setLoading(false);
    }
    loadBackups();
    return () => { alive = false; };
  }, [currentStoreId, storeLoading]);

  const handleDownload = async (fileName: string) => {
    if (!currentStoreId) return;
    
    // Generate signed URL for download
    const { data, error } = await supabase.storage
      .from('pos_backups')
      .createSignedUrl(`${currentStoreId}/${fileName}`, 60); // 60 seconds expiry

    if (error || !data?.signedUrl) {
      toast('Failed to generate the download link. Please try again.', 'Download Failed', 'error');
      return;
    }

    // Trigger download
    const link = document.createElement('a');
    link.href = data.signedUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const [showGuideModal, setShowGuideModal] = useState(false);

  const totalStorageBytes = backups.reduce((sum, b) => sum + (b.metadata?.size || 0), 0);
  const totalStorageMB = (totalStorageBytes / (1024 * 1024)).toFixed(2);
  const freeLimitMB = 1000;
  const storagePercentage = Math.min(100, Math.max(0.5, (Number(totalStorageMB) / freeLimitMB) * 100)).toFixed(1);

  return (
    <div style={{ maxWidth: '1000px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: '700', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Database size={24} color="#3b82f6" />
            Backups & Disaster Recovery
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px', maxWidth: '600px' }}>
            View and download raw <code style={{background: 'var(--bg-elevated)', padding: '2px 4px', borderRadius: '4px'}}>.db</code> files uploaded from your POS device.
          </p>
        </div>

        <button
          onClick={() => setShowGuideModal(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            borderRadius: '8px',
            border: '1px solid #3b82f6',
            background: 'rgba(59, 130, 246, 0.1)',
            color: '#3b82f6',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer'
          }}
        >
          <ShieldCheck size={16} />
          How to Restore a Backup?
        </button>
      </header>

      {/* Storage Progress Meter */}
      <div className="panel" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: '600', color: 'var(--text-main)' }}>Cloud Storage Usage</span>
          <span style={{ fontSize: '13px', fontWeight: '600', color: 'var(--accent-primary)' }}>
            {totalStorageMB} MB / {freeLimitMB} MB ({storagePercentage}%)
          </span>
        </div>
        <div style={{ width: '100%', height: '8px', background: 'var(--bg-elevated)', borderRadius: '4px', overflow: 'hidden' }}>
          <div style={{
            width: `${storagePercentage}%`,
            height: '100%',
            background: 'var(--accent-primary)',
            borderRadius: '4px',
            transition: 'width 0.3s'
          }} />
        </div>
      </div>

      <div style={{
        background: 'rgba(59, 130, 246, 0.08)',
        border: '1px solid rgba(59, 130, 246, 0.2)',
        borderRadius: '8px',
        padding: '16px',
        display: 'flex',
        gap: '12px',
        alignItems: 'flex-start'
      }}>
        <ShieldCheck color="#3b82f6" size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
        <div>
          <h3 style={{ margin: 0, fontSize: '14px', fontWeight: '600', color: 'var(--text-main)' }}>Your Data is Secure</h3>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
            These backup files are completely isolated. Only you and your authorized store members can access them.
          </p>
        </div>
      </div>

      {loading ? (
        <BackupsSkeleton />
      ) : (
        <div className="panel table-responsive">
          <table style={{ width: '100%', minWidth: '600px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '13px' }}>
                <th style={{ padding: '16px', fontWeight: '600' }}>Backup Date & Time</th>
                <th style={{ padding: '16px', fontWeight: '600' }}>File Name</th>
                <th style={{ padding: '16px', fontWeight: '600' }}>Size</th>
                <th style={{ padding: '16px', fontWeight: '600', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {backups.length > 0 ? (
                backups.map((file, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '16px', fontWeight: '600', color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                      {file.created_at && !isNaN(new Date(file.created_at).getTime())
                        ? new Date(file.created_at).toLocaleString('en-US', {
                            dateStyle: 'medium',
                            timeStyle: 'short'
                          })
                        : '—'}
                    </td>
                    <td style={{ padding: '16px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {file.name}
                    </td>
                    <td style={{ padding: '16px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {((file.metadata?.size || 0) / 1024 / 1024).toFixed(2)} MB
                    </td>
                    <td style={{ padding: '16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button 
                        onClick={() => handleDownload(file.name)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-main)',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontSize: '13px',
                          fontWeight: '500',
                          cursor: 'pointer',
                          transition: 'all 0.2s'
                        }}
                      >
                        <Download size={14} />
                        Download
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} style={{ padding: '48px 32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    <AlertTriangle size={32} style={{ margin: '0 auto', marginBottom: '12px', opacity: 0.5 }} />
                    <p style={{ margin: 0, fontWeight: '500', color: 'var(--text-main)' }}>No backups found</p>
                    <p style={{ margin: '4px 0 0', fontSize: '13px' }}>You haven't backed up your POS database to the cloud yet.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Disaster Recovery Guide Modal */}
      {showGuideModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.6)',
          zIndex: 100,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <div className="panel" style={{ maxWidth: '520px', width: '100%', padding: '28px', position: 'relative' }}>
            <button
              onClick={() => setShowGuideModal(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: '18px'
              }}
            >
              ✕
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <ShieldCheck size={24} color="#3b82f6" />
              <h2 style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-main)', margin: 0 }}>
                How to Restore Your Store Database
              </h2>
            </div>

            <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '20px' }}>
              If your phone or tablet is lost, damaged, or wiped, follow these 3 simple steps to restore all your products, sales history, and customer utang records:
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '14px' }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <span style={{ background: 'var(--accent-primary)', color: '#fff', width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '12px', flexShrink: 0 }}>1</span>
                <div>
                  <strong style={{ color: 'var(--text-main)' }}>Download your backup</strong>
                  <p style={{ margin: '2px 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>Click the <strong>Download</strong> button on the latest backup file in the table above to save the <code style={{background: 'var(--bg-elevated)', padding: '2px 4px', borderRadius: '4px'}}>.db</code> file to your device.</p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <span style={{ background: 'var(--accent-primary)', color: '#fff', width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '12px', flexShrink: 0 }}>2</span>
                <div>
                  <strong style={{ color: 'var(--text-main)' }}>Open Baligya POS App</strong>
                  <p style={{ margin: '2px 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>Open the mobile app on your new device and navigate to <strong>Settings → Safety & Cloud → Import Database</strong>.</p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <span style={{ background: 'var(--accent-primary)', color: '#fff', width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '12px', flexShrink: 0 }}>3</span>
                <div>
                  <strong style={{ color: 'var(--text-main)' }}>Select the `.db` file & Confirm</strong>
                  <p style={{ margin: '2px 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>Select the downloaded backup file. The app will verify database integrity and restore your store in seconds!</p>
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowGuideModal(false)}
              style={{
                marginTop: '24px',
                width: '100%',
                padding: '10px',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--accent-primary)',
                color: '#fff',
                fontWeight: '600',
                fontSize: '14px',
                cursor: 'pointer'
              }}
            >
              Got it, Close Guide
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BackupsSkeleton() {
  return (
    <div className="panel" style={{ padding: '20px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="skeleton" style={{ width: '100%', height: '36px', borderRadius: '6px' }} />
        <div className="skeleton" style={{ width: '100%', height: '28px', borderRadius: '6px', opacity: 0.7 }} />
        <div className="skeleton" style={{ width: '100%', height: '28px', borderRadius: '6px', opacity: 0.5 }} />
        <div className="skeleton" style={{ width: '100%', height: '28px', borderRadius: '6px', opacity: 0.3 }} />
      </div>
    </div>
  );
}
