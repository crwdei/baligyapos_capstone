'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { KeyRound, AlertCircle, Lock, Sun, Moon } from 'lucide-react';

const MIN_PASSWORD_LENGTH = 8;

// Same scoring as the mobile app's register form (app/(tabs)/settings.tsx).
function passwordStrength(pw: string) {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { label: 'Weak', color: '#ef4444' };
  if (score <= 2) return { label: 'Fair', color: '#f59e0b' };
  if (score <= 3) return { label: 'Good', color: '#3b82f6' };
  return { label: 'Strong', color: '#22c55e' };
}

function friendlyResetError(message: string): { text: string; linkDead: boolean } {
  if (/expired|invalid|not found|already been used/i.test(message)) {
    return { text: 'This reset link is invalid, expired, or already used. Please request a new one.', linkDead: true };
  }
  if (/different from the old/i.test(message)) {
    return { text: 'Your new password must be different from your current password.', linkDead: false };
  }
  if (/weak|at least|characters/i.test(message)) {
    return { text: `Password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters with letters and numbers.`, linkDead: false };
  }
  return { text: message || 'Something went wrong. Please try again.', linkDead: false };
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const recoveryClientRef = useRef<SupabaseClient | null>(null);
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [checkingLink, setCheckingLink] = useState(true);
  const [linkDead, setLinkDead] = useState(false);
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isDark, setIsDark] = useState(false);

  // In-memory Supabase client: prevents verifyOtp from writing a persistent
  // session to localStorage before updateUser({ password }) succeeds.
  function getRecoveryClient(): SupabaseClient {
    if (!recoveryClientRef.current) {
      recoveryClientRef.current = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        }
      );
    }
    return recoveryClientRef.current;
  }

  useEffect(() => {
    if (localStorage.getItem('theme') === 'dark') {
      setIsDark(true);
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    const params = new URLSearchParams(window.location.search);
    const hash = params.get('token_hash');
    if (!hash || params.get('type') !== 'recovery') {
      setLinkDead(true);
    } else {
      setTokenHash(hash);
    }
    setCheckingLink(false);
  }, []);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || !tokenHash) return;

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');
    let isVerified = verified;
    const recoveryClient = getRecoveryClient();

    try {
      // The single-use token is spent ONLY here, on an explicit submit, so
      // email link scanners that pre-open URLs can't burn it.
      if (!isVerified) {
        const { error: verifyError } = await recoveryClient.auth.verifyOtp({
          token_hash: tokenHash,
          type: 'recovery',
        });
        if (verifyError) throw verifyError;
        isVerified = true;
        setVerified(true); // a retry (e.g. same-password error) reuses the in-memory session
      }

      const { error: updateError } = await recoveryClient.auth.updateUser({ password });
      if (updateError) throw updateError;

      await recoveryClient.auth.signOut({ scope: 'local' });
      await supabase.auth.signOut({ scope: 'local' });
      localStorage.removeItem('baligya_last_active');
      router.push('/?password_reset=true');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      const friendly = friendlyResetError(message);
      setError(friendly.text);
      if (friendly.linkDead && !isVerified) setLinkDead(true);
      setLoading(false);
    }
  }

  if (checkingLink) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-base)' }}>
        <div className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  const strength = password.length > 0 ? passwordStrength(password) : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-base)', padding: '20px', position: 'relative' }}>
      <div style={{ position: 'absolute', top: '24px', right: '24px' }}>
        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle Theme"
          style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-main)', cursor: 'pointer' }}
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <div
        className="panel"
        style={{ maxWidth: '420px', width: '100%', padding: '36px', textAlign: 'center', borderRadius: '20px', boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.2)', animation: 'card-enter 0.4s ease-out' }}
      >
        <div style={{ width: '60px', height: '60px', borderRadius: '16px', background: 'rgba(59, 130, 246, 0.1)', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
          <Lock size={30} />
        </div>

        <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '6px' }}>Set a New Password</h1>

        {linkDead ? (
          <>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '24px', lineHeight: '1.5' }}>
              {error || 'This reset link is invalid, expired, or already used. Please request a new one.'}
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => router.push('/?forgot=true')}
              style={{ width: '100%', height: '42px', fontSize: '14px', fontWeight: '600' }}
            >
              Request a New Link
            </button>
          </>
        ) : (
          <>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '24px', lineHeight: '1.5' }}>
              Choose a new password for your store owner account. You&apos;ll use it on the dashboard and the POS app.
            </p>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <input
                type="password"
                className="input-field"
                placeholder={`New Password (min. ${MIN_PASSWORD_LENGTH} characters)`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                autoComplete="new-password"
                style={{ textAlign: 'center', fontSize: '15px' }}
                autoFocus
                required
              />
              {strength && (
                <div style={{ fontSize: '12px', color: strength.color, marginTop: '-6px' }}>
                  Password strength: {strength.label}
                </div>
              )}

              <input
                type="password"
                className="input-field"
                placeholder="Confirm New Password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={loading}
                autoComplete="new-password"
                style={{ textAlign: 'center', fontSize: '15px' }}
                required
              />
              {confirm.length > 0 && password !== confirm && (
                <div style={{ fontSize: '12px', color: 'var(--danger)', marginTop: '-6px' }}>Passwords do not match</div>
              )}

              {error && (
                <div style={{ color: 'var(--danger)', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textAlign: 'center', lineHeight: '1.4' }}>
                  <AlertCircle size={14} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn-primary"
                disabled={loading}
                style={{ width: '100%', marginTop: '6px', height: '42px', fontSize: '14px', fontWeight: '600', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: loading ? 0.75 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}
              >
                {loading ? (
                  <>
                    <div className="spinner" style={{ width: 16, height: 16, borderTopColor: '#ffffff' }} />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <KeyRound size={16} />
                    <span>Save New Password</span>
                  </>
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
