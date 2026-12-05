import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  anchorPoint,
  connectorPoints,
  connectionPathPoints,
  deleteObjects,
  patchObject,
  setEdgeEndpoints,
  objectBounds,
  objectsMap,
  LOCAL_ORIGIN,
  readObjects,
  simplify,
  frames,
  FrameAssembler,
  Frame,
  MAX_FRAME,
  validateDocument,
  formatText,
} from '@syncteam/shared';
describe('canvas geometry and wire protocol', () => {
  it('retains rich Unicode text and orphaned objects while deduplicating stale display order', () => {
    const doc = new Y.Doc();
    try {
      addObject(doc, { id: 'a', type: 'text', x: 0, y: 0, text: 'Hello 👋\n世界' });
      addObject(doc, { id: 'b', type: 'rectangle', x: 1, y: 2 });
      addObject(doc, { id: 'c', type: 'pen', x: 3, y: 4, points: [0, 0, 10, 20] });
      formatText(doc, 'a', 6, 2, { bold: true, color: '#112233' });
      const order = doc.getArray<string>('order');
      order.delete(0, order.length);
      order.push(['c', 'a', 'c', 'deleted']);
      const objects = readObjects(doc);
      expect(objects.map((o) => o.id)).toEqual(['c', 'a', 'b']);
      expect(objects[0].points).toEqual([0, 0, 10, 20]);
      expect(objects[1].text).toBe('Hello 👋\n世界');
      expect(objects[1].textRuns?.map((r) => r.text).join('')).toBe(objects[1].text);
      expect(objects[1].textRuns?.find((r) => r.bold)).toMatchObject({
        text: '👋',
        color: '#112233',
      });
    } finally {
      doc.destroy();
    }
  });
  it('rotates anchors around the node center', () => {
    const p = anchorPoint({ x: 10, y: 20, w: 100, h: 60, rotation: 90 }, 'right');
    expect(p.x).toBeCloseTo(60);
    expect(p.y).toBeCloseTo(100);
  });
  it('keeps a connector visible when its endpoint is deleted', () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'a', type: 'rectangle', x: 0, y: 0, w: 100, h: 100 });
    addObject(doc, { id: 'b', type: 'ellipse', x: 300, y: 0, w: 100, h: 100 });
    addObject(doc, {
      id: 'c',
      type: 'connector',
      x: 100,
      y: 50,
      w: 200,
      h: 0,
      fromId: 'a',
      toId: 'b',
      fromAnchor: 'right',
      toAnchor: 'left',
    });
    const before = connectorPoints(
      readObjects(doc).find((o) => o.id === 'c')!,
      readObjects(doc),
    );
    deleteObjects(doc, ['a', 'b']);
    const after = readObjects(doc);
    expect(after).toHaveLength(1);
    expect(connectorPoints(after[0], after)).toEqual(before);
    expect(after[0].fromId).toBeUndefined();
    expect(after[0].toId).toBeUndefined();
    doc.destroy();
  });
  it.each(['line', 'arrow'] as const)(
    'follows moved shapes and preserves the last endpoint after deleting a %s target',
    (type) => {
      const doc = new Y.Doc();
      addObject(doc, { id: 'a', type: 'rectangle', x: 0, y: 0, w: 100, h: 80 });
      addObject(doc, { id: 'b', type: 'triangle', x: 300, y: 100, w: 80, h: 120 });
      addObject(doc, { id: 'edge', type, x: 100, y: 40 });
      setEdgeEndpoints(
        doc,
        'edge',
        { x: 100, y: 40, target: { id: 'a', anchor: 'right' } },
        {
          x: 320,
          y: 160,
          target: { id: 'b', anchor: 'left' },
        },
      );
      patchObject(doc, 'a', { y: 50 });
      patchObject(doc, 'b', { x: 350, w: 120 });
      const points = () => {
        const all = readObjects(doc);
        return connectionPathPoints(all.at(-1)!, all);
      };
      expect(points()).toEqual([100, 90, 380, 160]);
      const all = readObjects(doc);
      expect(objectBounds(all.at(-1)!, all).w).toBeGreaterThan(280);
      const undo = new Y.UndoManager([objectsMap(doc), doc.getArray('order')], {
        trackedOrigins: new Set([LOCAL_ORIGIN]),
      });
      deleteObjects(doc, ['b']);
      expect(points()).toEqual([100, 90, 380, 160]);
      expect(readObjects(doc).at(-1)!.toId).toBeUndefined();
      undo.undo();
      expect(readObjects(doc).at(-1)!.toId).toBe('b');
      patchObject(doc, 'b', { x: 370 });
      expect(points()).toEqual([100, 90, 400, 160]);
      undo.destroy();
      doc.destroy();
    },
  );
  it('simplifies a straight stroke without discarding its endpoints', () => {
    expect(simplify([0, 0, 10, 0.1, 20, -0.1, 30, 0], 1)).toEqual([0, 0, 30, 0]);
  });
  it('splits large offline catch-ups into bounded frames and reassembles them', () => {
    const payload = new Uint8Array(MAX_FRAME * 3 + 123);
    for (let i = 0; i < payload.length; i++) payload[i] = i % 251;
    const parts = frames(Frame.Update, payload, 73),
      assembler = new FrameAssembler();
    expect(parts.length).toBe(4);
    let result;
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(MAX_FRAME);
      result = assembler.accept(part);
    }
    expect(result?.id).toBe(73);
    expect(Buffer.from(result!.payload).equals(Buffer.from(payload))).toBe(true);
  });
  it('rejects out-of-order chunks instead of allocating unbounded buffers', () => {
    const parts = frames(Frame.Update, new Uint8Array(MAX_FRAME * 2));
    expect(() => new FrameAssembler().accept(parts[1])).toThrow();
  });
  it('rejects invalid canvas geometry', () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'bad', type: 'rectangle', x: Infinity, y: 0 });
    expect(() => validateDocument(doc)).toThrow('geometry');
    doc.destroy();
  });
});
