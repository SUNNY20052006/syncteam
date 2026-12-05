import { useEffect, useState } from 'react';
import { api, ApiError, readCache, type User } from './api';
export type PendingAction = {
  id: string;
  boardId: string;
  createdAt: number;
  kind: 'image' | 'comment-add' | 'comment-delete';
  body?: any;
  blob?: Blob;
  error?: string;
};
const databases = new Map<string, Promise<IDBDatabase>>(),
  running = new Map<string, Promise<void>>();
const eventName = 'syncteam-offline-actions';
function db(userId: string) {
  let pending = databases.get(userId);
  if (!pending) {
    pending = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(`syncteam-actions:${userId}`, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('actions', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    databases.set(userId, pending);
  }
  return pending;
}
async function operation<T>(
  userId: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const database = await db(userId);
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction('actions', mode),
      req = work(transaction.objectStore('actions'));
    let value: T;
    req.onsuccess = () => {
      value = req.result;
    };
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
export async function pendingActions(userId: string) {
  return operation<PendingAction[]>(userId, 'readonly', (store) => store.getAll());
}
export async function pendingAction(userId: string, id: string) {
  return operation<PendingAction | undefined>(userId, 'readonly', (store) => store.get(id));
}
const changed = () => window.dispatchEvent(new Event(eventName));
let lastTime = 0;
export async function queueAction(userId: string, action: Omit<PendingAction, 'createdAt'>) {
  const database = await db(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction('actions', 'readwrite'),
      store = tx.objectStore('actions'),
      read = store.getAll();
    read.onsuccess = () => {
      const all = read.result as PendingAction[];
      if (
        all.length >= 500 ||
        all.reduce((n, a) => n + (a.blob?.size ?? JSON.stringify(a.body ?? {}).length), 0) +
          (action.blob?.size ?? 0) >
          64 * 1024 * 1024
      ) {
        tx.abort();
        reject(
          new Error(
            'Pending changes exceed the device storage budget. Reconnect before adding more.',
          ),
        );
        return;
      }
      lastTime = Math.max(Date.now(), lastTime + 1);
      store.put({ ...action, createdAt: lastTime });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error('Pending changes could not be saved on this device.'));
    tx.onabort = () => reject(new Error('Pending changes could not be saved on this device.'));
  });
  changed();
}
export async function flushActions(userId: string) {
  if (running.has(userId)) return running.get(userId)!;
  const run = (async () => {
    if (navigator.onLine === false || readCache<User>('syncteam-user')?.id !== userId) return;
    for (const action of (await pendingActions(userId)).sort((a, b) => a.createdAt - b.createdAt)) {
      if (action.error) continue;
      if (readCache<User>('syncteam-user')?.id !== userId) break;
      try {
        const headers: Record<string, string> = { 'X-SyncTeam-User': userId };
        if (action.kind === 'image')
          await api(`/boards/${action.boardId}/images/${action.id}`, {
            method: 'PUT',
            headers: { ...headers, 'Content-Type': 'image/png' },
            body: action.blob,
          });
        else if (action.kind === 'comment-add')
          await api(`/boards/${action.boardId}/comments`, {
            method: 'POST',
            headers,
            body: JSON.stringify(action.body),
          });
        else
          await api(`/boards/${action.boardId}/comments/${action.body.id}`, {
            method: 'DELETE',
            headers,
          });
        await operation(userId, 'readwrite', (store) => store.delete(action.id));
        changed();
      } catch (error) {
        if (error instanceof ApiError && ![408, 429].includes(error.status) && error.status < 500) {
          action.error = error.message;
          await operation(userId, 'readwrite', (store) => store.put(action));
          changed();
        } else break;
      }
    }
  })().finally(() => running.delete(userId));
  running.set(userId, run);
  return run;
}
export async function retryActions(userId: string) {
  for (const action of await pendingActions(userId)) {
    delete action.error;
    await operation(userId, 'readwrite', (store) => store.put(action));
  }
  changed();
  await flushActions(userId);
}
export function useOfflineActions(userId: string, boardId: string) {
  const [actions, setActions] = useState<PendingAction[]>([]);
  useEffect(() => {
    let active = true;
    const load = () =>
      void pendingActions(userId)
        .then((all) => {
          if (active) setActions(all.filter((a) => a.boardId === boardId));
        })
        .catch(() => {});
    const flush = () => void flushActions(userId).catch(() => {});
    load();
    flush();
    const timer = setInterval(flush, 5000);
    window.addEventListener(eventName, load);
    window.addEventListener('online', flush);
    window.addEventListener('focus', flush);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(eventName, load);
      window.removeEventListener('online', flush);
      window.removeEventListener('focus', flush);
    };
  }, [userId, boardId]);
  return { actions, retry: () => retryActions(userId) };
}
