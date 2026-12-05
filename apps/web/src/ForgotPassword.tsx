import { FormField, ErrorNotice } from './form-controls';
import { useState, type FormEvent } from 'react';
import { api } from './api';
import { Logo } from './Logo';
export function ForgotPassword({
  onSent,
  onBack,
}: {
  onSent: (email: string) => void;
  onBack: () => void;
}) {
  const [email, setEmail] = useState(new URLSearchParams(location.search).get('email') ?? '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) });
      onSent(email);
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
          <h1>Forgot your password?</h1>
          <p>We’ll email a six-digit code. Enter it on the next screen to choose a new password.</p>
          <form onSubmit={submit}>
            <FormField
              label="Email address"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={254}
            />
            <ErrorNotice>{error}</ErrorNotice>
            <button className="button primary" disabled={busy}>
              {busy ? 'Please wait…' : 'Send reset code'}
            </button>
          </form>
          <button className="button secondary" onClick={onBack}>
            Back to sign in
          </button>
        </div>
      </div>
    </main>
  );
}
