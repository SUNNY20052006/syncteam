import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  editText,
  patchObject,
  objectsMap,
  LOCAL_ORIGIN,
  CONFLICT_FIELDS,
  readObjects,
} from '@syncteam/shared';
describe('CRDT convergence', () => {
  it('retains concurrent character insertions and independent object properties', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'node', type: 'text', x: 0, y: 0, text: 'Hello' });
    Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a));
    editText(a, 'node', 'Hello Alice');
    editText(b, 'node', 'Hello Bob');
    patchObject(a, 'node', { x: 500 });
    patchObject(b, 'node', { w: 300 });
    const ua = Y.encodeStateAsUpdateV2(a),
      ub = Y.encodeStateAsUpdateV2(b);
    Y.applyUpdateV2(a, ub);
    Y.applyUpdateV2(b, ua);
    expect(readObjects(a)).toEqual(readObjects(b));
    const node = readObjects(a)[0];
    expect(node.text).toContain('Alice');
    expect(node.text).toContain('Bob');
    expect(node.x).toBe(500);
    expect(node.w).toBe(300);
    a.destroy();
    b.destroy();
  });
  it('undoes only the local user’s changes', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'n', type: 'rectangle', x: 0, y: 0 });
    Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a));
    const undo = new Y.UndoManager(objectsMap(a), { trackedOrigins: new Set([LOCAL_ORIGIN]) });
    patchObject(a, 'n', { x: 100 });
    patchObject(b, 'n', { y: 200 });
    Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(b), 'remote');
    undo.undo();
    expect(readObjects(a)[0].x).toBe(0);
    expect(readObjects(a)[0].y).toBe(200);
    undo.destroy();
    a.destroy();
    b.destroy();
  });
  it('merges 5,000 offline operations while retaining online edits', () => {
    const online = new Y.Doc(),
      offline = new Y.Doc();
    addObject(online, { id: 'circle', type: 'ellipse', x: 0, y: 0 });
    Y.applyUpdateV2(offline, Y.encodeStateAsUpdateV2(online));
    for (let i = 0; i < 5000; i++) {
      if (i % 2) {
        const text = objectsMap(offline).get('circle')!.get('text') as Y.Text;
        offline.transact(() => text.insert(text.length, 'a'), LOCAL_ORIGIN);
      } else patchObject(offline, 'circle', { w: 200 + i });
    }
    patchObject(online, 'circle', { x: 444, y: 555 });
    const upload = Y.encodeStateAsUpdateV2(offline, Y.encodeStateVector(online));
    const download = Y.encodeStateAsUpdateV2(online, Y.encodeStateVector(offline));
    Y.applyUpdateV2(online, upload);
    Y.applyUpdateV2(offline, download);
    Y.applyUpdateV2(online, upload);
    expect(readObjects(online)).toEqual(readObjects(offline));
    expect(readObjects(online)[0]).toMatchObject({ x: 444, y: 555, w: 5198 });
    expect(readObjects(online)[0].text).toHaveLength(2500);
    online.destroy();
    offline.destroy();
  });
  it('converges after randomized delayed, reordered, and duplicated offline updates', async () => {
    const runs = Number(process.env.CONVERGENCE_RUNS ?? 1000);
    let seed = 32087;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let run = 0; run < runs; run++) {
      if (run % 50 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
      const base = new Y.Doc();
      addObject(base, { id: 'shared', type: 'text', x: 0, y: 0, text: 'Start ' });
      const state = Y.encodeStateAsUpdateV2(base);
      const docs = Array.from({ length: 4 }, () => {
        const doc = new Y.Doc();
        Y.applyUpdateV2(doc, state);
        return doc;
      });
      const events: Uint8Array[] = [];
      docs.forEach((doc, i) => {
        const capture = (u: Uint8Array) => events.push(u);
        doc.on('updateV2', capture);
        for (let n = 0; n < 6; n++) {
          if (rand() < 0.45) {
            const text = objectsMap(doc).get('shared')!.get('text') as Y.Text;
            doc.transact(
              () =>
                text.insert(Math.floor(rand() * (text.length + 1)), String.fromCharCode(65 + i)),
              LOCAL_ORIGIN,
            );
          } else
            patchObject(doc, 'shared', { [rand() < 0.5 ? 'x' : 'y']: Math.floor(rand() * 1000) });
        }
        addObject(doc, { id: `${run}-${i}`, type: 'rectangle', x: i * 100, y: run });
        doc.off('updateV2', capture);
      });
      const deliveries = events.slice().sort(() => rand() - 0.5);
      for (const doc of docs) {
        for (const event of deliveries) Y.applyUpdateV2(doc, event, 'remote');
        for (const event of deliveries.slice(0, 3)) Y.applyUpdateV2(doc, event, 'remote');
      }
      // Yjs deserializes remote roots as AbstractType until their kind is declared.
      for (const doc of docs) doc.getMap(CONFLICT_FIELDS);
      const result = docs[0].toJSON();
      for (const doc of docs) {
        expect(doc.toJSON()).toEqual(result);
        expect(readObjects(doc).length).toBe(5);
        doc.destroy();
      }
      base.destroy();
    }
  });
});
