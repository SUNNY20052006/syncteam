import type Konva from 'konva';
import { erasureFrame, erasurePolygons, isEdge, type CanvasObject } from '@syncteam/shared';

export function eraserClip(o: CanvasObject, all: CanvasObject[]) {
  if (!o.erasures || !Object.keys(o.erasures).length) return undefined;
  const f = erasureFrame(o, all),
    edge = isEdge(o.type) && (o.type === 'connector' || !!o.fromId || !!o.toId);
  const polygons = erasurePolygons(o, all);
  return (ctx: Konva.Context) => {
    // Successive intersections subtract the UNION, including overlapping strokes.
    for (const p of polygons) {
      ctx.beginPath();
      ctx.rect(-1e8, -1e8, 2e8, 2e8);
      ctx.moveTo(p[0] + (edge ? f.x : 0), p[1] + (edge ? f.y : 0));
      for (let i = 2; i < p.length; i += 2)
        ctx.lineTo(p[i] + (edge ? f.x : 0), p[i + 1] + (edge ? f.y : 0));
      ctx.closePath();
      ctx.clip('evenodd');
    }
    ctx.beginPath();
    ctx.rect(-1e8, -1e8, 2e8, 2e8);
  };
}
