import type { Bounds } from '@syncteam/shared';

export type View = { x: number; y: number; scale: number };
export type Point = { x: number; y: number };
export const GRID_SIZE = 20;
export const snapCoordinate = (value: number) => Math.round(value / GRID_SIZE) * GRID_SIZE;

export function snapResize(original: Bounds, next: Bounds, anchor: string) {
  let { x, y } = original;
  let right = x + original.w;
  let bottom = y + original.h;
  if (anchor.endsWith('left'))
    x = Math.min(snapCoordinate(next.x), Math.floor((right - 10) / GRID_SIZE) * GRID_SIZE);
  if (anchor.endsWith('right'))
    right = Math.max(snapCoordinate(next.x + next.w), Math.ceil((x + 10) / GRID_SIZE) * GRID_SIZE);
  if (anchor.startsWith('top'))
    y = Math.min(snapCoordinate(next.y), Math.floor((bottom - 10) / GRID_SIZE) * GRID_SIZE);
  if (anchor.startsWith('bottom'))
    bottom = Math.max(snapCoordinate(next.y + next.h), Math.ceil((y + 10) / GRID_SIZE) * GRID_SIZE);
  return { x, y, w: right - x, h: bottom - y };
}
export const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function anchoredZoom(view: View, start: Point, end: Point, scale: number): View {
  scale = Math.max(0.1, Math.min(4, scale));
  return {
    x: end.x - ((start.x - view.x) / view.scale) * scale,
    y: end.y - ((start.y - view.y) / view.scale) * scale,
    scale,
  };
}
export function intersectsViewport(bounds: Bounds, view: View, size: { w: number; h: number }) {
  const x = bounds.x * view.scale + view.x,
    y = bounds.y * view.scale + view.y;
  return (
    x <= size.w && y <= size.h && x + bounds.w * view.scale >= 0 && y + bounds.h * view.scale >= 0
  );
}
