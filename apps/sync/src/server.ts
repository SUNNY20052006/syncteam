import { createServer } from 'node:http';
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
  type Presence,
} from '@syncteam/shared';
import {
  hash,
  HttpError,
  logger,
  membership,
  redisConnection,
  settings,
  type Identity,
} from '@syncteam/server';
import { loadDocument, persistUpdate, snapshotDocument } from './persistence.js';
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
};
type Room = {
  doc: Y.Doc;
  peers: Set<Peer>;
  chain: Promise<void>;
  lastActive: number;
  lastSnapshot: number;
  remote: Presence[];
  reservations: Map<string, string>;
};
export async function createSyncServer(db: Db) {
  const config = settings(),
    nodeId = randomUUID();
  let closing = false;
  const rooms = new Map<string, Room>(),
    loading = new Map<string, Promise<Room>>();
  const redis = await redisConnection(),
    subscriber = redis?.duplicate();
  if (subscriber) await subscriber.connect();
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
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
  const http = createServer(async (req, res) => {
    if (req.url === '/metrics') {
      res.setHeader('Content-Type', registry.contentType);
      res.end(await registry.metrics());
      return;
    }
    if (req.url === '/healthz' || req.url === '/readyz') {
      try {
        if (req.url === '/readyz') {
          await db.command({ ping: 1 });
          if (redis && !redis.isReady) throw new Error('Redis unavailable');
        }
        res.end(JSON.stringify({ status: closing ? 'closing' : 'ok', nodeId }));
      } catch {
        res.statusCode = 503;
        res.end('{"status":"unavailable"}');
      }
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
  const send = (ws: WebSocket, data: Uint8Array | string) => {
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
  async function broadcastUpdate(
    boardId: string,
    room: Room,
    update: Uint8Array,
    except?: WebSocket,
  ) {
    const allowed = new Set(
      (
        await db
          .collection('memberships')
          .find({ boardId, userId: { $in: [...room.peers].map((p) => p.user.id) } })
          .project({ userId: 1 })
          .toArray()
      ).map((m) => m.userId),
    );
    const parts = frames(Frame.Update, update);
    for (const peer of room.peers) {
      if (!allowed.has(peer.user.id)) {
        peer.ws.close(4403, 'Access revoked; local copy retained');
        continue;
      }
      if (peer.ws !== except) for (const part of parts) send(peer.ws, part);
    }
  }
  function awareness(room: Room) {
    broadcast(
      room,
      JSON.stringify({
        type: 'presence',
        peers: [...room.peers].map((p) => p.presence).concat(room.remote),
      }),
    );
  }
  async function publishPresence(boardId: string, room: Room) {
    if (!redis) return;
    const key = `syncteam:presence:${boardId}:${nodeId}`;
    if (room.peers.size)
      await redis.set(key, JSON.stringify([...room.peers].map((p) => p.presence)), { EX: 35 });
    else await redis.del(key);
    await redis.publish('syncteam:events', JSON.stringify({ nodeId, boardId, type: 'presence' }));
  }
  async function refreshPresence(boardId: string, room: Room) {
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
  if (subscriber)
    await subscriber.subscribe('syncteam:events', (raw) => {
      void (async () => {
        const event = JSON.parse(raw);
        if (event.nodeId === nodeId) return;
        const room = rooms.get(event.boardId) ?? (await loading.get(event.boardId));
        if (!room) return;
        if (event.type === 'update') {
          const update = new Uint8Array(Buffer.from(event.update, 'base64'));
          room.chain = room.chain
            .then(async () => {
              Y.applyUpdateV2(room.doc, update);
              await broadcastUpdate(event.boardId, room, update);
            })
            .catch((error) => logger.error({ error }, 'Redis update failed'));
        }
        if (event.type === 'presence')
          void refreshPresence(event.boardId, room).catch((error) =>
            logger.error({ error }, 'Presence refresh failed'),
          );
      })().catch((error) => logger.error({ error }, 'Invalid Redis event'));
    });
  async function roomFor(id: string) {
    if (rooms.has(id)) return rooms.get(id)!;
    if (loading.has(id)) return loading.get(id)!;
    const promise = (async () => {
      const room: Room = {
        doc: await loadDocument(db, id),
        peers: new Set(),
        chain: Promise.resolve(),
        lastActive: Date.now(),
        lastSnapshot: Date.now(),
        remote: [],
        reservations: new Map(),
      };
      rooms.set(id, room);
      roomCount.set(rooms.size);
      return room;
    })();
    loading.set(id, promise);
    try {
      return await promise;
    } finally {
      loading.delete(id);
    }
  }
  const reserveScript = `local key=KEYS[1]; local now=tonumber(ARGV[1]); redis.call('ZREMRANGEBYSCORE',key,'-inf',now-45000); local users={}; for _,v in ipairs(redis.call('ZRANGE',key,0,-1)) do users[string.match(v,'^([^:]+)')]=true end; local n=0; for _ in pairs(users) do n=n+1 end; if not users[ARGV[2]] and n>=4 then return 0 end; redis.call('ZADD',key,now,ARGV[2]..':'..ARGV[3]); redis.call('EXPIRE',key,60); return 1`;
  http.on('upgrade', (req, socket, head) => {
    void (async () => {
      if (closing) throw new HttpError(503, 'CLOSING', 'Server restarting');
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws' || req.headers.origin !== config.origin)
        throw new HttpError(403, 'ORIGIN_DENIED', 'Origin denied');
      const ticket = url.searchParams.get('ticket');
      const boardId = url.searchParams.get('boardId');
      if (!ticket || !boardId || ticket.length > 128 || boardId.length > 64)
        throw new HttpError(401, 'UNAUTHORIZED', 'Missing ticket');
      const record = await db
        .collection('ws_tickets')
        .findOneAndDelete({ tokenHash: hash(ticket), boardId, expiresAt: { $gt: new Date() } });
      if (!record) throw new HttpError(401, 'UNAUTHORIZED', 'Expired ticket');
      const user = record.user as Identity;
      const { board, role } = await membership(db, boardId, user.id);
      const room = await roomFor(boardId);
      const clientId = randomUUID();
      const writable = role !== 'viewer' && !board.archived;
      // Reserve inside the room's serial queue, so simultaneous upgrades cannot pass together.
      const admit = room.chain.then(async () => {
        if (!writable) return;
        if (redis) {
          const ok = await redis.eval(reserveScript, {
            keys: [`syncteam:editors:${boardId}`],
            arguments: [String(Date.now()), user.id, clientId],
          });
          if (ok !== 1)
            throw new HttpError(409, 'BOARD_FULL', 'This board already has four editors.');
        } else {
          const active = new Set(
            [...room.peers]
              .filter((p) => p.writable)
              .map((p) => p.user.id)
              .concat([...room.reservations.values()]),
          );
          if (!active.has(user.id) && active.size >= 4)
            throw new HttpError(409, 'BOARD_FULL', 'This board already has four editors.');
        }
        if (socket.destroyed) {
          if (redis) await redis.zRem(`syncteam:editors:${boardId}`, `${user.id}:${clientId}`);
          throw new Error('Socket closed during upgrade');
        }
        if (!redis) room.reservations.set(clientId, user.id);
      });
      room.chain = admit.catch(() => {});
      await admit;
      const reservationExpiry = setTimeout(() => room.reservations.delete(clientId), 30000);
      reservationExpiry.unref();
      wss.handleUpgrade(req, socket, head, (ws) => {
        clearTimeout(reservationExpiry);
        room.reservations.delete(clientId);
        const assembler = new FrameAssembler();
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
        };
        room.peers.add(peer);
        sockets.inc();
        room.lastActive = Date.now();
        awareness(room);
        void publishPresence(boardId, room).catch((error) =>
          logger.error({ error }, 'Presence publish failed'),
        );
        send(ws, JSON.stringify({ type: 'ready', role, writable, clientId }));
        send(ws, frame(Frame.Vector, Y.encodeStateVector(room.doc)));
        ws.on('pong', () => {
          peer.alive = true;
        });
        const expiresAt = (user as Identity & { exp?: number }).exp;
        const tokenExpiry = expiresAt
          ? setTimeout(
              () => ws.close(4401, 'Session renewal required'),
              Math.max(1000, expiresAt * 1000 - Date.now()),
            )
          : undefined;
        tokenExpiry?.unref();
        ws.on('error', (error) => logger.warn({ error: error.message, boardId }, 'Socket error'));
        ws.on('message', (raw, binary) => {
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
          room.chain = room.chain
            .then(async () => {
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
                const input = presenceSchema.parse(JSON.parse(bytes.toString()));
                if (Date.now() - peer.lastAwareness < 50) return;
                peer.lastAwareness = Date.now();
                peer.presence = {
                  ...peer.presence,
                  cursor: input.cursor,
                  selection: input.selection,
                };
                awareness(room);
                if (redis) await publishPresence(boardId, room);
                return;
              }
              const message = assembler.accept(new Uint8Array(bytes));
              if (!message) return;
              const access = await membership(db, boardId, user.id, message.kind === Frame.Update);
              if (message.kind === Frame.Vector) {
                for (const part of frames(
                  Frame.Update,
                  Y.encodeStateAsUpdateV2(room.doc, message.payload),
                ))
                  send(ws, part);
                return;
              }
              if (message.kind !== Frame.Update) return;
              if (!writable || access.role === 'viewer')
                throw new HttpError(
                  403,
                  'READ_ONLY',
                  'You no longer have edit access. Export your local copy.',
                );
              const stop = latency.startTimer();
              const candidate = new Y.Doc();
              try {
                Y.applyUpdateV2(candidate, Y.encodeStateAsUpdateV2(room.doc));
                Y.applyUpdateV2(candidate, message.payload);
                validateDocument(candidate);
              } finally {
                candidate.destroy();
              }
              // Never acknowledge or broadcast an update before its journal write completes.
              await persistUpdate(db, boardId, message.payload, clientId);
              Y.applyUpdateV2(room.doc, message.payload);
              await broadcastUpdate(boardId, room, message.payload, ws);
              send(ws, frame(Frame.Ack, new Uint8Array(), message.id));
              updates.inc();
              stop();
              if (redis)
                await redis.publish(
                  'syncteam:events',
                  JSON.stringify({
                    type: 'update',
                    nodeId,
                    boardId,
                    update: Buffer.from(message.payload).toString('base64'),
                  }),
                );
            })
            .catch((error) => {
              logger.warn({ message: error.message, boardId }, 'Message rejected');
              send(
                ws,
                JSON.stringify({
                  type: 'error',
                  code: error instanceof HttpError ? error.code : 'UPDATE_REJECTED',
                  message: error.message,
                }),
              );
              ws.close(
                error instanceof HttpError && error.status === 403 ? 4403 : 1011,
                'Update rejected; local copy retained',
              );
            })
            .finally(() => {
              peer.queued--;
              queue.dec();
            });
        });
        ws.on('close', () => {
          clearTimeout(tokenExpiry);
          room.peers.delete(peer);
          sockets.dec();
          room.lastActive = Date.now();
          awareness(room);
          if (redis)
            void redis
              .zRem(`syncteam:editors:${boardId}`, `${user.id}:${clientId}`)
              .then(() => publishPresence(boardId, room))
              .catch((error) => logger.error({ error }, 'Presence cleanup failed'));
        });
      });
    })().catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      socket.write(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    });
  });
  const timer = setInterval(() => {
    for (const [id, room] of rooms) {
      for (const peer of room.peers) {
        if (!peer.alive) {
          peer.ws.terminate();
          continue;
        }
        peer.alive = false;
        peer.ws.ping();
      }
      if (redis) {
        const lease = [...room.peers]
          .filter((p) => p.writable)
          .map((p) => ({ score: Date.now(), value: `${p.user.id}:${p.presence.clientId}` }));
        if (lease.length)
          void redis
            .zAdd(`syncteam:editors:${id}`, lease)
            .catch((error) => logger.error({ error }, 'Lease renewal failed'));
        void publishPresence(id, room)
          .then(() => refreshPresence(id, room))
          .catch((error) => logger.error({ error }, 'Presence heartbeat failed'));
      }
      room.chain = room.chain
        .then(async () => {
          for (const peer of room.peers) {
            try {
              await membership(db, id, peer.user.id);
            } catch (error) {
              if (error instanceof HttpError && error.status === 403)
                peer.ws.close(4403, 'Access revoked; local copy retained');
              else throw error;
            }
          }
          if (
            Date.now() - room.lastSnapshot > 600000 ||
            (!room.peers.size && Date.now() - room.lastActive > 30000)
          ) {
            await snapshotDocument(db, id, room.doc);
            room.lastSnapshot = Date.now();
          }
          if (!room.peers.size && Date.now() - room.lastActive > 30000) {
            room.doc.destroy();
            rooms.delete(id);
            roomCount.set(rooms.size);
          }
        })
        .catch((error) => logger.error({ error }, 'Room maintenance failed'));
    }
  }, 15000);
  timer.unref();
  async function close() {
    closing = true;
    clearInterval(timer);
    for (const room of rooms.values())
      for (const peer of room.peers) peer.ws.close(1001, 'Server restarting');
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    for (const [id, room] of rooms) {
      await room.chain;
      await snapshotDocument(db, id, room.doc);
      room.doc.destroy();
    }
    await subscriber?.quit();
    await redis?.quit();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  }
  return { http, close, rooms };
}
