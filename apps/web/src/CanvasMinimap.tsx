import { useMemo, useRef } from 'react';
import { boardBounds, type CanvasObject } from '@syncteam/shared';
import { exportSvg, SVG_PADDING } from './svg';
import { measureLabel } from './text-layout';
import { selectionBounds } from './canvas-selection';
import type { Point, View } from './canvas-viewport';

export function CanvasMinimap({
  objects,
  images,
  view,
  size,
  recenter,
}: {
  objects: CanvasObject[];
  images: ReadonlyMap<string, HTMLImageElement>;
  view: View;
  size: { w: number; h: number };
  recenter: (point: Point) => void;
}) {
  const dragMatrix = useRef<DOMMatrix | null>(null);
  const contentBounds = useMemo(() => boardBounds(objects), [objects]);
  const artwork = useMemo(() => {
    const urls = new Map<string, string>();
    for (const [id, image] of images) {
      let url = imageSources.get(image);
      if (!url) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
        url = canvas.toDataURL();
        imageSources.set(image, url);
      }
      urls.set(id, url);
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportSvg(objects, measureLabel, urls, { background: 'transparent' }))}`;
  }, [objects, images]);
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
        <image
          aria-label="Minimap artwork"
          href={artwork}
          x={contentBounds.x - SVG_PADDING}
          y={contentBounds.y - SVG_PADDING}
          width={contentBounds.w + SVG_PADDING * 2}
          height={contentBounds.h + SVG_PADDING * 2}
        />
        <rect
          className="minimap-viewport"
          x={viewport.x}
          y={viewport.y}
          width={viewport.w}
          height={viewport.h}
          fill="#245f4d20"
          stroke="#245f4d"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
const imageSources = new WeakMap<HTMLImageElement, string>();
