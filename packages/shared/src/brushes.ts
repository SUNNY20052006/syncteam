import { z } from 'zod';

export const BRUSH_KINDS = ['normal', 'chalk', 'neon', 'rainbow', 'pixel'] as const;
export type BrushKind = (typeof BRUSH_KINDS)[number];
export const brushStyleSchema = z.object({ v: z.literal(1), kind: z.enum(BRUSH_KINDS) }).strict();
export type BrushStyle = z.infer<typeof brushStyleSchema>;
export type BrushLayer = {
  points: number[];
  color: string;
  width: number;
  opacity: number;
  dash?: number[];
  square?: boolean;
};
type Stroke = { points: number[]; stroke: string; strokeWidth: number; brush?: BrushStyle };

function rainbow(t: number) {
  const hue = ((t * 300) % 360) / 60;
  const second = 1 - Math.abs((hue % 2) - 1);
  const rgb =
    hue < 1
      ? [1, second, 0]
      : hue < 2
        ? [second, 1, 0]
        : hue < 3
          ? [0, 1, second]
          : hue < 4
            ? [0, second, 1]
            : hue < 5
              ? [second, 0, 1]
              : [1, 0, second];
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(35 + v * 205)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// At most 32 rainbow paths, preserving every original vertex. Long straight
// segments are split at colour boundaries rather than discarding geometry.
function rainbowLayers(points: number[], width: number): BrushLayer[] {
  let total = 0;
  for (let i = 2; i < points.length; i += 2)
    total += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  if (!total) return [{ points, width, color: rainbow(0), opacity: 1 }];
  const count = Math.min(32, Math.max(2, Math.ceil(total / 8)));
  const layers: BrushLayer[] = [];
  let path = points.slice(0, 2),
    traversed = 0,
    boundary = total / count,
    bucket = 0;
  for (let i = 2; i < points.length; i += 2) {
    const x = points[i - 2],
      y = points[i - 1];
    const length = Math.hypot(points[i] - x, points[i + 1] - y);
    while (length && traversed + length >= boundary && bucket < count - 1) {
      const t = (boundary - traversed) / length;
      const end = [x + (points[i] - x) * t, y + (points[i + 1] - y) * t];
      path.push(...end);
      layers.push({ points: path, width, color: rainbow(bucket / (count - 1)), opacity: 1 });
      path = end;
      bucket++;
      boundary = ((bucket + 1) * total) / count;
    }
    path.push(points[i], points[i + 1]);
    traversed += length;
  }
  layers.push({ points: path, width, color: rainbow(1), opacity: 1 });
  return layers;
}

export function brushLayers(stroke: Stroke): BrushLayer[] {
  const { points, stroke: color, strokeWidth: width } = stroke;
  if (!points.length || !width) return [];
  switch (stroke.brush?.kind) {
    case 'chalk':
      return [
        {
          points,
          color,
          width,
          opacity: 0.76,
          dash: [Math.max(1, width * 1.2), Math.max(0.7, width * 0.35)],
        },
        {
          points,
          color,
          width: Math.max(0.5, width * 0.35),
          opacity: 0.32,
          dash: [Math.max(0.5, width * 0.15), Math.max(1, width * 0.6)],
        },
      ];
    case 'neon':
      return [
        { points, color, width: width + Math.min(14, width * 2), opacity: 0.16 },
        { points, color, width: width + Math.min(6, width), opacity: 0.4 },
        { points, color, width, opacity: 1 },
        { points, color: '#ffffff', width: Math.max(0.5, width * 0.32), opacity: 0.82 },
      ];
    case 'rainbow':
      return rainbowLayers(points, width);
    case 'pixel': {
      const cell = Math.max(2, width);
      let length = 0;
      for (let i = 2; i < points.length; i += 2)
        length += Math.abs(points[i] - points[i - 2]) + Math.abs(points[i + 1] - points[i - 1]);
      // Raster-like orthogonal steps. Bound the display geometry for a
      // pathological long stroke; the complete editable points stay saved.
      const step = Math.max(cell, length / 4096),
        quantized: number[] = [];
      let x = Math.round(points[0] / step) * step,
        y = Math.round(points[1] / step) * step;
      quantized.push(x, y);
      const stride = Math.max(1, Math.ceil(points.length / 2 / 2048));
      for (let i = 2; i < points.length; i += 2 * stride) {
        const end = i + 2 * stride >= points.length ? points.length - 2 : i;
        const tx = Math.round(points[end] / step) * step,
          ty = Math.round(points[end + 1] / step) * step;
        const dx = tx - x,
          dy = ty - y,
          n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / step));
        const sx = x,
          sy = y;
        for (let k = 1; k <= n && quantized.length < 16384; k++) {
          const nx = Math.round((sx + (dx * k) / n) / step) * step,
            ny = Math.round((sy + (dy * k) / n) / step) * step;
          if (nx !== x) {
            x = nx;
            quantized.push(x, y);
          }
          if (ny !== y) {
            y = ny;
            quantized.push(x, y);
          }
        }
      }
      if (quantized.length === 2) quantized.push(x, y);
      return [{ points: quantized, color, width, opacity: 1, square: true }];
    }
    default:
      return [{ points, color, width, opacity: 1 }];
  }
}

export function brushStrokePadding(stroke: Pick<Stroke, 'strokeWidth' | 'brush'>) {
  return stroke.brush?.kind === 'neon'
    ? (stroke.strokeWidth + Math.min(14, stroke.strokeWidth * 2)) / 2
    : stroke.brush?.kind === 'pixel'
      ? Math.max(2, stroke.strokeWidth)
      : stroke.strokeWidth / 2;
}
