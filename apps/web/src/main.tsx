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
  ChevronDown,
  MoreHorizontal,
  Shapes,
  Loader2,
  Check,
} from 'lucide-react';
import { api, refresh, setToken, type User, type Board } from './api';
import { Editor } from './Editor';
import { Logo } from './Logo';
import { Home } from './Home';
import { InvitationsProvider, InvitationsButton } from './Invitations';
import './styles.css';
import './home.css';
import './invitations.css';
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    /* Offline persistence still retains the document if shell caching is unavailable. */
  });
}
function App() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [route, setRoute] = useState(location.pathname + location.search);
  const path = route.split('?')[0];
  function navigate(url: string) {
    history.pushState(null, '', url);
    setRoute(location.pathname + location.search);
  }
  useEffect(() => {
    const onPop = () => setRoute(location.pathname + location.search);
    window.addEventListener('popstate', onPop);
    refresh().then((u) => {
      if (!u && !navigator.onLine) {
        try {
          u = JSON.parse(localStorage.getItem('syncteam-user') ?? 'null');
        } catch {
          /* No offline identity yet. */
        }
      }
      setUser(u);
      setLoading(false);
    });
    return () => window.removeEventListener('popstate', onPop);
  }, []);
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
  const destination = /^\/(?:dashboard|create|board\/[a-zA-Z0-9-]+|invite\/[a-zA-Z0-9_-]+)$/.test(
    requested,
  )
    ? requested
    : '/dashboard';
  const protectedPath =
    path.startsWith('/board/') ||
    path.startsWith('/invite/') ||
    ['/dashboard', '/create'].includes(path);
  let content: React.ReactNode;
  if (path === '/' || (!user && !protectedPath && !['/signup', '/signin'].includes(path)))
    content = <Home user={user} navigate={navigate} />;
  else if (!user) {
    const next = protectedPath ? path : destination;
    content = (
      <Auth
        key={`${path}:${next}`}
        register={path === '/signup'}
        onHome={() => navigate('/')}
        onSwitch={() =>
          navigate(`${path === '/signup' ? '/signin' : '/signup'}?next=${encodeURIComponent(next)}`)
        }
        onLogin={(u) => {
          setUser(u);
          navigate(next);
        }}
      />
    );
  } else if (path === '/create')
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
    content = <Dashboard user={user} onOpen={(id) => navigate(`/board/${id}`)} onLogout={logout} />;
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
  register,
  onSwitch,
  onHome,
}: {
  onLogin: (u: User) => void;
  register: boolean;
  onSwitch: () => void;
  onHome: () => void;
}) {
  const [error, setError] = useState(''),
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
              <label>
                Your name
                <input
                  name="displayName"
                  autoComplete="name"
                  placeholder="Alex Morgan"
                  maxLength={60}
                  required
                />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@yourteam.com"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                placeholder="At least 10 characters"
                minLength={10}
                maxLength={72}
                required
              />
            </label>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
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
}: {
  user: User;
  onOpen: (id: string) => void;
  onLogout: () => void;
}) {
  const [boards, setBoards] = useState<Board[]>([]),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [error, setError] = useState(''),
    [creating, setCreating] = useState(false),
    [menu, setMenu] = useState<string | null>(null);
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
  }, []);
  async function create(template = 'blank') {
    setCreating(true);
    try {
      const { board } = await api('/boards', {
        method: 'POST',
        body: JSON.stringify({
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
  const filtered = boards.filter(
    (b) =>
      b.archived === (filter === 'archived') && b.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <Logo />
        <button className="workspace-picker">
          <span className="workspace-icon">{user.displayName[0].toUpperCase()}</span>
          <span>
            <strong>My workspace</strong>
            <small>A place to think together</small>
          </span>
          <ChevronDown size={15} />
        </button>
        <div className="sidebar-label">WORKSPACE</div>
        <nav>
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
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <div className="board-grid">
              {filtered.map((board, index) => (
                <article className="board-card" key={board.id}>
                  <button
                    className={`board-cover cover-${index % 3}`}
                    onClick={() => onOpen(board.id)}
                    aria-label={`Open ${board.title}`}
                  >
                    <div className="cover-objects">
                      <span className="cover-node">{board.title.slice(0, 24)}</span>
                      <span className="cover-connector">⤳</span>
                      <span className="cover-note">Next big idea ✦</span>
                    </div>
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
createRoot(document.getElementById('root')!).render(<App />);
