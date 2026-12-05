import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  Frame,
  frames,
  FrameAssembler,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  CONFLICT_FIELDS,
  materializeObject,
  type Role,
  type Presence,
  type CanvasObject,
} from '@syncteam/shared';
import { api, ApiError, refresh } from './api';
export type SyncStatus = 'connecting' | 'synced' | 'offline' | 'syncing' | 'denied';
export class Collaboration {
  readonly doc = new Y.Doc();
  readonly persistence: IndexeddbPersistence;
  readonly undo: Y.UndoManager;
  peers: Presence[] = [];
  arrivals = new Map<string, number>();
  status: SyncStatus = 'connecting';
  pending = 0;
  writable = false;
  access?: { role: Role; writable: boolean };
  accessChanging = false;
  error = '';
  private ws?: WebSocket;
  private renewing?: WebSocket;
  private stopped = false;
  private denied = false;
  private attempt = 0;
  private sequence = 0;
  private queue: Uint8Array[] = [];
  private inflight = new Map<number, number>();
  private maxInflightUpdates = Number.POSITIVE_INFINITY;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<() => void>();
  private lastAwareness = 0;
  private awarenessTimer?: ReturnType<typeof setTimeout>;
  private overlayTimer?: ReturnType<typeof setTimeout>;
  private awarenessState: {
    cursor?: { x: number; y: number };
    selection: string[];
    editing?: string;
    viewport?: Presence['viewport'];
    mark?: Omit<NonNullable<Presence['mark']>, 'until'>;
  } = { selection: [] };
  private connecting = false;
  private key: string;
  documentVersion = 0;
  commentsVersion = 0;
  private dirtyObjects = new Set<string>();
  private objectCache = new Map<string, CanvasObject>();
  readPresentation(): CanvasObject[] {
    const objects = this.doc.getMap<Y.Map<any>>('objects');
    const ids = new Set([...this.doc.getArray<string>('order').toArray(), ...objects.keys()]);
    for (const id of this.objectCache.keys()) if (!objects.has(id)) this.objectCache.delete(id);
    const result: CanvasObject[] = [];
    for (const id of ids) {
      const object = objects.get(id);
      if (!object) continue;
      if (!this.objectCache.has(id) || this.dirtyObjects.has(id))
        this.objectCache.set(id, materializeObject(object, id));
      result.push(this.objectCache.get(id)!);
    }
    this.dirtyObjects.clear();
    return result;
  }
  constructor(
    readonly boardId: string,
    userId: string,
  ) {
    this.key = `syncteam-pending:${userId}:${boardId}`;
    this.pending = Number(localStorage.getItem(this.key) ?? 0);
    this.persistence = new IndexeddbPersistence(`syncteam:${userId}:${boardId}`, this.doc);
    const objects = this.doc.getMap('objects');
    objects.observeDeep((events) => {
      for (const event of events) {
        if (event.target === objects)
          for (const id of event.changes.keys.keys()) this.dirtyObjects.add(id);
        else if (typeof event.path[0] === 'string') this.dirtyObjects.add(event.path[0]);
      }
    });
    this.undo = new Y.UndoManager(
      [this.doc.getMap('objects'), this.doc.getArray('order'), this.doc.getMap(CONFLICT_FIELDS)],
      {
        trackedOrigins: new Set([LOCAL_ORIGIN]),
        captureTimeout: 350,
      },
    );
    this.doc.on('updateV2', (update: Uint8Array, origin: unknown) => {
      this.documentVersion++;
      if (origin === REMOTE_ORIGIN || origin === this.persistence) {
        this.emit();
        return;
      }
      this.pending++;
      localStorage.setItem(this.key, String(this.pending));
      this.queue.push(update);
      this.status = this.ws?.readyState === WebSocket.OPEN ? 'syncing' : 'offline';
      this.emit();
      if (!this.flushTimer)
        this.flushTimer = setTimeout(() => {
          this.flushTimer = undefined;
          this.flush();
        }, 16);
    });
    window.addEventListener('online', this.reconnect);
    window.addEventListener('offline', this.goOffline);
    window.addEventListener('focus', this.reconnect);
    this.persistence.whenSynced.then(() => {
      if (!this.stopped) void this.connect();
    });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private emit() {
    for (const listener of this.listeners) listener();
  }
  private send(kind: number, update: Uint8Array, id = 0) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    for (const part of frames(kind, update, id)) this.ws.send(part);
  }
  private sendUpdate(update: Uint8Array, count: number, offline = false) {
    const id = ++this.sequence;
    this.inflight.set(id, count);
    this.send(offline ? Frame.OfflineUpdate : Frame.Update, update, id);
  }
  private flush() {
    if (!this.writable || this.ws?.readyState !== WebSocket.OPEN || !this.queue.length) return;
    // Merge edits made while the host is busy into the next update. Every edit
    // remains in the local Y.Doc/IndexedDB and pending count until durable ACK.
    if (this.inflight.size >= this.maxInflightUpdates) return;
    const batch = this.queue.splice(0);
    this.sendUpdate(Y.mergeUpdatesV2(batch), batch.length);
  }
  private async connect() {
    if (
      this.stopped ||
      this.denied ||
      this.connecting ||
      this.ws?.readyState === WebSocket.OPEN ||
      this.ws?.readyState === WebSocket.CONNECTING
    )
      return;
    this.connecting = true;
    this.status = navigator.onLine ? 'connecting' : 'offline';
    this.emit();
    try {
      const { ticket } = await api<{ ticket: string }>(`/boards/${this.boardId}/ticket`, {
        method: 'POST',
      });
      if (this.stopped) return;
      const ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?boardId=${encodeURIComponent(this.boardId)}&ticket=${encodeURIComponent(ticket)}`,
      );
      ws.binaryType = 'arraybuffer';
      this.writable = false;
      this.ws = ws;
      const assembler = new FrameAssembler();
      ws.onopen = () => {
        this.attempt = 0;
        this.status = 'syncing';
        this.send(Frame.Vector, Y.encodeStateVector(this.doc));
        this.emit();
      };
      ws.onmessage = (event) => {
        try {
          if (typeof event.data === 'string') {
            const message = JSON.parse(event.data);
            if (message.type === 'renew-session') {
              void this.renewSession(ws);
            }
            if (message.type === 'ready') {
              this.commentsVersion++;
              this.maxInflightUpdates =
                Number.isSafeInteger(message.maxInflightUpdates) &&
                message.maxInflightUpdates >= 1 &&
                message.maxInflightUpdates <= 32
                  ? message.maxInflightUpdates
                  : Number.POSITIVE_INFINITY;
              this.error = '';
              this.writable = message.writable;
              this.access = { role: message.role, writable: message.writable };
              this.accessChanging = false;
              this.publishAwareness();
              if (!this.writable) {
                this.status = this.pending ? 'denied' : 'synced';
                if (this.pending)
                  this.error =
                    'This board is read-only. Your local changes are retained; export a copy.';
              }
            }
            if (message.type === 'presence') {
              this.peers = message.peers;
              this.expireOverlays();
            }
            if (message.type === 'comments-changed') this.commentsVersion++;
            if (message.type === 'arrivals' && Array.isArray(message.ids)) {
              for (const id of message.ids.slice(0, 100))
                if (typeof id === 'string') this.arrivals.set(id, Date.now() + 2400);
              this.expireOverlays();
            }
            if (message.type === 'error') {
              this.error = message.message;
              if (['ACCESS_DENIED', 'READ_ONLY'].includes(message.code)) {
                this.denied = true;
                this.status = 'denied';
              }
            }
          } else {
            const message = assembler.accept(new Uint8Array(event.data));
            if (!message) return;
            if (message.kind === Frame.Vector && this.writable) {
              this.queue = [];
              this.inflight.clear();
              this.sendUpdate(
                Y.encodeStateAsUpdateV2(this.doc, message.payload),
                this.pending,
                this.pending > 0,
              );
            }
            if (message.kind === Frame.Update)
              Y.applyUpdateV2(this.doc, message.payload, REMOTE_ORIGIN);
            if (message.kind === Frame.Ack) {
              const count = this.inflight.get(message.id);
              if (count !== undefined) {
                this.pending = Math.max(0, this.pending - count);
                this.inflight.delete(message.id);
                localStorage.setItem(this.key, String(this.pending));
                this.flush();
              }
              this.status = this.pending || this.inflight.size ? 'syncing' : 'synced';
            }
          }
          this.emit();
        } catch (error) {
          this.error = error instanceof Error ? error.message : 'Invalid sync message';
          ws.close();
        }
      };
      ws.onclose = (event) => {
        if (this.ws !== ws) return;
        this.ws = undefined;
        this.writable = false;
        this.inflight.clear();
        this.peers = [];
        if (this.stopped) return;
        if (event.code === 4410) {
          this.accessChanging = true;
          this.status = 'connecting';
        } else if (event.code === 4403) {
          this.denied = true;
          this.status = 'denied';
          this.error ||=
            'Your access to this board was revoked. Export your local copy to keep your work.';
        } else this.status = 'offline';
        this.emit();
        this.schedule();
      };
      ws.onerror = () => {
        this.error = 'Unable to connect. Your work is saved on this device.';
      };
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Connection failed';
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        this.denied = true;
        this.error += ' Export your local copy to keep your work.';
      }
      this.status = this.denied ? 'denied' : 'offline';
      this.emit();
      this.schedule();
    } finally {
      this.connecting = false;
    }
  }
  private async renewSession(ws: WebSocket) {
    if (this.ws !== ws || this.stopped || this.renewing === ws) return;
    this.renewing = ws;
    try {
      if (!(await refresh())) throw new Error('Session expired');
      const { ticket } = await api<{ ticket: string }>(`/boards/${this.boardId}/ticket`, {
        method: 'POST',
      });
      if (this.ws === ws && ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: 'reauth', ticket }));
    } catch {
      if (this.ws === ws) ws.close(4401, 'Session renewal required');
    } finally {
      if (this.renewing === ws) this.renewing = undefined;
    }
  }
  private schedule() {
    if (this.stopped || this.denied) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(
      () => void this.connect(),
      Math.min(30000, 500 * 2 ** this.attempt++) * (0.8 + Math.random() * 0.4),
    );
  }
  private reconnect = () => {
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      clearTimeout(this.retryTimer);
      void this.connect();
    }
  };
  private goOffline = () => {
    this.ws?.close();
    this.status = 'offline';
    this.emit();
  };
  awareness(state: Partial<typeof this.awarenessState>) {
    this.awarenessState = { ...this.awarenessState, ...state };
    this.publishAwareness();
  }
  private publishAwareness() {
    if (this.awarenessTimer || this.ws?.readyState !== WebSocket.OPEN) return;
    const remaining = 75 - (Date.now() - this.lastAwareness);
    if (remaining > 0) {
      this.awarenessTimer = setTimeout(() => {
        this.awarenessTimer = undefined;
        this.publishAwareness();
      }, remaining);
      return;
    }
    this.lastAwareness = Date.now();
    this.ws.send(
      JSON.stringify({
        type: 'awareness',
        ...this.awarenessState,
        selection: this.awarenessState.selection.slice(0, 100),
      }),
    );
  }
  private expireOverlays() {
    clearTimeout(this.overlayTimer);
    const now = Date.now();
    let next = Infinity;
    this.peers = this.peers.map((peer) => {
      if (!peer.mark) return peer;
      if (peer.mark.until <= now) return { ...peer, mark: undefined };
      next = Math.min(next, peer.mark.until);
      return peer;
    });
    for (const [id, until] of this.arrivals) {
      if (until <= now) this.arrivals.delete(id);
      else next = Math.min(next, until);
    }
    if (Number.isFinite(next))
      this.overlayTimer = setTimeout(
        () => {
          this.expireOverlays();
          this.emit();
        },
        Math.max(1, next - now),
      );
  }
  destroy() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    clearTimeout(this.awarenessTimer);
    clearTimeout(this.overlayTimer);
    this.ws?.close();
    window.removeEventListener('online', this.reconnect);
    window.removeEventListener('offline', this.goOffline);
    window.removeEventListener('focus', this.reconnect);
    this.undo.destroy();
    void this.persistence.destroy();
    this.doc.destroy();
  }
}
