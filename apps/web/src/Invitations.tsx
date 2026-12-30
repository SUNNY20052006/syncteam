import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Bell, Check, Inbox, Loader2, Mail, X } from 'lucide-react';
import { api, type User } from './api';
import { hasCanvasPresence } from './collaboration';

interface Invitation {
  id: string;
  boardId: string;
  boardTitle: string;
  role: 'editor' | 'viewer';
  inviterName: string;
  inviterColor: string;
  expiresAt: string;
}
interface InboxState {
  items: Invitation[];
  total: number;
  loading: boolean;
  error: string;
  busy: string | null;
  notice: string;
  dismissNotice: () => void;
  reload: () => Promise<void>;
  respond: (id: string, accept: boolean) => Promise<boolean>;
}
const InboxContext = createContext<InboxState | null>(null);
export function InvitationsProvider({
  user,
  navigate,
  children,
}: {
  user: User | null;
  navigate: (path: string) => void;
  children: ReactNode;
}) {
  const [items, setItems] = useState<Invitation[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(!!user),
    [error, setError] = useState(''),
    [busy, setBusy] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const seen = useRef(new Set<string>()),
    mounted = useRef(true),
    request = useRef<Promise<void> | null>(null),
    navigation = useRef(navigate);
  navigation.current = navigate;
  const reload = useCallback((): Promise<void> => {
    if (!user || !navigator.onLine) {
      setLoading(false);
      return Promise.resolve();
    }
    if (request.current) return request.current;
    request.current = (async () => {
      try {
        const result = await api<{ invitations: Invitation[]; total: number }>('/invitations');
        if (!mounted.current) return;
        const added = result.invitations.filter((item) => !seen.current.has(item.id));
        if (added.length)
          setNotice(
            added.length === 1
              ? `${added[0].inviterName} invited you to “${added[0].boardTitle}”.`
              : `You have ${result.total} pending canvas invitations.`,
          );
        seen.current = new Set(result.invitations.map((item) => item.id));
        if (!result.total) setNotice('');
        setItems(result.invitations);
        setTotal(result.total);
        setError('');
      } catch (e) {
        if (mounted.current)
          setError(e instanceof Error ? e.message : 'Could not load invitations.');
      } finally {
        if (mounted.current) setLoading(false);
        request.current = null;
      }
    })();
    return request.current;
  }, [user?.id]);
  useEffect(() => {
    mounted.current = true;
    void reload();
    let skipped = false;
    const timer = setInterval(() => {
      // While editing, poll every ten seconds. Opening the inbox, returning
      // to the tab or reconnecting still triggers an immediate refresh.
      if (!skipped && user && hasCanvasPresence(user.id)) {
        skipped = true;
        return;
      }
      skipped = false;
      void reload();
    }, 5000);
    const refresh = () => {
      void reload();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [reload]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 10000);
    return () => clearTimeout(timer);
  }, [notice]);
  async function respond(id: string, accept: boolean) {
    if (busy) return false;
    setBusy(id);
    setError('');
    try {
      const result = await api<{ boardId: string } | undefined>(
        `/invitations/${id}/${accept ? 'accept' : 'decline'}`,
        { method: 'POST' },
      );
      // Wait for any older poll, then fetch fresh state so a stale response cannot resurrect the invite.
      await request.current;
      await reload();
      setNotice('');
      if (accept && result) navigation.current(`/board/${result.boardId}`);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not respond to this invitation.');
      return false;
    } finally {
      setBusy(null);
    }
  }
  return (
    <InboxContext.Provider
      value={{
        items,
        total,
        loading,
        error,
        busy,
        notice,
        dismissNotice: () => setNotice(''),
        reload,
        respond,
      }}
    >
      {children}
    </InboxContext.Provider>
  );
}

export function InvitationsButton({
  iconOnly = false,
  placement = 'header',
}: {
  iconOnly?: boolean;
  placement?: 'header' | 'sidebar';
}) {
  const inbox = useContext(InboxContext);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null),
    notice = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (placement !== 'sidebar') return;
    const position = () => {
      const anchor = button.current?.getBoundingClientRect();
      if (!anchor) return;
      // The stable scrollbar gutter can reduce the root box without changing clientWidth.
      const width = Math.min(
        document.documentElement.clientWidth,
        document.documentElement.getBoundingClientRect().width,
      );
      for (const element of [panel.current, notice.current]) {
        if (!element) continue;
        element.style.maxWidth = `${Math.max(0, width - 24)}px`;
        element.style.left = `${Math.max(12, Math.min(anchor.right + 12, width - element.offsetWidth - 12))}px`;
        element.style.top = `${Math.max(12, Math.min(anchor.top, innerHeight - element.offsetHeight - 12))}px`;
      }
    };
    position();
    const observer = new ResizeObserver(position);
    for (const element of [panel.current, notice.current]) if (element) observer.observe(element);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [placement, open, inbox?.notice]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        !container.current?.contains(event.target as Node) &&
        !panel.current?.contains(event.target as Node) &&
        !notice.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  if (!inbox) return null;
  const surface = (content: ReactNode) =>
    placement === 'sidebar' ? createPortal(content, document.body) : content;
  return (
    <div
      className="invitations"
      ref={container}
      onKeyDown={(event) => {
        if (open || (event.target as HTMLElement).closest('.invitation-notification'))
          event.stopPropagation();
      }}
    >
      <button
        ref={button}
        className={`invitations-button ${open ? 'is-open' : ''} ${iconOnly ? 'invitations-icon-only' : ''}`}
        aria-label={`Invitations${inbox.total ? `, ${inbox.total} pending` : ''}`}
        title={iconOnly ? 'Invitations' : undefined}
        aria-expanded={open}
        aria-controls={open ? 'invitation-inbox' : undefined}
        onClick={() => {
          setOpen(!open);
          inbox.dismissNotice();
          if (!open) void inbox.reload();
        }}
      >
        <Bell size={17} />
        {!iconOnly && <span>Invitations</span>}
        {inbox.total > 0 && (
          <span className="invitation-count">{inbox.total > 99 ? '99+' : inbox.total}</span>
        )}
      </button>
      {inbox.notice &&
        !open &&
        surface(
          <div
            className={`invitation-notification${placement === 'sidebar' ? ' sidebar-invitation-panel' : ''}`}
            role="status"
            ref={notice}
          >
            <span className="notification-icon">
              <Mail size={18} />
            </span>
            <div>
              <strong>You’re invited</strong>
              <p>{inbox.notice}</p>
              <button
                onClick={() => {
                  setOpen(true);
                  inbox.dismissNotice();
                }}
              >
                View invitation <ArrowRight size={13} />
              </button>
            </div>
            <button
              className="icon-button"
              aria-label="Dismiss invitation notification"
              onClick={inbox.dismissNotice}
            >
              <X size={14} />
            </button>
          </div>,
        )}
      {open &&
        surface(
          <section
            className={`invitation-popover${placement === 'sidebar' ? ' sidebar-invitation-panel' : ''}`}
            ref={panel}
            id="invitation-inbox"
            aria-label="Canvas invitations"
          >
            <header>
              <div>
                <h2>
                  Your invitations <span>{inbox.total}</span>
                </h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setOpen(false)}
                aria-label="Close invitations"
              >
                <X size={17} />
              </button>
            </header>
            {inbox.error && (
              <div className="invitation-error" role="alert">
                <p>{inbox.error}</p>
                <button onClick={() => void inbox.reload()}>Try again</button>
              </div>
            )}
            {inbox.loading ? (
              <div className="invitations-empty">
                <Loader2 size={23} className="spin" />
                <p>Checking for a seat at the canvas…</p>
              </div>
            ) : !inbox.items.length && !inbox.error ? (
              <div className="invitations-empty">
                <span>
                  <Inbox size={25} />
                </span>
                <h3>You’re all caught up.</h3>
                <p>
                  When someone invites you to a canvas,
                  <br />
                  you’ll find it right here.
                </p>
              </div>
            ) : (
              <div className="invitation-list">
                {inbox.items.map((item) => (
                  <article key={item.id} className="invitation-card">
                    <div className="invitation-sender">
                      <span className="avatar" style={{ background: item.inviterColor }}>
                        {item.inviterName[0]}
                      </span>
                      <div>
                        <strong>{item.inviterName}</strong>
                        <span>invited you to a shared canvas</span>
                      </div>
                      <span className="invitation-role">
                        {item.role === 'editor' ? 'Can edit' : 'Can view'}
                      </span>
                    </div>
                    <h3>{item.boardTitle}</h3>
                    <p>
                      Expires{' '}
                      {new Date(item.expiresAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                    <div className="invitation-actions">
                      <button
                        disabled={!!inbox.busy}
                        className="button secondary"
                        onClick={() => void inbox.respond(item.id, false)}
                      >
                        Decline
                      </button>
                      <button
                        disabled={!!inbox.busy}
                        className="button primary"
                        onClick={async () => {
                          if (await inbox.respond(item.id, true)) setOpen(false);
                        }}
                      >
                        {inbox.busy === item.id ? (
                          <Loader2 className="spin" size={14} />
                        ) : (
                          <Check size={14} />
                        )}
                        Accept invitation
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>,
        )}
    </div>
  );
}
