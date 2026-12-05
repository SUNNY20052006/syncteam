import { FormField, ErrorNotice } from './form-controls';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, LayoutGrid, Mail, ShieldCheck, Users } from 'lucide-react';
import { api, ApiError } from './api';
import { Logo } from './Logo';
import './admin.css';

type Overview = {
  account: { login: string; role: 'owner' | 'delegate' };
  totals: { online: number; onCanvas: number; together: number };
};
type InviteResult = {
  email: string;
  url: string;
  emailDelivery: 'sent' | 'failed' | 'not-configured';
};
const adminApi = <T,>(path: string, body?: object) =>
  api<T>(`/admin${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : {}, false);
const message = (error: unknown) => (error instanceof Error ? error.message : 'Please try again.');

export function Admin() {
  const setup = location.pathname === '/admin/setup';
  const accept = location.pathname === '/admin/accept';
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(!setup && !accept);
  const [error, setError] = useState('');

  useEffect(() => {
    if (setup || accept) return;
    let active = true;
    adminApi<Overview>('/overview')
      .then((value) => {
        if (active) setOverview(value);
      })
      .catch((error) => {
        if (active && !(error instanceof ApiError && error.status === 401))
          setError(message(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setup, accept]);

  return (
    <main className="admin-page">
      <header className="admin-header">
        <Logo />
        <span>
          <ShieldCheck size={16} /> Admin area
        </span>
        <a href="/">Back to SyncTeam</a>
      </header>
      {loading ? (
        <p className="admin-auth" role="status">
          Checking admin access…
        </p>
      ) : overview ? (
        <AdminDashboard initial={overview} />
      ) : (
        <AdminAuth mode={setup ? 'setup' : accept ? 'accept' : 'login'} initialError={error} />
      )}
    </main>
  );
}

function AdminAuth({
  mode,
  initialError,
}: {
  mode: 'setup' | 'accept' | 'login';
  initialError: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(initialError);
  const enrolling = mode !== 'login';
  const codeFromLink = mode === 'accept' ? location.hash.slice(1) : '';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    setError('');
    if (enrolling && password !== form.get('confirm')) {
      setError('The passwords do not match.');
      return;
    }
    setPending(true);
    try {
      if (enrolling) await adminApi('/device', {});
      if (mode === 'setup')
        await adminApi('/setup', { code: String(form.get('code')).trim(), password });
      else if (mode === 'accept')
        await adminApi('/accept', { email: form.get('email'), code: codeFromLink, password });
      else await adminApi('/login', { login: String(form.get('login')).trim(), password });
      location.replace('/admin');
    } catch (error) {
      setError(message(error));
      setPending(false);
    }
  }

  return (
    <section className="admin-auth admin-card">
      <div className="admin-icon">
        <ShieldCheck size={23} />
      </div>
      <h1>
        {mode === 'setup'
          ? 'Set up owner access'
          : mode === 'accept'
            ? 'Accept admin invitation'
            : 'Admin sign-in'}
      </h1>
      <p>
        {mode === 'setup'
          ? 'Use the one-time setup code on the browser you want to approve for the owner account.'
          : mode === 'accept'
            ? 'Use the email address that received the invitation and choose a password for this browser.'
            : 'Enter your admin credentials in the browser you approved.'}
      </p>
      <form onSubmit={submit}>
        {mode === 'login' && (
          <FormField
            label="Username or invited email"
            name="login"
            autoComplete="username"
            required
          />
        )}
        {mode === 'setup' && (
          <FormField label="One-time setup code" name="code" autoComplete="off" required />
        )}
        {mode === 'accept' && (
          <FormField
            label="Invited email"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
        )}
        <FormField
          label={enrolling ? 'Admin password' : 'Password'}
          name="password"
          type="password"
          autoComplete={enrolling ? 'new-password' : 'current-password'}
          minLength={enrolling ? 16 : undefined}
          maxLength={72}
          required
        />
        {enrolling && (
          <FormField
            label="Confirm password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            minLength={16}
            maxLength={72}
            required
          />
        )}
        {enrolling && <small>Use at least 16 characters.</small>}
        <ErrorNotice>{error}</ErrorNotice>
        {mode === 'accept' && !codeFromLink && (
          <p className="error" role="alert">
            Open the full link from your invitation email.
          </p>
        )}
        <button
          className="button primary"
          disabled={pending || (mode === 'accept' && !codeFromLink)}
        >
          {pending
            ? 'Please wait…'
            : mode === 'setup'
              ? 'Approve this browser'
              : mode === 'accept'
                ? 'Accept invitation'
                : 'Sign in as admin'}
        </button>
      </form>
      {enrolling && <a href="/admin">Go to admin sign-in</a>}
    </section>
  );
}

function AdminDashboard({ initial }: { initial: Overview }) {
  const [overview, setOverview] = useState(initial);
  const [status, setStatus] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refreshCounts() {
      try {
        const value = await adminApi<Overview>('/overview');
        if (active) {
          setOverview(value);
          setStatus('');
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          location.replace('/admin');
          return;
        }
        setStatus('Live counts are temporarily unavailable. Showing the last update.');
      }
      if (active) timer = setTimeout(refreshCounts, 5000);
    }
    timer = setTimeout(refreshCounts, 5000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  async function logout() {
    setSigningOut(true);
    try {
      await adminApi('/logout', {});
      location.replace('/admin');
    } catch (error) {
      setStatus(message(error));
      setSigningOut(false);
    }
  }

  const { account, totals } = overview;
  return (
    <div className="admin-dashboard">
      <div className="admin-title">
        <div>
          <p className="admin-eyebrow">{account.role === 'owner' ? 'Owner' : 'Invited admin'}</p>
          <h1>Admin dashboard</h1>
        </div>
        <button className="button secondary" disabled={signingOut} onClick={logout}>
          Sign out
        </button>
      </div>
      <h2>Live activity</h2>
      <ErrorNotice>{status}</ErrorNotice>
      <div className="admin-stats">
        <Stat label="Online users" count={totals.online} icon={<Activity size={21} />}>
          Signed-in users seen in the last minute or connected to a canvas.
        </Stat>
        <Stat label="Users on a canvas" count={totals.onCanvas} icon={<LayoutGrid size={21} />}>
          People connected to at least one canvas.
        </Stat>
        <Stat label="Users collaborating" count={totals.together} icon={<Users size={21} />}>
          People on a canvas with at least one other user.
        </Stat>
      </div>
      {account.role === 'owner' && <AdminInvite />}
    </div>
  );
}

function Stat({
  label,
  count,
  icon,
  children,
}: {
  label: string;
  count: number;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="admin-card admin-stat" aria-label={label}>
      <div className="admin-icon">{icon}</div>
      <h3>{label}</h3>
      <strong>{count.toLocaleString()}</strong>
      <p>{children}</p>
    </section>
  );
}

function AdminInvite() {
  const [result, setResult] = useState<InviteResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    setPending(true);
    setError('');
    setResult(null);
    try {
      setResult({
        email,
        ...(await adminApi<Omit<InviteResult, 'email'>>('/invitations', { email })),
      });
    } catch (error) {
      setError(message(error));
    } finally {
      setPending(false);
    }
  }
  const mail =
    result &&
    `mailto:${encodeURIComponent(result.email)}?subject=${encodeURIComponent('Your SyncTeam admin invitation')}&body=${encodeURIComponent(`Open this one-time link in the browser you want to approve. Enter ${result.email} and choose your password. The link expires in 24 hours.\n\n${result.url}`)}`;

  return (
    <section className="admin-card admin-invite">
      <div className="admin-icon">
        <Mail size={21} />
      </div>
      <h2>Invite an admin</h2>
      <p>Invite someone to view this dashboard. Their link works once and expires in 24 hours.</p>
      <form onSubmit={invite}>
        <FormField
          label="Email address"
          name="email"
          type="email"
          placeholder="name@example.com"
          required
        />
        <button className="button primary" disabled={pending}>
          {pending ? 'Creating invite…' : 'Invite by email'}
        </button>
      </form>
      <ErrorNotice>{error}</ErrorNotice>
      {result && (
        <div className="admin-invite-result">
          <p role="status">
            {result.emailDelivery === 'sent'
              ? `Invitation accepted by the mail server for ${result.email}.`
              : result.emailDelivery === 'failed'
                ? 'Email delivery failed. You can send the link from your email app.'
                : 'Automatic email is unavailable. You can send the link from your email app.'}
          </p>
          <FormField
            label="One-time admin invite link"
            value={result.url}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          {mail && <a href={mail}>Open email app</a>}
        </div>
      )}
    </section>
  );
}
