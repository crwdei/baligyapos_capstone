'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

// ────────────────────────────────────────────────────────────────────
// Themed, promise-based confirmation dialog.
// Replaces native window.confirm() everywhere for consistent UX.
//
// Usage:
//   import { confirmDialog } from '../../components/ConfirmDialog';
//   const ok = await confirmDialog({
//     title: 'Remove member?',
//     message: 'They will lose access to this store.',
//     confirmText: 'Remove',
//     danger: true,
//   });
//   if (!ok) return;
//
// Safety: pending promises auto-resolve `false` on unmount/navigation
// so callers never hang.
// ────────────────────────────────────────────────────────────────────

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

let setPendingRef: ((p: PendingConfirm | null) => void) | null = null;

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (setPendingRef) {
      setPendingRef({ ...options, resolve });
    } else {
      // Provider not mounted — fail safe as "cancelled".
      resolve(false);
    }
  });
}

export function ConfirmDialogProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  // Mirror of `pending` so settle() can resolve without side effects
  // inside a state updater (avoids React render-phase warnings).
  const pendingRef = useRef<PendingConfirm | null>(null);

  const update = useCallback((p: PendingConfirm | null) => {
    // Resolve any already-open dialog as cancelled before replacing so callers never hang.
    if (p && pendingRef.current) {
      pendingRef.current.resolve(false);
    }
    pendingRef.current = p;
    setPending(p);
  }, []);

  useEffect(() => {
    setPendingRef = update;
    return () => {
      setPendingRef = null;
    };
  }, [update]);

  const settle = useCallback((value: boolean) => {
    const current = pendingRef.current;
    if (current) current.resolve(value);
    update(null);
  }, [update]);

  // ESC closes as "cancel".
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') settle(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, settle]);

  // If the provider unmounts while a dialog is open (e.g. navigation),
  // resolve the pending promise as "cancel" so no caller hangs.
  useEffect(() => {
    return () => {
      const current = pendingRef.current;
      if (current) current.resolve(false);
      pendingRef.current = null;
    };
  }, []);

  if (!pending) return <>{children}</>;

  const danger = pending.danger === true;
  const confirmColor = danger ? '#ef4444' : 'var(--accent-primary)';

  return (
    <>
      {children}
      <div
        className="modal-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) settle(false);
        }}
      >
        <div
          className="modal-card"
          role="alertdialog"
          aria-modal="true"
          aria-label={pending.title}
          style={{ maxWidth: 420 }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: danger ? 'rgba(239, 68, 68, 0.12)' : 'rgba(59, 130, 246, 0.12)',
              }}
            >
              <AlertTriangle size={20} color={danger ? '#ef4444' : 'var(--accent-primary)'} />
            </div>
            <div style={{ flex: 1 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.3 }}>
                {pending.title}
              </h3>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6, lineHeight: 1.55 }}>
                {pending.message}
              </p>
            </div>
            <button
              onClick={() => settle(false)}
              aria-label="Close"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: 4,
                display: 'flex',
              }}
            >
              <X size={16} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              onClick={() => settle(false)}
              autoFocus
              style={{
                padding: '9px 18px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-main)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {pending.cancelText || 'Cancel'}
            </button>
            <button
              onClick={() => settle(true)}
              style={{
                padding: '9px 18px',
                borderRadius: 8,
                border: 'none',
                background: confirmColor,
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {pending.confirmText || 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
