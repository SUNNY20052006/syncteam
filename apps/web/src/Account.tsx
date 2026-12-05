import { useEffect, useState } from 'react';
import { api, type User } from './api';
import { Logo } from './Logo';
import { savePendingVerification } from './VerifyEmail';

type Providers = {
  providers: ('google' | 'github')[];
  emailDelivery: boolean;
  verificationRequired: boolean;
};
export function ProviderButtons({ next = '/dashboard' }: { next?: string }) {
  const [providers, setProviders] = useState<Providers['providers']>([]);
  useEffect(() => {
    void api<Providers>('/auth/providers')
      .then((data) => setProviders(data.providers))
      .catch(() => {});
  }, []);
  return (
    <>
      {providers.map((provider) => (
        <a
          key={provider}
          className="button secondary"
          href={`/api/v1/auth/oauth/${provider}/start?next=${encodeURIComponent(next)}`}
        >
          Continue with {provider === 'google' ? 'Google' : 'GitHub'}
        </a>
      ))}
    </>
  );
}
export function Account({ user, onBack }: { user: User; onBack: () => void }) {
  const [providers, setProviders] = useState<Providers['providers']>([]),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<Providers>('/auth/providers')
      .then((data) => setProviders(data.providers))
      .catch(() => {});
  }, []);
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-form-wrap">
        <div className="auth-form">
          <Logo />
          <h1>Your account</h1>
          <p>{user.email}</p>
          <p>{user.emailVerified ? 'Email verified' : 'Email not verified yet'}</p>
          {!user.emailVerified && user.email && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  const r = await api<{ message: string }>('/auth/verification/request', {
                    method: 'POST',
                    body: JSON.stringify({ email: user.email }),
                  });
                  setMessage(r.message);
                  savePendingVerification({
                    email: user.email!,
                    next: '/account',
                    sentAt: Date.now(),
                  });
                  location.assign('/verify-email?next=%2Faccount');
                })
              }
            >
              Send verification email
            </button>
          )}
          {providers.map((p) => (
            <button
              key={p}
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  const r = await api<{ url: string }>(`/auth/oauth/${p}/link?next=/account`, {
                    method: 'POST',
                  });
                  location.assign(r.url);
                })
              }
            >
              Link {p === 'google' ? 'Google' : 'GitHub'}
            </button>
          ))}
          <a className="button secondary" href="/forgot-password">
            Change password
          </a>
          {message && <p role="status">{message}</p>}
          <button className="button secondary" onClick={onBack}>
            Back to workspace
          </button>
        </div>
      </div>
    </main>
  );
}
