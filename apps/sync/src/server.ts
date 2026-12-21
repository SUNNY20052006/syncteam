import { createServer, request, type RequestListener } from 'node:http';
import { networkInterfaces } from 'node:os';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { WebSocketServer, WebSocket } from 'ws';
import type { Db } from 'mongodb';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import {
  Frame,
  frame,
  frames,
  FrameAssembler,
  MAX_FRAME,
  MAX_DOCUMENT,
  presenceSchema,
  validateDocument,
  deletedEdgeReferences,
  objectsMap,
  REMOTE_ORIGIN,
  type Presence,
} from '@syncteam/shared';
import {
  hash,
  HttpError,
  logger,
  membership,
  presenceCollection,
  PRESENCE_LEASE_MS,
  redisConnection,
  settings,
  authorizeSession,
  loadBoardRevision,
  readBoardUpdates,
  reserveEditor,
  renewEditors,
  releaseEditor,
  type Identity,
} from '@syncteam/server';
import { persistUpdate, snapshotDocument, compactBoard } from './persistence.js';
import {
  canServe,
  releaseOwner,
  renewOwners,
  routeOwner,
  registerWorker,
  type ServingOwner,
  OWNER_LEASE_MS,
} from './ownership';
import { WorkScheduler } from './scheduler';
import { ValidationPool } from './validation-pool';
import { BatchController } from './batch-controller';
import { AuthorityBatcher } from './authorization';
import { commentFeed } from './comment-feed';
type Peer = {
  ws: WebSocket;
  user: Identity;
  presence: Presence;
  writable: boolean;
  budget: number;
  refill: number;
  alive: boolean;
  queued: number;
  lastAwareness: number;
  chain: Promise<void>;
};
type Room = {
  doc: Y.Doc;
  seq: number;
  reconciling: boolean;
  peers: Set<Peer>;
  chain: Promise<void>;
  lastActive: number;
  lastSnapshot: number;
  lastSnapshotSeq: number;
  lastCommit: number;
  checkpointing?: boolean;
  remote: Presence[];
  reservations: Map<string, string>;
  owner?: ServingOwner;
  pending: Pending[];
  batching: boolean;
  isolateBatches?: boolean;
  batchTimer?: ReturnType<typeof setTimeout>;
  joining: number;
  presenceTimer?: ReturnType<typeof setTimeout>;
};
type Pending = {
  peer: Peer;
  message: { kind: number; id: number; payload: Uint8Array };
  enqueued: number;
  attempts: number;
  resolve: () => void;
  reject: (error: unknown) => void;
};
export async function createSyncServer(
  db: Db,
  options: { requestHandler?: RequestListener; metricsToken?: string } = {},
) {
  const config = settings(),
    nodeId = randomUUID();
  let closing = false;
  let chunkBytes = 0;
  let queuedBytes = 0;
  let registered = false;
  const ownedMode = process.env.SYNC_COORDINATOR !== '0';
  const liveWork = new WorkScheduler(Number(process.env.SYNC_COMMIT_CONCURRENCY ?? 16));
  const validationWork = new ValidationPool();
  const authority = new AuthorityBatcher(db, config.production);
  const recoveryWork = new WorkScheduler(2);
  const maintenanceWork = new WorkScheduler(1);
  const batchDelay = Number(process.env.SYNC_BATCH_DELAY_MS ?? 0);
  if (!Number.isInteger(batchDelay) || batchDelay < 0 || batchDelay > 250)
    throw new Error('SYNC_BATCH_DELAY_MS must be between 0 and 250');
  const collection = new BatchController(
    process.env.SYNC_ADAPTIVE_BATCHING === '1',
    batchDelay,
    Number(process.env.SYNC_BATCH_NORMAL_MS ?? 100),
  );
  const rssLimit = Number(process.env.SYNC_RSS_SOFT_MB ?? 0) * 1024 * 1024;
  if (!Number.isSafeInteger(rssLimit) || rssLimit < 0) throw new Error('Invalid SYNC_RSS_SOFT_MB');
  const maxClientInflight = Number(process.env.SYNC_CLIENT_INFLIGHT ?? 0);
  if (!Number.isInteger(maxClientInflight) || maxClientInflight < 0 || maxClientInflight > 32)
    throw new Error('SYNC_CLIENT_INFLIGHT must be between 0 and 32');
  const peerRooms = new WeakMap<WebSocket, Room>();
  const tunnels = new Set<import('node:stream').Duplex>();
  const liveCanvas = presenceCollection(db);
  let presenceWrites = Promise.resolve();
  function trackPresence(write: () => Promise<unknown>) {
    presenceWrites = presenceWrites
      .then(async () => {
        await write();
      })
      .catch((error) => {
        logger.warn({ error }, 'Admin presence write failed');
      });
  }
  const presenceId = (clientId: string) => `canvas:${nodeId}:${clientId}`;
  function renewCanvasPresence(peers: { clientId: string; userId: string; boardId: string }[]) {
    if (!peers.length) return;
    const expiresAt = new Date(Date.now() + PRESENCE_LEASE_MS);
    trackPresence(() =>
      liveCanvas.bulkWrite(
        peers.map(({ clientId, userId, boardId }) => ({
          updateOne: {
            filter: { _id: presenceId(clientId) },
            update: { $setOnInsert: { userId, boardId }, $max: { expiresAt } },
            upsert: true,
          },
        })),
        { ordered: false },
      ),
    );
  }
  const rooms = new Map<string, Room>(),
    loading = new Map<string, Promise<Room>>();
  const claims = new Map<string, ServingOwner>();
  const ownerRoutes = new Map<string, Promise<ServingOwner>>();
  async function ownerFor(boardId: string, endpoint: string) {
    const pending = ownerRoutes.get(boardId);
    if (pending) return pending;
    const route = (async () => {
      const owner = await routeOwner(db, boardId, nodeId, endpoint);
      if (owner.nodeId !== nodeId) return owner;
      if (owner.deadline) claims.set(boardId, owner);
      else {
        const existing = claims.get(boardId);
        if (existing?.epoch !== owner.epoch || !canServe(existing))
          throw new HttpError(503, 'OWNER_RECOVERING', 'Coordinator generation is recovering.');
        return existing;
      }
      return owner;
    })();
    ownerRoutes.set(boardId, route);
    try {
      return await route;
    } finally {
      if (ownerRoutes.get(boardId) === route) ownerRoutes.delete(boardId);
    }
  }
  const redis = await redisConnection(),
    subscriber = redis?.duplicate();
  if (subscriber) {
    subscriber.on('error', () =>
      logger.warn('Redis subscription interrupted; journal polling remains active'),
    );
  }
  const registry = new Registry();
  collectDefaultMetrics({
    register: registry,
    eventLoopMonitoringPrecision: Number(process.env.SYNC_EVENT_LOOP_RESOLUTION_MS ?? 10),
  });
  const sockets = new Gauge({
    name: 'syncteam_active_sockets',
    help: 'Connected WebSockets',
    registers: [registry],
  });
  const roomCount = new Gauge({
    name: 'syncteam_active_rooms',
    help: 'Loaded board documents',
    registers: [registry],
  });
  const updates = new Counter({
    name: 'syncteam_updates_total',
    help: 'Durably accepted updates',
    registers: [registry],
  });
  const latency = new Histogram({
    name: 'syncteam_persist_broadcast_seconds',
    help: 'Persistence and broadcast duration',
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.3, 1],
    registers: [registry],
  });
  const queue = new Gauge({
    name: 'syncteam_pending_messages',
    help: 'Queued socket messages',
    registers: [registry],
  });
  const stages = new Histogram({
    name: 'syncteam_stage_seconds',
    help: 'Coordinator processing stages',
    labelNames: ['stage'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 5],
    registers: [registry],
  });
  const failures = new Counter({
    name: 'syncteam_rejections_total',
    help: 'Separated writer rejection causes',
    labelNames: ['cause'],
    registers: [registry],
  });
  const batches = new Histogram({
    name: 'syncteam_batch_messages',
    help: 'Source messages per durable batch',
    buckets: [1, 2, 4, 8, 16, 32],
    registers: [registry],
  });
  const poolWait = (event: { durationMS: number }) =>
    stages.observe({ stage: 'database_pool_wait' }, event.durationMS / 1000);
  db.client.on('connectionCheckedOut', poolWait);
  const databaseOperations = new Counter({
    name: 'syncteam_database_operations_total',
    help: 'Observed MongoDB command units (bulk items counted separately); not Atlas billing or throttle accounting',
    registers: [registry],
  });
  let databaseUnits = 0;
  const commandStarted = (event: { command: Record<string, any> }) => {
    const items = event.command.updates ?? event.command.documents ?? event.command.deletes;
    const units = Array.isArray(items) ? items.length : 1;
    databaseOperations.inc(units);
    databaseUnits += units;
  };
  if (process.env.DB_COMMAND_METRICS === '1' || collection.enabled)
    db.client.on('commandStarted', commandStarted);
  const cacheGauge = new Gauge({
    name: 'syncteam_validation_cache_state',
    help: 'Worker cache counters and decoded-state memory estimates; estimates are not RSS',
    labelNames: ['field'],
    registers: [registry],
    collect() {
      for (const [field, value] of Object.entries(validationWork.stats)) this.set({ field }, value);
    },
  });
  void cacheGauge;
  const windowGauge = new Gauge({
    name: 'syncteam_batch_window_ms',
    help: 'Current bounded collection window',
    registers: [registry],
  });
  const cpuGauge = new Gauge({
    name: 'syncteam_application_cpu_cores',
    help: 'Rolling process CPU including worker threads',
    registers: [registry],
  });
  const lagGauge = new Gauge({
    name: 'syncteam_event_loop_lag_ms',
    help: 'Monotonic lateness of the one-second pressure sampler',
    registers: [registry],
  });
  const ageGauge = new Gauge({
    name: 'syncteam_oldest_queue_ms',
    help: 'Oldest admitted room message age',
    registers: [registry],
  });
  windowGauge.set(collection.windowMs);
  let previousCpu = process.cpuUsage(),
    previousAt = performance.now(),
    previousUnits = databaseUnits;
  const pressureHistory: { cpu: number; units: number; seconds: number }[] = [];
  const pressureTimer = setInterval(() => {
    const now = performance.now(),
      cpu = process.cpuUsage(),
      seconds = (now - previousAt) / 1000;
    pressureHistory.push({
      cpu: (cpu.user + cpu.system - previousCpu.user - previousCpu.system) / 1e6,
      units: databaseUnits - previousUnits,
      seconds,
    });
    if (pressureHistory.length > 10) pressureHistory.shift();
    previousCpu = cpu;
    previousAt = now;
    previousUnits = databaseUnits;
    const elapsed = pressureHistory.reduce((n, s) => n + s.seconds, 0);
    const cores = pressureHistory.reduce((n, s) => n + s.cpu, 0) / elapsed;
    const units = pressureHistory.reduce((n, s) => n + s.units, 0) / elapsed;
    const age = Math.max(
      0,
      ...[...rooms.values()].flatMap((r) =>
        r.pending.length ? [now - r.pending[0].enqueued] : [],
      ),
    );
    const lag = Math.max(0, (seconds - 1) * 1000);
    if (pressureHistory.length >= 10)
      collection.sample({
        cpuCores: cores,
        databaseUnitsPerSecond: units,
        eventLoopLagMs: lag,
        oldestQueueMs: age,
      });
    windowGauge.set(collection.windowMs);
    cpuGauge.set(cores);
    lagGauge.set(lag);
    ageGauge.set(age);
  }, 1000);
  pressureTimer.unref();
  const http = createServer(async (req, res) => {
    if (req.url === '/metrics') {
      if (options.metricsToken && req.headers.authorization !== `Bearer ${options.metricsToken}`) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('Content-Type', registry.contentType);
      res.end(await registry.metrics());
      return;
    }
    if (req.url === '/healthz' || req.url === '/readyz') {
      try {
        if (req.url === '/readyz') {
          await db.command({ ping: 1 });
          if (ownedMode && !closing) {
            await registerWorker(db, nodeId, endpoint());
            registered = true;
          }
        }
        res.statusCode = closing ? 503 : 200;
        res.end(
          JSON.stringify({
            status: closing ? 'closing' : 'ok',
            nodeId,
            notifications: redis?.isReady ? 'redis' : 'journal',
          }),
        );
      } catch {
        res.statusCode = 503;
        res.end('{"status":"unavailable"}');
      }
      return;
    }
    if (options.requestHandler) {
      options.requestHandler(req, res);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_FRAME,
    perMessageDeflate: false,
  });
  function endpoint() {
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('Sync listener unavailable');
    const host =
      process.env.SYNC_ADVERTISE_HOST ??
      (process.env.HOST === '0.0.0.0'
        ? (Object.values(networkInterfaces())
            .flat()
            .find((n) => n && n.family === 'IPv4' && !n.internal)?.address ?? '127.0.0.1')
        : '127.0.0.1');
    return `http://${host}:${address.port}`;
  }
  const send = (ws: WebSocket, data: Uint8Array | string) => {
    if (!canServe(peerRooms.get(ws)?.owner)) {
      ws.close(4410, 'Coordinator authority expired');
      return;
    }
    if (ws.readyState === WebSocket.OPEN) {
      if (ws.bufferedAmount > 2 * MAX_DOCUMENT) {
        ws.close(1013, 'Slow connection; please reconnect');
        return;
      }
      ws.send(data);
    }
  };
  const broadcast = (room: Room, data: Uint8Array | string, except?: WebSocket) => {
    for (const peer of room.peers) if (peer.ws !== except) send(peer.ws, data);
  };
  async function writerAccess(boardId: string, room: Room) {
    const check = await authority.read(
      boardId,
      [...room.peers].map((peer) => peer.user),
    );
    return (peer: Peer) => check(peer.user);
  }
  async function processBatch(boardId: string, room: Room, jobs: Pending[]) {
    const stageStart = performance.now();
    const allowed = await writerAccess(boardId, room);
    stages.observe({ stage: 'authorization' }, (performance.now() - stageStart) / 1000);
    const eligible = jobs.filter((job) => {
      try {
        if (!canServe(room.owner)) throw new HttpError(409, 'OWNER_FENCED', 'Coordinator expired.');
        if (job.peer.writable !== allowed(job.peer))
          throw new HttpError(409, 'ACCESS_CHANGED', 'Canvas permissions changed. Reconnecting.');
        if (!job.peer.writable) throw new HttpError(403, 'READ_ONLY', 'Canvas is read-only.');
        return true;
      } catch (error) {
        job.reject(error);
        return false;
      }
    });
    if (!eligible.length) return;
    const encodingStart = performance.now();
    const validateStart = performance.now();
    const ticket = await validationWork.prepare(
      { boardId, ownerEpoch: room.owner!.epoch, committedSequence: room.seq },
      eligible.map((job) => ({
        payload: job.message.payload,
        offline: job.message.kind === Frame.OfflineUpdate,
      })),
      !!room.owner && process.env.SYNC_INCREMENTAL_VALIDATION !== '0',
      () => {
        const start = performance.now();
        const state = Y.encodeStateAsUpdateV2(room.doc);
        stages.observe({ stage: 'encoding' }, (performance.now() - start) / 1000);
        return state;
      },
    );
    const prepared = ticket.result;
    let committed = false;
    try {
      const accepted = prepared.accepted.map((i) => eligible[i]),
        arrivals = prepared.arrivals;
      for (const i of prepared.rejected)
        eligible[i].reject(
          new HttpError(400, 'UPDATE_REJECTED', 'The document contains unsupported drawing data.'),
        );
      if (!accepted.length) return;
      stages.observe({ stage: 'validation' }, (performance.now() - validateStart) / 1000);
      stages.observe({ stage: 'validation_cpu' }, prepared.cpuMs / 1000);
      const update = prepared.update;
      const commitStart = performance.now();
      let seq: number;
      try {
        seq = await persistUpdate(db, boardId, update, 'batch', {
          imageIds: prepared.imageIds,
          owner: room.owner,
          expectedSeq: room.seq,
          sources: accepted.map((job) => ({
            userId: job.peer.user.id,
            clientId: job.peer.presence.clientId,
            messageId: job.message.id,
          })),
        });
      } catch (error) {
        if (
          error instanceof HttpError &&
          error.code === 'IMAGE_RECOVERY_LIMIT' &&
          accepted.length > 1
        ) {
          // Retry contributors individually so one exhausted image quota cannot
          // prevent an unrelated teammate's drawing from being acknowledged.
          room.isolateBatches = true;
          room.pending.unshift(...accepted);
          return;
        }
        if (
          error instanceof HttpError &&
          error.code === 'REVISION_CONFLICT' &&
          accepted.every((job) => job.attempts < 4)
        ) {
          failures.inc({ cause: 'REVISION_CONFLICT' });
          await reconcileRoom(boardId, room);
          for (const job of accepted) {
            job.attempts++;
            room.pending.push(job);
          }
          return;
        }
        if (error instanceof HttpError && error.code === 'EDITOR_LEASE_EXPIRED') {
          const state = await db
            .collection('boards')
            .aggregate([
              { $match: { id: boardId } },
              { $project: { editorLeases: 1, serverNow: '$$NOW' } },
            ])
            .next();
          for (const job of accepted) {
            const valid = state?.editorLeases?.some(
              (lease: any) =>
                lease.clientId === job.peer.presence.clientId &&
                lease.userId === job.peer.user.id &&
                lease.expiresAt > state.serverNow,
            );
            if (valid) room.pending.push(job);
            else {
              failures.inc({ cause: 'EDITOR_LEASE_EXPIRED' });
              job.reject(error);
            }
          }
          return;
        }
        // A failed reply may follow a successful database commit. Drop staging
        // and read the authoritative journal before another prepare can occur.
        await validationWork.discard(ticket.key);
        if (!(error instanceof HttpError)) await reconcileRoom(boardId, room);
        throw error;
      }
      stages.observe({ stage: 'commit' }, (performance.now() - commitStart) / 1000);
      Y.applyUpdateV2(room.doc, update);
      room.seq = seq;
      room.lastCommit = performance.now();
      await validationWork.commit(ticket.key, seq);
      committed = true;
      const fanoutStart = performance.now();
      const offlineSenders = [
        ...new Set(
          accepted
            .filter((job) => job.message.kind === Frame.OfflineUpdate)
            .map((job) => job.peer.ws),
        ),
      ];
      await broadcastUpdate(
        boardId,
        room,
        update,
        undefined,
        [...new Set(arrivals)].slice(0, 100),
        offlineSenders.length === 1 ? offlineSenders[0] : undefined,
      );
      for (const job of accepted) {
        send(job.peer.ws, frame(Frame.Ack, new Uint8Array(), job.message.id));
        job.resolve();
        updates.inc();
      }
      for (const job of accepted)
        if (Math.random() < Number(process.env.SYNC_TRACE_SAMPLE_RATE ?? 0))
          logger.info(
            {
              syncTrace: {
                clientId: job.peer.presence.clientId,
                messageId: job.message.id,
                inputQueueMs: stageStart - job.enqueued,
                authorizationMs: encodingStart - stageStart,
                validationMs: commitStart - validateStart,
                commitMs: fanoutStart - commitStart,
                fanoutMs: performance.now() - fanoutStart,
              },
            },
            'Committed batch timing',
          );
      stages.observe({ stage: 'fanout' }, (performance.now() - fanoutStart) / 1000);
      batches.observe(accepted.length);
      latency.observe((performance.now() - stageStart) / 1000);
      void publishUpdate(boardId, seq, [...new Set(arrivals)].slice(0, 100));
    } finally {
      if (!committed) await validationWork.discard(ticket.key);
    }
  }
  function drain(boardId: string, room: Room) {
    if (room.batching || !room.pending.length) return;
    room.batching = true;
    const dispatch = () => {
      room.batchTimer = undefined;
      if (closing) {
        room.batching = false;
        return;
      }
      room.chain = room.chain
        .then(async () => {
          const jobs: Pending[] = [];
          let size = 0;
          while (
            room.pending.length &&
            jobs.length <
              (room.isolateBatches || process.env.SYNC_BATCHING === '0'
                ? 1
                : Number(process.env.SYNC_BATCH_MESSAGES ?? 32))
          ) {
            const next = room.pending[0];
            if (jobs.length && size + next.message.payload.length > 512 * 1024) break;
            jobs.push(room.pending.shift()!);
            size += next.message.payload.length;
          }
          try {
            await (size > 256 * 1024 ? recoveryWork : liveWork).run(() => {
              for (const job of jobs)
                stages.observe({ stage: 'queue' }, (performance.now() - job.enqueued) / 1000);
              return processBatch(boardId, room, jobs);
            });
          } catch (error) {
            const cause = error instanceof HttpError ? error.code : 'INTERNAL';
            failures.inc({ cause });
            for (const job of jobs) job.reject(error);
          }
        })
        .catch((error) => logger.error({ error }, 'Batch dispatch failed'))
        .finally(() => {
          room.batching = false;
          if (!room.pending.length) room.isolateBatches = false;
          drain(boardId, room);
        });
    };
    const wait = collection.deadline(room.pending[0].enqueued);
    if (wait) room.batchTimer = setTimeout(dispatch, wait);
    else setImmediate(dispatch);
  }
  function submit(
    boardId: string,
    room: Room,
    peer: Peer,
    message: Pending['message'],
    enqueued: number,
  ) {
    return new Promise<void>((resolve, reject) => {
      room.pending.push({ peer, message, enqueued, attempts: 0, resolve, reject });
      drain(boardId, room);
    });
  }
  async function broadcastUpdate(
    boardId: string,
    room: Room,
    update: Uint8Array,
    except?: WebSocket,
    arrivals: string[] = [],
    arrivalSender?: WebSocket,
  ) {
    const allowed = await writerAccess(boardId, room);
    const parts = frames(Frame.Update, update);
    for (const peer of room.peers) {
      try {
        if (peer.writable !== allowed(peer)) {
          peer.ws.close(4410, 'Canvas permissions changed');
          continue;
        }
      } catch (error) {
        peer.ws.close(
          error instanceof HttpError && error.status === 401 ? 4401 : 4403,
          'Access ended; local copy retained',
        );
        continue;
      }
      if (peer.ws !== except) for (const part of parts) send(peer.ws, part);
      if (arrivals.length && peer.ws !== arrivalSender)
        send(peer.ws, JSON.stringify({ type: 'arrivals', ids: arrivals }));
    }
  }
  const comments = commentFeed(
    db,
    () => [...rooms.keys()],
    async (boardId) => {
      const room = rooms.get(boardId);
      if (!room) return;
      const notification = room.chain.then(async () => {
        const allowed = await writerAccess(boardId, room);
        for (const peer of room.peers) {
          try {
            if (peer.writable !== allowed(peer)) peer.ws.close(4410, 'Canvas permissions changed');
            else send(peer.ws, JSON.stringify({ type: 'comments-changed' }));
          } catch (error) {
            if (error instanceof HttpError && [401, 403].includes(error.status))
              peer.ws.close(error.status === 401 ? 4401 : 4403, 'Board access ended');
            else throw error;
          }
        }
      });
      room.chain = notification.catch((error) =>
        logger.warn({ error }, 'Comment notification deferred'),
      );
      await notification;
    },
  );
  async function publishUpdate(boardId: string, seq: number, arrivals: string[] = []) {
    if (redis)
      await redis
        .publish(
          'syncteam:events',
          JSON.stringify({
            type: 'update',
            nodeId,
            boardId,
            seq,
            ...(arrivals.length ? { arrivals } : {}),
          }),
        )
        .catch(() => logger.warn('Redis notification unavailable; journal polling remains active'));
  }
  function detachDeleted(doc: Y.Doc, stale = deletedEdgeReferences(doc)) {
    if (!stale.length) return;
    let repair: Uint8Array | undefined;
    const capture = (update: Uint8Array) => {
      repair = update;
    };
    doc.on('updateV2', capture);
    try {
      doc.transact(() => {
        const objects = objectsMap(doc);
        for (const { id, key } of stale) objects.get(id)?.delete(key);
      }, REMOTE_ORIGIN);
    } finally {
      doc.off('updateV2', capture);
    }
    return repair;
  }
  async function persistKnownRepairs(boardId: string, doc: Y.Doc, room?: Room) {
    const stale = deletedEdgeReferences(doc);
    if (!stale.length) return;
    const candidate = new Y.Doc();
    try {
      Y.applyUpdateV2(candidate, Y.encodeStateAsUpdateV2(doc));
      const repair = detachDeleted(candidate, stale);
      if (!repair) return;
      const seq = await persistUpdate(db, boardId, repair, 'server-detach', {
        owner: room?.owner,
        expectedSeq: room?.seq,
      });
      Y.applyUpdateV2(doc, repair);
      if (room) room.seq = seq;
      return repair;
    } finally {
      candidate.destroy();
    }
  }
  function awareness(room: Room) {
    if (room.presenceTimer) return;
    room.presenceTimer = setTimeout(() => {
      room.presenceTimer = undefined;
      broadcast(
        room,
        JSON.stringify({
          type: 'presence',
          peers: [...room.peers].map((p) => p.presence).concat(room.remote),
        }),
      );
    }, 50);
    room.presenceTimer.unref();
  }
  async function publishPresence(boardId: string, room: Room) {
    if (room.owner) return;
    if (!redis) return;
    if (!redis.isReady) return;
    try {
      const key = `syncteam:presence:${boardId}:${nodeId}`;
      if (room.peers.size)
        await redis.set(key, JSON.stringify([...room.peers].map((p) => p.presence)), { EX: 35 });
      else await redis.del(key);
      await redis.publish('syncteam:events', JSON.stringify({ nodeId, boardId, type: 'presence' }));
    } catch {
      logger.warn('Redis presence notification unavailable');
    }
  }
  async function refreshPresence(boardId: string, room: Room) {
    if (room.owner) return;
    if (!redis) return;
    const keys: string[] = [];
    for await (const key of redis.scanIterator({
      MATCH: `syncteam:presence:${boardId}:*`,
      COUNT: 50,
    }))
      if (!key.endsWith(nodeId)) keys.push(key);
    room.remote = keys.length
      ? (await redis.mGet(keys)).flatMap((raw) => (raw ? JSON.parse(raw) : []))
      : [];
    awareness(room);
  }
  async function reconcileRoom(boardId: string, room: Room, knownSeq?: number) {
    const head =
      knownSeq === undefined
        ? await db
            .collection('boards')
            .findOne({ id: boardId, deleted: { $ne: true } }, { projection: { seq: 1 } })
        : { seq: knownSeq };
    if (!head) {
      await validationWork.forget(boardId);
      for (const peer of room.peers) peer.ws.close(4403, 'Board access ended');
      return;
    }
    if ((head.seq ?? 0) <= room.seq) return;
    await validationWork.forget(boardId);
    const revision = await readBoardUpdates(db, boardId, room.seq);
    for (const update of revision.updates) Y.applyUpdateV2(room.doc, update);
    room.seq = revision.seq;
    if (revision.updates.length)
      await broadcastUpdate(boardId, room, Y.mergeUpdatesV2(revision.updates));
    const repair = await persistKnownRepairs(boardId, room.doc, room);
    if (repair) await reconcileRoom(boardId, room);
  }
  if (subscriber)
    void subscriber
      .connect()
      .then(() =>
        subscriber.subscribe('syncteam:events', (raw) => {
          if (closing) return;
          void (async () => {
            const event = JSON.parse(raw);
            if (event.nodeId === nodeId) return;
            const room = rooms.get(event.boardId) ?? (await loading.get(event.boardId));
            if (!room) return;
            if (room.owner) return;
            if (event.type === 'update') {
              room.chain = room.chain
                .then(async () => {
                  await reconcileRoom(
                    event.boardId,
                    room,
                    typeof event.seq === 'number' ? event.seq : undefined,
                  );
                  if (event.arrivals?.length)
                    broadcast(
                      room,
                      JSON.stringify({ type: 'arrivals', ids: event.arrivals.slice(0, 100) }),
                    );
                })
                .catch((error) => logger.error({ error }, 'Redis update failed'));
            }
            if (event.type === 'presence')
              void refreshPresence(event.boardId, room).catch((error) =>
                logger.error({ error }, 'Presence refresh failed'),
              );
          })().catch((error) => logger.error({ error }, 'Invalid Redis event'));
        }),
      )
      .catch(() =>
        logger.warn('Redis subscription unavailable; durable journal recovery remains active'),
      );
  async function roomFor(id: string, owner?: ServingOwner) {
    const previous = rooms.get(id);
    if (previous && previous.owner?.epoch !== owner?.epoch) {
      if (previous.owner) previous.owner.deadline = 0;
      for (const peer of previous.peers) peer.ws.close(4410, 'Coordinator generation changed');
      await previous.chain;
      await validationWork.forget(id);
      previous.doc.destroy();
      rooms.delete(id);
    }
    if (rooms.has(id)) {
      const room = rooms.get(id)!;
      room.joining++;
      return room;
    }
    if (loading.has(id)) {
      const room = await loading.get(id)!;
      room.joining++;
      return room;
    }
    if (rooms.size + loading.size >= Number(process.env.MAX_ACTIVE_ROOMS ?? 500))
      throw new HttpError(503, 'SERVER_BUSY', 'Server is at board capacity.');
    if (rssLimit && process.memoryUsage.rss() >= rssLimit)
      throw new HttpError(
        503,
        'SERVER_BUSY',
        'Memory capacity is busy; local changes are retained.',
      );
    const promise = (async () => {
      const revision = await loadBoardRevision(db, id);
      validateDocument(revision.doc);
      const room: Room = {
        doc: revision.doc,
        seq: revision.seq,
        reconciling: false,
        peers: new Set(),
        chain: Promise.resolve(),
        lastActive: Date.now(),
        lastSnapshot: Date.now(),
        lastSnapshotSeq: revision.seq,
        lastCommit: 0,
        remote: [],
        reservations: new Map(),
        owner,
        pending: [],
        batching: false,
        joining: 0,
      };
      try {
        const repair = await persistKnownRepairs(id, room.doc, room);
        if (repair) await reconcileRoom(id, room);
      } catch (error) {
        room.doc.destroy();
        throw error;
      }
      rooms.set(id, room);
      roomCount.set(rooms.size);
      return room;
    })();
    loading.set(id, promise);
    try {
      const room = await promise;
      room.joining++;
      return room;
    } finally {
      loading.delete(id);
    }
  }
  http.on('upgrade', (req, socket, head) => {
    void (async () => {
      if (closing) throw new HttpError(503, 'CLOSING', 'Server restarting');
      if (rssLimit && process.memoryUsage().rss >= rssLimit)
        throw new HttpError(
          503,
          'MEMORY_PRESSURE',
          'Canvas capacity is busy. Please retry shortly.',
        );
      if (wss.clients.size >= Number(process.env.MAX_CONNECTIONS_PER_NODE ?? 1000))
        throw new HttpError(503, 'SERVER_BUSY', 'Server is at connection capacity.');
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws' || req.headers.origin !== config.origin)
        throw new HttpError(403, 'ORIGIN_DENIED', 'Origin denied');
      const ticket = url.searchParams.get('ticket');
      const boardId = url.searchParams.get('boardId');
      if (!ticket || !boardId || ticket.length > 128 || boardId.length > 64)
        throw new HttpError(401, 'UNAUTHORIZED', 'Missing ticket');
      let owner: ServingOwner | undefined;
      if (
        ownedMode ||
        (await db
          .collection('boards')
          .findOne({ id: boardId, syncMode: 'coordinator-v1' }, { projection: { id: 1 } }))
      ) {
        const preview = await db
          .collection('ws_tickets')
          .findOne({ tokenHash: hash(ticket), boardId, expiresAt: { $gt: new Date() } });
        if (!preview) throw new HttpError(401, 'UNAUTHORIZED', 'Expired ticket');
        await Promise.all([
          authorizeSession(db, preview.user),
          membership(db, boardId, preview.user.id),
        ]);
        const address = http.address();
        if (!address || typeof address === 'string') throw new Error('Sync listener unavailable');
        const host =
          process.env.SYNC_ADVERTISE_HOST ??
          (process.env.HOST === '0.0.0.0'
            ? (Object.values(networkInterfaces())
                .flat()
                .find((n) => n && n.family === 'IPv4' && !n.internal)?.address ?? '127.0.0.1')
            : '127.0.0.1');
        const endpoint = `http://${host}:${address.port}`;
        if (!registered) {
          await registerWorker(db, nodeId, endpoint);
          registered = true;
        }
        owner = await ownerFor(boardId, endpoint);
        if (owner.nodeId !== nodeId) {
          if (owner.endpoint === endpoint)
            throw new HttpError(503, 'OWNER_RECOVERING', 'Previous coordinator lease is expiring.');
          if (tunnels.size >= 1000)
            throw new HttpError(503, 'SERVER_BUSY', 'Gateway capacity reached.');
          const target = new URL(owner.endpoint);
          if (target.protocol !== 'http:') throw new Error('Invalid coordinator route');
          const hops = Number(req.headers['x-syncteam-route-hop'] ?? 0);
          if (!Number.isInteger(hops) || hops > 2)
            throw new HttpError(503, 'ROUTE_CHANGED', 'Coordinator route is changing.');
          const proxy = request(target, {
            path: req.url,
            method: 'GET',
            headers: { ...req.headers, 'x-syncteam-route-hop': String(hops + 1) },
            timeout: 5000,
          });
          tunnels.add(socket);
          socket.on('error', () => socket.destroy());
          const finish = () => {
            tunnels.delete(socket);
            proxy.destroy();
          };
          socket.once('close', finish);
          proxy.on('upgrade', (response, upstream, upstreamHead) => {
            upstream.on('error', () => socket.destroy());
            proxy.setTimeout(0);
            tunnels.add(upstream);
            upstream.once('close', () => {
              tunnels.delete(upstream);
              socket.destroy();
            });
            socket.once('close', () => upstream.destroy());
            socket.write(
              'HTTP/1.1 101 Switching Protocols\r\n' +
                Object.entries(response.headers)
                  .map(([key, value]) => `${key}: ${value}`)
                  .join('\r\n') +
                '\r\n\r\n',
            );
            if (upstreamHead.length) socket.write(upstreamHead);
            if (head.length) upstream.write(head);
            socket.pipe(upstream);
            upstream.pipe(socket);
          });
          proxy.on('response', (response) => {
            socket.end(
              `HTTP/1.1 ${response.statusCode ?? 503} Rejected\r\nConnection: close\r\n\r\n`,
            );
          });
          proxy.on('timeout', () => proxy.destroy());
          proxy.on('error', () => socket.destroy());
          proxy.end();
          return;
        }
      }
      const record = await db
        .collection('ws_tickets')
        .findOneAndDelete({ tokenHash: hash(ticket), boardId, expiresAt: { $gt: new Date() } });
      if (!record) throw new HttpError(401, 'UNAUTHORIZED', 'Expired ticket');
      const user = record.user as Identity;
      await authorizeSession(db, user);
      const { board, role } = await membership(db, boardId, user.id);
      const room = await roomFor(boardId, owner);
      // The gate controls new migrations; an already-owned board always keeps its fences.
      const clientId = randomUUID();
      const writable = role !== 'viewer' && !board.archived;
      // Reserve inside the room's serial queue, so simultaneous upgrades cannot pass together.
      const admit = room.chain.then(async () => {
        if (!writable) return;
        if (!(await reserveEditor(db, boardId, user.id, clientId)))
          throw new HttpError(409, 'BOARD_FULL', 'This board already has four editors.');
        if (socket.destroyed) {
          await releaseEditor(db, boardId, clientId);
          throw new Error('Socket closed during upgrade');
        }
        room.reservations.set(clientId, user.id);
      });
      room.chain = admit.catch(() => {});
      try {
        await admit;
      } finally {
        room.joining--;
      }
      const reservationExpiry = setTimeout(() => {
        room.reservations.delete(clientId);
        void releaseEditor(db, boardId, clientId).catch(() => {});
      }, 30000);
      reservationExpiry.unref();
      wss.handleUpgrade(req, socket, head, (ws) => {
        clearTimeout(reservationExpiry);
        room.reservations.delete(clientId);
        const assembler = new FrameAssembler();
        let reservedChunkBytes = 0;
        let chunkInFlight = false;
        let chunkExpiry: ReturnType<typeof setTimeout> | undefined;
        function releaseChunks() {
          chunkBytes -= reservedChunkBytes;
          reservedChunkBytes = 0;
          clearTimeout(chunkExpiry);
          assembler.reset();
        }
        const peer: Peer = {
          ws,
          user,
          writable,
          presence: {
            userId: user.id,
            name: user.displayName,
            color: user.avatarColor,
            clientId,
            selection: [],
          },
          budget: MAX_DOCUMENT + MAX_FRAME,
          refill: Date.now(),
          alive: true,
          queued: 0,
          lastAwareness: 0,
          chain: Promise.resolve(),
        };
        room.peers.add(peer);
        peerRooms.set(ws, room);
        renewCanvasPresence([{ clientId, userId: user.id, boardId }]);
        sockets.inc();
        room.lastActive = Date.now();
        awareness(room);
        void publishPresence(boardId, room).catch((error) =>
          logger.error({ error }, 'Presence publish failed'),
        );
        send(
          ws,
          JSON.stringify({
            type: 'ready',
            role,
            writable,
            clientId,
            nodeId,
            ...(maxClientInflight ? { maxInflightUpdates: maxClientInflight } : {}),
          }),
        );
        send(ws, frame(Frame.Vector, Y.encodeStateVector(room.doc)));
        ws.on('pong', () => {
          peer.alive = true;
        });
        let tokenExpiry: ReturnType<typeof setTimeout> | undefined;
        let renewalNotice: ReturnType<typeof setTimeout> | undefined;
        let renewalDue = false;
        let renewing = false;
        function scheduleSession(identity: Identity) {
          clearTimeout(tokenExpiry);
          clearTimeout(renewalNotice);
          renewalDue = false;
          const expiresAt = (identity as Identity & { exp?: number }).exp;
          if (!expiresAt) return;
          const remaining = Math.max(1, expiresAt * 1000 - Date.now());
          tokenExpiry = setTimeout(() => ws.close(4401, 'Session renewal required'), remaining);
          renewalNotice = setTimeout(
            () => {
              renewalDue = true;
              send(ws, JSON.stringify({ type: 'renew-session' }));
            },
            Math.max(1, remaining - 30000),
          );
          tokenExpiry.unref();
          renewalNotice.unref();
        }
        scheduleSession(user);
        ws.on('error', (error) => logger.warn({ error, boardId }, 'Socket error'));
        ws.on('message', (raw, binary) => {
          const receivedAt = performance.now();
          if (peer.queued >= 64) {
            ws.close(1008, 'Too many pending messages');
            return;
          }
          peer.queued++;
          queue.inc();
          const bytes = Array.isArray(raw)
            ? Buffer.concat(raw)
            : raw instanceof ArrayBuffer
              ? Buffer.from(raw)
              : raw;
          if (
            queuedBytes + bytes.byteLength >
            Number(process.env.MAX_QUEUED_SOCKET_BYTES ?? 64 * 1024 * 1024)
          ) {
            peer.queued--;
            queue.dec();
            ws.close(1013, 'Server catch-up queue is busy');
            return;
          }
          queuedBytes += bytes.byteLength;
          const handled = (binary ? peer.chain : Promise.resolve())
            .then(async () => {
              if (ws.readyState !== WebSocket.OPEN) return;
              room.lastActive = Date.now();
              peer.budget = Math.min(
                MAX_DOCUMENT + MAX_FRAME,
                peer.budget + (Date.now() - peer.refill) * 1024,
              );
              peer.refill = Date.now();
              peer.budget -= bytes.byteLength;
              if (peer.budget < 0)
                throw new HttpError(429, 'RATE_LIMITED', 'Too much data; reconnect to retry.');
              if (!binary) {
                if (bytes.byteLength > 8192) throw new Error('Awareness too large');
                const message = JSON.parse(bytes.toString());
                if (message?.type === 'reauth') {
                  if (
                    !renewalDue ||
                    renewing ||
                    typeof message.ticket !== 'string' ||
                    !/^[a-zA-Z0-9_-]{43}$/.test(message.ticket)
                  )
                    throw new HttpError(401, 'SESSION_EXPIRED', 'Please renew your session.');
                  renewing = true;
                  try {
                    const ticket = await db.collection('ws_tickets').findOneAndDelete({
                      tokenHash: hash(message.ticket),
                      boardId,
                      expiresAt: { $gt: new Date() },
                    });
                    const renewed = ticket?.user as (Identity & { exp?: number }) | undefined;
                    const previousExpiry = (peer.user as Identity & { exp?: number }).exp ?? 0;
                    if (
                      !renewed ||
                      renewed.id !== peer.user.id ||
                      renewed.sessionId !== peer.user.sessionId ||
                      renewed.guestBoardId !== peer.user.guestBoardId ||
                      !renewed.exp ||
                      renewed.exp <= previousExpiry ||
                      renewed.exp * 1000 <= Date.now()
                    )
                      throw new HttpError(401, 'SESSION_EXPIRED', 'Please sign in again.');
                    await authorizeSession(db, renewed);
                    const access = await membership(db, boardId, renewed.id);
                    if (
                      access.role !== role ||
                      (access.role !== 'viewer' && !access.board.archived) !== writable
                    )
                      throw new HttpError(
                        409,
                        'ACCESS_CHANGED',
                        'Canvas access changed. Reconnecting.',
                      );
                    // Expiry/revocation still applies. Only a fresh one-use ticket
                    // from this same session can renew this existing socket.
                    if (
                      ws.readyState !== WebSocket.OPEN ||
                      (previousExpiry && previousExpiry * 1000 <= Date.now())
                    )
                      return;
                    peer.user = renewed;
                    scheduleSession(renewed);
                    send(ws, JSON.stringify({ type: 'session-renewed' }));
                  } finally {
                    renewing = false;
                  }
                  return;
                }
                const input = presenceSchema.parse(message);
                if (Date.now() - peer.lastAwareness < 50) return;
                peer.lastAwareness = Date.now();
                peer.presence = {
                  ...peer.presence,
                  cursor: input.cursor,
                  selection: input.selection,
                  editing: peer.writable ? input.editing : undefined,
                  viewport: input.viewport,
                  mark:
                    peer.writable && input.mark
                      ? { ...input.mark, until: Date.now() + 1600 }
                      : undefined,
                };
                awareness(room);
                if (redis) void publishPresence(boardId, room);
                return;
              }
              if (!writable && bytes[0] !== Frame.Vector)
                throw new HttpError(403, 'READ_ONLY', 'This canvas is read-only.');
              if (bytes[0] === Frame.Vector && bytes.length > 128 * 1024)
                throw new Error('State vector is too large');
              if (bytes[0] === Frame.Chunk && reservedChunkBytes === 0) {
                if (bytes.length < 14 || bytes[5] === Frame.Vector)
                  throw new Error('Invalid chunk header');
                const total = bytes.readUInt32BE(6);
                if (
                  total > MAX_DOCUMENT ||
                  total + chunkBytes >
                    Number(process.env.MAX_CATCHUP_BUFFER_BYTES ?? 64 * 1024 * 1024)
                )
                  throw new HttpError(
                    429,
                    'CATCHUP_BUSY',
                    'Catch-up capacity is busy. Reconnecting.',
                  );
                reservedChunkBytes = total;
                chunkBytes += total;
                chunkExpiry = setTimeout(() => {
                  releaseChunks();
                  ws.close(1008, 'Incomplete catch-up stream');
                }, 15000);
                chunkExpiry.unref();
              }
              const message = assembler.accept(new Uint8Array(bytes));
              if (!message) return;
              if (reservedChunkBytes) {
                chunkInFlight = true;
                clearTimeout(chunkExpiry);
              }
              if (message.kind === Frame.Vector) {
                await Promise.all([
                  membership(db, boardId, peer.user.id),
                  authorizeSession(db, peer.user),
                ]);
                await room.chain;
                await reconcileRoom(boardId, room);
                (await writerAccess(boardId, room))(peer);
                for (const part of frames(
                  Frame.Update,
                  Y.encodeStateAsUpdateV2(room.doc, message.payload),
                ))
                  send(ws, part);
                return;
              }
              if (message.kind !== Frame.Update && message.kind !== Frame.OfflineUpdate) return;
              if (!writable)
                throw new HttpError(
                  403,
                  'READ_ONLY',
                  'You no longer have edit access. Export your local copy.',
                );
              await submit(boardId, room, peer, message, receivedAt);
            })
            .catch((error) => {
              // Independent awareness handlers do not own an in-flight binary reservation.
              if (binary || !chunkInFlight) releaseChunks();
              logger.warn({ error, boardId }, 'Message rejected');
              send(
                ws,
                JSON.stringify({
                  type: 'error',
                  code: error instanceof HttpError ? error.code : 'UPDATE_REJECTED',
                  message:
                    error instanceof HttpError
                      ? error.message
                      : 'The update could not be saved. Your local changes are retained.',
                }),
              );
              ws.close(
                error instanceof HttpError
                  ? error.status === 403
                    ? 4403
                    : error.status === 401
                      ? 4401
                      : ['ACCESS_CHANGED', 'OWNER_FENCED', 'EDITOR_LEASE_EXPIRED'].includes(
                            error.code,
                          )
                        ? 4410
                        : 1011
                  : 1011,
                'Update rejected; local copy retained',
              );
            })
            .finally(() => {
              if (binary && chunkInFlight) {
                releaseChunks();
                chunkInFlight = false;
              }
              peer.queued--;
              queue.dec();
              queuedBytes -= bytes.byteLength;
            });
          if (binary) peer.chain = handled;
        });
        ws.on('close', () => {
          if (!chunkInFlight) releaseChunks();
          clearTimeout(tokenExpiry);
          clearTimeout(renewalNotice);
          room.peers.delete(peer);
          trackPresence(() => liveCanvas.deleteOne({ _id: presenceId(clientId) }));
          sockets.dec();
          room.lastActive = Date.now();
          awareness(room);
          void releaseEditor(db, boardId, clientId).catch(() =>
            logger.warn('Editor lease cleanup deferred until expiry'),
          );
          if (redis)
            void publishPresence(boardId, room).catch((error) =>
              logger.error({ error }, 'Presence cleanup failed'),
            );
        });
      });
    })().catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      logger.warn(
        { status, code: error instanceof HttpError ? error.code : 'INTERNAL_ERROR' },
        'WebSocket admission rejected',
      );
      socket.write(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    });
  });
  const timer = setInterval(() => {
    const active: { clientId: string; userId: string; boardId: string }[] = [];
    for (const [id, room] of rooms) {
      for (const peer of room.peers) {
        if (!peer.alive) {
          peer.ws.terminate();
          continue;
        }
        peer.alive = false;
        peer.ws.ping();
        if (peer.ws.readyState === WebSocket.OPEN)
          active.push({ clientId: peer.presence.clientId, userId: peer.user.id, boardId: id });
      }
      const writers = [...room.peers].filter((peer) => peer.writable);
      if (writers.length)
        void renewEditors(
          db,
          id,
          writers.map((peer) => ({ userId: peer.user.id, clientId: peer.presence.clientId })),
        )
          .then((active) => {
            for (const peer of writers)
              if (!active.has(peer.presence.clientId)) peer.ws.close(4410, 'Editor lease expired');
          })
          .catch(() => {
            for (const peer of writers) peer.ws.close(1013, 'Editor lease unavailable');
          });
      if (redis) {
        void publishPresence(id, room)
          .then(() => refreshPresence(id, room))
          .catch((error) => logger.error({ error }, 'Presence heartbeat failed'));
      }
      room.chain = room.chain
        .then(async () => {
          const allowed = await writerAccess(id, room);
          for (const peer of room.peers) {
            try {
              if (peer.writable !== allowed(peer))
                peer.ws.close(4410, 'Board access changed; reconnecting');
            } catch (error) {
              if (error instanceof HttpError && [401, 403].includes(error.status))
                peer.ws.close(
                  error.status === 401 ? 4401 : 4403,
                  'Access ended; local copy retained',
                );
              else throw error;
            }
          }
          if (
            !room.checkpointing &&
            (((Date.now() - room.lastSnapshot > 600000 || room.seq - room.lastSnapshotSeq >= 512) &&
              ((!room.pending.length && performance.now() - room.lastCommit > 2000) ||
                Date.now() - room.lastSnapshot > 720000 ||
                room.seq - room.lastSnapshotSeq >= 1024)) ||
              (!room.peers.size && Date.now() - room.lastActive > 30000))
          ) {
            room.checkpointing = true;
            const checkpointSeq = room.seq;
            const checkpoint = maintenanceWork
              .run(async () => {
                if (await compactBoard(db, id, room.owner)) return true;
                if (!room.owner) {
                  await snapshotDocument(db, id, room.doc);
                  return true;
                }
                return false;
              })
              .then((saved) => {
                if (saved) {
                  room.lastSnapshot = Date.now();
                  room.lastSnapshotSeq = checkpointSeq;
                }
              })
              .catch((error) => logger.warn({ error }, 'Checkpoint deferred'))
              .finally(() => {
                room.checkpointing = false;
              });
            if (!room.peers.size) await checkpoint;
          }
          if (
            !room.peers.size &&
            !room.joining &&
            !room.pending.length &&
            !room.batching &&
            Date.now() - room.lastActive > 30000
          ) {
            await validationWork.forget(id);
            room.doc.destroy();
            rooms.delete(id);
            roomCount.set(rooms.size);
            if (room.owner) {
              claims.delete(id);
              await releaseOwner(db, id, room.owner);
            }
          }
        })
        .catch((error) => logger.error({ error }, 'Room maintenance failed'));
    }
    renewCanvasPresence(active);
  }, 15000);
  timer.unref();
  let renewing = false;
  const ownerTimer = setInterval(
    () => {
      if (renewing || closing) return;
      renewing = true;
      const targets = [...rooms]
        .filter(([, room]) => room.owner)
        .map(([id, room]) => ({ id, owner: room.owner! }));
      void (ownedMode ? registerWorker(db, nodeId, endpoint()) : Promise.resolve())
        .then(() => renewOwners(db, targets))
        .catch((error) => {
          logger.warn({ error }, 'Coordinator renewal failed');
          return new Set<string>();
        })
        .then((valid) => {
          for (const target of targets)
            if (!valid.has(target.id)) {
              target.owner.deadline = 0;
              failures.inc({ cause: 'OWNER_FENCED' });
              for (const peer of rooms.get(target.id)?.peers ?? [])
                peer.ws.close(4410, 'Coordinator lease ended');
            }
        })
        .finally(() => {
          renewing = false;
        });
    },
    Math.floor(OWNER_LEASE_MS / 5),
  );
  ownerTimer.unref();
  let pollingHeads = false;
  async function pollJournal() {
    if (pollingHeads || closing || !rooms.size) return;
    pollingHeads = true;
    const targets = [...rooms].filter(([, room]) => !room.owner);
    if (!targets.length) {
      pollingHeads = false;
      return;
    }
    try {
      const rows = await db
        .collection('boards')
        .find({ id: { $in: targets.map(([id]) => id) }, deleted: { $ne: true } })
        .project({ _id: 0, id: 1, seq: 1 })
        .toArray();
      if (closing) return;
      const heads = new Map(rows.map((row) => [row.id as string, Number(row.seq ?? 0)]));
      for (const [id, room] of targets) {
        if (rooms.get(id) !== room) continue;
        const seq = heads.get(id);
        if (seq === undefined) {
          for (const peer of room.peers) peer.ws.close(4403, 'Board access ended');
          continue;
        }
        if (room.reconciling || seq <= room.seq) continue;
        room.reconciling = true;
        room.chain = room.chain
          .then(() => reconcileRoom(id, room, seq))
          .catch(() => {
            for (const peer of room.peers) peer.ws.close(1013, 'Journal recovery required');
          })
          .finally(() => {
            room.reconciling = false;
          });
      }
    } finally {
      pollingHeads = false;
    }
  }
  const journalPoll = setInterval(
    () => {
      void pollJournal().catch(() => {
        for (const room of rooms.values())
          for (const peer of room.peers) peer.ws.close(1013, 'Journal recovery required');
      });
    },
    Number(process.env.JOURNAL_POLL_MS ?? 1000),
  );
  journalPoll.unref();
  async function close() {
    closing = true;
    await comments.close();
    clearInterval(timer);
    clearInterval(journalPoll);
    clearInterval(ownerTimer);
    clearInterval(pressureTimer);
    db.client.off('connectionCheckedOut', poolWait);
    db.client.off('commandStarted', commandStarted);
    for (const socket of tunnels) socket.destroy();
    for (const room of rooms.values()) {
      clearTimeout(room.batchTimer);
      clearTimeout(room.presenceTimer);
      for (const job of room.pending.splice(0))
        job.reject(new HttpError(503, 'CLOSING', 'Server restarting'));
      for (const peer of room.peers) peer.ws.close(1001, 'Server restarting');
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await presenceWrites;
    await db.collection<any>('sync_nodes').deleteOne({ _id: nodeId });
    for (const [id, room] of rooms) {
      await room.chain;
      await snapshotDocument(db, id, room.doc);
      room.doc.destroy();
      if (room.owner) await releaseOwner(db, id, room.owner);
    }
    await validationWork.close();
    if (subscriber?.isOpen) {
      if (subscriber.isReady) await subscriber.quit();
      else await subscriber.disconnect();
    }
    if (redis?.isOpen) {
      if (redis.isReady) await redis.quit();
      else await redis.disconnect();
    }
    await new Promise<void>((resolve) => http.close(() => resolve()));
  }
  return { http, close, rooms };
}
