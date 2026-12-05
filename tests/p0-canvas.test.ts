import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  boardBounds,
  CONFLICT_FIELDS,
  fieldConflicts,
  LOCAL_ORIGIN,
  objectsMap,
  patchObject,
  readObjects,
  REMOTE_ORIGIN,
  validateDocument,
} from '@syncteam/shared';
import { anchoredZoom, intersectsViewport } from '../apps/web/src/canvas-viewport';
import { exportSvg } from '../apps/web/src/svg';

function transfer(from: Y.Doc, to: Y.Doc) {
  Y.applyUpdateV2(to, Y.encodeStateAsUpdateV2(from, Y.encodeStateVector(to)), REMOTE_ORIGIN);
}
describe('P0 canvas behavior', () => {
  it('retains conflicting scalar writes on a legacy board and syncs an explicit resolution', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'shape', type: 'rectangle', x: 0, y: 0 });
    transfer(a, b);
    patchObject(a, 'shape', { fill: '#ff0000', x: 20 });
    patchObject(b, 'shape', { fill: '#00ff00', w: 400 });
    transfer(a, b);
    transfer(b, a);
    expect(readObjects(a)).toEqual(readObjects(b));
    expect(readObjects(a)[0]).toMatchObject({ x: 20, w: 400 });
    const expected = [{ field: 'fill', values: ['#00ff00', '#ff0000'] }];
    expect(fieldConflicts(a, 'shape')).toEqual(expected);
    expect(fieldConflicts(b, 'shape')).toEqual(expected);
    patchObject(a, 'shape', { fill: '#00ff00' });
    transfer(a, b);
    expect(fieldConflicts(a, 'shape')).toEqual([]);
    expect(fieldConflicts(b, 'shape')).toEqual([]);
    expect(readObjects(b)[0].fill).toBe('#00ff00');
    validateDocument(b);
    a.destroy();
    b.destroy();
  });
  it('keeps an unseen replacement from the same writer when an older choice is superseded', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'shape', type: 'rectangle', x: 0, y: 0 });
    patchObject(a, 'shape', { fill: '#111111' });
    transfer(a, b);
    patchObject(a, 'shape', { fill: '#222222' });
    patchObject(b, 'shape', { fill: '#333333' });
    transfer(b, a);
    transfer(a, b);
    expect(fieldConflicts(a, 'shape')).toEqual([{ field: 'fill', values: ['#222222', '#333333'] }]);
    expect(fieldConflicts(a, 'shape')).toEqual(fieldConflicts(b, 'shape'));
    a.destroy();
    b.destroy();
  });
  it('undoes a local conflict resolution without erasing another replica’s alternatives', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'shape', type: 'rectangle', x: 0, y: 0 });
    transfer(a, b);
    patchObject(a, 'shape', { fill: '#111111' });
    patchObject(b, 'shape', { fill: '#222222' });
    transfer(a, b);
    transfer(b, a);
    const undo = new Y.UndoManager([objectsMap(a), a.getMap(CONFLICT_FIELDS)], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    patchObject(a, 'shape', { fill: '#111111' });
    expect(fieldConflicts(a, 'shape')).toEqual([]);
    undo.undo();
    transfer(a, b);
    expect(fieldConflicts(b, 'shape')).toEqual([{ field: 'fill', values: ['#111111', '#222222'] }]);
    undo.destroy();
    a.destroy();
    b.destroy();
  });
  it('rejects invalid scalar choice payloads', () => {
    const doc = new Y.Doc();
    doc.getMap(CONFLICT_FIELDS).set(JSON.stringify(['shape', 'fill', 5]), '<not a color>');
    expect(() => validateDocument(doc)).toThrow('Invalid field choice');
    doc.destroy();
  });
  it('exports a backwards standalone arrow with a vector head and valid bounds', () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'arrow', type: 'arrow', x: 200, y: 100, w: -150, h: -60 });
    validateDocument(doc);
    const all = readObjects(doc),
      bounds = boardBounds(all);
    expect(bounds.x).toBeLessThan(50);
    expect(bounds.x + bounds.w).toBeGreaterThan(200);
    const svg = exportSvg(all, () => ({ lines: [], height: 0 }));
    expect(svg).toContain('M200 100 L50 40');
    expect(svg.match(/<path /g)).toHaveLength(2);
    doc.destroy();
  });
  it('keeps the pinched world point fixed while moving the midpoint and clamps zoom', () => {
    const start = { x: 100, y: 80 },
      end = { x: 140, y: 95 },
      view = { x: 20, y: 30, scale: 2 };
    const after = anchoredZoom(view, start, end, 9);
    expect(after.scale).toBe(4);
    expect((start.x - view.x) / view.scale).toBe((end.x - after.x) / after.scale);
    expect((start.y - view.y) / view.scale).toBe((end.y - after.y) / after.scale);
    expect(anchoredZoom(view, start, end, 0.001).scale).toBe(0.1);
    expect(
      intersectsViewport(
        { x: -10, y: 0, w: 30, h: 5 },
        { x: 0, y: 0, scale: 1 },
        { w: 100, h: 80 },
      ),
    ).toBe(true);
    expect(
      intersectsViewport(
        { x: -50, y: 0, w: 30, h: 5 },
        { x: 0, y: 0, scale: 1 },
        { w: 100, h: 80 },
      ),
    ).toBe(false);
  });
});
