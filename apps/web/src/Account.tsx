import { useEffect, useState } from 'react';
import { api, type User } from './api';
import { Logo } from './Logo';
import { savePendingVerification } from './VerifyEmail';
import { PixelProviderIcon } from './PixelProviderIcon';

type Providers = {
  providers: ('google' | 'github')[];
  emailDelivery: boolean;
  verificationRequired: boolean;
};
type Provider = Providers['providers'][number];
export function ProviderButtons({ next = '/dashboard' }: { next?: string }) {
  const [providers, setProviders] = useState<Providers['providers']>([]);
  useEffect(() => {
    void api<Providers>('/auth/providers')
      .then((data) => setProviders(data.providers))
      .catch(() => {});
  }, []);
  return (
    <div className="auth-providers">
      {providers.map((provider) => (
        <a
          key={provider}
          className="button secondary"
          href={`/api/v1/auth/oauth/${provider}/start?next=${encodeURIComponent(next)}`}
        >
          <PixelProviderIcon provider={provider} />
          <span>Continue with {provider === 'google' ? 'Google' : 'GitHub'}</span>
        </a>
      ))}
    </div>
  );
}
export function Account({ user, onBack }: { user: User; onBack: () => void }) {
  const [providers, setProviders] = useState<Providers['providers']>([]),
    [linked, setLinked] = useState<Provider[]>([]),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [reload, setReload] = useState(0),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    void Promise.all([
      api<Providers>('/auth/providers'),
      api<{ providers: Provider[] }>('/auth/oauth/connections'),
    ])
      .then(([available, connections]) => {
        if (!active) return;
        setProviders(available.providers);
        setLinked(connections.providers);
      })
      .catch((error) => {
        if (active)
          setLoadError(error instanceof Error ? error.message : 'Could not load linked accounts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id, reload]);
  const callbackError = new URLSearchParams(location.search).get('oauthError');
  const linkErrors: Record<string, string> = {
    cancelled: 'Account linking was cancelled.',
    OAUTH_LINK_DENIED:
      'Use a provider account with the same verified email as your SyncTeam account.',
    EMAIL_UNVERIFIED: 'Verify your email with the provider before linking.',
    SESSION_EXPIRED: 'Sign in again before linking your account.',
    OAUTH_STATE_INVALID: 'This linking request expired. Please try again.',
  };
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
          {callbackError && (
            <p role="alert" className="error">
              {linkErrors[callbackError] ?? 'Could not link the account. Please try again.'}
            </p>
          )}
          {loading && <p role="status">Loading sign-in methods…</p>}
          {loadError && (
            <div role="alert" className="error">
              <p>{loadError}</p>
              <button className="button secondary" onClick={() => setReload((value) => value + 1)}>
                Retry sign-in methods
              </button>
            </div>
          )}
          {(['google', 'github'] as const)
            .filter((p) => providers.includes(p) || linked.includes(p))
            .map((p) => (
              <button
                key={p}
                className="button secondary account-provider"
                data-linked={linked.includes(p)}
                disabled={busy || loading || !!loadError || linked.includes(p)}
                onClick={() =>
                  void work(async () => {
                    const r = await api<{ url: string }>(`/auth/oauth/${p}/link?next=/account`, {
                      method: 'POST',
                    });
                    location.assign(r.url);
                  })
                }
              >
                <PixelProviderIcon provider={p} />
                <span>
                  {linked.includes(p)
                    ? `${p === 'google' ? 'Google' : 'GitHub'} linked`
                    : `Link ${p === 'google' ? 'Google' : 'GitHub'}`}
                </span>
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
