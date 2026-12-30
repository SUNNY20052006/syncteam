import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  Frame,
  frames,
  FrameAssembler,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  CONFLICT_FIELDS,
  INK_PREVIEW_CAPABILITY,
  materializeObject,
  type Role,
  type Presence,
  type CanvasObject,
} from '@syncteam/shared';
import { api, ApiError, refresh } from './api';
import { PreviewChannel } from './preview-channel';
import { retainRound, clearRoundDocument } from './round-recovery';
// The sync host already renews online presence for every admitted socket.
// Only suppress duplicate per-tab work after the server sends "ready".
const admitted = new Map<WebSocket, string>();
export function hasCanvasPresence(userId: string) {
  for (const [socket, id] of admitted)
    if (id === userId && socket.readyState === WebSocket.OPEN) return true;
  return false;
}
export type SyncStatus = 'connecting' | 'synced' | 'offline' | 'syncing' | 'denied';
export class Collaboration {
  readonly doc = new Y.Doc();
  readonly preview = new PreviewChannel(
    this.doc,
    (text) => {
      if (this.ws?.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > 64 * 1024)
        return false;
      this.ws.send(text);
      return true;
    },
    () => this.writable,
  );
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
  private sentAt = new Map<number, number>();
  private commitTimes: number[] = [];
  get turnDrainMs() {
    // Include batching, scheduler jitter and another in-flight save. The old
    // 250–1000 ms guard was too short on a throttled host and could reject a
    // held stroke at handoff despite successful earlier ACKs.
    return Math.min(5000, Math.max(500, ...this.commitTimes.map((ms) => ms * 1.5 + 250)));
  }
  private maxInflightUpdates = 1;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private inkSaveInterval = 0;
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
  playfulVersion = 0;
  gameVersion = 0;
  private gameIdentity = '';
  roundBlocked = false;
  private roundRecovery?: Promise<void>;
  private persistenceClosed?: Promise<void>;
  async recoverRound() {
    if (this.roundRecovery) return this.roundRecovery;
    this.roundBlocked = true;
    this.denied = true;
    this.writable = false;
    this.status = 'connecting';
    clearTimeout(this.retryTimer);
    this.ws?.close();
    this.emit();
    this.roundRecovery = (async () => {
      // Rejected client clocks must never poison the next turn's document.
      await retainRound(this.userId, this.boardId, Y.encodeStateAsUpdateV2(this.doc));
      await (this.persistenceClosed ??= this.persistence.destroy());
      await clearRoundDocument(this.userId, this.boardId);
      if (this.stopped) return;
      if (this.onRoundReset) this.onRoundReset();
      else location.reload();
    })().catch((error) => {
      this.roundRecovery = undefined;
      this.status = 'denied';
      this.error =
        'The turn changed. Your local copy is retained. ' +
        (error instanceof Error ? error.message : 'Rejoin to continue.');
      this.emit();
      throw error;
    });
    return this.roundRecovery;
  }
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
    private readonly userId: string,
    private readonly onRoundReset?: () => void,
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
        this.flushTimer = setTimeout(
          () => {
            this.flushTimer = undefined;
            this.flush();
          },
          this.inkSaveInterval || (this.preview.hasInk ? 100 : 16),
        );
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
    this.sentAt.set(id, performance.now());
    if (!offline) this.preview.bind(id);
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
  beginInk(
    style: Parameters<PreviewChannel['startInk']>[0],
    x: number,
    y: number,
    timedTurn: boolean,
  ) {
    this.inkSaveInterval = this.preview.hasInk && !timedTurn ? 1500 : 0;
    this.preview.startInk(style, x, y);
  }
  finishInk() {
    this.inkSaveInterval = 0;
    this.preview.finishInk();
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.flush();
  }
  cancelInk() {
    this.inkSaveInterval = 0;
    this.preview.cancelInk();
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
        if (this.ws !== ws) return;
        try {
          if (typeof event.data === 'string') {
            const message = JSON.parse(event.data);
            if (message.type === 'renew-session') {
              void this.renewSession(ws);
            }
            if (message.type === 'ready') {
              admitted.set(ws, this.userId);
              this.preview.ready(
                Array.isArray(message.capabilities) && message.capabilities.includes('preview-v1'),
                Array.isArray(message.capabilities) &&
                  message.capabilities.includes(INK_PREVIEW_CAPABILITY),
              );
              this.commentsVersion++;
              this.playfulVersion++;
              this.maxInflightUpdates =
                Number.isSafeInteger(message.maxInflightUpdates) &&
                message.maxInflightUpdates >= 1 &&
                message.maxInflightUpdates <= 32
                  ? message.maxInflightUpdates
                  : 1;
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
            this.preview.receive(message);
            if (
              [
                'preview',
                'preview-enabled',
                'settled',
                'preview-reset',
                'ink-start',
                'ink-points',
                'ink-reset',
              ].includes(message.type)
            )
              return; // The disposable layer owns these paints; the editor model is unchanged.
            if (message.type === 'comments-changed') this.commentsVersion++;
            if (message.type === 'playful-changed' && message.v === 1) {
              this.playfulVersion++;
              if (
                typeof message.gameId === 'string' &&
                message.gameId.length <= 64 &&
                Number.isSafeInteger(message.gameRevision) &&
                message.gameRevision >= 0
              ) {
                const identity = `${message.gameId}:${message.gameRevision}`;
                if (identity !== this.gameIdentity) {
                  this.gameIdentity = identity;
                  this.gameVersion++;
                }
              }
            }
            if (message.type === 'arrivals' && Array.isArray(message.ids)) {
              for (const id of message.ids.slice(0, 100))
                if (typeof id === 'string') this.arrivals.set(id, Date.now() + 2400);
              this.expireOverlays();
            }
            if (message.type === 'error') {
              this.error = message.message;
              if (['GAME_AREA_LOCKED', 'GAME_CHANGED'].includes(message.code)) {
                this.roundBlocked = true;
                this.denied = true;
                this.writable = false;
                this.status = 'denied';
                this.error += ' Your local work is retained. Rejoin the saved canvas to continue.';
                if (this.onRoundReset) void this.recoverRound().catch(() => {});
              }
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
              const update = Y.encodeStateAsUpdateV2(this.doc, message.payload);
              const decoded = Y.decodeUpdateV2(update);
              if (this.pending || decoded.structs.length || decoded.ds.clients.size)
                this.sendUpdate(update, this.pending, this.pending > 0);
            }
            if (message.kind === Frame.Update) {
              Y.applyUpdateV2(this.doc, message.payload, REMOTE_ORIGIN);
              this.preview.caughtUp();
              if (!this.pending && !this.inflight.size) this.status = 'synced';
            }
            if (message.kind === Frame.Ack) {
              const count = this.inflight.get(message.id);
              if (count !== undefined) {
                const started = this.sentAt.get(message.id);
                if (started !== undefined) {
                  this.commitTimes.push(performance.now() - started);
                  if (this.commitTimes.length > 8) this.commitTimes.shift();
                  this.sentAt.delete(message.id);
                }
                this.pending = Math.max(0, this.pending - count);
                this.inflight.delete(message.id);
                localStorage.setItem(this.key, String(this.pending));
                if (!this.inkSaveInterval || !this.flushTimer) this.flush();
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
        admitted.delete(ws);
        if (this.ws !== ws) return;
        this.ws = undefined;
        this.preview.reset();
        this.writable = false;
        this.inflight.clear();
        this.sentAt.clear();
        this.peers = [];
        if (this.stopped) return;
        if (this.roundRecovery) {
          this.status = 'connecting';
          this.emit();
          return;
        }
        if (event.code === 4410) {
          this.accessChanging = true;
          this.status = 'connecting';
        } else if (event.code === 4403) {
          this.denied = true;
          this.status = 'denied';
          this.error ||=
            'Your access to this board was revoked. Export your local copy to keep your work.';
        } else this.status = this.roundBlocked ? 'denied' : 'offline';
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
    this.preview.reset();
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
    // The compact profile sends drawing geometry independently. Send the
    // latest cursor and selection at 8 Hz to leave sockets room for ink.
    const remaining = (this.preview.hasInk ? 125 : 75) - (Date.now() - this.lastAwareness);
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
    this.preview.destroy();
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    clearTimeout(this.awarenessTimer);
    clearTimeout(this.overlayTimer);
    this.ws?.close();
    window.removeEventListener('online', this.reconnect);
    window.removeEventListener('offline', this.goOffline);
    window.removeEventListener('focus', this.reconnect);
    this.undo.destroy();
    void (this.persistenceClosed ??= this.persistence.destroy());
    this.doc.destroy();
  }
}
