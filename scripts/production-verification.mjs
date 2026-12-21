import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cpus, totalmem } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { PNG } from 'pngjs';
import {
  addObject,
  patchObject,
  frame,
  frames,
  Frame,
  FrameAssembler,
  MAX_DOCUMENT,
  readObjects,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { loadBoardDocument } from '@syncteam/server';
import { productionFixture } from './production-fixture.mjs';

const out = resolve(process.env.PRODUCTION_TEST_ARTIFACTS ?? '.cache/production-verification');
await mkdir(out, { recursive: true });
const fixture = await productionFixture({
  port: Number(process.env.PRODUCTION_TEST_PORT ?? 5543),
  replicas: 3,
});
const clients = [];
const checks = [];
let benchmark, largeBoard, failover, coldRedis;
async function until(check, timeout = 30000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeout) throw new Error('Production synchronization timed out');
    await setTimeout(30);
  }
}
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function api(path, token, method = 'GET', body) {
  return fixture.https(`/api/v1${path}`, {
    method,
    body,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}
async function serverUsage() {
  return Promise.all(
    [10, 11, 20, 21].map(async (offset) => {
      const response = await fetch(`http://127.0.0.1:${fixture.port + offset}/metrics`);
      const metrics = await response.text();
      const value = (name) => Number(metrics.match(new RegExp(`^${name} ([0-9.e+-]+)$`, 'm'))?.[1]);
      return {
        service: offset < 20 ? `api-${offset - 10}` : `sync-${offset - 20}`,
        cpuSeconds: value('process_cpu_seconds_total'),
        residentBytes: value('process_resident_memory_bytes'),
        heapUsedBytes: value('nodejs_heap_size_used_bytes'),
      };
    }),
  );
}
async function profileServers() {
  if (process.env.PROFILE_PRODUCTION_LOAD !== '1') return async () => [];
  const connections = [];
  for (const index of [0, 1]) {
    const targets = await (
      await fetch(`http://127.0.0.1:${fixture.port + 30 + index}/json/list`)
    ).json();
    const socket = new WebSocket(targets[0].webSocketDebuggerUrl);
    await new Promise((done, reject) => {
      socket.once('open', done);
      socket.once('error', reject);
    });
    let sequence = 0;
    const pending = new Map();
    socket.on('message', (raw) => {
      const response = JSON.parse(raw.toString());
      if (!response.id) return;
      const callback = pending.get(response.id);
      pending.delete(response.id);
      if (response.error) callback.reject(new Error(response.error.message));
      else callback.done(response.result);
    });
    const command = (method) =>
      new Promise((done, reject) => {
        const id = ++sequence;
        pending.set(id, { done, reject });
        socket.send(JSON.stringify({ id, method }));
      });
    await command('Profiler.enable');
    await command('Profiler.start');
    connections.push({ index, socket, command });
  }
  return async () => {
    const summaries = [];
    for (const { index, socket, command } of connections) {
      const { profile } = await command('Profiler.stop');
      socket.close();
      await writeFile(resolve(out, `sync-${index}.cpuprofile`), JSON.stringify(profile));
      const nodes = new Map(profile.nodes.map((node) => [node.id, node.callFrame]));
      const weights = new Map();
      for (let n = 0; n < profile.samples.length; n++) {
        const id = profile.samples[n];
        weights.set(id, (weights.get(id) ?? 0) + profile.timeDeltas[n]);
      }
      summaries.push({
        index,
        hotFunctions: [...weights]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 15)
          .map(([id, microseconds]) => ({ ...nodes.get(id), milliseconds: microseconds / 1000 })),
      });
    }
    await writeFile(resolve(out, 'cpu-summary.json'), JSON.stringify(summaries, null, 2));
    return summaries;
  };
}
function issue(userId, family = randomUUID()) {
  return {
    family,
    token: jwt.sign(
      { id: userId, sessionId: family, displayName: userId, avatarColor: '#7654a4' },
      fixture.env.JWT_SECRET,
      { expiresIn: '15m', issuer: 'syncteam', audience: 'syncteam-api' },
    ),
  };
}
async function connect(token, boardId, doc = new Y.Doc()) {
  const ticket = await api(`/boards/${boardId}/ticket`, token, 'POST');
  assert.equal(ticket.status, 200);
  const assembler = new FrameAssembler();
  const ws = new WebSocket(
    `${fixture.origin.replace('https:', 'wss:')}/ws?boardId=${boardId}&ticket=${ticket.json().ticket}`,
    {
      origin: fixture.origin,
      ca: fixture.ca,
      servername: fixture.host,
      lookup: (_host, options, callback) =>
        options.all
          ? callback(null, [{ address: '127.0.0.1', family: 4 }])
          : callback(null, '127.0.0.1', 4),
    },
  );
  let sequence = 10,
    ready,
    closed,
    acknowledgements = 0;
  const starts = new Map(),
    latencies = [],
    errors = [];
  function send(update) {
    const id = ++sequence;
    starts.set(id, performance.now());
    for (const part of frames(Frame.Update, update, id)) ws.send(part);
  }
  const local = (update, origin) => {
    if (origin !== REMOTE_ORIGIN && ws.readyState === WebSocket.OPEN) send(update);
  };
  doc.on('updateV2', local);
  ws.on('message', (raw, binary) => {
    if (!binary) {
      const message = JSON.parse(raw.toString());
      if (message.type === 'ready') ready = message;
      if (message.type === 'error') errors.push(message.code);
      return;
    }
    const message = assembler.accept(new Uint8Array(raw));
    if (!message) return;
    if (message.kind === Frame.Vector) send(Y.encodeStateAsUpdateV2(doc, message.payload));
    if (message.kind === Frame.Update) Y.applyUpdateV2(doc, message.payload, REMOTE_ORIGIN);
    if (message.kind === Frame.Ack) {
      acknowledgements++;
      if (starts.has(message.id)) {
        latencies.push(performance.now() - starts.get(message.id));
        starts.delete(message.id);
      }
    }
  });
  ws.on('error', (error) => errors.push(`SOCKET_ERROR: ${error.message}`));
  ws.on('close', (code, reason) => {
    closed = `${code}: ${reason.toString()}`;
  });
  ws.on('open', () => ws.send(frame(Frame.Vector, Y.encodeStateVector(doc))));
  try {
    await until(() => {
      if (ws.readyState === WebSocket.CLOSED)
        throw new Error(
          `Socket closed before synchronization (${closed ?? 'no close frame'}; ${errors.join(', ') || 'no protocol error'})`,
        );
      return ready && acknowledgements > 0;
    });
  } catch (error) {
    doc.off('updateV2', local);
    ws.terminate();
    throw error;
  }
  const client = {
    ws,
    doc,
    token,
    boardId,
    ready,
    starts,
    latencies,
    errors,
    get acknowledgements() {
      return acknowledgements;
    },
    close() {
      doc.off('updateV2', local);
      ws.terminate();
    },
  };
  clients.push(client);
  return client;
}
async function backupCommand(args, env) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['scripts/backup.mjs', ...args], {
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stdout.on('data', (chunk) => {
      text += chunk;
    });
    child.stderr.on('data', (chunk) => {
      text += chunk;
    });
    child.once('exit', (code) => done({ code, text }));
  });
}

