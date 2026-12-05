import { useMemo, useRef } from 'react';
import { boardBounds, type Bounds, type CanvasObject } from '@syncteam/shared';
import { selectionBounds } from './canvas-selection';
import type { Point, View } from './canvas-viewport';

export function CanvasMinimap({
  objects,
  bounds,
  view,
  size,
  recenter,
}: {
  objects: CanvasObject[];
  bounds: ReadonlyMap<string, Bounds>;
  view: View;
  size: { w: number; h: number };
  recenter: (point: Point) => void;
}) {
  const dragMatrix = useRef<DOMMatrix | null>(null);
  const contentBounds = useMemo(() => boardBounds(objects), [objects]);
  const shapes = useMemo(
    () =>
      objects.map((o) => {
        const b = bounds.get(o.id)!;
        return (
          <rect
            key={o.id}
            x={b.x}
            y={b.y}
            width={b.w}
            height={b.h}
            rx={3}
            fill={o.fill}
            stroke={o.stroke}
            strokeWidth={0.7}
            vectorEffect="non-scaling-stroke"
          />
        );
      }),
    [objects, bounds],
  );
  const viewport = {
    x: -view.x / view.scale,
    y: -view.y / view.scale,
    w: size.w / view.scale,
    h: size.h / view.scale,
  };
  const fit = selectionBounds([contentBounds, viewport])!;
  const padding = Math.max(fit.w, fit.h) * 0.04;
  function pan(event: React.PointerEvent<SVGSVGElement>) {
    const matrix = dragMatrix.current;
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    recenter(point);
  }
  return (
    <div className="canvas-minimap floating-panel">
      <svg
        aria-label="Canvas minimap"
        tabIndex={0}
        viewBox={`${fit.x - padding} ${fit.y - padding} ${fit.w + 2 * padding} ${fit.h + 2 * padding}`}
        onPointerDown={(event) => {
          dragMatrix.current = event.currentTarget.getScreenCTM()?.inverse() ?? null;
          event.currentTarget.setPointerCapture(event.pointerId);
          pan(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pan(event);
        }}
        onLostPointerCapture={() => {
          dragMatrix.current = null;
        }}
        onKeyDown={(event) => {
          const delta = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          }[event.key];
          if (!delta) return;
          event.preventDefault();
          recenter({
            x: viewport.x + viewport.w * (0.5 + delta[0] / 5),
            y: viewport.y + viewport.h * (0.5 + delta[1] / 5),
          });
        }}
      >
        {shapes}
        <rect
          className="minimap-viewport"
          x={viewport.x}
          y={viewport.y}
          width={viewport.w}
          height={viewport.h}
          fill="#8a70d620"
          stroke="#7861c5"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
