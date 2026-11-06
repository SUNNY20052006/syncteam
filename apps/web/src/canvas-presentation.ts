import {
  connectionPathPoints,
  linePoints,
  penControlPoints,
  type CanvasObject,
} from '@syncteam/shared';

export function labelConfig(o: CanvasObject, all: CanvasObject[]) {
  const edge = o.type === 'connector' || o.type === 'line';
  const p = edge ? (o.type === 'connector' ? connectionPathPoints(o, all) : linePoints(o)) : [];
  return {
    x: edge ? (p[0] + p.at(-2)!) / 2 - 70 : 12,
    y: edge ? (p[1] + p.at(-1)!) / 2 - 24 : 12,
    width: edge ? 140 : Math.max(1, o.w - 24),
    height: edge ? undefined : Math.max(1, o.h - 24),
    text: o.text,
    fontFamily: 'Arial, sans-serif',
    fontSize: o.fontSize,
    fontStyle:
      [o.bold ? 'bold' : '', o.italic ? 'italic' : ''].filter(Boolean).join(' ') || 'normal',
    align: o.align,
    verticalAlign: edge || o.type === 'sticky' || o.type === 'text' ? 'top' : 'middle',
    lineHeight: 1.4,
  };
}
export function shapePath(o: CanvasObject) {
  const { w, h } = o;
  if (o.type === 'database')
    return `M0 15 C0 -5 ${w} -5 ${w} 15 L${w} ${h - 15} C${w} ${h + 5} 0 ${h + 5} 0 ${h - 15} Z`;
  if (o.type === 'document')
    return `M0 0 L${w} 0 L${w} ${h - 15} C${w * 0.5} ${h - 35} ${w * 0.5} ${h + 15} 0 ${h - 5} Z`;
  if (o.type === 'input') return `M${w * 0.16} 0 L${w} 0 L${w * 0.84} ${h} L0 ${h} Z`;
  return '';
}
export function shapeDetailPath(o: CanvasObject) {
  return o.type === 'database' ? `M0 15 C0 35 ${o.w} 35 ${o.w} 15` : '';
}
export function penPath(points: number[]) {
  if (!points.length) return '';
  let d = `M${points[0]} ${points[1]}`;
  const controls = penControlPoints(points);
  if (points.length <= 4 || !controls.length) {
    for (let i = 2; i < points.length; i += 2) d += ` L${points[i]} ${points[i + 1]}`;
    return d;
  }
  d += ` Q${controls.slice(0, 4).join(' ')}`;
  let n = 4;
  while (n < controls.length - 2) {
    d += ` C${controls.slice(n, n + 6).join(' ')}`;
    n += 6;
  }
  return `${d} Q${controls.slice(-2).join(' ')} ${points.slice(-2).join(' ')}`;
}
