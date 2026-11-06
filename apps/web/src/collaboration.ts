import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  Frame,
  frames,
  FrameAssembler,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  type Presence,
} from '@syncteam/shared';
import { api, ApiError } from './api';
export type SyncStatus = 'connecting' | 'synced' | 'offline' | 'syncing' | 'denied';
export class Collaboration {
  readonly doc = new Y.Doc();
  readonly persistence: IndexeddbPersistence;
  readonly undo: Y.UndoManager;
  peers: Presence[] = [];
  status: SyncStatus = 'connecting';
  pending = 0;
  writable = false;
  error = '';
  private ws?: WebSocket;
  private stopped = false;
  private denied = false;
  private attempt = 0;
  private sequence = 0;
  private queue: Uint8Array[] = [];
  private inflight = new Map<number, number>();
  private flushTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<() => void>();
  private lastAwareness = 0;
  private connecting = false;
  private key: string;
  constructor(
    readonly boardId: string,
    userId: string,
  ) {
    this.key = `syncteam-pending:${userId}:${boardId}`;
    this.pending = Number(localStorage.getItem(this.key) ?? 0);
    this.persistence = new IndexeddbPersistence(`syncteam:${userId}:${boardId}`, this.doc);
    this.undo = new Y.UndoManager([this.doc.getMap('objects'), this.doc.getArray('order')], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 350,
    });
    this.doc.on('updateV2', (update: Uint8Array, origin: unknown) => {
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
  private sendUpdate(update: Uint8Array, count: number) {
    const id = ++this.sequence;
    this.inflight.set(id, count);
    this.send(Frame.Update, update, id);
  }
  private flush() {
    if (!this.writable || this.ws?.readyState !== WebSocket.OPEN || !this.queue.length) return;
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
            if (message.type === 'ready') {
              this.error = '';
              this.writable = message.writable;
              if (!this.writable) {
                this.status = this.pending ? 'denied' : 'synced';
                if (this.pending)
                  this.error =
                    'This board is read-only. Your local changes are retained; export a copy.';
              }
            }
            if (message.type === 'presence') this.peers = message.peers;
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
              this.sendUpdate(Y.encodeStateAsUpdateV2(this.doc, message.payload), this.pending);
            }
            if (message.kind === Frame.Update)
              Y.applyUpdateV2(this.doc, message.payload, REMOTE_ORIGIN);
            if (message.kind === Frame.Ack) {
              const count = this.inflight.get(message.id);
              if (count !== undefined) {
                this.pending = Math.max(0, this.pending - count);
                this.inflight.delete(message.id);
                localStorage.setItem(this.key, String(this.pending));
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
        this.ws = undefined;
        this.inflight.clear();
        if (this.stopped) return;
        if (event.code === 4403) {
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
  awareness(cursor?: { x: number; y: number }, selection: string[] = []) {
    if (Date.now() - this.lastAwareness < 50 || this.ws?.readyState !== WebSocket.OPEN) return;
    this.lastAwareness = Date.now();
    this.ws.send(JSON.stringify({ type: 'awareness', cursor, selection }));
  }
  destroy() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    this.ws?.close();
    window.removeEventListener('online', this.reconnect);
    window.removeEventListener('offline', this.goOffline);
    window.removeEventListener('focus', this.reconnect);
    this.undo.destroy();
    void this.persistence.destroy();
    this.doc.destroy();
  }
}
