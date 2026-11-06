import { boardBounds, connectionPathPoints, linePoints, type CanvasObject } from '@syncteam/shared';
import { labelConfig, penPath, shapePath, shapeDetailPath } from './canvas-presentation';
import { textColorFor } from './colors';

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
function label(o: CanvasObject, all: CanvasObject[], measure: MeasureLabel) {
  if (!o.text || o.type === 'pen') return '';
  const config = labelConfig(o, all),
    layout = measure(config),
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
export function exportSvg(objects: CanvasObject[], measure: MeasureLabel) {
  const bounds = boardBounds(objects),
    x = bounds.x - 40,
    y = bounds.y - 40,
    w = bounds.w + 80,
    h = bounds.h + 80;
  const body = objects
    .map((o, index) => {
      const stroke = `stroke="${escape(o.stroke)}" stroke-width="${o.strokeWidth}" opacity="${o.opacity}"`;
      const style = `fill="${escape(o.fill)}" ${stroke}`;
      if (o.type === 'connector' || o.type === 'line') {
        const p = o.type === 'connector' ? connectionPathPoints(o, objects) : linePoints(o);
        const d =
          o.type === 'connector' && o.routing === 'curved'
            ? `M${p.slice(0, 2).join(' ')} C${p.slice(2).join(' ')}`
            : `M${p.slice(0, 2).join(' ')} ${p
                .slice(2)
                .reduce<string[]>((a, v, i) => {
                  if (i % 2 === 0) a.push(`L${v} ${p[i + 3]}`);
                  return a;
                }, [])
                .join(' ')}`;
        return `<g data-object-id="${escape(o.id)}" data-opacity="${o.opacity}"><path d="${d}" fill="none" ${stroke} stroke-linecap="round" stroke-linejoin="round"/>${o.type === 'connector' ? `<path d="${arrowHead(p)}" fill="${escape(o.stroke)}" ${stroke} stroke-linejoin="round"/>` : ''}${label(o, objects, measure)}</g>`;
      }
      let shape = '';
      if (o.type === 'pen')
        shape = `<path d="${penPath(o.points)}" fill="none" ${stroke} stroke-linecap="round" stroke-linejoin="round"/>`;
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
        shape = `<rect width="${o.w}" height="${o.h}" rx="${r}" ${style} filter="url(#shadow-${index})"/>`;
      }
      return `<g data-object-id="${escape(o.id)}" transform="translate(${o.x} ${o.y}) rotate(${o.rotation} ${o.w / 2} ${o.h / 2})" data-opacity="${o.opacity}">${shape}${label(o, objects, measure)}</g>`;
    })
    .join('');
  const shadows = objects
    .map((o, i) =>
      ['rectangle', 'rounded', 'terminal', 'sticky'].includes(o.type)
        ? `<filter id="shadow-${i}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="${o.type === 'sticky' ? '#a29870' : '#000000'}" flood-opacity="0.12"/></filter>`
        : '',
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"><defs>${shadows}</defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#faf9f6"/>${body}</svg>`;
}
