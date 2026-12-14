'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabase';
import { Store, LogIn, Lock, Mail, CheckCircle2, AlertCircle, Sun, Moon, KeyRound } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'password' | 'magic' | 'forgot'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [shakeError, setShakeError] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
      setIsDark(true);
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const isExpired = urlParams?.get('expired') === 'true';
    const isUsedLink = urlParams?.get('used_link') === 'true';
    const isRevoked = urlParams?.get('revoked') === 'true';
    const isPasswordReset = urlParams?.get('password_reset') === 'true';
    const wantsForgot = urlParams?.get('forgot') === 'true';

    if (isUsedLink) {
      setError('This login link was already used or has expired. Please request a fresh one.');
    } else if (isRevoked) {
      setError('Your access to this dashboard has been revoked by the store owner.');
    } else if (isExpired) {
      setError('Your session has expired or was signed out. Please log in again.');
    } else if (isPasswordReset) {
      setSuccessMsg('Password updated! Sign in with your new password.');
    }

    if (wantsForgot) {
      setMode('forgot');
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session && !isExpired && !isRevoked && !isUsedLink && !wantsForgot && !isPasswordReset) {
        router.push('/dashboard');
      } else {
        setCheckingAuth(false);
      }
    });
  }, [router]);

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

  function triggerShake() {
    setShakeError(true);
    setTimeout(() => setShakeError(false), 500);
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password || loading) return;
    
    setLoading(true);
    setError('');
    setSuccessMsg('');
    setShakeError(false);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (signInError) {
      // Friendly message for suspended (banned) accounts; Supabase's raw
      // message is technical. Safe to show — the user just proved they own
      // the account by entering the correct password.
      if (/banned|suspended/i.test(signInError.message)) {
        setError('This account has been suspended. Please contact the platform administrator.');
      } else {
        setError(signInError.message);
      }
      setLoading(false);
      triggerShake();
    } else {
      sessionStorage.setItem('baligya_just_logged_in', 'true');
      router.push('/dashboard');
    }
  }

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || loading) return;

    setLoading(true);
    setError('');
    setSuccessMsg('');
    setShakeError(false);

    try {
      const res = await fetch('/api/magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send login link');

      // Suspended accounts get an explicit, non-success response.
      if (json.suspended) {
        setError(json.message || 'This account has been suspended. Please contact the platform administrator.');
        triggerShake();
        return;
      }

      setSuccessMsg(
        (json.message || `Login link sent to ${cleanEmail}!`) +
        ' Links are single-use — open the newest email and click only once.'
      );
      setEmail('');
    } catch (err: any) {
      setError(err.message || 'Failed to send login link');
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || loading) return;

    setLoading(true);
    setError('');
    setSuccessMsg('');
    setShakeError(false);

    try {
      const res = await fetch('/api/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to send reset link');

      if (json.suspended) {
        setError(json.message || 'This account has been suspended. Please contact the platform administrator.');
        triggerShake();
        return;
      }

      setSuccessMsg(
        (json.message || 'If this email belongs to a store owner account, a password reset link was sent.') +
        ' The link works once — open the newest email.'
      );
      setEmail('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send reset link');
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  if (checkingAuth) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-base)' }}>
        <div className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'var(--bg-base)',
      padding: '20px',
      position: 'relative'
    }}>
      {/* Top Bar Theme Toggle */}
      <div style={{ position: 'absolute', top: '24px', right: '24px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle Theme"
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
      </div>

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
              <Store size={30} />
            </div>

            <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '6px' }}>Baligya Partner Portal</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '24px', lineHeight: '1.5' }}>
              Sign in to manage your store inventory & analytics.
            </p>

            {/* Mode Switcher */}
            {mode !== 'forgot' && (
              <div style={{
                display: 'flex',
                background: 'var(--bg-base)',
                borderRadius: '8px',
                padding: '4px',
                marginBottom: '20px',
                border: '1px solid var(--border)'
              }}>
                <button
                  type="button"
                  onClick={() => { setMode('password'); setError(''); setSuccessMsg(''); }}
                  style={{
                    flex: 1,
                    padding: '8px',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: '500',
                    cursor: 'pointer',
                    background: mode === 'password' ? 'var(--bg-surface)' : 'transparent',
                    color: mode === 'password' ? 'var(--text-main)' : 'var(--text-muted)',
                    boxShadow: mode === 'password' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    transition: 'all 0.2s'
                  }}
                >
                  Owner Login
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('magic'); setError(''); setSuccessMsg(''); }}
                  style={{
                    flex: 1,
                    padding: '8px',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: '500',
                    cursor: 'pointer',
                    background: mode === 'magic' ? 'var(--bg-surface)' : 'transparent',
                    color: mode === 'magic' ? 'var(--text-main)' : 'var(--text-muted)',
                    boxShadow: mode === 'magic' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    transition: 'all 0.2s'
                  }}
                >
                  Member Login
                </button>
              </div>
            )}

            {mode === 'password' ? (
              <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <input 
                  type="email" 
                  className="input-field" 
                  placeholder="Enter Store Owner Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  style={{ textAlign: 'center', fontSize: '15px' }}
                  autoFocus
                  required
                />
                
                <input 
                  type="password" 
                  className="input-field" 
                  placeholder="Enter Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  style={{ textAlign: 'center', fontSize: '15px' }}
                  required
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-6px' }}>
                  <button
                    type="button"
                    onClick={() => { setMode('forgot'); setError(''); setSuccessMsg(''); setPassword(''); }}
                    style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent-primary)', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Forgot password?
                  </button>
                </div>

                <FormMessages error={error} success={successMsg} />

                <button 
                  type="submit" 
                  className="btn-primary" 
                  disabled={loading}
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
                    opacity: loading ? 0.75 : 1,
                    cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  {loading ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16, borderTopColor: '#ffffff' }} />
                      <span>Authenticating...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound size={16} />
                      <span>Unlock Partner Dashboard</span>
                    </>
                  )}
                </button>
              </form>
            ) : mode === 'magic' ? (
              <form onSubmit={handleMagicLink} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <input 
                  type="email" 
                  className="input-field" 
                  placeholder="Enter Invited Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  style={{ textAlign: 'center', fontSize: '15px' }}
                  autoFocus
                  required
                />
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                  We will check if your email has been invited before sending the login link.
                </p>

                <FormMessages error={error} success={successMsg} />

                <button 
                  type="submit" 
                  className="btn-primary" 
                  disabled={loading}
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
                    opacity: loading ? 0.75 : 1,
                    cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  {loading ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16, borderTopColor: '#ffffff' }} />
                      <span>Sending Link...</span>
                    </>
                  ) : (
                    <>
                      <Mail size={16} />
                      <span>Send Login Link</span>
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleForgotPassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-main)' }}>Reset your owner password</p>
                <input
                  type="email"
                  className="input-field"
                  placeholder="Enter Store Owner Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  style={{ textAlign: 'center', fontSize: '15px' }}
                  autoFocus
                  required
                />
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                  We&apos;ll email you a link to set a new password. Invited members don&apos;t need a password — use the Member Login tab instead.
                </p>

                <FormMessages error={error} success={successMsg} />

                <button
                  type="submit"
                  className="btn-primary"
                  disabled={loading}
                  style={{ width: '100%', marginTop: '6px', height: '42px', fontSize: '14px', fontWeight: '600', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: loading ? 0.75 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}
                >
                  {loading ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16, borderTopColor: '#ffffff' }} />
                      <span>Sending Link...</span>
                    </>
                  ) : (
                    <>
                      <Mail size={16} />
                      <span>Send Reset Link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => { setMode('password'); setError(''); setSuccessMsg(''); }}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '12px', cursor: 'pointer' }}
                >
                  ← Back to sign in
                </button>
              </form>
            )}
      </div>
    </div>
  );
}

function FormMessages({ error, success }: { error: string; success: string }) {
  return (
    <>
      {error && (
        <div style={{ color: 'var(--danger)', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textAlign: 'center', lineHeight: '1.4' }}>
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div style={{ color: 'var(--success)', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textAlign: 'center', lineHeight: '1.4' }}>
          <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
          <span>{success}</span>
        </div>
      )}
    </>
  );
}

