import { FormField, ErrorNotice } from './form-controls';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, type User } from './api';
import { Logo } from './Logo';
export type PendingVerification = {
  email: string;
  next: string;
  sentAt: number;
  purpose?: 'verify' | 'reset';
  canSignIn?: boolean;
};
const key = 'syncteam-pending-verification';
export function readPendingVerification(): PendingVerification | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return value &&
      typeof value.email === 'string' &&
      typeof value.next === 'string' &&
      typeof value.sentAt === 'number'
      ? value
      : null;
  } catch {
    return null;
  }
}
export function savePendingVerification(value: PendingVerification | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    /* Pending state also remains in React when storage is unavailable. */
  }
}
export function VerifyEmail({
  pending,
  mode = 'verify',
  onSent,
  onComplete,
  onBack,
}: {
  pending: PendingVerification | null;
  mode?: 'verify' | 'reset';
  onSent: (email: string) => void;
  onComplete: (result: { accessToken: string; user: User }) => void;
  onBack: () => void;
}) {
  const reset = mode === 'reset';
  const [email, setEmail] = useState(
    pending?.email ?? new URLSearchParams(location.search).get('email') ?? '',
  );
  const [code, setCode] = useState(''),
    [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(!pending?.canSignIn);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [sentAt, setSentAt] = useState(pending?.sentAt ?? 0),
    [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState(
    pending?.sentAt
      ? `Your ${reset ? 'password reset' : 'verification'} code is being emailed. Check your inbox and spam folder.`
      : `Enter the code from your email, or request a ${reset ? 'password reset' : 'verification'} code below.`,
  );
  const remaining = Math.max(0, Math.ceil((sentAt + 60000 - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api<{ accessToken: string; user: User }>(
        reset ? '/auth/password/reset' : '/auth/verification/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            code,
            signIn: true,
            ...(reset || needsPassword ? { password } : {}),
          }),
        },
      );
      if (!result.accessToken || !result.user?.id)
        throw new Error('Please sign in again to complete verification.');
      onComplete(result);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERIFICATION_SESSION_EXPIRED')
        setNeedsPassword(true);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    setBusy(true);
    setError('');
    setCode('');
    try {
      await api(reset ? '/auth/password/forgot' : '/auth/verification/request', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setSentAt(Date.now());
      setNow(Date.now());
      onSent(email);
      setMessage(
        'If this account is eligible, check your inbox for its latest code and enter it below. You can request another code after the countdown.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-form-wrap">
        <div className="auth-form">
          <Logo />
          <h1>{reset ? 'Reset your password' : 'Verify your email'}</h1>
          <p role="status" aria-live="polite">
            {message}
          </p>
          <form onSubmit={submit}>
            <FormField
              label="Email address"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={!!pending?.email}
              required
              maxLength={254}
            />
            <FormField
              label="Verification code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              placeholder="6-digit code"
              autoFocus={!!email}
            />
            {(reset || needsPassword) && (
              <FormField
                label={reset ? 'New password' : 'Password'}
                type="password"
                autoComplete={reset ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={10}
                maxLength={72}
              />
            )}
            <p>
              {reset
                ? 'Enter the reset code and choose a new password.'
                : 'Enter the code to verify your email and sign in.'}{' '}
              Codes expire in 10 minutes.
            </p>
            <ErrorNotice>{error}</ErrorNotice>
            <button className="button primary" disabled={busy || code.length !== 6 || !email}>
              {busy ? 'Please wait…' : reset ? 'Reset password and sign in' : 'Verify and sign in'}
            </button>
          </form>
          <button
            className="button secondary"
            disabled={busy || remaining > 0 || !email}
            onClick={() => void resend()}
          >
            {remaining > 0 ? `Resend code (${remaining}s)` : 'Resend code'}
          </button>
          <button className="button secondary" onClick={onBack}>
            Back to sign in
          </button>
        </div>
      </div>
    </main>
  );
}
