import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  appendPenPoints,
  patchObject,
  formatText,
  editText,
  readObjects,
  objectsMap,
  validateDocument,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  objectBounds,
} from '@syncteam/shared';
import { arrangeSelection, layeredLayout } from '../apps/web/src/canvas-selection';
import { prepareBatch } from '../apps/sync/src/validation';
import { ValidationPool } from '../apps/sync/src/validation-pool';
function changes(doc: Y.Doc, work: () => void) {
  const updates: Uint8Array[] = [];
  const capture = (u: Uint8Array) => updates.push(u);
  doc.on('updateV2', capture);
  try {
    work();
    return Y.mergeUpdatesV2(updates);
  } finally {
    doc.off('updateV2', capture);
  }
}
function clone(doc: Y.Doc) {
  const next = new Y.Doc();
  Y.applyUpdateV2(next, Y.encodeStateAsUpdateV2(doc));
  return next;
}
describe('remaining canvas features and staged validation', () => {
  it('keeps deterministic cycle breaking and lays out long dependency chains', () => {
    const doc = new Y.Doc();
    try {
      for (const id of ['a', 'b', 'c', 'd', 's'])
        addObject(doc, { id, type: 'rectangle', x: 0, y: 0, w: 40, h: 40, strokeWidth: 0 });
      for (const [fromId, toId] of [
        ['s', 'a'],
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
        ['a', 'd'],
      ])
        addObject(doc, { id: fromId + toId, type: 'arrow', x: 0, y: 0, fromId, toId });
      expect(layeredLayout(readObjects(doc), ['a', 'b', 'c', 'd', 's'])).toEqual([
        { id: 's', x: 0, y: 0 },
        { id: 'a', x: 136, y: 0 },
        { id: 'b', x: 272, y: 0 },
        { id: 'd', x: 272, y: 84 },
        { id: 'c', x: 408, y: 0 },
      ]);
      const base = readObjects(doc)[0];
      const nodes = Array.from({ length: 1000 }, (_, i) => ({ ...base, id: `node-${i}` }));
      const edges = nodes.slice(1).map((node, i) => ({
        ...base,
        id: `edge-${i}`,
        type: 'arrow' as const,
        fromId: nodes[i].id,
        toId: node.id,
      }));
      expect(
        layeredLayout(
          [...nodes, ...edges],
          nodes.map((o) => o.id),
        ),
      ).toEqual(nodes.map((node, i) => ({ id: node.id, x: 136 * i, y: 0 })));
    } finally {
      doc.destroy();
    }
  });
  it('aligns rotated group bounds as units and distributes without breaking attached edges', () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'a', type: 'rectangle', x: 0, y: 0, w: 40, h: 40 });
    addObject(doc, {
      id: 'b',
      type: 'rectangle',
      x: 120,
      y: 80,
      w: 20,
      h: 20,
      rotation: 35,
      groupId: 'g',
    });
    addObject(doc, { id: 'c', type: 'rectangle', x: 150, y: 90, w: 20, h: 20, groupId: 'g' });
    addObject(doc, { id: 'd', type: 'rectangle', x: 300, y: 0, w: 40, h: 40 });
    addObject(doc, { id: 'edge', type: 'arrow', x: 0, y: 0, fromId: 'a', toId: 'b' });
    const all = readObjects(doc),
      patches = arrangeSelection(
        all,
        all.map((o) => o.id),
        'horizontal',
      );
    expect(patches.has('edge')).toBe(false);
    expect(patches.get('c')!.x - patches.get('b')!.x).toBe(30);
    for (const [id, patch] of patches) patchObject(doc, id, patch);
    const aligned = arrangeSelection(readObjects(doc), ['a', 'b', 'd'], 'top');
    for (const [id, patch] of aligned) patchObject(doc, id, patch);
    const result = readObjects(doc),
      a = result.find((o) => o.id === 'a')!,
      b = result.find((o) => o.id === 'b')!,
      c = result.find((o) => o.id === 'c')!;
    expect(Math.min(objectBounds(b, result).y, objectBounds(c, result).y)).toBeCloseTo(
      objectBounds(a, result).y,
      6,
    );
    validateDocument(doc);
    doc.destroy();
  });
  it('preserves character-level edits, ranged styles, local undo, and imported style runs', () => {
    const a = new Y.Doc();
    addObject(a, { id: 'text', type: 'text', x: 0, y: 0, text: 'Hello team' });
    const b = clone(a);
    const undo = new Y.UndoManager(objectsMap(a), { trackedOrigins: new Set([LOCAL_ORIGIN]) });
    formatText(a, 'text', 0, 5, { bold: true, color: '#cc0077' });
    const bold = Y.encodeStateAsUpdateV2(a);
    editText(b, 'text', 'Hello team!');
    Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(b), REMOTE_ORIGIN);
    Y.applyUpdateV2(b, bold, REMOTE_ORIGIN);
    expect(readObjects(a)).toEqual(readObjects(b));
    expect(readObjects(a)[0].textRuns?.[0]).toMatchObject({
      text: 'Hello',
      bold: true,
      color: '#cc0077',
    });
    undo.undo();
    expect(readObjects(a)[0].text).toBe('Hello team!');
    expect(readObjects(a)[0].textRuns).toBeUndefined();
    const imported = new Y.Doc();
    addObject(imported, { ...readObjects(b)[0], id: 'copy' });
    expect(readObjects(imported)[0].textRuns).toEqual(readObjects(b)[0].textRuns);
    validateDocument(a);
    validateDocument(b);
    validateDocument(imported);
    undo.destroy();
    a.destroy();
    b.destroy();
    imported.destroy();
  });
  it('streams appended stroke points with far smaller updates than whole-array replacement', () => {
    const streamed = new Y.Doc(),
      legacy = new Y.Doc();
    addObject(streamed, { id: 'pen', type: 'pen', x: 0, y: 0, points: [0, 0] });
    Y.applyUpdateV2(legacy, Y.encodeStateAsUpdateV2(streamed));
    objectsMap(legacy).get('pen')!.set('points', [0, 0]);
    let efficient = 0,
      replaced = 0;
    const points = [0, 0];
    for (let i = 1; i <= 500; i++) {
      points.push(i, i % 20);
      efficient += changes(streamed, () => appendPenPoints(streamed, 'pen', [i, i % 20])).length;
      replaced += changes(legacy, () =>
        objectsMap(legacy)
          .get('pen')!
          .set('points', [...points]),
      ).length;
    }
    expect(readObjects(streamed)[0].points).toEqual(points);
    expect(efficient).toBeLessThan(replaced / 10);
    validateDocument(streamed);
    streamed.destroy();
    legacy.destroy();
  });
  it('matches full validation across 1,200 mixed valid and hostile batches', async () => {
    const committed = new Y.Doc();
    for (let i = 0; i < 12; i++)
      addObject(committed, { id: `o${i}`, type: 'rectangle', x: i * 30, y: 0, text: 'Text' });
    let seed = 123456789;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 1200; i++) {
      const editor = clone(committed),
        id = `o${random() % 12}`;
      const update = changes(editor, () => {
        const object = objectsMap(editor).get(id)!;
        switch (i % 12) {
          case 0:
            object.set('opacity', 2);
            break;
          case 1:
            object.set('points', [Number.NaN, 0]);
            break;
          case 2:
            object.get('text').insertEmbed(0, { hostile: true });
            break;
          case 3:
            object.get('text').format(0, 1, { link: 'javascript:bad' });
            break;
          case 4:
            editor.getMap('unknown-root').set('bad', true);
            break;
          case 5:
            object.set('bold', 'yes');
            break;
          case 6:
            object.set('points', Y.Array.from([0, 1, 2]));
            break;
          case 7:
            formatText(editor, id, 0, 1, { italic: true, fontSize: 20 });
            break;
          case 8:
            editText(editor, id, `Word ${i}`);
            break;
          default:
            patchObject(editor, id, { x: random() % 1000, y: random() % 1000 });
        }
      });
      const input = {
        state: Y.encodeStateAsUpdateV2(committed),
        updates: [{ payload: update, offline: i % 2 === 0 }],
        incremental: false,
      };
      const full = prepareBatch(input),
        fast = prepareBatch({ ...input, incremental: true });
      expect(fast.accepted, `batch ${i}`).toEqual(full.accepted);
      expect(fast.rejected, `batch ${i}`).toEqual(full.rejected);
      if (full.accepted.length) Y.applyUpdateV2(committed, fast.update);
      validateDocument(committed);
      editor.destroy();
      if (i % 20 === 0) await new Promise((done) => setTimeout(done, 0));
    }
    committed.destroy();
  });
  it('validates dependent and duplicate updates and isolates invalid senders in worker threads', async () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'base', type: 'rectangle', x: 0, y: 0 });
    const writer = clone(doc);
    const first = changes(writer, () =>
      addObject(writer, { id: 'later', type: 'text', x: 4, y: 8, text: 'Later' }),
    );
    const second = changes(writer, () => editText(writer, 'later', 'Later changed'));
    const bad = clone(doc),
      invalid = changes(bad, () => objectsMap(bad).get('base')!.set('opacity', 3));
    const pool = new ValidationPool(1);
    try {
      const incomplete = await pool.run({
        state: Y.encodeStateAsUpdateV2(doc),
        updates: [{ payload: second, offline: true }],
        incremental: true,
      });
      expect(incomplete.accepted).toEqual([]);
      expect(incomplete.rejected).toEqual([0]);
      const result = await pool.run({
        state: Y.encodeStateAsUpdateV2(doc),
        updates: [
          { payload: second, offline: true },
          { payload: invalid, offline: false },
          { payload: first, offline: false },
          { payload: first, offline: false },
        ],
        incremental: true,
      });
      expect(result.rejected).toEqual([1]);
      expect(result.accepted).toEqual([0, 2, 3]);
      Y.applyUpdateV2(doc, result.update);
      expect(readObjects(doc).find((o) => o.id === 'later')?.text).toBe('Later changed');
      validateDocument(doc);
    } finally {
      await pool.close();
      doc.destroy();
      writer.destroy();
      bad.destroy();
    }
  });
});
