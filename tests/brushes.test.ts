import { describe, it, expect } from 'vitest';
import { creditedArtwork } from '../apps/web/src/creation-credits';
import * as Y from 'yjs';
import {
  addObject,
  readObjects,
  validateDocument,
  objectBounds,
  brushLayers,
  brushStyleSchema,
  BRUSH_KINDS,
} from '@syncteam/shared';
import { exportSvg } from '../apps/web/src/svg';
import { parseClipboardObjects } from '../apps/web/src/canvas-transfer';

function stroke(kind: (typeof BRUSH_KINDS)[number]) {
  const doc = new Y.Doc();
  addObject(doc, {
    id: 'brush',
    type: 'pen',
    x: 30,
    y: 40,
    w: 180,
    h: 80,
    points: [0, 10, 20, 40, 60, 0, 110, 80, 180, 20],
    stroke: '#28664f',
    strokeWidth: 8,
    brush: { v: 1, kind },
  });
  return doc;
}
describe('versioned playful brushes', () => {
  it('exports creator attribution without changing the saved artwork', () => {
    const doc = stroke('chalk'),
      objects = readObjects(doc),
      copy = creditedArtwork(objects, [
        {
          id: 'credit',
          kind: 'remix',
          creatorId: 'artist',
          creatorName: 'Original artist',
          name: 'Original artwork',
        },
      ]);
    expect(copy).toHaveLength(2);
    expect(copy[1].text).toContain('Original artist');
    expect(readObjects(doc)).toEqual(objects);
    doc.destroy();
  });
  it('renders the pixel pen as bounded orthogonal steps', () => {
    const layers = brushLayers({
        points: [0, 0, 45, 31, 80, 70],
        stroke: '#171715',
        strokeWidth: 4,
        brush: { v: 1, kind: 'pixel' },
      }),
      p = layers[0].points;
    expect(p.length).toBeLessThanOrEqual(16388);
    for (let i = 2; i < p.length; i += 2)
      expect(p[i] === p[i - 2] || p[i + 1] === p[i - 1]).toBe(true);
  });
  it.each(BRUSH_KINDS)(
    'retains %s styling through Yjs replay, clipboard and SVG export',
    (kind) => {
      const doc = stroke(kind),
        copy = new Y.Doc();
      validateDocument(doc);
      Y.applyUpdateV2(copy, Y.encodeStateAsUpdateV2(doc));
      const objects = readObjects(copy);
      expect(objects).toEqual(readObjects(doc));
      expect(
        parseClipboardObjects(JSON.stringify({ format: 'syncteam-clipboard', objects }))?.objects[0]
          .brush,
      ).toEqual({ v: 1, kind });
      const svg = exportSvg(objects, () => ({ lines: [], height: 10 }));
      expect(svg).toContain(`data-brush="${kind}"`);
      if (kind === 'chalk') expect(svg).toContain('stroke-dasharray');
      if (kind === 'neon') expect(svg.match(/data-brush="neon"/g)).toHaveLength(4);
      if (kind === 'rainbow')
        expect(new Set(brushLayers(objects[0]).map((l) => l.color)).size).toBeGreaterThan(4);
      if (kind === 'pixel') expect(svg).toContain('stroke-linecap="square"');
      copy.destroy();
      doc.destroy();
    },
  );
  it('rejects unsupported versions and applying a brush to a non-pen object', () => {
    expect(brushStyleSchema.safeParse({ v: 2, kind: 'neon' }).success).toBe(false);
    expect(brushStyleSchema.safeParse({ v: 1, kind: 'neon', html: 'no' }).success).toBe(false);
    const doc = stroke('chalk');
    doc.getMap<Y.Map<unknown>>('objects').get('brush')!.set('type', 'rectangle');
    expect(() => validateDocument(doc)).toThrow('Invalid brush');
    doc.destroy();
  });
  it('keeps all input vertices while bounding rainbow rendering and neon bounds', () => {
    const doc = stroke('rainbow'),
      o = readObjects(doc)[0],
      layers = brushLayers(o);
    expect(layers.length).toBeLessThanOrEqual(32);
    for (let i = 0; i < o.points.length; i += 2)
      expect(
        layers.some((l) =>
          l.points.some(
            (x, j) => j % 2 === 0 && x === o.points[i] && l.points[j + 1] === o.points[i + 1],
          ),
        ),
      ).toBe(true);
    const normal = objectBounds({ ...o, brush: undefined }, [o]);
    const neon = objectBounds({ ...o, brush: { v: 1, kind: 'neon' } }, [o]);
    expect(neon.x).toBeLessThan(normal.x);
    expect(neon.w).toBeGreaterThan(normal.w);
    expect(neon.w - normal.w).toBeLessThanOrEqual(14.001);
    doc.destroy();
  });
});
