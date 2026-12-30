import { it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  eraseSweep,
  readObjects,
  erasurePolygons,
  validateDocument,
  objectsMap,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  restoreCanvasObjects,
  erasureFrame,
} from '@syncteam/shared';
import { exportSvg } from '../apps/web/src/svg';
const point = { x: 50, y: 50 };
function drawing() {
  const doc = new Y.Doc();
  addObject(doc, { id: 'shape', type: 'ellipse', x: 10, y: 10, w: 100, h: 100 });
  return doc;
}
it('cuts a continuous square sweep without deleting artwork or changing its style', () => {
  const d = drawing();
  eraseSweep(d, readObjects(d), point, { x: 90, y: 50 }, 20);
  validateDocument(d);
  const o = readObjects(d)[0];
  expect(o.type).toBe('ellipse');
  expect(o.fill).toBe('#7edcb5');
  const p = erasurePolygons(o, [o])[0];
  expect(Math.min(...p.filter((_, i) => i % 2 === 0))).toBe(30);
  expect(Math.max(...p.filter((_, i) => i % 2 === 0))).toBe(90);
  const svg = exportSvg([o], () => ({ lines: [], height: 0 }));
  expect(svg).toContain('<ellipse');
  expect(svg).toContain('<mask');
  expect(svg).toContain('<polygon fill="black"');
  d.destroy();
});
it('keeps cuts attached to rotated and resized objects, and ignores distant objects', () => {
  const d = drawing();
  objectsMap(d).get('shape')!.set('rotation', 90);
  eraseSweep(d, readObjects(d), point, point, 20);
  const o = readObjects(d)[0],
    p = erasurePolygons(o, [o])[0];
  const resized = { ...o, w: 200, h: 200 };
  expect(erasurePolygons(resized, [resized])[0]).toEqual(p.map((v) => v * 2));
  expect(eraseSweep(d, readObjects(d), { x: 1000, y: 1000 }, { x: 1100, y: 1000 }, 10)).toBe(false);
  d.destroy();
});
it('merges simultaneous erasers and only undoes the local cut', () => {
  const a = drawing(),
    b = new Y.Doc();
  Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a), REMOTE_ORIGIN);
  const undo = new Y.UndoManager(objectsMap(a), { trackedOrigins: new Set([LOCAL_ORIGIN]) });
  eraseSweep(a, readObjects(a), point, point, 8);
  eraseSweep(b, readObjects(b), { x: 70, y: 70 }, { x: 70, y: 70 }, 8);
  Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(b), REMOTE_ORIGIN);
  Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a), REMOTE_ORIGIN);
  expect(readObjects(a)).toEqual(readObjects(b));
  expect(Object.keys(readObjects(a)[0].erasures!)).toHaveLength(2);
  undo.undo();
  expect(Object.keys(readObjects(a)[0].erasures!)).toHaveLength(1);
  validateDocument(a);
  a.destroy();
  b.destroy();
});
it('honors writable-object boundaries and rejects malformed masks', () => {
  const d = drawing();
  expect(eraseSweep(d, readObjects(d), point, point, 20, () => false)).toBe(false);
  objectsMap(d)
    .get('shape')!
    .set('erasures', new Y.Map([['bad', [NaN, 0, 1, 0, 1, 1, 0, 1]]]));
  expect(() => validateDocument(d)).toThrow('Invalid eraser mask');
  d.destroy();
});
it('restores eraser masks with canvas history and preserves them through copies', () => {
  const d = drawing(),
    before = readObjects(d);
  eraseSweep(d, readObjects(d), point, point, 20);
  const after = readObjects(d);
  restoreCanvasObjects(d, before);
  expect(readObjects(d)[0].erasures).toBeUndefined();
  validateDocument(d);
  restoreCanvasObjects(d, after);
  expect(readObjects(d)[0].erasures).toEqual(after[0].erasures);
  validateDocument(d);
  const copy = new Y.Doc();
  addObject(copy, { ...after[0], id: 'copy' });
  expect(readObjects(copy)[0].erasures).toEqual(after[0].erasures);
  validateDocument(copy);
  d.destroy();
  copy.destroy();
});
it('erases backwards and rotated lines in their correct local frame and SVG coordinates', () => {
  const d = new Y.Doc();
  addObject(d, { id: 'line', type: 'line', x: 100, y: 100, w: -80, h: -60, rotation: 35 });
  eraseSweep(d, readObjects(d), { x: 60, y: 70 }, { x: 60, y: 70 }, 10);
  const [o] = readObjects(d);
  expect(erasureFrame(o, [o]).w).toBe(-80);
  validateDocument(d);
  const svg = exportSvg([o], () => ({ lines: [], height: 0 }));
  const points = svg
    .match(/polygon fill="black" points="([^"]+)"/)![1]
    .split(' ')
    .map(Number);
  expect(Math.min(...points.filter((_, i) => i % 2 === 0))).toBeCloseTo(55);
  expect(Math.max(...points.filter((_, i) => i % 2 === 0))).toBeCloseTo(65);
  expect(Math.min(...points.filter((_, i) => i % 2 === 1))).toBeCloseTo(65);
  d.destroy();
});
