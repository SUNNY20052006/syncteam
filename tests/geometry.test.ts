import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  anchorPoint,
  connectorPoints,
  deleteObjects,
  readObjects,
  simplify,
  frames,
  FrameAssembler,
  Frame,
  MAX_FRAME,
  validateDocument,
} from '@syncteam/shared';
describe('canvas geometry and wire protocol', () => {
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
