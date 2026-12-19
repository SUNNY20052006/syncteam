import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

type Options = {
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  returnFocus?: HTMLElement | null;
};
type PromptOptions = Options & { label: string; initialValue?: string; maxLength?: number };
type Result = string | boolean | null;
type Request = Options &
  Partial<PromptOptions> & {
    kind: 'prompt' | 'confirm';
    id: number;
    resolve: (result: Result) => void;
  };
type Dialogs = {
  prompt: (options: PromptOptions) => Promise<string | null>;
  confirm: (options: Options) => Promise<boolean>;
  dismiss: () => void;
};
const Context = createContext<Dialogs | null>(null);

export function useDialogs() {
  const dialogs = useContext(Context);
  if (!dialogs) throw new Error('DialogsProvider is required.');
  return dialogs;
}

export function DialogsProvider({ children }: { children: ReactNode }) {
  const queue = useRef<Request[]>([]),
    nextId = useRef(0);
  const [active, setActive] = useState<Request | null>(null);
  const dismiss = useCallback(() => {
    for (const request of queue.current.splice(0)) request.resolve(null);
    setActive(null);
  }, []);
  useEffect(() => {
    window.addEventListener('popstate', dismiss);
    return () => {
      window.removeEventListener('popstate', dismiss);
      for (const request of queue.current.splice(0)) request.resolve(null);
    };
  }, [dismiss]);
  const open = useCallback(
    (options: Omit<Request, 'id' | 'resolve'>) =>
      new Promise<Result>((resolve) => {
        const request = {
          ...options,
          id: ++nextId.current,
          resolve,
          returnFocus:
            options.returnFocus ??
            (document.activeElement instanceof HTMLElement ? document.activeElement : null),
        };
        queue.current.push(request);
        if (queue.current.length === 1) setActive(request);
      }),
    [],
  );
  const finish = useCallback((id: number, result: Result) => {
    if (queue.current[0]?.id !== id) return;
    queue.current.shift()!.resolve(result);
    setActive(queue.current[0] ?? null);
  }, []);
  const dialogs = useMemo<Dialogs>(
    () => ({
      prompt: async (options) => {
        const value = await open({ ...options, kind: 'prompt' });
        return typeof value === 'string' ? value : null;
      },
      confirm: async (options) => (await open({ ...options, kind: 'confirm' })) === true,
      dismiss,
    }),
    [open, dismiss],
  );
  return (
    <Context.Provider value={dialogs}>
      {children}
      {active &&
        createPortal(<AppDialog key={active.id} request={active} finish={finish} />, document.body)}
    </Context.Provider>
  );
}

function AppDialog({
  request,
  finish,
}: {
  request: Request;
  finish: (id: number, result: Result) => void;
}) {
  const [value, setValue] = useState(request.initialValue ?? '');
  const panel = useRef<HTMLElement>(null),
    input = useRef<HTMLInputElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId(),
    descriptionId = useId();
  useLayoutEffect(() => {
    const root = document.getElementById('root');
    const wasInert = root?.inert ?? false,
      overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = 'hidden';
    const viewport = window.visualViewport;
    const fitViewport = () => {
      const backdrop = panel.current?.parentElement;
      if (!viewport || !backdrop || !panel.current) return;
      Object.assign(backdrop.style, {
        width: `${viewport.width}px`,
        height: `${viewport.height}px`,
        left: `${viewport.offsetLeft}px`,
        top: `${viewport.offsetTop}px`,
        bottom: 'auto',
      });
      panel.current.style.maxHeight = `${Math.max(1, viewport.height - 32)}px`;
    };
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    if (request.kind === 'prompt') {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    } else cancel.current?.focus({ preventScroll: true });
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(request.id, null);
      } else if (event.key === 'Tab') {
        const items = [
          ...(panel.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), [href]',
          ) ?? []),
        ].filter((e) => e.getClientRects().length);
        const first = items[0],
          last = items.at(-1);
        if (
          event.shiftKey &&
          (document.activeElement === first || !panel.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || !panel.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', keyboard, true);
    return () => {
      document.removeEventListener('keydown', keyboard, true);
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      document.body.style.overflow = overflow;
      if (root) root.inert = wasInert;
      if (request.returnFocus?.isConnected) request.returnFocus.focus({ preventScroll: true });
    };
  }, [request, finish]);
  return (
    <div
      className="modal-backdrop app-dialog-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) finish(request.id, null);
      }}
    >
      <section
        ref={panel}
        className="modal app-dialog"
        role={request.kind === 'confirm' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={request.description ? descriptionId : undefined}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <h2 id={titleId}>{request.title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Cancel dialog"
            onClick={() => finish(request.id, null)}
          >
            <X size={20} />
          </button>
        </header>
        <div className="modal-scroll">
          {request.description && (
            <p id={descriptionId} className="modal-description">
              {request.description}
            </p>
          )}
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (request.kind === 'prompt' && !value.trim()) return;
              finish(request.id, request.kind === 'prompt' ? value.trim() : true);
            }}
          >
            {request.kind === 'prompt' && (
              <label className="dialog-field">
                {request.label}
                <input
                  ref={input}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  maxLength={request.maxLength ?? 120}
                  autoComplete="off"
                />
              </label>
            )}
            <div className="dialog-actions">
              <button
                ref={cancel}
                type="button"
                className="button secondary"
                onClick={() => finish(request.id, null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`button primary${request.danger ? ' destructive' : ''}`}
                disabled={request.kind === 'prompt' && !value.trim()}
              >
                {request.confirmLabel}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
