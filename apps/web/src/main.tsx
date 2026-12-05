import { FormField, ErrorNotice } from './form-controls';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  LayoutGrid,
  Clock3,
  Archive,
  LogOut,
  MoreHorizontal,
  Shapes,
  Loader2,
  Check,
} from 'lucide-react';
import { api, refresh, setToken, readCache, isUnavailable, type User, type Board } from './api';
import { Editor } from './Editor';
import { Logo } from './Logo';
import { Home } from './Home';
import { Admin } from './Admin';
import { BoardThumbnail } from './BoardThumbnail';
import { Guest } from './Guest';
import { Account, ProviderButtons } from './Account';
import { ForgotPassword } from './ForgotPassword';
import {
  VerifyEmail,
  readPendingVerification,
  savePendingVerification,
  type PendingVerification,
} from './VerifyEmail';
import { InvitationsProvider, InvitationsButton } from './Invitations';
import './styles.css';
import './home.css';
import './invitations.css';
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let refreshingShell = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (
      hadController &&
      !refreshingShell &&
      [
        '/signin',
        '/signup',
        '/verify-email',
        '/resend-verification',
        '/forgot-password',
        '/reset-password',
      ].includes(location.pathname)
    ) {
      refreshingShell = true;
      location.reload();
    }
  });
  void navigator.serviceWorker
    .register('/sw.js')
    .then((registration) => registration.update())
    .catch(() => {
      /* Offline persistence still retains the document if shell caching is unavailable. */
    });
}
function App() {
  const [pending, setPending] = useState<PendingVerification | null>(readPendingVerification);
  function pendingVerification(value: PendingVerification | null) {
    savePendingVerification(value);
    setPending(value);
  }
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [route, setRoute] = useState(location.pathname + location.search);
  const path = route.split('?')[0];
  useEffect(() => {
    if (!user || !path.startsWith('/board/')) return;
    const key = `syncteam-recent:${user.id}`;
    const id = path.split('/')[2];
    const opened = readCache<string[]>(key) ?? [];
    localStorage.setItem(
      key,
      JSON.stringify([id, ...opened.filter((item) => item !== id)].slice(0, 100)),
    );
  }, [user, path]);
  function navigate(url: string) {
    history.pushState(null, '', url);
    setRoute(location.pathname + location.search);
  }
  useEffect(() => {
    const onPop = () => setRoute(location.pathname + location.search);
    window.addEventListener('popstate', onPop);
    refresh()
      .then((u) => {
        if (!u) localStorage.removeItem('syncteam-user');
        setUser(u);
      })
      .catch((error) => {
        if (isUnavailable(error)) setUser(readCache<User>('syncteam-user'));
      })
      .finally(() => setLoading(false));
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (!user?.id) return;
    const heartbeat = () => void api('/presence', { method: 'POST' }).catch(() => {});
    heartbeat();
    const timer = setInterval(heartbeat, 20_000);
    window.addEventListener('online', heartbeat);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', heartbeat);
    };
  }, [user?.id]);
  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setToken('');
    localStorage.removeItem('syncteam-user');
    setUser(null);
    navigate('/');
  }
  if (loading)
    return (
      <div className="loading-screen">
        <Logo />
        <Loader2 className="spin" />
        <span>Making room for your ideas…</span>
      </div>
    );
  const requested = new URLSearchParams(route.split('?')[1] ?? '').get('next') ?? '/dashboard';
  const destination =
    /^\/(?:dashboard|account|create|board\/[a-zA-Z0-9-]+|invite\/[a-zA-Z0-9_-]+)$/.test(requested)
      ? requested
      : '/dashboard';
  const protectedPath =
    path.startsWith('/board/') ||
    path.startsWith('/invite/') ||
    ['/dashboard', '/create', '/account'].includes(path);
  let content: React.ReactNode;
  if (
    ['/verify-email', '/resend-verification', '/reset-password'].includes(path) ||
    (pending && !user?.emailVerified && !['/forgot-password', '/reset-password'].includes(path))
  )
    content = (
      <VerifyEmail
        key={path === '/reset-password' || pending?.purpose === 'reset' ? 'reset' : 'verify'}
        mode={path === '/reset-password' || pending?.purpose === 'reset' ? 'reset' : 'verify'}
        pending={pending}
        onSent={(email) => {
          const purpose =
            path === '/reset-password' || pending?.purpose === 'reset' ? 'reset' : 'verify';
          pendingVerification({
            email,
            next: pending?.next ?? destination,
            sentAt: Date.now(),
            purpose,
            canSignIn: pending?.email === email && pending?.canSignIn,
          });
          navigate(
            `/${purpose === 'reset' ? 'reset-password' : 'verify-email'}?next=${encodeURIComponent(pending?.next ?? destination)}`,
          );
        }}
        onComplete={(result) => {
          setToken(result.accessToken);
          localStorage.setItem('syncteam-user', JSON.stringify(result.user));
          pendingVerification(null);
          setUser(result.user);
          navigate(pending?.next ?? destination);
        }}
        onBack={() => {
          pendingVerification(null);
          navigate('/signin');
        }}
      />
    );
  else if (path === '/forgot-password')
    content = (
      <ForgotPassword
        onSent={(email) => {
          pendingVerification({ email, next: destination, sentAt: Date.now(), purpose: 'reset' });
          navigate(`/reset-password?next=${encodeURIComponent(destination)}`);
        }}
        onBack={() => {
          pendingVerification(null);
          navigate('/signin');
        }}
      />
    );
  else if (path === '/' || (!user && !protectedPath && !['/signup', '/signin'].includes(path)))
    content = <Home user={user} navigate={navigate} />;
  else if (!user) {
    const next = protectedPath ? path : destination;
    content = (
      <Auth
        key={`${path}:${next}`}
        register={path === '/signup'}
        onHome={() => navigate('/')}
        onNavigate={navigate}
        next={next}
        onSwitch={() =>
          navigate(`${path === '/signup' ? '/signin' : '/signup'}?next=${encodeURIComponent(next)}`)
        }
        onLogin={(u) => {
          pendingVerification(null);
          setUser(u);
          navigate(next);
        }}
        onVerification={(email, sent, canSignIn) => {
          pendingVerification({
            email,
            next,
            sentAt: sent ? Date.now() : 0,
            canSignIn,
            purpose: 'verify',
          });
          navigate(`/verify-email?next=${encodeURIComponent(next)}`);
        }}
      />
    );
  } else if (path === '/account')
    content = <Account user={user} onBack={() => navigate('/dashboard')} />;
  else if (path === '/create')
    content = (
      <CreateCanvas
        onCreated={(id) => navigate(`/board/${id}`)}
        onBack={() => navigate('/dashboard')}
      />
    );
  else if (path.startsWith('/invite/'))
    content = <Invite token={path.split('/')[2]} onJoin={(id) => navigate(`/board/${id}`)} />;
  else if (path.startsWith('/board/'))
    content = (
      <Editor
        key={path}
        boardId={path.split('/')[2]}
        user={user}
        onBack={() => navigate('/dashboard')}
      />
    );
  else
    content = (
      <Dashboard
        user={user}
        onOpen={(id) => navigate(`/board/${id}`)}
        onLogout={logout}
        onAccount={() => navigate('/account')}
      />
    );
  return (
    <InvitationsProvider key={user?.id ?? 'anonymous'} user={user} navigate={navigate}>
      {content}
    </InvitationsProvider>
  );
}
function CreateCanvas({
  onCreated,
  onBack,
}: {
  onCreated: (id: string) => void;
  onBack: () => void;
}) {
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<{ board: Board }>('/boards', {
      method: 'POST',
      body: JSON.stringify({ title: 'Untitled canvas' }),
    })
      .then((data) => {
        if (active) onCreated(data.board.id);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="loading-screen">
      <Logo />
      {error ? (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <button className="button secondary" onClick={onBack}>
            Back to workspace
          </button>
        </>
      ) : (
        <>
          <Loader2 className="spin" />
          <span>Making room for your next idea…</span>
        </>
      )}
    </div>
  );
}
function Auth({
  onLogin,
  onVerification,
  register,
  onSwitch,
  onHome,
  onNavigate,
  next,
}: {
  onLogin: (u: User) => void;
  onVerification: (email: string, sent: boolean, canSignIn: boolean) => void;
  register: boolean;
  onSwitch: () => void;
  onHome: () => void;
  onNavigate: (path: string) => void;
  next: string;
}) {
  const oauthErrors: Record<string, string> = {
    OAUTH_LINK_REQUIRED:
      'Sign in with your password, then link the provider from Account settings.',
    OAUTH_STATE_INVALID: 'This sign-in request expired. Please try again.',
    OAUTH_EMAIL_CHANGED:
      'Your provider email has changed. Use the verified email linked to your SyncTeam account, or sign in with your password.',
    EMAIL_UNVERIFIED: 'Verify your email with the sign-in provider first.',
    OAUTH_PROVIDER_ERROR: 'The sign-in provider could not complete this request. Please try again.',
    cancelled: 'Sign-in was cancelled.',
  };
  const [error, setError] = useState(
      () => oauthErrors[new URLSearchParams(location.search).get('oauthError') ?? ''] ?? '',
    ),
    [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api('/auth/' + (register ? 'register' : 'login'), {
        method: 'POST',
        body: JSON.stringify(data),
      });
      if (
        result.verificationRequired ||
        (!result.accessToken && result.user?.emailVerified === false)
      ) {
        onVerification(
          String(result.email ?? result.user?.email ?? data.email),
          result.verificationSent === true,
          result.verificationSession === true,
        );
        return;
      }
      if (!result.accessToken || !result.user?.id)
        throw new Error('Sign-in could not be completed. Please try again.');
      setToken(result.accessToken);
      localStorage.setItem('syncteam-user', JSON.stringify(result.user));
      onLogin(result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-story">
        <button className="auth-home-link" onClick={onHome} aria-label="Back to SyncTeam home">
          <Logo />
        </button>
        <div className="story-copy">
          <div className="eyebrow">GOOD IDEAS NEED A LITTLE SPACE</div>
          <h1>
            Different minds.
            <br />
            One shared canvas.
          </h1>
          <p>
            A place to connect the dots, untangle the what-ifs,
            <br />
            and make something great. Together.
          </p>
          <div className="story-art">
            <div className="art-note">
              What if we
              <br />
              <strong>built it together?</strong>
              <span>✦</span>
            </div>
            <svg className="art-line" viewBox="0 0 200 100">
              <path d="M5 80C40 0 110 110 185 20m-25 0h25v25" />
            </svg>
            <div className="art-shape">
              the next
              <br />
              big idea ↗
            </div>
            <div className="art-cursor">
              ↖ <span>Your team</span>
            </div>
          </div>
        </div>
        <span className="story-footer">A little space for big possibilities.</span>
      </div>
      <div className="auth-form-wrap">
        <div className="auth-form">
          <span className="mini-label">YOUR NEXT IDEA STARTS HERE</span>
          <h2>{register ? 'Make space for more.' : 'Welcome back.'}</h2>
          <p>
            {register
              ? 'Create your account. Bring your people.'
              : 'Your team and your ideas are right here.'}
          </p>
          <form onSubmit={submit}>
            {register && (
              <FormField
                label="Your name"
                name="displayName"
                autoComplete="name"
                placeholder="Alex Morgan"
                maxLength={60}
                required
              />
            )}
            <FormField
              label="Email address"
              name="email"
              defaultValue={new URLSearchParams(location.search).get('email') ?? ''}
              type="email"
              autoComplete="email"
              placeholder="you@yourteam.com"
              required
            />
            <FormField
              label="Password"
              name="password"
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              placeholder="At least 10 characters"
              minLength={10}
              maxLength={72}
              required
            />
            <ErrorNotice as="div">{error}</ErrorNotice>
            <button className="button primary" disabled={busy}>
              {busy ? (
                <Loader2 size={17} className="spin" />
              ) : register ? (
                'Create your account'
              ) : (
                'Sign in'
              )}
              <ArrowRight size={17} />
            </button>
          </form>
          <ProviderButtons next={next} />
          {!register && (
            <button className="button secondary" onClick={() => onNavigate('/forgot-password')}>
              Forgot password?
            </button>
          )}
          <button
            className="button secondary"
            onClick={() => onNavigate(`/resend-verification?next=${encodeURIComponent(next)}`)}
          >
            Resend verification email
          </button>
          <p className="auth-switch">
            {register ? 'Already part of a team?' : 'New around here?'}{' '}
            <button onClick={onSwitch}>{register ? 'Sign in' : 'Create an account'}</button>
          </p>
          <div className="auth-promises">
            <span>
              <Check size={14} /> Real-time by default
            </span>
            <span>
              <Check size={14} /> Works offline
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
function Invite({ token, onJoin }: { token: string; onJoin: (id: string) => void }) {
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/invites/${token}/accept`, { method: 'POST' })
      .then((data) => onJoin(data.boardId))
      .catch((e) => setError(e.message));
  }, [token]);
  return (
    <div className="loading-screen">
      <Logo />
      {error ? (
        <p className="error">{error}</p>
      ) : (
        <>
          <Loader2 className="spin" />
          Joining your team’s canvas…
        </>
      )}
    </div>
  );
}
function Dashboard({
  user,
  onOpen,
  onLogout,
  onAccount,
}: {
  user: User;
  onOpen: (id: string) => void;
  onLogout: () => void;
  onAccount: () => void;
}) {
  type Workspace = { id: string; name: string; ownerId: string };
  const [boards, setBoards] = useState<Board[]>([]),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [error, setError] = useState(''),
    [creating, setCreating] = useState(false),
    [menu, setMenu] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState('all');
  const load = () =>
    api<{ boards: Board[] }>('/boards')
      .then((data) => {
        setBoards(data.boards);
        localStorage.setItem(`syncteam-boards:${user.id}`, JSON.stringify(data.boards));
      })
      .catch((e) => {
        setError(e.message);
        setBoards(JSON.parse(localStorage.getItem(`syncteam-boards:${user.id}`) ?? '[]'));
      });
  useEffect(() => {
    void load();
    void api<{ workspaces: Workspace[] }>('/workspaces')
      .then(({ workspaces }) => setWorkspaces(workspaces))
      .catch(() => {});
  }, []);
  async function newWorkspace() {
    const name = prompt('Workspace name');
    if (!name?.trim()) return;
    try {
      const { workspace } = await api<{ workspace: Workspace }>('/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setWorkspaces((prev) => [...prev, workspace]);
      setWorkspace(workspace.id);
    } catch (error) {
      setError((error as Error).message);
    }
  }
  async function moveBoard(board: Board, workspaceId: string) {
    setMenu(null);
    try {
      await api(`/boards/${board.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId: workspaceId || null }),
      });
      await load();
    } catch (error) {
      setError((error as Error).message);
    }
  }
  async function create(template = 'blank') {
    setCreating(true);
    try {
      const { board } = await api('/boards', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: workspaces.some((item) => item.id === workspace && item.ownerId === user.id)
            ? workspace
            : undefined,
          title:
            template === 'flow'
              ? 'The next big thing'
              : template === 'brainstorm'
                ? 'A space for possibilities'
                : 'Untitled canvas',
        }),
      });
      if (template !== 'blank') sessionStorage.setItem(`syncteam-template:${board.id}`, template);
      onOpen(board.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }
  async function action(board: Board, kind: 'rename' | 'archive' | 'delete') {
    setMenu(null);
    try {
      if (kind === 'rename') {
        const title = prompt('Board name', board.title);
        if (title?.trim())
          await api(`/boards/${board.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title: title.trim() }),
          });
      } else if (kind === 'archive')
        await api(`/boards/${board.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ archived: !board.archived }),
        });
      else if (confirm(`Permanently delete “${board.title}”? This also deletes its saved history.`))
        await api(`/boards/${board.id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const opened = readCache<string[]>(`syncteam-recent:${user.id}`) ?? [];
  const filtered = boards.filter(
    (b) =>
      b.archived === (filter === 'archived') &&
      b.title.toLowerCase().includes(query.toLowerCase()) &&
      (filter !== 'recent' || opened.includes(b.id)) &&
      (workspace === 'all' ||
        (workspace === 'personal' ? !b.workspaceId : b.workspaceId === workspace)),
  );
  if (filter === 'recent') filtered.sort((a, b) => opened.indexOf(a.id) - opened.indexOf(b.id));
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <Logo />
        <div className="sidebar-label">WORKSPACE</div>
        <nav>
          <button
            aria-label="New workspace"
            title="New workspace"
            onClick={() => void newWorkspace()}
          >
            <Plus size={18} /> New workspace
          </button>
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            <LayoutGrid size={18} />
            All canvases<span>{boards.filter((b) => !b.archived).length}</span>
          </button>
          <button
            className={filter === 'recent' ? 'active' : ''}
            onClick={() => setFilter('recent')}
          >
            <Clock3 size={18} />
            Recently opened
          </button>
          <button
            className={filter === 'archived' ? 'active' : ''}
            onClick={() => setFilter('archived')}
          >
            <Archive size={18} />
            Archived
          </button>
        </nav>
        <div className="sidebar-note">
          <span>✧</span>
          <strong>Better, together.</strong>
          <p>
            Open a canvas. Invite your team.
            <br />
            See where the ideas take you.
          </p>
          <div className="tiny-avatars">
            <i>A</i>
            <i>B</i>
            <i>+2</i>
            <span>Up to 4 minds, in sync.</span>
          </div>
        </div>
        <button className="button secondary" onClick={onAccount}>
          Account settings
        </button>
        <button className="profile" onClick={onLogout} title="Sign out">
          <span className="avatar" style={{ background: user.avatarColor }}>
            {user.displayName[0]}
          </span>
          <span>
            <strong>{user.displayName}</strong>
            <small>Your personal workspace</small>
          </span>
          <LogOut size={16} />
        </button>
      </aside>
      <main className="dashboard-main">
        <header className="dashboard-top">
          <span>
            Workspace <span className="slash">/</span>{' '}
            <strong>{filter === 'archived' ? 'Archived' : 'All canvases'}</strong>
          </span>
          <InvitationsButton />
        </header>
        <div className="dashboard-content">
          <div className="welcome">
            <div>
              <span className="eyebrow">LET’S MAKE SOMETHING CLICK</span>
              <h1>
                Room for your next big idea<span>.</span>
              </h1>
              <p>Messy thoughts, clear plans, and everything in between. It starts here.</p>
            </div>
            <button className="button primary" disabled={creating} onClick={() => create()}>
              {creating ? <Loader2 className="spin" size={17} /> : <Plus size={18} />}New canvas
            </button>
          </div>
          <section className="starter-section">
            <div className="section-heading">
              <h2>A little head start</h2>
              <span>A starting point, never a limit.</span>
            </div>
            <div className="starter-grid">
              <button className="starter blank" disabled={creating} onClick={() => create()}>
                <div className="starter-art">
                  <span className="blank-plus">
                    <Plus size={27} />
                  </span>
                  <span className="art-dots">✦</span>
                </div>
                <div>
                  <strong>A blank canvas</strong>
                  <span>
                    Anything is possible <ArrowUpRight size={15} />
                  </span>
                </div>
              </button>
              <button
                className="starter brainstorm"
                disabled={creating}
                onClick={() => create('brainstorm')}
              >
                <div className="starter-art">
                  <i className="mini-note n1">What if?</i>
                  <i className="mini-note n2">Big ideas</i>
                  <i className="mini-note n3">Let’s try!</i>
                  <span className="mini-spark">✳</span>
                </div>
                <div>
                  <strong>Let the ideas flow</strong>
                  <span>
                    Brainstorm together <ArrowUpRight size={15} />
                  </span>
                </div>
              </button>
              <button className="starter flow" disabled={creating} onClick={() => create('flow')}>
                <div className="starter-art">
                  <svg viewBox="0 0 300 100">
                    <path d="M90 50h115m-55 0v25h55" />
                    <rect x="27" y="33" width="65" height="34" rx="8" />
                    <rect x="122" y="33" width="65" height="34" rx="8" />
                    <rect x="215" y="10" width="65" height="34" rx="8" />
                    <rect x="215" y="62" width="65" height="34" rx="8" />
                    <text x="59" y="54">
                      Start
                    </text>
                    <text x="154" y="54">
                      Imagine
                    </text>
                    <text x="247" y="31">
                      Make it
                    </text>
                    <text x="247" y="83">
                      Try again
                    </text>
                  </svg>
                </div>
                <div>
                  <strong>Connect the dots</strong>
                  <span>
                    Map out your next move <ArrowUpRight size={15} />
                  </span>
                </div>
              </button>
            </div>
          </section>
          <section className="boards-section">
            <div className="section-heading boards-heading">
              <div>
                <h2>
                  {filter === 'archived' ? 'Archived canvases' : 'Your canvases'}
                  <span className="count">{filtered.length}</span>
                </h2>
                <p>A shared home for work in progress.</p>
              </div>
              <div className="board-filters">
                <select
                  aria-label="Workspace filter"
                  value={workspace}
                  onChange={(event) => setWorkspace(event.target.value)}
                >
                  <option value="all">All workspaces</option>
                  <option value="personal">Personal canvases</option>
                  {workspaces.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <label className="search">
                  <Search size={17} />
                  <input
                    placeholder="Find a canvas…"
                    aria-label="Search canvases"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <span>⌕</span>
                </label>
              </div>
            </div>
            <ErrorNotice as="div">{error}</ErrorNotice>
            <div className="board-grid">
              {filtered.map((board, index) => (
                <article className="board-card" key={board.id}>
                  <button
                    className={`board-cover cover-${index % 3}`}
                    onClick={() => onOpen(board.id)}
                    aria-label={`Open ${board.title}`}
                  >
                    <BoardThumbnail board={board} userId={user.id} />
                    <span className="board-open">
                      <ArrowUpRight size={19} />
                    </span>
                  </button>
                  <div className="board-meta">
                    <button className="board-name" onClick={() => onOpen(board.id)}>
                      {board.title}
                    </button>
                    {board.role === 'owner' && (
                      <div className="board-menu-wrap">
                        <button
                          className="icon-button"
                          onClick={() => setMenu(menu === board.id ? null : board.id)}
                          aria-label={`Options for ${board.title}`}
                        >
                          <MoreHorizontal size={19} />
                        </button>
                        {menu === board.id && (
                          <div className="dropdown">
                            <button onClick={() => action(board, 'rename')}>Rename</button>
                            <button onClick={() => action(board, 'archive')}>
                              {board.archived ? 'Unarchive' : 'Archive'}
                            </button>
                            <label className="board-workspace-label">
                              Move to workspace
                              <select
                                value={board.workspaceId ?? ''}
                                onChange={(event) => void moveBoard(board, event.target.value)}
                              >
                                <option value="">Personal canvases</option>
                                {workspaces
                                  .filter((item) => item.ownerId === user.id)
                                  .map((item) => (
                                    <option key={item.id} value={item.id}>
                                      {item.name}
                                    </option>
                                  ))}
                              </select>
                            </label>
                            <button className="danger" onClick={() => action(board, 'delete')}>
                              Delete canvas
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <small>
                      <span className="board-role">
                        {board.role === 'owner' ? 'Yours' : board.role}
                      </span>
                      <span>
                        Edited{' '}
                        {new Date(board.updatedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </small>
                  </div>
                </article>
              ))}
              <button className="new-board-card" disabled={creating} onClick={() => create()}>
                <span>
                  <Plus size={24} />
                </span>
                <strong>Give an idea some space</strong>
                <small>Create a new canvas</small>
              </button>
            </div>
          </section>
          <footer className="dashboard-footer">
            <Shapes size={17} />
            Built for the way good teams think.
            <span>Stay curious. Make a mess. Find the good stuff.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
const adminPage = ['/admin', '/admin/setup', '/admin/accept'].includes(location.pathname);
const guestPage = location.pathname === '/guest' || location.pathname.startsWith('/guest/');
createRoot(document.getElementById('root')!).render(
  adminPage ? <Admin /> : guestPage ? <Guest /> : <App />,
);
