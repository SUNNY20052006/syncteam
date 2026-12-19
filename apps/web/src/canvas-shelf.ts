import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';

export function useCanvasShelf(resetKey: string, count: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(3);
  const [edges, setEdges] = useState({ previous: false, next: false, overflow: false, index: 0 });
  const drag = useRef<{ id: number; x: number; left: number; moved: boolean }>();
  const suppressClick = useRef(false);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) {
      setEdges((previous) =>
        previous.previous || previous.next || previous.overflow
          ? { previous: false, next: false, overflow: false, index: 0 }
          : previous,
      );
      return;
    }
    element.scrollLeft = 0;
    const measure = () => {
      const measuredColumns =
        Number(getComputedStyle(element).getPropertyValue('--canvas-columns')) || 3;
      setColumns(measuredColumns);
      const max = element.scrollWidth - element.clientWidth;
      const step = pageWidth(element);
      setEdges({
        previous: element.scrollLeft > 1,
        next: element.scrollLeft < max - 1,
        overflow: max > 1,
        index: Math.max(
          0,
          Math.min(
            Math.ceil(count / (measuredColumns * 2)) - 1,
            Math.round(element.scrollLeft / step),
          ),
        ),
      });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      resize.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, [resetKey, count, columns]);
  function page(direction: number) {
    const element = viewport.current;
    if (!element) return;
    const width = pageWidth(element);
    const index =
      direction > 0
        ? Math.floor((element.scrollLeft + 1) / width) + 1
        : Math.ceil((element.scrollLeft - 1) / width) - 1;
    element.scrollTo({
      left: Math.max(0, index * width),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
  const gestures: HTMLAttributes<HTMLDivElement> = {
    onPointerDown(event) {
      suppressClick.current = false;
      drag.current = undefined;
      if (
        event.pointerType !== 'mouse' ||
        event.button !== 0 ||
        (event.target as Element).closest('.board-menu-wrap')
      )
        return;
      drag.current = {
        id: event.pointerId,
        x: event.clientX,
        left: event.currentTarget.scrollLeft,
        moved: false,
      };
    },
    onPointerMove(event) {
      if (!(event.buttons & 1)) {
        drag.current = undefined;
        return;
      }
      const state = drag.current;
      if (!state || event.pointerId !== state.id || !edges.overflow) return;
      const delta = event.clientX - state.x;
      if (!state.moved && Math.abs(delta) < 8) return;
      if (!state.moved) event.currentTarget.setPointerCapture(event.pointerId);
      state.moved = true;
      event.currentTarget.scrollLeft = state.left - delta;
    },
    onPointerUp(event) {
      if (drag.current) suppressClick.current = drag.current.moved;
      drag.current = undefined;
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel() {
      drag.current = undefined;
    },
    onPointerLeave() {
      if (!drag.current?.moved) drag.current = undefined;
    },
    onDragStart(event) {
      event.preventDefault();
    },
    onClickCapture(event) {
      if (suppressClick.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick.current = false;
      }
    },
    onKeyDown(event) {
      suppressClick.current = false;
      if (
        event.target !== event.currentTarget ||
        !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
      )
        return;
      event.preventDefault();
      if (event.key === 'Home' || event.key === 'End')
        event.currentTarget.scrollTo({
          left: event.key === 'Home' ? 0 : event.currentTarget.scrollWidth,
          behavior: 'instant',
        });
      else page(event.key === 'ArrowRight' ? 1 : -1);
    },
  };
  const totalPages = Math.ceil(count / (columns * 2));
  return {
    viewport,
    pageSize: columns * 2,
    ...edges,
    currentPage: Math.min(totalPages, edges.index + 1),
    totalPages,
    page,
    gestures,
  };
}

function pageWidth(element: HTMLDivElement) {
  return (
    (element.firstElementChild?.getBoundingClientRect().width ?? element.clientWidth) +
    (parseFloat(getComputedStyle(element).columnGap) || 0)
  );
}
