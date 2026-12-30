import { FormField, ErrorNotice } from './form-controls';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  LayoutGrid,
  Clock3,
  Archive,
  MoreHorizontal,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { api, refresh, setToken, readCache, isUnavailable, type User, type Board } from './api';
import { Editor } from './Editor';
import { GamesButton, SharedStickerDialog } from './Playful';
import { safeDestination } from '@syncteam/shared';
import { hasCanvasPresence } from './collaboration';
import { Logo } from './Logo';
import { Home } from './Home';
import { Admin } from './Admin';
import { BoardThumbnail } from './BoardThumbnail';
import { ProfileMenu } from './ProfileMenu';
import { TemplateSpotlight, canvasTemplates, type CanvasTemplate } from './TemplateSpotlight';
import { Guest } from './Guest';
import { Account, ProviderButtons } from './Account';
import { ForgotPassword } from './ForgotPassword';
import { updatePage } from './page-navigation';
import { DialogsProvider, useDialogs } from './Dialogs';
import { cardColor } from './canvas-card';
import { useCanvasShelf } from './canvas-shelf';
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
import './theme.css';
import './canvas-chrome.css';
import './dashboard.css';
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
  const dialogs = useDialogs();
  const [pending, setPending] = useState<PendingVerification | null>(readPendingVerification);
  function pendingVerification(value: PendingVerification | null) {
    savePendingVerification(value);
    setPending(value);
  }
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [route, setRoute] = useState(location.pathname + location.search);
  const path = route.split('?')[0];
  const currentNavigation = useRef({ path, authenticated: !!user, pending: !!pending });
  useLayoutEffect(() => {
    currentNavigation.current = { path, authenticated: !!user, pending: !!pending };
  }, [path, user, pending]);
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
  function navigate(url: string, replace = false) {
    dialogs.dismiss();
    const nextPath = url.split('?')[0];
    const entryPages = ['/', '/signin', '/signup'];
    const backward =
      (!!user && path.startsWith('/board/') && nextPath === '/dashboard') ||
      (!user && !pending && ['/signin', '/signup'].includes(path) && nextPath === '/');
    const slide = backward
      ? 'back'
      : (!user &&
          !pending &&
          path !== nextPath &&
          entryPages.includes(path) &&
          entryPages.includes(nextPath)) ||
        (!!user && path === '/dashboard' && nextPath.startsWith('/board/'));
    updatePage(() => {
      const panelTransition =
        path === nextPath && new URLSearchParams(route.split('?')[1] ?? '').has('panel');
      const state =
        path.startsWith('/board/') && path === nextPath && url.includes('?panel=')
          ? { canvasPanel: !panelTransition || !!history.state?.canvasPanel }
          : null;
      if (replace || panelTransition) history.replaceState(state, '', url);
      else history.pushState(state, '', url);
      setRoute(location.pathname + location.search);
      if (slide) window.scrollTo(0, 0);
    }, slide);
  }
  useEffect(() => {
    const onPop = () => {
      const current = currentNavigation.current;
      const next = location.pathname;
      const backward =
        (current.authenticated && current.path.startsWith('/board/') && next === '/dashboard') ||
        (!current.authenticated &&
          !current.pending &&
          ['/signin', '/signup'].includes(current.path) &&
          next === '/');
      const forward =
        (current.authenticated && current.path === '/dashboard' && next.startsWith('/board/')) ||
        (!current.authenticated &&
          !current.pending &&
          current.path === '/' &&
          ['/signin', '/signup'].includes(next));
      updatePage(
        () => {
          setRoute(location.pathname + location.search);
          if (backward || forward) window.scrollTo(0, 0);
        },
        backward ? 'back' : forward,
      );
    };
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
    const heartbeat = () => {
      if (!hasCanvasPresence(user.id)) void api('/presence', { method: 'POST' }).catch(() => {});
    };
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
  const destination = safeDestination(requested);
  const protectedPath =
    path.startsWith('/board/') ||
    path.startsWith('/invite/') ||
    path.startsWith('/games') ||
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
    const next = protectedPath ? safeDestination(route) : destination;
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
    content = (
      <Invite
        token={path.split('/')[2]}
        onJoin={(id, sessionId) =>
          navigate(`/board/${id}${sessionId ? `?panel=play&session=${sessionId}` : ''}`)
        }
      />
    );
  else if (path.startsWith('/board/'))
    content = (
      <Editor
        key={path}
        boardId={path.split('/')[2]}
        user={user}
        query={route.split('?')[1] ?? ''}
        onNavigate={navigate}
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
        onNavigate={navigate}
        initialGameFeature={path.startsWith('/games') ? (path.split('/')[2] ?? '') : undefined}
      />
    );
  return (
    <InvitationsProvider key={user?.id ?? 'anonymous'} user={user} navigate={navigate}>
      {content}
      {user &&
        path === '/dashboard' &&
        new URLSearchParams(route.split('?')[1] ?? '').get('sticker') && (
          <SharedStickerDialog
            id={new URLSearchParams(route.split('?')[1] ?? '').get('sticker')!}
            onClose={() => navigate('/dashboard', true)}
          />
        )}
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
    <main className="auth-page auth-entry">
      <div className="auth-story">
        <button className="auth-home-link" onClick={onHome} aria-label="Back to SyncTeam home">
          <Logo />
        </button>
        <div className="story-copy">
          <div className="eyebrow">GOOD IDEAS NEED A LITTLE SPACE</div>
          <h1>
            Different minds.
            <br /> One shared canvas.
          </h1>
          <div className="story-art">
            <div className="art-note">
              What if we
              <br />
              <strong>built it together?</strong>
            </div>
            <svg className="art-line" viewBox="0 0 90 90" aria-hidden="true">
              <path d="M10 60C44 60 32 20 72 20m-9-7 9 7-9 7" />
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
      </div>
      <div className="auth-form-wrap">
        <div className="auth-form">
          <span className="mini-label">YOUR NEXT IDEA STARTS HERE</span>
          <h2 role="heading" aria-level={1}>
            {register ? 'Make space for more.' : 'Welcome back.'}
          </h2>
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
          <p className="auth-switch">
            {register ? 'Already part of a team?' : 'New around here?'}{' '}
            <button onClick={onSwitch}>{register ? 'Sign in' : 'Create an account'}</button>
          </p>
        </div>
      </div>
    </main>
  );
}
function Invite({
  token,
  onJoin,
}: {
  token: string;
  onJoin: (id: string, sessionId?: string) => void;
}) {
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/invites/${token}/accept`, { method: 'POST' })
      .then((data) => onJoin(data.boardId, data.sessionId))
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
  onNavigate,
  initialGameFeature,
}: {
  user: User;
  onOpen: (id: string) => void;
  onLogout: () => Promise<void>;
  onAccount: () => void;
  onNavigate: (url: string) => void;
  initialGameFeature?: string;
}) {
  const dialogs = useDialogs();
  const canvasArea = useRef<HTMLElement>(null);
  const [scrollRequest, setScrollRequest] = useState(0);
  useEffect(() => {
    if (!scrollRequest) return;
    canvasArea.current?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  }, [scrollRequest]);
  function showCanvases(next: string) {
    setFilter(next);
    setMenu(null);
    setScrollRequest((value) => value + 1);
  }
  type Workspace = { id: string; name: string; ownerId: string };
  const [boards, setBoards] = useState<Board[]>([]),
    [boardsLoading, setBoardsLoading] = useState(true),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [error, setError] = useState(''),
    [creating, setCreating] = useState(false),
    [menu, setMenu] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState('all');
  const [focusBoardId, focusBoard] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusBoardId) return;
    const target =
      document.getElementById(`board-options-trigger-${focusBoardId}`) ?? canvasArea.current;
    target?.focus({ preventScroll: true });
    focusBoard(null);
  }, [focusBoardId]);
  const lastMenuItem = useRef(false);
  useLayoutEffect(() => {
    if (!menu) return;
    const trigger = document.getElementById(`board-options-trigger-${menu}`);
    const panel = document.getElementById(`board-options-${menu}`);
    if (!trigger || !panel) return;
    const position = () => {
      const bounds = trigger.getBoundingClientRect();
      const viewportBounds = trigger.closest('.canvas-carousel')?.getBoundingClientRect();
      if (
        viewportBounds &&
        (bounds.right < viewportBounds.left || bounds.left > viewportBounds.right)
      ) {
        setMenu(null);
        return;
      }
      const viewport = document.documentElement.clientWidth;
      const sidebar = document.querySelector('.sidebar')?.getBoundingClientRect().right ?? 0;
      const width = Math.max(1, Math.min(224, viewport - sidebar - 24));
      panel.style.width = `${width}px`;
      const height = panel.offsetHeight;
      const below = innerHeight - bounds.bottom - 20;
      const above = bounds.top - 20;
      const top = height > below && above > below ? bounds.top - height - 8 : bounds.bottom + 8;
      panel.style.left = `${Math.max(sidebar + 12, Math.min(bounds.right - width, viewport - width - 12))}px`;
      panel.style.top = `${Math.max(12, Math.min(top, innerHeight - height - 12))}px`;
    };
    position();
    const controls = panel.querySelectorAll<HTMLElement>('button, select');
    controls[lastMenuItem.current ? controls.length - 1 : 0]?.focus({ preventScroll: true });
    const dismissOutside = (event: PointerEvent) => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('.board-menu-wrap, .board-menu')
      )
        setMenu(null);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenu(null);
      trigger.focus({ preventScroll: true });
    };
    const dismissOnFocus = (event: FocusEvent) => {
      if (!panel.contains(event.target as Node) && !trigger.contains(event.target as Node))
        setMenu(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissWithEscape);
    document.addEventListener('focusin', dismissOnFocus);
    document.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissWithEscape);
      document.removeEventListener('focusin', dismissOnFocus);
      document.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [menu]);
  const load = () =>
    api<{ boards: Board[] }>('/boards')
      .then((data) => {
        setBoards(data.boards);
        localStorage.setItem(`syncteam-boards:${user.id}`, JSON.stringify(data.boards));
      })
      .catch((e) => {
        setError(e.message);
        setBoards(JSON.parse(localStorage.getItem(`syncteam-boards:${user.id}`) ?? '[]'));
      })
      .finally(() => setBoardsLoading(false));
  useEffect(() => {
    void load();
    void api<{ workspaces: Workspace[] }>('/workspaces')
      .then(({ workspaces }) => setWorkspaces(workspaces))
      .catch(() => {});
  }, []);
  async function newWorkspace() {
    const name = await dialogs.prompt({
      title: 'New workspace',
      label: 'Workspace name',
      confirmLabel: 'Create workspace',
      maxLength: 80,
      returnFocus: document.getElementById('new-workspace'),
    });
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
    } finally {
      focusBoard(board.id);
    }
  }
  async function create(template: CanvasTemplate | 'blank' = 'blank') {
    if (creating) return;
    setCreating(true);
    try {
      const { board } = await api('/boards', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: workspaces.some((item) => item.id === workspace && item.ownerId === user.id)
            ? workspace
            : undefined,
          title: canvasTemplates.find((item) => item.id === template)?.title ?? 'Untitled canvas',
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
    const returnFocus = document.getElementById(`board-options-trigger-${board.id}`);
    setMenu(null);
    try {
      if (kind === 'rename') {
        const title = await dialogs.prompt({
          title: 'Rename canvas',
          label: 'Canvas name',
          initialValue: board.title,
          confirmLabel: 'Save name',
          maxLength: 120,
          returnFocus,
        });
        if (!title) return;
        await api(`/boards/${board.id}`, { method: 'PATCH', body: JSON.stringify({ title }) });
      } else if (kind === 'archive')
        await api(`/boards/${board.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ archived: !board.archived }),
        });
      else {
        if (
          !(await dialogs.confirm({
            title: 'Delete canvas?',
            description: `“${board.title}” and its saved history will be permanently deleted.`,
            confirmLabel: 'Delete canvas',
            danger: true,
            returnFocus,
          }))
        )
          return;
        await api(`/boards/${board.id}`, { method: 'DELETE' });
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      focusBoard(board.id);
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
  else
    filtered.sort(
      (a, b) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  const cards = filtered;
  const shelf = useCanvasShelf(`${filter}\0${workspace}\0${query}`, cards.length);
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <Logo />
        <div className="dashboard-workspace-control">
          <LayoutGrid size={18} aria-hidden="true" />
          <select
            aria-label="Workspace filter"
            title="Choose a workspace"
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
          <ChevronDown size={13} className="workspace-chevron" aria-hidden="true" />
        </div>
        <nav>
          <button className={filter === 'all' ? 'active' : ''} onClick={() => showCanvases('all')}>
            <LayoutGrid size={18} />
            All canvases<span>{boards.filter((b) => !b.archived).length}</span>
          </button>
          <button
            className={filter === 'recent' ? 'active' : ''}
            onClick={() => showCanvases('recent')}
          >
            <Clock3 size={18} />
            Recently opened
          </button>
          <button
            className={filter === 'archived' ? 'active' : ''}
            onClick={() => showCanvases('archived')}
          >
            <Archive size={18} />
            Archived
          </button>
          <GamesButton user={user} navigate={onNavigate} initialFeature={initialGameFeature} />
        </nav>
        <div className="dashboard-invitation-section">
          <InvitationsButton placement="sidebar" />
        </div>
        <div className="dashboard-workspace-actions">
          <button
            className="dashboard-new-workspace"
            aria-label="New workspace"
            id="new-workspace"
            title="New workspace"
            onClick={() => void newWorkspace()}
          >
            <Plus size={17} /> New workspace
          </button>
        </div>
        <ProfileMenu user={user} onAccount={onAccount} onLogout={onLogout} />
      </aside>
      <main className="dashboard-main">
        <div className="dashboard-content">
          <header className="dashboard-top dashboard-heading">
            <h1>Your workspace</h1>
            <button
              className="button dashboard-create"
              aria-label="Create a new canvas"
              disabled={creating}
              onClick={() => create()}
            >
              {creating ? <Loader2 size={17} className="spin" /> : <Plus size={18} />} New canvas
            </button>
          </header>
          <TemplateSpotlight
            userId={user.id}
            busy={creating}
            create={(kind) => void create(kind)}
          />
          <section
            className="boards-section"
            ref={canvasArea}
            tabIndex={-1}
            data-focused={scrollRequest > 0 || undefined}
          >
            <div className="section-heading boards-heading">
              <div>
                <h2>
                  {filter === 'archived'
                    ? 'Archived canvases'
                    : filter === 'recent'
                      ? 'Recently opened'
                      : 'Your canvases'}
                  <span className="count">{filtered.length}</span>
                </h2>
              </div>
              <div className="board-filters">
                {shelf.overflow && (
                  <div className="canvas-page-actions" aria-label="Browse canvases">
                    <span className="canvas-page-count" role="status" aria-label="Canvas page">
                      {shelf.currentPage} of {shelf.totalPages}
                    </span>
                    <button
                      className="icon-button"
                      aria-label="Previous canvases"
                      title={`Previous ${shelf.pageSize} canvases`}
                      aria-controls="saved-canvas-carousel"
                      disabled={!shelf.previous}
                      onClick={() => {
                        setMenu(null);
                        shelf.page(-1);
                      }}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="Next canvases"
                      title={`Next ${shelf.pageSize} canvases`}
                      aria-controls="saved-canvas-carousel"
                      disabled={!shelf.next}
                      onClick={() => {
                        setMenu(null);
                        shelf.page(1);
                      }}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
                <label className="search">
                  <Search size={17} />
                  <input
                    placeholder="Find a canvas…"
                    aria-label="Search canvases"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      className="icon-button"
                      aria-label="Clear search"
                      onClick={() => setQuery('')}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </label>
              </div>
            </div>
            <ErrorNotice as="div">{error}</ErrorNotice>
            {cards.length > 0 ? (
              <div
                className="board-grid canvas-carousel"
                data-overflow={shelf.overflow}
                data-previous={shelf.previous}
                data-next={shelf.next}
                id="saved-canvas-carousel"
                ref={shelf.viewport}
                role="region"
                aria-label="Your canvases"
                style={
                  {
                    '--canvas-rows': cards.length > shelf.pageSize / 2 ? 2 : 1,
                  } as React.CSSProperties
                }
                tabIndex={0}
                {...shelf.gestures}
              >
                {Array.from({ length: Math.ceil(cards.length / shelf.pageSize) }, (_, page) => (
                  <div
                    className={`board-page${page > 0 && cards.length - page * shelf.pageSize <= shelf.pageSize / 2 ? ' board-page-short' : ''}`}
                    key={page}
                  >
                    {cards
                      .slice(page * shelf.pageSize, (page + 1) * shelf.pageSize)
                      .map((board) => (
                        <article
                          className={`board-card${menu === board.id ? ' board-menu-active' : ''}`}
                          onClick={(event) => {
                            if (
                              !(event.target as Element).closest(
                                'button, input, select, a, .board-menu, .board-menu-wrap',
                              )
                            )
                              onOpen(board.id);
                          }}
                          key={board.id}
                          style={{ '--board-card-color': cardColor(board) } as React.CSSProperties}
                        >
                          <button
                            className="board-cover"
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
                                  id={`board-options-trigger-${board.id}`}
                                  onClick={() => {
                                    lastMenuItem.current = false;
                                    setMenu(menu === board.id ? null : board.id);
                                  }}
                                  onKeyDown={(event) => {
                                    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
                                    event.preventDefault();
                                    lastMenuItem.current = event.key === 'ArrowUp';
                                    setMenu(board.id);
                                  }}
                                  aria-label={`Options for ${board.title}`}
                                  aria-expanded={menu === board.id}
                                  aria-controls={
                                    menu === board.id ? `board-options-${board.id}` : undefined
                                  }
                                >
                                  <MoreHorizontal size={19} />
                                </button>
                                {menu === board.id &&
                                  createPortal(
                                    <div
                                      className="dropdown board-menu"
                                      id={`board-options-${board.id}`}
                                      role="region"
                                      aria-label={`Canvas options for ${board.title}`}
                                      onKeyDown={(event) => {
                                        const controls = [
                                          ...event.currentTarget.querySelectorAll<HTMLElement>(
                                            'button:not(:disabled), select:not(:disabled)',
                                          ),
                                        ];
                                        const index = controls.indexOf(
                                          document.activeElement as HTMLElement,
                                        );
                                        if (event.key === 'Tab') {
                                          if (
                                            event.shiftKey
                                              ? index === 0
                                              : index === controls.length - 1
                                          ) {
                                            setMenu(null);
                                            document
                                              .getElementById(`board-options-trigger-${board.id}`)
                                              ?.focus({ preventScroll: true });
                                          }
                                          return;
                                        }
                                        if (
                                          event.target instanceof HTMLSelectElement ||
                                          !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(
                                            event.key,
                                          )
                                        )
                                          return;
                                        event.preventDefault();
                                        event.stopPropagation();
                                        const next =
                                          event.key === 'Home'
                                            ? 0
                                            : event.key === 'End'
                                              ? controls.length - 1
                                              : (index +
                                                  (event.key === 'ArrowDown' ? 1 : -1) +
                                                  controls.length) %
                                                controls.length;
                                        controls[next]?.focus({ preventScroll: true });
                                      }}
                                    >
                                      <div className="panel-scroll">
                                        <button onClick={() => action(board, 'rename')}>
                                          Rename
                                        </button>
                                        <button onClick={() => action(board, 'archive')}>
                                          {board.archived ? 'Unarchive' : 'Archive'}
                                        </button>
                                        <label className="board-workspace-label">
                                          Move to workspace
                                          <select
                                            value={board.workspaceId ?? ''}
                                            onChange={(event) =>
                                              void moveBoard(board, event.target.value)
                                            }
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
                                        <button
                                          className="danger"
                                          onClick={() => action(board, 'delete')}
                                        >
                                          Delete canvas
                                        </button>
                                      </div>
                                    </div>,
                                    document.body,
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
                  </div>
                ))}
              </div>
            ) : (
              <div className="boards-empty" role="status">
                <h3>
                  {boardsLoading
                    ? 'Loading your canvases…'
                    : query
                      ? `No canvases match “${query}”.`
                      : filter === 'archived'
                        ? 'No archived canvases.'
                        : filter === 'recent'
                          ? 'No recently opened canvases yet.'
                          : 'A little space for your next idea.'}
                </h3>
                {!boardsLoading && (
                  <p>
                    {query
                      ? 'Try another title or clear your search.'
                      : filter === 'archived'
                        ? 'Canvases you archive will appear here.'
                        : 'Choose a template above or start a new canvas.'}
                  </p>
                )}
                {query && (
                  <button className="button secondary" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
const adminPage = ['/admin', '/admin/setup', '/admin/accept'].includes(location.pathname);
const guestPage = location.pathname === '/guest' || location.pathname.startsWith('/guest/');
createRoot(document.getElementById('root')!).render(
  <DialogsProvider>{adminPage ? <Admin /> : guestPage ? <Guest /> : <App />}</DialogsProvider>,
);
