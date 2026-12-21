import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp, Loader2, LogOut, Settings } from 'lucide-react';
import type { User } from './api';

export function ProfileMenu({
  user,
  onAccount,
  onLogout,
}: {
  user: User;
  onAccount: () => void;
  onLogout: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const container = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null),
    last = useRef(false);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const panel = menu.current,
        button = trigger.current;
      if (!panel || !button) return;
      const bounds = button.getBoundingClientRect();
      panel.style.left = `${Math.max(12, Math.min(bounds.left, document.documentElement.clientWidth - panel.offsetWidth - 12))}px`;
      panel.style.top = `${Math.max(12, Math.min(bounds.top - panel.offsetHeight - 8, innerHeight - panel.offsetHeight - 12))}px`;
    };
    position();
    const items = menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    items?.[last.current ? items.length - 1 : 0]?.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    if (menu.current) observer.observe(menu.current);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        !container.current?.contains(event.target as Node) &&
        !menu.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="profile-menu" ref={container}>
      <button
        className="profile"
        ref={trigger}
        title={`Account menu for ${user.displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          last.current = false;
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
          event.preventDefault();
          last.current = event.key === 'ArrowUp';
          setOpen(true);
        }}
      >
        <span className="avatar" aria-hidden="true" style={{ background: user.avatarColor }}>
          {user.displayName[0]}
        </span>
        <span>
          <span className="sr-only">Account menu for </span>
          <strong>{user.displayName}</strong>
          <small>Your personal workspace</small>
        </span>
        <ChevronUp size={16} />
      </button>
      {open &&
        createPortal(
          <nav aria-label="Account actions">
            <div
              className="profile-actions"
              role="menu"
              aria-label="Account menu"
              id={id}
              ref={menu}
              onKeyDown={(event) => {
                if (event.key === 'Tab') {
                  setOpen(false);
                  trigger.current?.focus({ preventScroll: true });
                  return;
                }
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const items = [
                  ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    '[role="menuitem"]:not(:disabled)',
                  ),
                ];
                const index = items.indexOf(document.activeElement as HTMLButtonElement);
                const next =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? items.length - 1
                      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
                        items.length;
                items[next]?.focus();
              }}
            >
              <button
                role="menuitem"
                tabIndex={-1}
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  onAccount();
                }}
              >
                <Settings size={18} /> Account settings
              </button>
              <button
                role="menuitem"
                tabIndex={-1}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await onLogout();
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Could not sign out. Please try again.',
                    );
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 size={18} className="spin" /> : <LogOut size={18} />} Sign out
              </button>
              {error && <p role="alert">{error}</p>}
            </div>
          </nav>,
          document.body,
        )}
    </div>
  );
}
