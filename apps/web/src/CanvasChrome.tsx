import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';

/** Reflow controls into extra columns before they would need an internal scrollbar. */
export function CanvasToolkit({ children, ...props }: HTMLAttributes<HTMLElement>) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = panel.current!;
    const shell = element.closest<HTMLElement>('.canvas-shell')!;
    const content = element.querySelector<HTMLElement>('.toolkit-content')!;
    let frame = 0;
    let previousHeight = 0;
    let previousWidth = 0;
    const fit = () => {
      frame = 0;
      if (!element.getClientRects().length) return;
      const mobile = shell.clientWidth <= 600;
      const top = mobile ? 55 : 16;
      const zoom = shell.querySelector<HTMLElement>('.zoom-controls')!;
      const map = shell.querySelector<HTMLElement>('.canvas-minimap');
      const follow = shell.querySelector<HTMLElement>('.viewport-follow');
      const available =
        Math.min(zoom.offsetTop, map?.offsetTop ?? Infinity, follow?.offsetTop ?? Infinity) -
        top -
        12;
      const gap = parseFloat(getComputedStyle(content).columnGap) || 28;
      const toolbar = shell.querySelector<HTMLElement>('.toolbar')!;
      const undo = shell.querySelector<HTMLElement>('.canvas-bottom-left')!;
      const leftEdge = Math.max(
        toolbar.offsetLeft + toolbar.offsetWidth,
        undo.offsetLeft + undo.offsetWidth,
      );
      const clearance = mobile ? 24 : leftEdge + 36;
      const maxWidth = Math.min(4 * 144 + 24 + 3 * gap, shell.clientWidth - clearance);
      const maxColumns = Math.max(
        1,
        Math.floor((maxWidth - 24 + gap) / ((mobile ? 120 : 128) + gap)),
      );
      let height = 0;
      let width = 0;
      for (const compact of [false, true]) {
        element.classList.toggle('toolkit-compact', compact);
        for (let columns = 1; columns <= maxColumns; columns++) {
          width = Math.min(maxWidth, columns * 190 + 24 + (columns - 1) * gap);
          element.style.width = `${width}px`;
          content.style.columnCount = String(columns);
          height = content.offsetHeight + 24;
          if (height <= available) break;
        }
        if (height <= available) break;
      }
      shell.style.setProperty('--toolkit-width', `${width}px`);
      element.style.height = `${height}px`;
      if (
        previousHeight &&
        (previousHeight !== height || previousWidth !== width) &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        element.getAnimations().forEach((animation) => animation.cancel());
        element.animate(
          [
            { height: `${previousHeight}px`, transform: `scaleX(${previousWidth / width})` },
            { height: `${height}px`, transform: 'scaleX(1)' },
          ],
          {
            duration: 180,
            easing: 'ease-out',
          },
        );
      }
      previousHeight = height;
      previousWidth = width;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(shell);
    resize.observe(content);
    const mutation = new MutationObserver(schedule);
    mutation.observe(content, { childList: true, subtree: true, characterData: true });
    mutation.observe(shell, { childList: true }); // minimap visibility changes the available height
    fit();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      shell.style.removeProperty('--toolkit-width');
    };
  }, [props.className]);
  return (
    <aside ref={panel} {...props}>
      <div className="toolkit-content">{children}</div>
    </aside>
  );
}

/** Keep the scrolling content inside the rounded shell and beside the invoking tool. */
export function CanvasToolMenu({
  anchor,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { anchor: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current!;
    const shell = element.closest<HTMLElement>('.canvas-shell')!;
    const toolbar = shell.querySelector<HTMLElement>('.toolbar')!;
    const button = toolbar.querySelector<HTMLElement>(`[aria-label="${anchor}"]`)!;
    const opener = document.activeElement;
    if (anchor === 'Pen')
      element.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const place = () => {
      const area = shell.getBoundingClientRect();
      const trigger = button.getBoundingClientRect();
      const bar = toolbar.getBoundingClientRect();
      element.style.maxHeight = `${area.height - 24}px`;
      element.style.left = `${bar.right - area.left + 12}px`;
      element.style.top = `${Math.max(12, Math.min(trigger.bottom - area.top - element.offsetHeight, area.height - element.offsetHeight - 12))}px`;
    };
    const resize = new ResizeObserver(place);
    resize.observe(shell);
    resize.observe(toolbar);
    resize.observe(element);
    place();
    return () => {
      resize.disconnect();
      if (
        anchor === 'Pen' &&
        element.contains(document.activeElement) &&
        opener instanceof HTMLElement &&
        opener.isConnected
      )
        opener.focus({ preventScroll: true });
    };
  }, [anchor]);
  return (
    <div ref={panel} {...props}>
      <div className="panel-scroll">{children}</div>
    </div>
  );
}
