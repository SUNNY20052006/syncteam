import { useLayoutEffect, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
/** A nonmodal, viewport-clamped popup. Canvas interactions stay available. */
export function SmallPopover({
  anchor,
  label,
  onClose,
  children,
  className = '',
}: {
  anchor: HTMLElement | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLElement>(null),
    latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !anchor) return;
    const position = () => {
      const r = anchor.getBoundingClientRect();
      el.style.left =
        Math.max(12, Math.min(r.right - el.offsetWidth, innerWidth - el.offsetWidth - 12)) + 'px';
      el.style.top =
        Math.max(12, Math.min(r.bottom + 10, innerHeight - el.offsetHeight - 12)) + 'px';
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(el);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    (el.querySelector<HTMLElement>('button,input') ?? el).focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [anchor]);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node))
        latest.current();
    };
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        latest.current();
        anchor?.focus();
      }
      if (e.key === 'Tab' && root.current?.contains(e.target as Node)) {
        e.stopImmediatePropagation();
        const nodes = [
          ...root.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),[tabindex="0"]',
          ),
        ];
        const first = nodes[0],
          last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', keyboard, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', keyboard, true);
    };
  }, [anchor]);
  return createPortal(
    <section
      ref={root}
      className={'small-popover ' + className}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
    >
      <header>
        <strong>{label}</strong>
        <button
          className="icon-button"
          aria-label={'Close ' + label.toLowerCase()}
          onClick={() => {
            onClose();
            anchor?.focus();
          }}
        >
          <X size={16} />
        </button>
      </header>
      {children}
    </section>,
    document.body,
  );
}
