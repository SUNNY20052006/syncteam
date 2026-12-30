import type { Db } from 'mongodb';
import type { WebSocket } from 'ws';
import { Counter, Histogram, type Registry } from 'prom-client';
import {
  objectsMap,
  materializeObject,
  gameAreaWritable,
  gameCanvasLocked,
  overlapsGame,
  objectBounds,
  readObjects,
  previewSampleSchema,
  previewControlSchema,
  samePreviewPose,
  inkPreviewSchema,
  brushStrokePadding,
  INK_STREAM_POINTS,
  PREVIEW_MAX_BYTES,
  type PreviewSample,
  type PreviewCoverage,
  type InkPreview,
} from '@syncteam/shared';
import { previewAuthority, currentEditorLease, type Identity } from '@syncteam/server';
import type * as Y from 'yjs';
import { AuthorityBatcher, type AuthoritySnapshot } from './authorization';
import { canServe, ownerPredicate, type ServingOwner } from './ownership';
import { Frame } from '@syncteam/shared';

type Peer = { ws: WebSocket; user: Identity; presence: { clientId: string }; writable: boolean };
type Room = { doc: Y.Doc; peers: Set<Peer>; owner?: ServingOwner; reconciling: boolean };
type CachedAuthority = {
  snapshot: AuthoritySnapshot;
  peers: Set<Peer>;
  generation: number;
  revision: number;
};
type State = {
  room?: Room;
  enabled: boolean;
  requested: boolean;
  caughtUp: boolean;
  gesture: number;
  sample: number;
  input?: { id: number; coverage: PreviewCoverage; at: number };
  bound?: { id: number; coverage: PreviewCoverage; at: number };
  latest?: PreviewSample;
  history: Map<string, PreviewSample>;
  at: number;
  tokens: number;
  endings: number;
  refill: number;
  inFlight: boolean;
  version: number;
  seen: number;
  ingress: number;
  ingressAt: number;
  backlogged: boolean;
  busy: boolean;
  pending?: PreviewSample;
  finalPoses?: { sample: PreviewSample; at: number }[];
  presentedPose?: boolean;
  inkEnabled?: boolean;
  inkGesture?: number;
  waitingInk?: { at: number; epoch: number; bytes: number; frames: InkPreview[] };
  ink?: {
    id: string;
    offset: number;
    ended: boolean;
    at: number;
    bounds: { x: number; y: number; w: number; h: number };
    padding: number;
  };
};
export class PreviewRelay {
  private control;
  private states = new Map<Peer, State>();
  private mode: 'normal' | 'limited' | 'paused' = 'normal';
  private cached = process.env.SYNC_PREVIEW_AUTH_CACHE === '1';
  private permissions = new WeakMap<Room, CachedAuthority>();
  private contexts = new Map<
    Room,
    { boardId: string; refreshAt: number; loading?: Promise<CachedAuthority | undefined> }
  >();
  private timer: ReturnType<typeof setInterval>;
  private unsubscribe: () => void;
  private events;
  private latency;
  private bytes;
  enabled = false;
  get inkEnabled() {
    return this.enabled && this.cached && process.env.SYNC_INK_PREVIEWS === '1';
  }
  constructor(
    private db: Db,
    private authority: AuthorityBatcher,
    registry: Registry,
  ) {
    this.control = previewAuthority(db);
    this.events = new Counter({
      name: 'syncteam_preview_events_total',
      help: 'Disposable preview outcomes',
      labelNames: ['outcome'],
      registers: [registry],
    });
    this.latency = new Histogram({
      name: 'syncteam_preview_relay_seconds',
      help: 'Fresh-authorized preview handling',
      buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 1],
      registers: [registry],
    });
    this.bytes = new Counter({
      name: 'syncteam_preview_outgoing_bytes_total',
      help: 'Serialized preview traffic, excluding TLS framing',
      registers: [registry],
    });
    this.unsubscribe = this.control.subscribe(() => this.reset());
    this.timer = setInterval(() => {
      for (const [peer, state] of this.states) {
        if (
          state.latest &&
          (!this.control.active ||
            Date.now() - state.at > (state.latest.phase === 'end' ? 1500 : 750))
        )
          this.cancel(peer);
        if (state.ink && (!this.control.active || Date.now() - state.ink.at > 1800))
          this.cancelInk(peer, state);
        if (state.waitingInk && Date.now() - state.waitingInk.at > 750)
          state.waitingInk = undefined;
      }
      for (const [room, context] of this.contexts) {
        if (!room.peers.size) {
          this.contexts.delete(room);
          continue;
        }
        if (
          this.cached &&
          this.mode !== 'paused' &&
          this.control.active &&
          context.refreshAt <= performance.now()
        )
          void this.warm(context.boardId, room);
      }
    }, 100);
    this.timer.unref();
  }
  async start(nodeId: string) {
    if (process.env.SYNC_PREVIEWS === '1') this.enabled = await this.control.start(nodeId);
  }
  pressure(mode: 'normal' | 'limited' | 'paused') {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'paused') this.reset();
  }
  private state(peer: Peer) {
    let state = this.states.get(peer);
    if (!state) {
      state = {
        enabled: false,
        requested: false,
        caughtUp: false,
        gesture: 0,
        sample: 0,
        history: new Map(),
        at: 0,
        tokens: 20,
        endings: 8,
        refill: Date.now(),
        inFlight: false,
        version: 0,
        seen: 0,
        ingress: 80,
        ingressAt: Date.now(),
        backlogged: false,
        busy: false,
      };
      this.states.set(peer, state);
    }
    return state;
  }
  caughtUp(peer: Peer) {
    const state = this.state(peer);
    state.caughtUp = true;
    if (state.requested) this.enable(peer, state);
  }
  private enable(peer: Peer, state: State) {
    state.enabled = true;
    if (peer.ws.readyState === 1) peer.ws.send(JSON.stringify({ type: 'preview-enabled', v: 1 }));
  }
  supports(peer: Peer) {
    return this.enabled && this.state(peer).enabled;
  }
  turnDeadline(room: Room) {
    const cache = this.permissions.get(room);
    if (
      !cache ||
      cache.revision !== this.control.permissionRevision ||
      cache.snapshot.deadline <= performance.now()
    )
      return Infinity;
    const policy = cache.snapshot.check.gamePolicy;
    return policy?.mode === 'pass-the-doodle' && policy.phase === 'running'
      ? (policy.endAt ?? Infinity)
      : Infinity;
  }
  private async warm(boardId: string, room: Room): Promise<CachedAuthority | undefined> {
    let context = this.contexts.get(room);
    if (!context) this.contexts.set(room, (context = { boardId, refreshAt: 0 }));
    if (context.loading) return context.loading;
    const generation = this.control.generation,
      revision = this.control.permissionRevision,
      peers = new Set(room.peers);
    context.loading = (async () => {
      try {
        const snapshot = await this.authority.snapshot(
          boardId,
          [...peers].map((p) => p.user),
        );
        if (
          !this.control.active ||
          this.control.generation !== generation ||
          this.control.permissionRevision !== revision
        )
          return;
        for (const peer of peers) {
          if (!room.peers.has(peer)) continue;
          try {
            if ((peer.user as Identity & { exp?: number }).exp! * 1000 <= Date.now())
              peer.ws.close(4401, 'Session ended');
            else if (snapshot.check(peer.user) !== peer.writable)
              peer.ws.close(4410, 'Canvas permissions changed');
          } catch {
            peer.ws.close(4403, 'Canvas access ended');
          }
        }
        const cached = { snapshot, peers, generation, revision };
        this.permissions.set(room, cached);
        for (const peer of peers) {
          const state = this.states.get(peer);
          if (state?.waitingInk) this.flushInk(room, peer, state);
        }
        context!.refreshAt =
          performance.now() +
          Math.max(100, Math.min(5000, (snapshot.deadline - performance.now()) / 2));
        this.events.inc({ outcome: 'authority-refresh' });
        return cached;
      } catch {
        this.permissions.delete(room);
        for (const peer of room.peers) this.cancel(peer);
        context!.refreshAt = performance.now() + 1000;
        this.events.inc({ outcome: 'authority-fallback' });
      }
    })();
    try {
      return await context.loading;
    } finally {
      context.loading = undefined;
    }
  }
  phase(peer: Peer, coverage?: PreviewCoverage) {
    const state = this.state(peer);
    return coverage?.gesture === state.gesture
      ? state.history.get(`${coverage.gesture}:${coverage.sample}`)?.phase
      : undefined;
  }
  bind(peer: Peer, bytes: Uint8Array) {
    const state = this.state(peer),
      now = Date.now();
    if (bytes.length < 5) return;
    if (bytes[0] === Frame.Chunk || bytes.length > 256 * 1024) state.busy = true;
    if (
      bytes[0] === Frame.Vector ||
      (bytes[0] === Frame.Chunk &&
        (bytes.length < 14 ||
          new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(10) !== 0))
    )
      return;
    const id = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1);
    if (id <= state.seen) return;
    state.seen = id;
    if (state.input && state.input.id === id && now - state.input.at < 15000) {
      state.bound = Object.freeze({ ...state.input });
      state.input = undefined;
    }
  }
  coverage(peer: Peer, id: number) {
    const state = this.state(peer),
      value = state.bound;
    if (value?.id !== id) return;
    state.bound = undefined;
    return Date.now() - value.at < 15000 ? value.coverage : undefined;
  }
  finished(peer: Peer) {
    this.state(peer).busy = false;
  }
  handle(boardId: string, room: Room, peer: Peer, text: string, busy: boolean) {
    let message: any;
    if (text.length > 8192) return false;
    if (this.enabled) {
      const s = this.state(peer),
        now = Date.now();
      s.ingress = Math.min(80, s.ingress + (now - s.ingressAt) * 0.08);
      s.ingressAt = now;
      if (s.ingress < 1) return true;
      s.ingress--;
    }
    try {
      message = JSON.parse(text);
    } catch {
      return false;
    }
    if (
      ![
        'preview',
        'preview-enable',
        'preview-cancel',
        'covers',
        'ink-start',
        'ink-points',
      ].includes(message?.type)
    )
      return false;
    const state = this.state(peer);
    state.room = room;
    if (!this.enabled || Buffer.byteLength(text) > PREVIEW_MAX_BYTES) {
      this.events.inc({ outcome: 'disabled' });
      return true;
    }
    if (message.type === 'ink-start' || message.type === 'ink-points') {
      this.receiveInk(boardId, room, peer, state, message, busy, text.length);
      return true;
    }
    if (message.type !== 'preview') {
      const parsed = previewControlSchema.safeParse(message);
      if (!parsed.success) {
        this.events.inc({ outcome: 'invalid' });
        return true;
      }
      const m = parsed.data;
      if (m.type === 'preview-enable') {
        state.inkEnabled = this.inkEnabled && m.ink === true;
        state.requested = true;
        if (state.caughtUp) this.enable(peer, state);
        this.events.inc({ outcome: state.enabled ? 'opt-in' : 'early-opt-in' });
        if (this.cached) void this.warm(boardId, room);
      }
      if (m.type === 'preview-cancel' && m.gesture === state.gesture) this.cancel(peer);
      if (m.type === 'covers' && state.enabled && m.messageId > state.seen)
        state.input = { id: m.messageId, coverage: m.coverage, at: Date.now() };
      return true;
    }
    // Discard surplus motion before schema decoding. Only a live, fenced
    // permission snapshot may serve the reduced stream.
    if (
      this.mode === 'paused' ||
      (this.mode === 'limited' && message.phase !== 'end' && Date.now() - state.at < 125)
    ) {
      this.events.inc({ outcome: 'pressure' });
      return true;
    }
    const parsed = previewSampleSchema.safeParse(message);
    if (!parsed.success) {
      this.events.inc({ outcome: 'invalid' });
      return true;
    }
    const m = parsed.data,
      now = Date.now(),
      elapsed = (now - state.refill) / 1000;
    state.tokens = Math.min(20, state.tokens + elapsed * 20);
    state.endings = Math.min(8, state.endings + elapsed * 8);
    state.refill = now;
    if (
      !state.enabled ||
      !peer.writable ||
      busy ||
      state.busy ||
      peer.ws.bufferedAmount > 64 * 1024 ||
      !this.control.active ||
      !room.owner ||
      !canServe(room.owner) ||
      room.reconciling
    ) {
      this.events.inc({
        outcome: !state.enabled
          ? 'not-ready'
          : !peer.writable
            ? 'read-only'
            : busy
              ? 'catch-up'
              : !this.control.active
                ? 'authority'
                : 'room',
      });
      return true;
    }
    if (m.gesture < state.gesture || (m.gesture === state.gesture && m.sample <= state.sample)) {
      this.events.inc({ outcome: 'stale' });
      return true;
    }
    const bucket = m.phase === 'move' ? 'tokens' : 'endings';
    if (state[bucket] < 1) {
      this.events.inc({ outcome: 'rate' });
      return true;
    }
    state[bucket]--;
    if (m.gesture !== state.gesture) {
      if (state.inkEnabled) state.pending = undefined;
      else this.cancel(peer);
    }
    state.gesture = m.gesture;
    state.sample = m.sample;
    if (m.phase === 'end' && state.inkEnabled) {
      state.finalPoses ??= [];
      if (state.finalPoses.length >= 8) {
        this.events.inc({ outcome: 'final-capacity' });
        return true;
      }
      state.finalPoses.push({ sample: m, at: now });
      if (state.pending?.gesture === m.gesture) state.pending = undefined;
    } else state.pending = m;
    state.at = now;
    if (!state.inFlight) void this.relay(boardId, room, peer);
    return true;
  }
  private receiveInk(
    boardId: string,
    room: Room,
    peer: Peer,
    state: State,
    input: unknown,
    busy: boolean,
    bytes: number,
  ) {
    if (!state.inkEnabled || !state.enabled || !peer.writable) return;
    if (
      busy ||
      state.busy ||
      this.mode === 'paused' ||
      room.reconciling ||
      !room.owner ||
      !canServe(room.owner)
    ) {
      state.waitingInk = undefined;
      this.cancelInk(peer, state);
      return;
    }
    const parsed = inkPreviewSchema.safeParse(input);
    if (!parsed.success || parsed.data.points.length % 2) return;
    const m = parsed.data;
    if (m.type === 'ink-start') {
      if (
        m.gesture <= (state.waitingInk?.frames[0]?.gesture ?? state.inkGesture ?? 0) ||
        m.points.length !== 2 ||
        objectsMap(room.doc).has(m.id) ||
        [...room.peers].some((other) => {
          if (other === peer) return false;
          const active = this.states.get(other);
          const queued = active?.waitingInk?.frames[0];
          return active?.ink?.id === m.id || (queued?.type === 'ink-start' && queued.id === m.id);
        })
      )
        return;
      state.waitingInk = { at: Date.now(), epoch: room.owner.epoch, bytes: 0, frames: [] };
    }
    const waiting = state.waitingInk;
    if (waiting) {
      if (waiting.frames.length && waiting.frames[0].gesture !== m.gesture) return;
      if (
        Date.now() - waiting.at > 750 ||
        waiting.bytes + bytes > 8192 ||
        waiting.frames.length >= 24
      ) {
        state.waitingInk = undefined;
        this.cancelInk(peer, state);
        return;
      }
      waiting.bytes += bytes;
      waiting.frames.push(m);
      if (this.flushInk(room, peer, state)) return;
      if (this.control.active) void this.warm(boardId, room);
    } else {
      const cache = this.inkAuthority(room, peer);
      if (cache) this.relayInk(room, peer, state, m, cache);
      else this.cancelInk(peer, state);
    }
  }
  private inkAuthority(room: Room, peer: Peer) {
    const cache = this.permissions.get(room),
      owner = room.owner;
    if (
      this.mode === 'paused' ||
      room.reconciling ||
      !owner ||
      !canServe(owner) ||
      !this.control.active ||
      !cache ||
      cache.generation !== this.control.generation ||
      cache.revision !== this.control.permissionRevision ||
      cache.snapshot.deadline <= performance.now() ||
      cache.snapshot.ownerNodeId !== owner.nodeId ||
      cache.snapshot.ownerEpoch !== owner.epoch ||
      !cache.peers.has(peer) ||
      cache.snapshot.editors.get(peer.presence.clientId) !== peer.user.id
    )
      return;
    return cache;
  }
  private flushInk(room: Room, peer: Peer, state: State) {
    const waiting = state.waitingInk,
      cache = this.inkAuthority(room, peer);
    if (!cache || !waiting) return false;
    state.waitingInk = undefined;
    if (
      waiting.epoch === room.owner?.epoch &&
      Date.now() - waiting.at <= 750 &&
      !state.busy &&
      peer.ws.readyState === 1
    )
      for (const frame of waiting.frames) this.relayInk(room, peer, state, frame, cache);
    return true;
  }
  private relayInk(room: Room, peer: Peer, state: State, m: InkPreview, cache: CachedAuthority) {
    try {
      if (
        !cache.snapshot.check(peer.user) ||
        (peer.user as Identity & { exp?: number }).exp! * 1000 <= Date.now()
      )
        return;
      if (m.type === 'ink-start') {
        state.inkGesture = m.gesture;
        state.ink = {
          id: m.id,
          offset: 0,
          ended: false,
          at: Date.now(),
          bounds: { x: m.points[0], y: m.points[1], w: 0, h: 0 },
          padding: brushStrokePadding({
            strokeWidth: m.strokeWidth,
            brush: { v: 1, kind: m.brush },
          }),
        };
      }
      const stream = state.ink;
      if (!stream || state.inkGesture !== m.gesture || stream.ended) return;
      if (m.type === 'ink-points') {
        if (m.offset !== stream.offset || m.offset + m.points.length / 2 > INK_STREAM_POINTS) {
          this.cancelInk(peer, state);
          return;
        }
        stream.ended = m.end;
      }
      const bounds = stream.bounds;
      for (let i = 0; i < m.points.length; i += 2) {
        const x = Math.min(bounds.x, m.points[i]),
          y = Math.min(bounds.y, m.points[i + 1]);
        bounds.w = Math.max(bounds.x + bounds.w, m.points[i]) - x;
        bounds.h = Math.max(bounds.y + bounds.h, m.points[i + 1]) - y;
        bounds.x = x;
        bounds.y = y;
      }
      const game = cache.snapshot.check.gamePolicy,
        pad = stream.padding;
      if (
        game &&
        (gameCanvasLocked(game, peer.user.id) ||
          (!gameAreaWritable(game, peer.user.id) &&
            overlapsGame(
              {
                x: bounds.x - pad,
                y: bounds.y - pad,
                w: bounds.w + 2 * pad,
                h: bounds.h + 2 * pad,
              },
              game.area,
            )))
      ) {
        this.cancelInk(peer, state);
        return;
      }
      stream.offset += m.points.length / 2;
      stream.at = Date.now();
      const frame = Buffer.from(
        JSON.stringify({
          ...m,
          source: peer.presence.clientId,
          epoch: room.owner!.epoch,
          generation: cache.generation,
        }),
      );
      const bytes = frame.length;
      if (bytes > PREVIEW_MAX_BYTES) {
        this.cancelInk(peer, state);
        return;
      }
      let delivered = 0;
      for (const recipient of cache.peers) {
        if (
          recipient === peer ||
          !room.peers.has(recipient) ||
          !this.states.get(recipient)?.inkEnabled ||
          recipient.ws.readyState !== 1 ||
          recipient.ws.bufferedAmount + bytes > 32 * 1024 ||
          (recipient.user as Identity & { exp?: number }).exp! * 1000 <= Date.now()
        )
          continue;
        try {
          cache.snapshot.check(recipient.user);
        } catch {
          continue;
        }
        recipient.ws.send(frame, { binary: false });
        delivered++;
      }
      if (delivered) {
        this.bytes.inc(bytes * delivered);
        this.events.inc({ outcome: 'ink-relayed' }, delivered);
      }
    } catch {
      this.cancelInk(peer, state);
    }
  }
  private cancelInk(peer: Peer, state: State) {
    if (!state.ink) return;
    state.ink = undefined;
    const text = JSON.stringify({ type: 'ink-reset', v: 1, source: peer.presence.clientId });
    for (const recipient of state.room?.peers ?? [])
      if (
        recipient !== peer &&
        this.states.get(recipient)?.inkEnabled &&
        recipient.ws.readyState === 1 &&
        recipient.ws.bufferedAmount < 32 * 1024
      )
        recipient.ws.send(text);
  }
  private async relay(boardId: string, room: Room, peer: Peer) {
    const state = this.state(peer);
    state.inFlight = true;
    const final = state.finalPoses?.shift();
    const m = final?.sample ?? state.pending;
    if (!final) state.pending = undefined;
    if (!m) {
      state.inFlight = false;
      return;
    }
    const started = performance.now(),
      generation = this.control.generation,
      version = state.version;
    try {
      let cache = this.cached ? this.permissions.get(room) : undefined;
      if (
        this.cached &&
        (!cache ||
          cache.snapshot.deadline <= performance.now() ||
          cache.generation !== generation ||
          cache.revision !== this.control.permissionRevision ||
          [...room.peers].some((p) => !cache!.peers.has(p)))
      ) {
        if (this.mode === 'limited') {
          this.events.inc({ outcome: 'pressure' });
          return;
        }
        cache = await this.warm(boardId, room);
      }
      if (this.mode === 'limited' && !cache) return;
      const authorizedPeers = cache?.peers ?? new Set(room.peers);
      const check =
        cache?.snapshot.check ??
        (await this.authority.read(
          boardId,
          [...authorizedPeers].map((p) => p.user),
        ));
      if (!check(peer.user)) {
        this.cancel(peer);
        return;
      }
      const owner = ownerPredicate(room.owner!);
      const leased = cache
        ? cache.snapshot.deadline > performance.now() &&
          cache.snapshot.ownerNodeId === room.owner!.nodeId &&
          cache.snapshot.ownerEpoch === room.owner!.epoch &&
          cache.snapshot.editors.get(peer.presence.clientId) === peer.user.id
        : await this.db.collection('boards').findOne(
            {
              id: boardId,
              ...owner,
              $expr: {
                $and: [owner.$expr, currentEditorLease(peer.user.id, peer.presence.clientId)],
              },
            },
            { projection: { id: 1 } },
          );
      const expired = (peer.user as Identity & { exp?: number }).exp! * 1000 <= Date.now();
      if (
        !leased ||
        expired ||
        peer.ws.readyState !== 1 ||
        version !== state.version ||
        !this.control.active ||
        generation !== this.control.generation ||
        !canServe(room.owner) ||
        this.mode === 'paused' ||
        (final ? Date.now() - final.at > 1500 : state.gesture !== m.gesture)
      )
        return;
      const objects = objectsMap(room.doc);
      if (m.poses.some((p) => !objects.has(p.id))) return;
      const game = check.gamePolicy;
      if (game && gameCanvasLocked(game, peer.user.id)) {
        this.cancel(peer);
        return;
      }
      const gameObjects =
        game && !gameAreaWritable(game, peer.user.id) ? readObjects(room.doc) : [];
      if (
        game &&
        !gameAreaWritable(game, peer.user.id) &&
        m.poses.some((p) => {
          const o = materializeObject(objects.get(p.id)!, p.id);
          return (
            overlapsGame(objectBounds(o, gameObjects), game.area) ||
            overlapsGame(objectBounds({ ...o, ...p }, gameObjects), game.area)
          );
        })
      ) {
        this.cancel(peer);
        return;
      }
      let entries = m.poses.length;
      for (const p of room.peers)
        if (p !== peer) entries += this.state(p).latest?.poses.length ?? 0;
      if (entries > 32) {
        this.events.inc({ outcome: 'capacity' });
        return;
      }
      state.latest = m;
      state.history.set(`${m.gesture}:${m.sample}`, m);
      state.at = Date.now();
      while (state.history.size > 16) state.history.delete(state.history.keys().next().value!);
      const text = JSON.stringify({
        ...m,
        source: peer.presence.clientId,
        epoch: room.owner!.epoch,
        generation,
      });
      if (Buffer.byteLength(text) > PREVIEW_MAX_BYTES) {
        this.cancel(peer);
        this.events.inc({ outcome: 'capacity' });
        return;
      }
      for (const recipient of room.peers) {
        if (!authorizedPeers.has(recipient)) continue;
        if (recipient === peer) continue;
        if (!this.state(recipient).enabled) {
          this.events.inc({ outcome: 'opt-out' });
          continue;
        }
        try {
          check(recipient.user);
          if ((recipient.user as Identity & { exp?: number }).exp! * 1000 <= Date.now()) continue;
          if (!this.control.active || generation !== this.control.generation) break;
          const receiving = this.state(recipient);
          if (recipient.ws.bufferedAmount > 64 * 1024) receiving.backlogged = true;
          if (receiving.backlogged && recipient.ws.bufferedAmount < 16 * 1024)
            receiving.backlogged = false;
          if (recipient.ws.readyState !== 1 || receiving.backlogged) {
            this.events.inc({ outcome: 'backlog' });
            continue;
          }
          recipient.ws.send(text);
          state.presentedPose = true;
          this.bytes.inc(Buffer.byteLength(text));
          this.events.inc({ outcome: 'relayed' });
        } catch {
          recipient.ws.close(4403, 'Canvas access ended');
        }
      }
      this.latency.observe((performance.now() - started) / 1000);
    } catch {
      this.cancel(peer);
      this.events.inc({ outcome: 'authorization' });
    } finally {
      state.inFlight = false;
      if (state.pending || state.finalPoses?.length) void this.relay(boardId, room, peer);
    }
  }
  settled(
    peer: Peer,
    coverage: PreviewCoverage | undefined,
    affected: ReadonlySet<string>,
    doc: Y.Doc,
  ) {
    if (!coverage) return;
    const state = this.state(peer),
      sample = state.history.get(`${coverage.gesture}:${coverage.sample}`);
    if (!sample || sample.gesture !== coverage.gesture) return;
    const objects = objectsMap(doc);
    if (
      !sample.poses.every(
        (p) =>
          affected.has(p.id) &&
          objects.has(p.id) &&
          samePreviewPose(p, materializeObject(objects.get(p.id)!, p.id)),
      )
    )
      return;
    if (
      state.latest &&
      state.latest.gesture === coverage.gesture &&
      state.latest.sample <= coverage.sample
    )
      state.latest = undefined;
    for (const [key, previous] of state.history)
      if (previous.gesture === coverage.gesture && previous.sample <= coverage.sample)
        state.history.delete(key);
    return { source: peer.presence.clientId, generation: this.control.generation, ...coverage };
  }
  cancel(peer: Peer) {
    const state = this.states.get(peer);
    if (!state) return;
    state.version++;
    state.pending = undefined;
    state.finalPoses = undefined;
    state.input = undefined;
    state.bound = undefined;
    if (state.presentedPose)
      for (const recipient of state.room?.peers ?? [])
        if (this.states.get(recipient)?.enabled && recipient.ws.readyState === 1)
          recipient.ws.send(
            JSON.stringify({ type: 'preview-reset', v: 1, source: peer.presence.clientId }),
          );
    state.latest = undefined;
    state.presentedPose = false;
    state.history.clear();
  }
  private reset() {
    this.permissions = new WeakMap();
    for (const context of this.contexts.values()) context.refreshAt = 0;
    for (const [peer, state] of this.states) {
      this.cancel(peer);
      this.cancelInk(peer, state);
    }
  }
  remove(peer: Peer) {
    this.cancel(peer);
    const state = this.states.get(peer);
    if (state) this.cancelInk(peer, state);
    this.states.delete(peer);
  }
  async close(nodeId: string) {
    clearInterval(this.timer);
    this.reset();
    this.unsubscribe();
    await this.control.close(nodeId);
  }
}
