import {
  boardBounds,
  erasureFrame,
  erasurePolygons,
  rotateObjectPoint,
  objectBounds,
  connectionPathPoints,
  isEdge,
  brushLayers,
  type CanvasObject,
} from '@syncteam/shared';
import { fontStyle, labelConfig, penPath, shapePath, shapeDetailPath } from './canvas-presentation';
import { textColorFor } from './colors';
import { richLabelLayout } from './rich-text-layout';

export type TextLayout = {
  lines: { text: string; width: number }[];
  height: number;
  baselineOffset?: number;
};
export type MeasureLabel = (config: ReturnType<typeof labelConfig>) => TextLayout;
const escape = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
function label(
  o: CanvasObject,
  all: CanvasObject[],
  measure: MeasureLabel,
  lookup: ReadonlyMap<string, CanvasObject>,
) {
  if (!o.text || o.type === 'pen') return '';
  const config = labelConfig(o, all, lookup);
  if (o.textRuns?.length)
    return richLabelLayout(o, all, measure, config, lookup)
      .map((s) => {
        const offset =
          measure({
            ...config,
            text: s.text,
            fontSize: s.fontSize,
            fontStyle: fontStyle(s),
            height: undefined,
          }).baselineOffset ?? 0;
        return `<text x="${s.x}" y="${s.y + s.height / 2 + offset}" dominant-baseline="alphabetic" xml:space="preserve" font-family="Arial, sans-serif" font-size="${s.fontSize}" font-weight="${s.bold ? 'bold' : 'normal'}" font-style="${s.italic ? 'italic' : 'normal'}" fill="${escape(s.color)}" opacity="${o.opacity}">${escape(s.text)}</text>`;
      })
      .join('');
  const layout = measure(config),
    lineHeight = o.fontSize * config.lineHeight;
  const top =
    config.y +
    (config.verticalAlign === 'middle'
      ? (layout.height - layout.lines.length * lineHeight) / 2
      : 0);
  return layout.lines
    .map((line, i) => {
      const x =
        config.x +
        (o.align === 'right'
          ? config.width - line.width
          : o.align === 'center'
            ? (config.width - line.width) / 2
            : 0);
      return `<text x="${x}" y="${top + (i + 0.5) * lineHeight + (layout.baselineOffset ?? 0)}" dominant-baseline="alphabetic" xml:space="preserve" font-family="Arial, sans-serif" font-size="${o.fontSize}" font-weight="${o.bold ? 'bold' : 'normal'}" font-style="${o.italic ? 'italic' : 'normal'}" fill="${escape(textColorFor(o))}" opacity="${o.opacity}">${escape(line.text)}</text>`;
    })
    .join('');
}
function arrowHead(p: number[]) {
  const x = p.at(-2)!,
    y = p.at(-1)!;
  let n = p.length - 4;
  while (n > 0 && p[n] === x && p[n + 1] === y) n -= 2;
  const a = Math.atan2(y - p[n + 1], x - p[n]),
    cos = Math.cos(a),
    sin = Math.sin(a);
  return `M${x} ${y} L${x - 10 * cos + 4 * sin} ${y - 10 * sin - 4 * cos} L${x - 10 * cos - 4 * sin} ${y - 10 * sin + 4 * cos} Z`;
}
export const SVG_PADDING = 40;
export function exportSvg(
  objects: CanvasObject[],
  measure: MeasureLabel,
  images?: ReadonlyMap<string, string>,
  options?: { width?: number; height?: number; background?: 'paper' | 'transparent' },
) {
  const bounds = boardBounds(objects),
    x = bounds.x - SVG_PADDING,
    y = bounds.y - SVG_PADDING,
    w = bounds.w + SVG_PADDING * 2,
    h = bounds.h + SVG_PADDING * 2;
  const lookup = new Map(objects.map((o) => [o.id, o]));
  let body = objects
    .map((o, index) => {
      const stroke = `stroke="${escape(o.stroke)}" stroke-width="${o.strokeWidth}" opacity="${o.opacity}"`;
      const style = `fill="${escape(o.fill)}" ${stroke}`;
      if (isEdge(o.type)) {
        const p = connectionPathPoints(o, objects, lookup);
        const d =
          o.routing === 'curved'
            ? `M${p.slice(0, 2).join(' ')} C${p.slice(2).join(' ')}`
            : `M${p.slice(0, 2).join(' ')} ${p
                .slice(2)
                .reduce<string[]>((a, v, i) => {
                  if (i % 2 === 0) a.push(`L${v} ${p[i + 3]}`);
                  return a;
                }, [])
                .join(' ')}`;
        return `<g data-object-id="${escape(o.id)}" data-opacity="${o.opacity}"><path d="${d}" fill="none" ${stroke} stroke-linecap="round" stroke-linejoin="round"/>${o.type !== 'line' ? `<path d="${arrowHead(p)}" fill="${escape(o.stroke)}" ${stroke} stroke-linejoin="round"/>` : ''}${label(o, objects, measure, lookup)}</g>`;
      }
      let shape = '';
      if (o.type === 'image') {
        const source = images?.get(o.imageId ?? '');
        const backdrop = `fill="${source ? escape(o.fill) : '#f1edf5'}" ${stroke}`;
        shape = `<rect width="${o.w}" height="${o.h}" ${backdrop}/>${source ? `<image width="${o.w}" height="${o.h}" href="${escape(source)}" opacity="${o.opacity}" preserveAspectRatio="none"/>` : ''}`;
      } else if (o.type === 'pen')
        shape = brushLayers(o)
          .map((layer) => {
            const d = layer.square
              ? layer.points.reduce(
                  (s, v, i) => (i % 2 ? s : s + `${i ? ' L' : 'M'}${v} ${layer.points[i + 1]}`),
                  '',
                )
              : penPath(layer.points);
            return `<path data-brush="${o.brush?.kind ?? 'normal'}" d="${d}" fill="none" stroke="${escape(layer.color)}" stroke-width="${layer.width}" opacity="${o.opacity * layer.opacity}" stroke-linecap="${layer.square ? 'square' : 'round'}" stroke-linejoin="${layer.square ? 'miter' : 'round'}"${layer.dash ? ` stroke-dasharray="${layer.dash.join(' ')}"` : ''}/>`;
          })
          .join('');
      else if (o.type === 'ellipse')
        shape = `<ellipse cx="${o.w / 2}" cy="${o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" ${style}/>`;
      else if (o.type === 'diamond')
        shape = `<polygon points="${o.w / 2},0 ${o.w},${o.h / 2} ${o.w / 2},${o.h} 0,${o.h / 2}" ${style} stroke-linejoin="round"/>`;
      else if (o.type === 'triangle')
        shape = `<polygon points="${o.w / 2},0 ${o.w},${o.h} 0,${o.h}" ${style}/>`;
      else if (shapePath(o))
        shape = `<path d="${shapePath(o)}" ${style}/>${shapeDetailPath(o) ? `<path d="${shapeDetailPath(o)}" fill="none" ${stroke}/>` : ''}`;
      else if (o.type !== 'text') {
        const r =
          o.type === 'terminal'
            ? Math.min(o.w, o.h) / 2
            : ['rounded', 'sticky'].includes(o.type)
              ? 8
              : 2;
        shape = `<rect width="${o.w}" height="${o.h}" rx="${r}" ${style}${o.type === 'sticky' ? ` filter="url(#shadow-${index})"` : ''}/>`;
      }
      return `<g data-object-id="${escape(o.id)}" transform="translate(${o.x} ${o.y}) rotate(${o.rotation} ${o.w / 2} ${o.h / 2})" data-opacity="${o.opacity}">${shape}${label(o, objects, measure, lookup)}</g>`;
    })
    .join('');
  const masks = objects
    .map((o, i) => {
      if (!o.erasures || !Object.keys(o.erasures).length) return '';
      const edge = isEdge(o.type),
        f = erasureFrame(o, objects);
      body = body.replace(
        'data-object-id="' + escape(o.id) + '"',
        'data-object-id="' + escape(o.id) + '" mask="url(#erase-' + i + ')"',
      );
      const maskBounds = edge
        ? objectBounds(o, objects)
        : { x: 0, y: 0, w: Math.abs(o.w), h: Math.abs(o.h) };
      const polygons = erasurePolygons(o, objects)
        .map(
          (p) =>
            '<polygon fill="black" points="' +
            p
              .map((v, j) => {
                if (!edge) return v;
                if (o.type === 'connector' || o.fromId || o.toId) return v + (j % 2 ? f.y : f.x);
                const at = j - (j % 2),
                  point = rotateObjectPoint(o, p[at], p[at + 1]);
                return j % 2 ? point.y : point.x;
              })
              .join(' ') +
            '"/>',
        )
        .join('');
      return (
        '<mask id="erase-' +
        i +
        '" maskUnits="userSpaceOnUse" x="' +
        (maskBounds.x - 100) +
        '" y="' +
        (maskBounds.y - 100) +
        '" width="' +
        (Math.max(1, maskBounds.w) + 200) +
        '" height="' +
        (Math.max(1, maskBounds.h) + 200) +
        `"><rect x="${maskBounds.x - 100}" y="${maskBounds.y - 100}" width="${Math.max(1, maskBounds.w) + 200}" height="${Math.max(1, maskBounds.h) + 200}" fill="white"/>` +
        polygons +
        '</mask>'
      );
    })
    .join('');
  const shadows = objects
    .map((o, i) =>
      o.type === 'sticky'
        ? `<filter id="shadow-${i}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="${o.type === 'sticky' ? '#a29870' : '#000000'}" flood-opacity="0.12"/></filter>`
        : '',
    )
    .join('');
  const paper =
    options?.background === 'transparent'
      ? ''
      : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#faf9f6"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${options?.width ?? w}" height="${options?.height ?? h}"><defs>${shadows}${masks}</defs>${paper}${body}</svg>`;
}