let passed = false;
try {
  let owner, peer, boardId, cookie, uploaded;
  await check(
    'HTTPS public-hostname routing, secure cookies, origin enforcement, and private configuration',
    async () => {
      const home = await fixture.https('/');
      assert.equal(home.status, 200);
      assert.match(home.headers['strict-transport-security'], /max-age=/);
      assert.match(home.headers['content-security-policy'], /default-src 'self'/);
      assert.equal((await fixture.https('/.env')).status, 404);
      const register = async (name) => {
        const result = await api('/auth/register', '', 'POST', {
          email: `${name}@example.com`,
          password: 'production browser password strong',
          displayName: name,
        });
        assert.equal(result.status, 201);
        return { ...result.json(), cookies: result.headers['set-cookie'] };
      };
      owner = await register('production-owner');
      peer = await register('production-peer');
      cookie = owner.cookies[0].split(';')[0];
      assert.match(owner.cookies[0], /HttpOnly/);
      assert.match(owner.cookies[0], /Secure/);
      assert.match(owner.cookies[0], /SameSite=Strict/);
      const wrong = await fixture.https('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: 'https://attacker.example' },
      });
      assert.equal(wrong.status, 403);
      for (const file of await readdir(resolve('apps/web/dist/assets'))) {
        if (!file.endsWith('.js')) continue;
        const source = await readFile(resolve('apps/web/dist/assets', file), 'utf8');
        for (const secret of [
          fixture.env.JWT_SECRET,
          fixture.env.BACKUP_KEY,
          fixture.env.ADMIN_SETUP_HASH,
        ])
          assert.equal(source.includes(secret), false);
      }
      const board = await api('/boards', owner.accessToken, 'POST', {
        title: 'Production HTTPS verification',
      });
      assert.equal(board.status, 201);
      boardId = board.json().board.id;
      const member = await api(`/boards/${boardId}/members`, owner.accessToken, 'POST', {
        email: 'production-peer@example.com',
        role: 'editor',
      });
      assert.equal(member.status, 201);
    },
  );
  await check(
    'Images larger than 1 MB upload through Nginx and remain private across API replicas',
    async () => {
      const png = new PNG({ width: 800, height: 800 });
      randomBytes(png.data.length).copy(png.data);
      for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255;
      const data = PNG.sync.write(png);
      assert.ok(data.length > 1024 * 1024);
      const result = await fixture.https(`/api/v1/boards/${boardId}/images`, {
        method: 'POST',
        body: data,
        headers: { Authorization: `Bearer ${owner.accessToken}`, 'Content-Type': 'image/png' },
      });
      assert.equal(result.status, 201);
      uploaded = result.json().imageId;
      for (let n = 0; n < 4; n++)
        assert.deepEqual(
          (await api(`/boards/${boardId}/images/${uploaded}`, owner.accessToken)).body,
          data,
        );
      assert.equal((await api(`/boards/${boardId}/images/${uploaded}`)).status, 401);
    },
  );
  let a, b;
  await check(
    'Two ingress nodes route one canvas to a single coordinator, including Redis interruption',
    async () => {
      a = await connect(owner.accessToken, boardId);
      b = await connect(peer.accessToken, boardId);
      assert.equal(a.ready.nodeId, b.ready.nodeId);
      await fixture.stopRedis();
      addObject(a.doc, { id: 'redis-outage-a', type: 'rectangle', x: 1, y: 2 });
      await until(() => b.doc.getMap('objects').has('redis-outage-a') && !a.starts.size);
      addObject(b.doc, { id: 'redis-outage-b', type: 'ellipse', x: 3, y: 4 });
      await until(() => a.doc.getMap('objects').has('redis-outage-b') && !b.starts.size);
      await fixture.startRedis();
      addObject(a.doc, { id: 'redis-restored', type: 'sticky', x: 5, y: 6 });
      await until(() => b.doc.getMap('objects').has('redis-restored') && !a.starts.size);
      assert.deepEqual(readObjects(a.doc), readObjects(b.doc));
    },
  );
  await check('A killed sync server recovers acknowledged board content from MongoDB', async () => {
    const nodes = await Promise.all(
      [20, 21].map(
        async (offset) =>
          (await (await fetch(`http://127.0.0.1:${fixture.port + offset}/readyz`)).json()).nodeId,
      ),
    );
    const recoveryStart = performance.now();
    await fixture.restartSync(nodes.indexOf(a.ready.nodeId));
    let fresh;
    for (let attempt = 0; !fresh; attempt++) {
      try {
        fresh = await connect(owner.accessToken, boardId);
      } catch (error) {
        if (performance.now() - recoveryStart > 90000) throw error;
        await setTimeout(1000);
      }
    }
    await until(() => readObjects(fresh.doc).length === 3);
    assert.deepEqual(readObjects(fresh.doc), readObjects(a.doc));
    failover = { killRequestToRecoveredContentMs: performance.now() - recoveryStart };
    fresh.close();
  });
  await check(
    'Cold sync-node startup and durable editing work while Redis is unavailable',
    async () => {
      await fixture.stopRedis();
      const nodeIds = () =>
        Promise.all(
          [20, 21].map(
            async (offset) =>
              (await (await fetch(`http://127.0.0.1:${fixture.port + offset}/readyz`)).json())
                .nodeId,
          ),
        );
      const previousNodes = await nodeIds();
      const start = performance.now();
      await Promise.all([fixture.restartSync(0), fixture.restartSync(1)]);
      const restartedNodes = await nodeIds();
      for (let index = 0; index < previousNodes.length; index++)
        assert.notEqual(
          restartedNodes[index],
          previousNodes[index],
          'Restart must replace the live node',
        );
      const readyMs = performance.now() - start;
      let writer,
        retries = 0;
      while (!writer) {
        try {
          writer = await connect(owner.accessToken, boardId);
        } catch (error) {
          if (performance.now() - start > 30000) throw error;
          retries++;
          await setTimeout(250);
        }
      }
      const reader = await connect(peer.accessToken, boardId);
      addObject(writer.doc, { id: 'cold-redis-recovery', type: 'ellipse', x: 10, y: 12 });
      await until(
        () => reader.doc.getMap('objects').has('cold-redis-recovery') && !writer.starts.size,
      );
      coldRedis = {
        bothNodesReadyMs: readyMs,
        retries,
        startupToDurableRemoteEditMs: performance.now() - start,
      };
      writer.close();
      reader.close();
      await fixture.startRedis();
    },
  );
  await check(
    'Malformed documents stay out of the journal and incomplete catch-up streams have a node-wide memory limit',
    async () => {
      const malformed = await connect(owner.accessToken, boardId);
      malformed.doc.getMap('unexpected').set('field', 'rejected');
      await until(() => malformed.errors.includes('UPDATE_REJECTED'));
      const durable = await loadBoardDocument(fixture.db, boardId);
      try {
        assert.equal(durable.share.has('unexpected'), false);
        assert.equal(readObjects(durable).length, 4);
      } finally {
        durable.destroy();
      }
      malformed.close();
      const streams = [];
      for (let n = 0; n < 10; n++) {
        const stream = await connect(peer.accessToken, boardId);
        streams.push(stream);
        const payload = new Uint8Array(10);
        payload[0] = Frame.Update;
        new DataView(payload.buffer).setUint32(1, MAX_DOCUMENT);
        stream.ws.send(frame(Frame.Chunk, payload, 900 + n));
      }
      await until(() => streams.some((stream) => stream.errors.includes('CATCHUP_BUSY')));
      for (const stream of streams) stream.close();
    },
  );
  await check(
    'Logout revokes access tokens and refresh cookies across both API replicas',
    async () => {
      assert.equal(
        (
          await fixture.https('/api/v1/auth/logout', {
            method: 'POST',
            headers: { Cookie: cookie },
          })
        ).status,
        204,
      );
      for (let n = 0; n < 4; n++)
        assert.equal((await api('/auth/me', owner.accessToken)).status, 401);
      assert.equal(
        (
          await fixture.https('/api/v1/auth/refresh', {
            method: 'POST',
            headers: { Cookie: cookie },
          })
        ).status,
        401,
      );
      a.close();
      b.close();
    },
  );
  await check(
    'Encrypted backups restore objects and image bytes while excluding reusable sessions',
    async () => {
      const saved = await backupCommand(['backup'], fixture.env);
      assert.equal(saved.code, 0, saved.text);
      const file = (await readdir(fixture.env.BACKUP_DIR)).find((name) =>
        name.endsWith('.stbackup'),
      );
      const destination = resolve(fixture.dir, 'restored-assets');
      const restored = await backupCommand(['restore', resolve(fixture.env.BACKUP_DIR, file)], {
        ...fixture.env,
        RESTORE_MONGODB_URI: fixture.adminUri,
        RESTORE_DATABASE: 'syncteam_restore_verified',
        CANVAS_ASSET_DIR: destination,
      });
      assert.equal(restored.code, 0, restored.text);
      const db = fixture.client.db('syncteam_restore_verified');
      const restoredBoard = await db.collection('boards').findOne({ id: boardId });
      assert.equal(restoredBoard.ownerLeaseUntil.getTime(), 0);
      assert.deepEqual(restoredBoard.editorLeases, []);
      assert.equal(restoredBoard.ownerEndpoint, undefined);
      const doc = await loadBoardDocument(db, boardId);
      try {
        assert.equal(readObjects(doc).length, 4);
      } finally {
        doc.destroy();
      }
      assert.equal(await db.collection('refresh_tokens').countDocuments(), 0);
      const original = await readFile(
        resolve(fixture.env.CANVAS_ASSET_DIR, boardId, `${uploaded}.png`),
      );
      assert.deepEqual(await readFile(resolve(destination, boardId, `${uploaded}.png`)), original);
      const bad = await backupCommand(['restore', resolve(fixture.env.BACKUP_DIR, file)], {
        ...fixture.env,
        RESTORE_MONGODB_URI: fixture.adminUri,
        RESTORE_DATABASE: 'syncteam_restore_invalid',
        BACKUP_KEY: randomBytes(32).toString('hex'),
      });
      assert.notEqual(bad.code, 0);
      assert.equal(
        (await fixture.client.db('syncteam_restore_invalid').listCollections().toArray()).length,
        0,
      );
    },
  );
  await check(
    'Authentication throttling is shared across replicas and ignores forged forwarding headers',
    async () => {
      const responses = [];
      for (let n = 0; n < 60; n++)
        responses.push(
          await fixture.https('/api/v1/auth/login', {
            method: 'POST',
            body: { invalid: true },
            headers: { 'X-Forwarded-For': `198.51.100.${n + 1}` },
          }),
        );
      assert.ok(responses.some((response) => response.status === 429));
      assert.ok(responses.slice(-5).every((response) => response.status === 429));
    },
  );
  if (process.env.TEST_PRODUCTION_LOAD === '1')
    await check(
      '100 boards and 400 sockets converge under an overlapping edit workload',
      async () => {
        const members = [],
          boards = [],
          families = [],
          peers = [];
        const now = new Date();
        for (let n = 0; n < 100; n++) {
          const id = randomUUID();
          boards.push({
            id,
            title: 'Load board',
            seq: 0,
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          for (let user = 0; user < 4; user++) {
            const userId = `load-${n}-${user}`,
              session = issue(userId);
            members.push({ boardId: id, userId, role: user ? 'editor' : 'owner' });
            families.push({
              family: session.family,
              revoked: false,
              expiresAt: new Date(Date.now() + 3600000),
            });
            peers.push({ token: session.token, boardId: id });
          }
        }
        await fixture.db.collection('boards').insertMany(boards);
        await fixture.db.collection('memberships').insertMany(members);
        await fixture.db.collection('refresh_families').insertMany(families);
        const connected = [];
        for (let start = 0; start < peers.length; start += 20)
          connected.push(
            ...(await Promise.all(
              peers.slice(start, start + 20).map((p) => connect(p.token, p.boardId)),
            )),
          );
        for (const p of connected) p.latencies.length = 0;
        const beforeUsage = await serverUsage();
        const stopProfiles = await profileServers();
        const begin = performance.now();
        for (let n = 0; n < connected.length; n++)
          addObject(connected[n].doc, { id: `overlap-${n}`, type: 'rectangle', x: n, y: n });
        await until(
          () => connected.every((p) => readObjects(p.doc).length === 4 && !p.starts.size),
          120000,
        );
        const durations = connected.flatMap((p) => p.latencies).sort((x, y) => x - y);
        const elapsed = (performance.now() - begin) / 1000;
        const afterUsage = await serverUsage();
        await stopProfiles();
        benchmark = {
          boards: 100,
          sockets: 400,
          initialObjectsPerBoard: 0,
          editorsPerBoard: 4,
          cpuProfilingEnabled: process.env.PROFILE_PRODUCTION_LOAD === '1',
          overlappingEdits: 400,
          seconds: elapsed,
          applicationProcesses: {
            before: beforeUsage,
            after: afterUsage,
            averageCpuCores:
              afterUsage.reduce(
                (sum, item, n) => sum + item.cpuSeconds - beforeUsage[n].cpuSeconds,
                0,
              ) / elapsed,
          },
          machine: {
            platform: process.platform,
            node: process.version,
            cpu: cpus()[0].model,
            logicalCpus: cpus().length,
            memoryBytes: totalmem(),
          },
          durableAckMs: {
            p50: durations[Math.floor(durations.length * 0.5)],
            p95: durations[Math.floor(durations.length * 0.95)],
            p99: durations[Math.floor(durations.length * 0.99)],
          },
          errors: connected.flatMap((p) => p.errors),
          network:
            'TLS through Caddy and Nginx, two API and two sync processes, local replica set and loopback network',
        };
        assert.equal(benchmark.errors.length, 0);
        for (const p of connected) p.close();
      },
    );
  if (process.env.TEST_PRODUCTION_LOAD === '1')
    await check(
      'A chunked 2000-object board loads and subsequent edits converge across nodes',
      async () => {
        const boardId = randomUUID();
        const sessions = [issue('large-owner'), issue('large-peer')];
        await fixture.db.collection('boards').insertOne({ id: boardId, seq: 0, archived: false });
        await fixture.db.collection('memberships').insertMany(
          sessions.map((_, n) => ({
            boardId,
            userId: n ? 'large-peer' : 'large-owner',
            role: n ? 'editor' : 'owner',
          })),
        );
        await fixture.db.collection('refresh_families').insertMany(
          sessions.map((session) => ({
            family: session.family,
            revoked: false,
            expiresAt: new Date(Date.now() + 3600000),
          })),
        );
        const doc = new Y.Doc();
        doc.transact(() => {
          for (let n = 0; n < 2000; n++)
            addObject(doc, {
              id: `large-${n}`,
              type: 'rectangle',
              x: n * 200,
              y: 0,
              text: `Node ${n} ${'x'.repeat(1024)}`,
            });
        });
        const bytes = Y.encodeStateAsUpdateV2(doc).byteLength;
        assert.ok(bytes > 512 * 1024);
        const writer = await connect(sessions[0].token, boardId, doc);
        const reader = await connect(sessions[1].token, boardId);
        await until(() => readObjects(reader.doc).length === 2000);
        const durations = [];
        for (let n = 0; n < 10; n++) {
          const start = performance.now();
          patchObject(writer.doc, `large-${n}`, { y: n + 100 });
          await until(
            () =>
              reader.doc.getMap('objects').get(`large-${n}`)?.get('y') === n + 100 &&
              !writer.starts.size,
          );
          durations.push(performance.now() - start);
        }
        largeBoard = {
          objects: 2000,
          encodedBytes: bytes,
          observedEditMs: durations,
          maximumObservedEditMs: Math.max(...durations),
          scope:
            'Two protocol clients through the HTTPS gateway, with 1024 text characters per object. Browser frame rate was not measured.',
        };
        assert.deepEqual(readObjects(writer.doc), readObjects(reader.doc));
        writer.close();
        reader.close();
      },
    );
  passed = true;
} finally {
  for (const client of clients) client.close();
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        passed,
        origin: fixture.origin,
        checks,
        benchmark,
        largeBoard,
        failover,
        coldRedis,
        logs: fixture.dir,
      },
      null,
      2,
    ),
  );
  await fixture.close();
}
console.log('Production HTTPS verification passed.');
