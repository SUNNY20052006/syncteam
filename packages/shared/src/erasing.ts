import * as Y from 'yjs';
import {
  connectionPathPoints,
  isEdge,
  objectBounds,
  objectsMap,
  pointBounds,
  LOCAL_ORIGIN,
  type CanvasObject,
} from './index';

type Point = { x: number; y: number };
/** The same unrotated coordinate frame is used by Konva, SVG, copies and resizing. */
export function erasureFrame(
  o: CanvasObject,
  all: CanvasObject[],
  lookup?: ReadonlyMap<string, CanvasObject>,
) {
  if (isEdge(o.type) && (o.type === 'connector' || o.fromId || o.toId))
    return { ...pointBounds(connectionPathPoints(o, all, lookup)), rotation: 0 };
  const dimension = (n: number) => (Math.abs(n) >= 1 ? n : n < 0 ? -1 : 1);
  return { x: o.x, y: o.y, w: dimension(o.w), h: dimension(o.h), rotation: o.rotation };
}
export function erasurePolygons(o: CanvasObject, all: CanvasObject[]) {
  const f = erasureFrame(o, all);
  return Object.values(o.erasures ?? {}).map((p) => p.map((v, i) => v * (i % 2 ? f.h : f.w)));
}
function hull(points: Point[]) {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (p: Point[]) => {
    const out: Point[] = [];
    for (const v of p) {
      while (out.length > 1 && cross(out.at(-2)!, out.at(-1)!, v) <= 0) out.pop();
      out.push(v);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half([...points].reverse())];
}
/** Append independent CRDT mask entries: concurrent erasers never overwrite each other. */
export function eraseSweep(
  doc: Y.Doc,
  all: CanvasObject[],
  from: Point,
  to: Point,
  width: number,
  writable: (o: CanvasObject) => boolean = () => true,
  height = width,
) {
  const r = Math.max(1, width) / 2;
  const ry = Math.max(1, height) / 2;
  const polygon = hull(
    [from, to].flatMap((p) =>
      [-r, r].flatMap((x) => [-ry, ry].map((y) => ({ x: p.x + x, y: p.y + y }))),
    ),
  );
  const lookup = new Map(all.map((o) => [o.id, o]));
  let changed = false;
  doc.transact(() => {
    for (const o of all) {
      if (!writable(o)) continue;
      const b = objectBounds(o, all, lookup);
      if (
        b.x > Math.max(from.x, to.x) + r ||
        b.x + b.w < Math.min(from.x, to.x) - r ||
        b.y > Math.max(from.y, to.y) + ry ||
        b.y + b.h < Math.min(from.y, to.y) - ry
      )
        continue;
      const map = objectsMap(doc).get(o.id);
      if (!map) continue;
      if (Object.keys(o.erasures ?? {}).length >= 4000)
        throw new Error('This object has reached its eraser detail limit.');
      const f = erasureFrame(o, all, lookup),
        a = (-f.rotation * Math.PI) / 180,
        cos = Math.cos(a),
        sin = Math.sin(a);
      map.set(
        'erase:' + crypto.randomUUID(),
        polygon.flatMap((p) => {
          const x = p.x - f.x - f.w / 2,
            y = p.y - f.y - f.h / 2;
          return [
            (x * cos - y * sin + f.w / 2) / (f.w || 1),
            (x * sin + y * cos + f.h / 2) / (f.h || 1),
          ];
        }),
      );
      changed = true;
    }
  }, LOCAL_ORIGIN);
  return changed;
}
