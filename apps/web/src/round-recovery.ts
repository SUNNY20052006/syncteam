import * as Y from 'yjs';
import { IndexeddbPersistence, clearDocument } from 'y-indexeddb';
import { readObjects } from '@syncteam/shared';
export async function retainRound(userId: string, boardId: string, bytes: Uint8Array) {
  const key = `syncteam-round-recovery:${userId}:${boardId}:${crypto.randomUUID()}`,
    doc = new Y.Doc(),
    store = new IndexeddbPersistence(key, doc);
  try {
    await store.whenSynced;
    await store.set('state', bytes.slice().buffer as ArrayBuffer);
    const index = `syncteam-round-recoveries:${userId}`;
    const records = JSON.parse(localStorage.getItem(index) ?? '[]');
    localStorage.setItem(
      index,
      JSON.stringify([{ key, boardId, at: new Date().toISOString() }, ...records]),
    );
  } finally {
    await store.destroy();
    doc.destroy();
  }
}
export async function clearRoundDocument(userId: string, boardId: string) {
  await clearDocument(`syncteam:${userId}:${boardId}`);
  localStorage.setItem(`syncteam-pending:${userId}:${boardId}`, '0');
}
export async function downloadRoundRecovery(key: string) {
  const doc = new Y.Doc(),
    store = new IndexeddbPersistence(key, doc);
  try {
    await store.whenSynced;
    const bytes = await store.get('state');
    if (!bytes) throw Error('The local recovery is not available on this device.');
    Y.applyUpdateV2(doc, new Uint8Array(bytes));
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ format: 'syncteam', version: 1, objects: readObjects(doc) })], {
        type: 'application/json',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'syncteam-retained-round.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    await store.destroy();
    doc.destroy();
  }
}
