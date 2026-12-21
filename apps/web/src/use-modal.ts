import { useLayoutEffect, useRef, type RefObject } from 'react';

const backgroundLocks = new Map<HTMLElement, { count: number; inert: boolean }>();
let openDialogs = 0;
let originalOverflow = '';

export function useModal(
  panel: RefObject<HTMLElement>,
  onClose: () => void,
  options: { initialFocus?: () => void; returnFocus?: HTMLElement | null } = {},
) {
  const latest = useRef({ onClose, ...options });
  latest.current = { onClose, ...options };
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const backdrop = element.parentElement;
    const returnFocus =
      latest.current.returnFocus ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const background = [...document.body.children].filter(
      (node): node is HTMLElement => node instanceof HTMLElement && node !== backdrop,
    );
    for (const node of background) {
      const lock = backgroundLocks.get(node) ?? { count: 0, inert: node.inert };
      lock.count++;
      backgroundLocks.set(node, lock);
      node.inert = true;
    }
    if (openDialogs++ === 0) originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const viewport = window.visualViewport;
    const fitViewport = () => {
      if (!viewport || !backdrop) return;
      Object.assign(backdrop.style, {
        width: `${viewport.width}px`,
        height: `${viewport.height}px`,
        left: `${viewport.offsetLeft}px`,
        top: `${viewport.offsetTop}px`,
        bottom: 'auto',
      });
      element.style.maxHeight = `${Math.max(1, viewport.height - 32)}px`;
    };
    const controls = () =>
      [
        ...element.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((node) => node.getClientRects().length && !node.closest('[inert]'));
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    if (latest.current.initialFocus) latest.current.initialFocus();
    else (controls()[0] ?? element).focus({ preventScroll: true });
    const keyboard = (event: KeyboardEvent) => {
      if (element.closest('[inert]') || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        latest.current.onClose();
      } else if (event.key === 'Tab') {
        const items = controls(),
          first = items[0],
          last = items.at(-1);
        const outside = !element.contains(document.activeElement);
        if (event.shiftKey && (document.activeElement === first || outside)) {
          event.preventDefault();
          (last ?? element).focus();
        } else if (!event.shiftKey && (document.activeElement === last || outside)) {
          event.preventDefault();
          (first ?? element).focus();
        }
      }
    };
    document.addEventListener('keydown', keyboard, true);
    return () => {
      document.removeEventListener('keydown', keyboard, true);
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      for (const node of background) {
        const lock = backgroundLocks.get(node)!;
        if (--lock.count === 0) {
          node.inert = lock.inert;
          backgroundLocks.delete(node);
        }
      }
      if (--openDialogs === 0) document.body.style.overflow = originalOverflow;
      if (returnFocus?.isConnected && !returnFocus.closest('[inert]'))
        returnFocus.focus({ preventScroll: true });
    };
  }, [panel]);
}
