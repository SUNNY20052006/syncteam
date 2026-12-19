import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  LOCAL_ORIGIN,
  moveObjectsOneLayer,
  patchObject,
  readObjects,
  REMOTE_ORIGIN,
  validateDocument,
} from '@syncteam/shared';

function board(ids = ['bottom', 'middle', 'top']) {
  const doc = new Y.Doc();
  for (const id of ids) addObject(doc, { id, type: 'rectangle', x: 100, y: 100 });
  return doc;
}
const stack = (doc: Y.Doc) => readObjects(doc).map((object) => object.id);
const move = (doc: Y.Doc, ids: string[], forward: boolean) =>
  moveObjectsOneLayer(doc, new Set(ids), forward);

describe('single-layer stacking', () => {
  it.each([true, false])('moves only one layer per click (forward=%s)', (forward) => {
    const doc = board();
    const id = forward ? 'bottom' : 'top';
    expect(move(doc, [id], forward)).toBe(true);
    expect(stack(doc)).toEqual(forward ? ['middle', 'bottom', 'top'] : ['bottom', 'top', 'middle']);
    expect(move(doc, [id], forward)).toBe(true);
    expect(stack(doc)).toEqual(forward ? ['middle', 'top', 'bottom'] : ['top', 'bottom', 'middle']);
    doc.destroy();
  });
  it('does not emit updates for empty selections, missing objects or boundary moves', () => {
    const doc = board();
    const updates: Uint8Array[] = [];
    doc.on('updateV2', (update: Uint8Array) => updates.push(update));
    for (const ids of [[], ['missing'], ['bottom', 'middle', 'top']])
      for (const forward of [true, false]) expect(move(doc, ids, forward)).toBe(false);
    expect(move(doc, ['top'], true)).toBe(false);
    expect(move(doc, ['bottom'], false)).toBe(false);
    expect(updates).toHaveLength(0);
    doc.destroy();
  });
  it.each([true, false])(
    'preserves selected and unselected relative order for every selection (forward=%s)',
    (forward) => {
      const ids = ['a', 'b', 'c', 'd', 'e'];
      for (let mask = 0; mask < 32; mask++) {
        const doc = board(ids);
        const selected = new Set(ids.filter((_, index) => mask & (1 << index)));
        moveObjectsOneLayer(doc, selected, forward);
        const after = stack(doc);
        expect(after.filter((id) => selected.has(id))).toEqual(
          ids.filter((id) => selected.has(id)),
        );
        expect(after.filter((id) => !selected.has(id))).toEqual(
          ids.filter((id) => !selected.has(id)),
        );
        for (const id of selected)
          expect([0, forward ? 1 : -1]).toContain(after.indexOf(id) - ids.indexOf(id));
        expect(new Set(after).size).toBe(ids.length);
        validateDocument(doc);
        doc.destroy();
      }
    },
  );
  it('moves a contiguous selected block across one neighbour in both directions', () => {
    const doc = board(['a', 'b', 'c', 'd', 'e']);
    move(doc, ['b', 'c'], true);
    expect(stack(doc)).toEqual(['a', 'd', 'b', 'c', 'e']);
    move(doc, ['b', 'c'], false);
    expect(stack(doc)).toEqual(['a', 'b', 'c', 'd', 'e']);
    doc.destroy();
  });
  it('syncs and independently undoes layer clicks without undoing a remote object edit', () => {
    const doc = board(),
      peer = new Y.Doc();
    Y.applyUpdateV2(peer, Y.encodeStateAsUpdateV2(doc), REMOTE_ORIGIN);
    const undo = new Y.UndoManager(doc.getArray('order'), {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    move(doc, ['top'], false);
    undo.stopCapturing();
    move(doc, ['top'], false);
    undo.stopCapturing();
    patchObject(peer, 'top', { fill: '#ffdc58', x: 350 });
    Y.applyUpdateV2(doc, Y.encodeStateAsUpdateV2(peer), REMOTE_ORIGIN);
    undo.undo();
    expect(stack(doc)).toEqual(['bottom', 'top', 'middle']);
    undo.undo();
    expect(stack(doc)).toEqual(['bottom', 'middle', 'top']);
    undo.redo();
    expect(stack(doc)).toEqual(['bottom', 'top', 'middle']);
    Y.applyUpdateV2(peer, Y.encodeStateAsUpdateV2(doc), REMOTE_ORIGIN);
    expect(readObjects(peer)).toEqual(readObjects(doc));
    expect(readObjects(doc).find((object) => object.id === 'top')).toMatchObject({
      fill: '#ffdc58',
      x: 350,
    });
    validateDocument(doc);
    undo.destroy();
    doc.destroy();
    peer.destroy();
  });
  it('handles duplicate/stale order entries and legacy objects missing from the order array', () => {
    const doc = board(['a', 'b', 'c']);
    const order = doc.getArray<string>('order');
    doc.transact(() => {
      order.delete(0, order.length);
      order.push(['a', 'b', 'b', 'deleted']);
    });
    expect(stack(doc)).toEqual(['a', 'b', 'c']);
    move(doc, ['c'], false);
    expect(stack(doc)).toEqual(['a', 'c', 'b']);
    expect(order.toArray()).toEqual(['a', 'c', 'b']);
    validateDocument(doc);
    doc.destroy();
  });
});
