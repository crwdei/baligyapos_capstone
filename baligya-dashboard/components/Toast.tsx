'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

// ────────────────────────────────────────────────────────────────────
// Shared toast notification system for the whole dashboard app.
//
// Usage (from any client component inside <ToastProvider>):
//   const toast = useToast();
//   toast('Member removed.', 'Success', 'success');
//   toast('Something went wrong.', 'Error', 'error');
//
// Features: enter + exit animations, click-to-dismiss, auto-dismiss
// after 3.8s, stacking, theme-aware via CSS variables.
// ────────────────────────────────────────────────────────────────────

type ToastType = 'success' | 'info' | 'error';

interface ToastItem {
  id: number;
  title?: string;
  text: string;
  type: ToastType;
  leaving?: boolean;
}

type PushToast = (text: string, title?: string, type?: ToastType) => void;

const ToastContext = createContext<PushToast>(() => {});

export function useToast(): PushToast {
  return useContext(ToastContext);
}

const TOAST_AUTO_DISMISS_MS = 3800;
const TOAST_EXIT_MS = 250;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(1);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    const existing = timersRef.current.get(id);
    if (existing) clearTimeout(existing);
    // Begin exit animation, then remove after it completes.
    setToasts((current) =>
      current.map((t) => (t.id === id ? { ...t, leaving: true } : t))
    );
    const timer = setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
      timersRef.current.delete(id);
    }, TOAST_EXIT_MS);
    timersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const push = useCallback(
    (text: string, title?: string, type: ToastType = 'info') => {
      const id = idRef.current++;
      setToasts((current) => [...current, { id, text, title, type }]);
      const timer = setTimeout(() => dismiss(id), TOAST_AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  const iconFor = (type: ToastType) => {
    if (type === 'success') return <CheckCircle2 size={17} color="#10b981" style={{ flexShrink: 0, marginTop: 1 }} />;
    if (type === 'error') return <AlertCircle size={17} color="#ef4444" style={{ flexShrink: 0, marginTop: 1 }} />;
    return <Info size={17} color="var(--accent-primary)" style={{ flexShrink: 0, marginTop: 1 }} />;
  };

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        style={{
          position: 'fixed',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 2000,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          width: 'min(92vw, 420px)',
          pointerEvents: 'none',
        }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismiss(t.id)}
            className={t.leaving ? 'toast-exit' : undefined}
            style={{
              animation: t.leaving ? undefined : 'slideUpToast 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
              cursor: 'pointer',
              pointerEvents: 'auto',
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '12px 16px',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
            }}
          >
            {iconFor(t.type)}
            <div style={{ flex: 1, minWidth: 0 }}>
              {t.title && (
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>{t.title}</div>
              )}
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>{t.text}</div>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
