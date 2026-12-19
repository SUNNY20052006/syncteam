import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  readObjects,
  boardBounds,
  objectBounds,
  linePoints,
  connectionPathPoints,
  type CanvasObject,
} from '@syncteam/shared';
import { exportSvg, type MeasureLabel } from '../apps/web/src/svg';
import { labelConfig, penPath } from '../apps/web/src/canvas-presentation';
function object(data: Partial<CanvasObject> = {}) {
  const doc = new Y.Doc();
  addObject(doc, { id: 'object', type: 'rectangle', x: 0, y: 0, ...data });
  const result = readObjects(doc)[0];
  doc.destroy();
  return result;
}
const measure: MeasureLabel = (config) => ({
  lines: config.text.split('\n').map((text) => ({ text, width: text.length * 10 })),
  height: config.height ?? config.text.split('\n').length * config.fontSize * config.lineHeight,
});

describe('canvas bounds and SVG export', () => {
  it('can omit only the thumbnail paper while retaining custom background layers and object colors', () => {
    const background = object({ id: 'background', w: 600, h: 400, fill: '#23785c' });
    const foreground = object({ id: 'foreground', x: 100, y: 100, fill: '#ffffff' });
    const objects = [background, foreground];
    const thumbnail = exportSvg(objects, measure, undefined, {
      width: 360,
      height: 200,
      background: 'transparent',
    });
    expect(thumbnail).not.toContain('fill="#faf9f6"');
    expect(thumbnail).toContain('fill="#23785c"');
    expect(thumbnail).toContain('fill="#ffffff"');
    expect(thumbnail).toContain('data-object-id="background"');
    expect(thumbnail).toContain('data-object-id="foreground"');
    expect(exportSvg(objects, measure)).toContain('fill="#faf9f6"');
  });
  it('fits negative endpoints in every line direction and includes stroke', () => {
    for (const [w, h] of [
      [-300, -100],
      [300, -100],
      [-300, 100],
      [300, 100],
      [0, -100],
      [-300, 0],
    ]) {
      const line = object({ type: 'line', x: 200, y: 50, w, h, strokeWidth: 4 });
      const bounds = objectBounds(line, [line]);
      expect(bounds).toEqual({
        x: Math.min(200, 200 + w) - 2,
        y: Math.min(50, 50 + h) - 2,
        w: Math.abs(w) + 4,
        h: Math.abs(h) + 4,
      });
    }
  });
  it('accounts for rotation of shapes and line endpoints', () => {
    const shape = object({ w: 200, h: 100, rotation: 90, strokeWidth: 0 });
    const bounds = boardBounds([shape]);
    expect(bounds.x).toBeCloseTo(50);
    expect(bounds.y).toBeCloseTo(-50);
    expect(bounds.w).toBeCloseTo(100);
    expect(bounds.h).toBeCloseTo(200);
    const line = object({ type: 'line', w: -200, h: 0, rotation: 90 });
    const points = linePoints(line);
    expect(points[0]).toBeCloseTo(-100);
    expect(points[1]).toBeCloseTo(100);
    expect(points[2]).toBeCloseTo(-100);
    expect(points[3]).toBeCloseTo(-100);
  });
  it('uses live attached endpoints and Bezier controls rather than stale connector coordinates', () => {
    const a = object({ id: 'a', x: -400, y: 200 }),
      b = object({ id: 'b', x: 500, y: -300 });
    const c = object({
      type: 'connector',
      fromId: 'a',
      toId: 'b',
      routing: 'curved',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      text: 'A long connector label',
    });
    const p = connectionPathPoints(c, [a, b, c]);
    expect(p).toHaveLength(8);
    expect(p[0]).toBe(-220);
    expect(p[6]).toBe(500);
    const bounds = boardBounds([a, b, c]);
    expect(bounds.x).toBeLessThan(-400);
    expect(bounds.y).toBeLessThan(-300);
    expect(bounds.x + bounds.w).toBeGreaterThan(680);
  });
  it('exports database, document and input silhouettes as distinct vector paths', () => {
    for (const type of ['database', 'document', 'input'] as const) {
      const svg = exportSvg([object({ type })], measure);
      expect(svg).toMatch(/<path d="M/);
      expect(svg).not.toContain('<rect width="180"');
      if (type === 'database' || type === 'document') expect(svg).toMatch(/<path d="[^"]* C/);
      if (type === 'database') expect(svg).toContain('M0 15 C0 35 180 35 180 15');
    }
  });
  it('preserves connector curvature, arrowheads, labels, styles, and opacity', () => {
    const c = object({
      type: 'connector',
      routing: 'curved',
      w: 300,
      h: 150,
      text: 'yes & <no>',
      bold: true,
      italic: true,
      align: 'right',
      textColor: '#dd1188',
      opacity: 0.35,
    });
    const svg = exportSvg([c], measure);
    expect(svg).toContain('M0 0 C150 0 150 150 300 150');
    expect(svg).toContain('opacity="0.35"');
    expect(svg).toContain('yes &amp; &lt;no&gt;');
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('font-style="italic"');
    expect(svg).toContain('fill="#dd1188"');
    expect(svg).toContain('stroke-linejoin="round"');
  });
  it('uses the supplied canvas-measured wrapping, alignment and vertical layout', () => {
    const o = object({ text: 'wrap this text', w: 140, h: 100, align: 'right', fontSize: 20 });
    const svg = exportSvg([o], (config) => {
      expect(config).toMatchObject({
        width: 116,
        height: 76,
        align: 'right',
        verticalAlign: 'middle',
        lineHeight: 1.4,
      });
      return {
        lines: [
          { text: 'wrap this', width: 80 },
          { text: 'text', width: 35 },
        ],
        height: 76,
      };
    });
    expect(svg).toContain('x="48" y="36"');
    expect(svg).toContain('x="93" y="64"');
    expect(svg).not.toContain('wrap this text</text>');
    expect(
      labelConfig(object({ type: 'connector', bold: true, italic: true, align: 'left' }), []),
    ).toMatchObject({ align: 'left', fontStyle: 'bold italic', height: undefined });
  });
  it('exports smoothed pen paths with object opacity and expands the viewport to negative geometry', () => {
    const pen = object({
      type: 'pen',
      x: -500,
      y: -300,
      w: 200,
      h: 100,
      points: [0, 0, 80, 100, 200, 0],
      opacity: 0.4,
    });
    const path = penPath(pen.points);
    expect(path).toContain(' Q');
    const svg = exportSvg([pen], measure);
    expect(svg).toContain(path);
    expect(svg).toContain('opacity="0.4"');
    const bounds = boardBounds([pen]);
    expect(svg).toContain(
      `viewBox="${bounds.x - 40} ${bounds.y - 40} ${bounds.w + 80} ${bounds.h + 80}"`,
    );
  });
});
