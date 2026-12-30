import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { setTimeout } from 'node:timers/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { generate } from 'selfsigned';
import { pathToFileURL } from 'node:url';
import { limitCpu } from './cpu-limit.mjs';

export async function productionFixture({
  port = 5443,
  replicas = 1,
  environment = {},
  deployment = 'distributed',
  hostEntry = 'apps/host/dist/index.js',
  oauthMocks = false,
  brevoMocks = false,
} = {}) {
  const dir = await mkdtemp(resolve('.tmp/production-'));
  const host = 'syncteam.test';
  const origin = `https://${host}:${port}`;
  const appPassword = randomBytes(24).toString('hex');
  const adminCode = randomBytes(32).toString('base64url');
  const redisPassword = randomBytes(24).toString('hex');
  const children = [];
  const services = [];
  let mongo, client, redis;
  const filePath = (name) => resolve(dir, name).replaceAll('\\', '/');
  async function launch(executable, args, env, name) {
    const log = createWriteStream(filePath(`${name}.log`), { flags: 'a' });
    const child = spawn(executable, args, {
      cwd: resolve('.'),
      env,
      windowsHide: true,
      stdio: [
        process.env.TEST_HOST_CPU_CORES && name.startsWith('host-') ? 'pipe' : 'ignore',
        'pipe',
        'pipe',
      ],
    });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    const exit = new Promise((done) => {
      child.once('error', (error) => {
        log.end(`${error.message}\n`);
        done(1);
      });
      child.once('exit', (code) => {
        log.end();
        done(code);
      });
    });
    const item = { child, exit, name };
    children.push(item);
    return item;
  }
  async function waitFor(check, label, watched = []) {
    let lastError;
    for (let n = 0; n < 480; n++) {
      for (const service of watched) {
        if (!service.child.pid || service.child.exitCode !== null || service.child.signalCode) {
          const log = await readFile(filePath(`${service.name}.log`), 'utf8').catch(() => '');
          const proxyLog =
            service.name === 'nginx'
              ? await readFile(filePath('nginx-error.log'), 'utf8').catch(() => '')
              : '';
          throw new Error(
            `${service.name} exited before ${label} became ready. Logs: ${dir}\n${log.slice(-4000)}\n${proxyLog.slice(-4000)}`,
          );
        }
      }
      try {
        if (await check()) return;
      } catch (error) {
        lastError = error;
        /* Wait for service startup. */
      }
      await setTimeout(250);
    }
    throw new Error(
      `${label} did not become ready. Logs are in ${dir}. Last probe: ${lastError?.message ?? 'not ready'}`,
    );
  }
  async function close() {
    for (const { child } of [...children].reverse()) child.kill();
    await Promise.all(children.map(({ exit }) => exit));
    await client?.close();
    await stopMongo();
  }
  async function stopMongo() {
    const instance = mongo;
    if (!instance) return;
    mongo = undefined;
    if (!(await instance.stop({ doCleanup: false }))) throw new Error('Test database did not stop');
    // A bootstrap failure can leave an unstarted member in state "new". Stop
    // every process first and preserve that failed fixture instead of masking
    // the original error with mongodb-memory-server's cleanup-state exception.
    if (instance.servers.every((server) => server.state === 'stopped')) {
      const tempRoot = resolve('.tmp');
      if (
        resolve(tmpdir()) !== tempRoot ||
        instance.servers.some((server) => {
          const path = server.instanceInfo?.dbPath;
          return path && !resolve(path).startsWith(tempRoot + sep);
        })
      )
        throw new Error('Test database cleanup must stay inside the workspace temporary folder');
      await instance.cleanup();
    }
  }
  try {
    await mkdir(filePath('assets'));
    await mkdir(filePath('backups'));
    await mkdir(filePath('logs'));
    await mkdir(filePath('temp'));
    const ca = await generate([{ name: 'commonName', value: 'SyncTeam isolated test CA' }], {
      algorithm: 'sha256',
      extensions: [
        { name: 'basicConstraints', cA: true },
        { name: 'keyUsage', keyCertSign: true, cRLSign: true },
      ],
    });
    const leaf = await generate([{ name: 'commonName', value: host }], {
      algorithm: 'sha256',
      ca: { key: ca.private, cert: ca.cert },
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames: [{ type: 2, value: host }] },
      ],
    });
    await writeFile(filePath('ca.pem'), ca.cert);
    await writeFile(filePath('cert.pem'), leaf.cert);
    await writeFile(filePath('key.pem'), leaf.private, { mode: 0o600 });
    const spki = createHash('sha256')
      .update(new X509Certificate(leaf.cert).publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64');
    const mongoOptions = {
      binary: { version: '7.0.24', downloadDir: resolve('.cache/mongodb') },
      replSet: {
        count: replicas,
        configSettings: { electionTimeoutMillis: 10000 },
        auth: { enable: true, customRootName: 'test-operator', customRootPwd: appPassword },
        dbName: 'syncteam-production',
      },
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      mongo = new MongoMemoryReplSet(mongoOptions);
      try {
        await mongo.start();
        break;
      } catch (error) {
        await stopMongo();
        if (
          (error.code !== 11602 && error.constructor.name !== 'WaitForPrimaryTimeoutError') ||
          attempt === 2
        )
          throw error;
        console.log(
          'Retrying test-cluster initialization after an election interrupted bootstrap.',
        );
      }
    }
    const adminUri =
      mongo
        .getUri('syncteam-production')
        .replace('mongodb://', `mongodb://test-operator:${appPassword}@`) + '&authSource=admin';
    client = await new MongoClient(adminUri).connect();
    await client.db().command({
      createUser: 'syncteam',
      pwd: appPassword,
      roles: [{ role: 'readWrite', db: 'syncteam-production' }],
    });
    const uri =
      mongo
        .getUri('syncteam-production')
        .replace('mongodb://', `mongodb://syncteam:${appPassword}@`) +
      '&authSource=syncteam-production';
    const redisPort = port + 2;
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      JWT_SECRET: randomBytes(48).toString('base64url'),
      HOST_METRICS_TOKEN: randomBytes(32).toString('hex'),
      MONGODB_URI: uri,
      WEB_ORIGIN: origin,
      ADMIN_SETUP_HASH: createHash('sha256').update(adminCode).digest('hex'),
      CANVAS_ASSET_DIR: filePath('assets'),
      ASSET_BUCKET: '',
      REDIS_URL: deployment === 'compact' ? '' : `redis://:${redisPassword}@127.0.0.1:${redisPort}`,
      CANVAS_ASSET_STORE: deployment === 'compact' ? 'mongodb' : '',
      TRUST_PROXY: 'loopback',
      SMTP_URL: '',
      BREVO_API_KEY: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      REQUIRE_EMAIL_VERIFICATION: '0',
      INVITE_FROM: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      AUTH_RATE_LIMIT: '50',
      JOURNAL_POLL_MS: '1000',
      BROWSER_TEST_HOST: host,
      BROWSER_TEST_SPKI: spki,
      BASE_URL: origin,
      ADMIN_TEST_CODE: adminCode,
      TEST_OFFLINE_RELOAD: '1',
      BACKUP_KEY: randomBytes(32).toString('hex'),
      BACKUP_DIR: filePath('backups'),
      ...environment,
      ...(oauthMocks
        ? {
            GOOGLE_CLIENT_ID: 'fixture-google.apps.googleusercontent.com',
            GOOGLE_CLIENT_SECRET: 'fixture-google-client-secret',
            GITHUB_CLIENT_ID: 'fixture-github-client',
            GITHUB_CLIENT_SECRET: 'fixture-github-client-secret',
            BREVO_API_KEY: 'fixture-email-api-key',
            INVITE_FROM: 'SyncTeam <fixture@example.com>',
          }
        : {}),
    };
    const redisExe =
      process.env.REDIS_TEST_EXECUTABLE ??
      resolve('.tools/redis-test/Redis-8.10.3-Windows-x64-msys2/redis-server.exe');
    async function startRedis() {
      redis = await launch(
        redisExe,
        [
          '--bind',
          '127.0.0.1',
          '--port',
          String(redisPort),
          '--dir',
          dir.replaceAll('\\', '/'),
          '--save',
          '',
          '--appendonly',
          'no',
          '--requirepass',
          redisPassword,
        ],
        env,
        'redis',
      );
      const { createClient } = await import('redis');
      await waitFor(
        async () => {
          const probe = createClient({
            url: env.REDIS_URL,
            socket: { connectTimeout: 500, reconnectStrategy: false },
          });
          probe.on('error', () => {});
          try {
            await probe.connect();
            return (await probe.ping()) === 'PONG';
          } finally {
            if (probe.isOpen) await probe.disconnect();
          }
        },
        'Redis',
        [redis],
      );
    }
    if (deployment !== 'compact') await startRedis();
    const apiPorts = [port + 10, port + 11],
      syncPorts = [port + 20, port + 21];
    let hostLimits;
    async function startService(kind, index) {
      const servicePort = (kind === 'sync' ? syncPorts : apiPorts)[index];
      const child = await launch(
        process.execPath,
        [
          ...(kind === 'host'
            ? [
                '--max-old-space-size=192',
                '--max-semi-space-size=8',
                '--v8-pool-size=1',
                '--single-threaded-gc',
              ]
            : []),
          ...(kind === 'host' && process.env.TEST_HOST_CPU_CORES
            ? ['--import', pathToFileURL(resolve('scripts/cpu-gate.mjs')).href]
            : []),
          ...(oauthMocks && ['api', 'host'].includes(kind)
            ? ['--import', pathToFileURL(resolve('scripts/oauth-provider-fixture.mjs')).href]
            : []),
          ...(brevoMocks && ['api', 'host'].includes(kind)
            ? ['--import', pathToFileURL(resolve('scripts/brevo-provider-fixture.mjs')).href]
            : []),
          ...((kind === 'sync' || kind === 'host') && process.env.PROFILE_PRODUCTION_LOAD === '1'
            ? [`--inspect=127.0.0.1:${port + 30 + index}`]
            : []),
          kind === 'host' ? hostEntry : `apps/${kind}/dist/index.js`,
        ],
        {
          ...env,
          WEB_DIST_DIR: resolve('apps/web/dist'),
          PORT: String(servicePort),
          SYNC_PORT: String(servicePort),
        },
        `${kind}-${index}`,
      );
      services.push({ kind, index, ...child });
      if (kind === 'host' && process.env.TEST_HOST_CPU_CORES) {
        const limited = await limitCpu(child.child, Number(process.env.TEST_HOST_CPU_CORES));
        hostLimits = limited.applied;
        limited.helper.once('exit', () => {
          if (child.child.exitCode === null && !child.child.killed) child.child.kill();
        });
        await writeFile(filePath('cpu-limit.json'), JSON.stringify(limited.applied, null, 2));
        child.child.stdin.end('limited\n');
        // Closing the target releases the helper; do not release the cap early.
        children.push({
          child: limited.helper,
          exit: new Promise((done) => limited.helper.once('exit', done)),
          name: 'cpu-limit',
        });
      }
      await waitFor(
        async () => (await fetch(`http://127.0.0.1:${servicePort}/readyz`)).ok,
        `${kind}-${index}`,
        [child],
      );
      return child;
    }
    async function restartService(kind, index) {
      const existing = services.findLast(
        (service) =>
          service.kind === kind &&
          service.index === index &&
          service.child.exitCode === null &&
          service.child.signalCode === null &&
          !service.child.killed,
      );
      if (!existing) throw new Error(`No running ${kind}-${index} to restart`);
      if (!existing.child.kill('SIGKILL')) throw new Error(`Could not stop ${kind}-${index}`);
      await existing.exit;
      return startService(kind, index);
    }
    if (deployment === 'compact') await startService('host', 0);
    else
      await Promise.all([
        startService('api', 0),
        startService('api', 1),
        startService('sync', 0),
        startService('sync', 1),
      ]);
    let config = await readFile('infra/nginx.conf', 'utf8');
    config = config
      .replace('server api:4000 resolve;', apiPorts.map((p) => `server 127.0.0.1:${p};`).join(' '))
      .replace(
        'server sync:4001 resolve;',
        syncPorts.map((p) => `server 127.0.0.1:${p};`).join(' '),
      )
      .replace('listen 8080;', `listen 127.0.0.1:${port + 1};`)
      .replace(
        'root /usr/share/nginx/html;',
        `root ${resolve('apps/web/dist').replaceAll('\\', '/')};`,
      );
    config = `daemon off;\nmaster_process off;\npid ${filePath('nginx.pid')};\nerror_log ${filePath('nginx-error.log')};\nevents { worker_connections 2048; }\nhttp {\ninclude ${resolve('.tools/nginx-test/nginx-1.30.6/conf/mime.types').replaceAll('\\', '/')};\naccess_log off;\nclient_body_temp_path ${filePath('body')};\nproxy_temp_path ${filePath('proxy')};\n${config}\n}`;
    await writeFile(filePath('nginx.conf'), config);
    const nginxExe =
      process.env.NGINX_TEST_EXECUTABLE ?? resolve('.tools/nginx-test/nginx-1.30.6/nginx.exe');
    const proxies = [];
    if (deployment !== 'compact')
      proxies.push(
        await launch(
          nginxExe,
          ['-p', dir.replaceAll('\\', '/') + '/', '-c', filePath('nginx.conf')],
          env,
          'nginx',
        ),
      );
    const caddyConfig = (await readFile('infra/Caddyfile', 'utf8'))
      .replace(/^\{\r?\n/, '{\n  admin off\n  auto_https disable_redirects\n')
      .replace(
        '{$PUBLIC_DOMAIN} {',
        `{$PUBLIC_DOMAIN} {\n  bind 127.0.0.1\n  tls ${filePath('cert.pem')} ${filePath('key.pem')}`,
      )
      .replace(
        'reverse_proxy web:8080',
        `reverse_proxy 127.0.0.1:${deployment === 'compact' ? apiPorts[0] : port + 1} {
    transport http {
      keepalive 2s
    }
  }`,
      );
    await writeFile(filePath('Caddyfile'), caddyConfig);
    for (const folder of ['caddy-data', 'caddy-config', 'caddy-appdata', 'caddy-localappdata'])
      await mkdir(filePath(folder));
    proxies.push(
      await launch(
        process.env.CADDY_TEST_EXECUTABLE ?? resolve('.tools/caddy-test/caddy.exe'),
        ['run', '--config', filePath('Caddyfile'), '--adapter', 'caddyfile'],
        {
          ...env,
          PUBLIC_DOMAIN: `${host}:${port}`,
          ACME_EMAIL: 'test@example.invalid',
          XDG_DATA_HOME: filePath('caddy-data'),
          XDG_CONFIG_HOME: filePath('caddy-config'),
          APPDATA: filePath('caddy-appdata'),
          LOCALAPPDATA: filePath('caddy-localappdata'),
        },
        'caddy',
      ),
    );
    function https(path, { method = 'GET', body, headers = {} } = {}) {
      return new Promise((done, reject) => {
        const data =
          body === undefined
            ? undefined
            : Buffer.isBuffer(body)
              ? body
              : Buffer.from(JSON.stringify(body));
        const req = request(
          origin + path,
          {
            method,
            ca: ca.cert,
            servername: host,
            lookup: (_hostname, options, callback) =>
              options.all
                ? callback(null, [{ address: '127.0.0.1', family: 4 }])
                : callback(null, '127.0.0.1', 4),
            headers: {
              Origin: origin,
              ...(data
                ? { 'Content-Type': 'application/json', 'Content-Length': data.length }
                : {}),
              ...headers,
            },
          },
          (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () =>
              done({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks),
                json() {
                  return JSON.parse(this.body);
                },
              }),
            );
          },
        );
        req.on('error', reject);
        // Password hashing/startup at a fractional CPU quota is setup work,
        // not an edit-latency observation. Keep drawing observation deadlines
        // unchanged; report setup failures with their route instead of losing
        // the entire drawing trial to the fixture's short control timeout.
        req.setTimeout(process.env.TEST_HOST_CPU_CORES ? 45000 : 15000, () =>
          req.destroy(new Error(`HTTPS request timed out: ${method} ${path.split('?')[0]}`)),
        );
        req.end(data);
      });
    }
    await waitFor(async () => (await https('/')).status === 200, 'HTTPS proxy', proxies);
    return {
      dir,
      env,
      origin,
      host,
      port,
      ca: ca.cert,
      client,
      db: client.db(),
      mongo,
      https,
      close,
      startRedis,
      restartHost: () => restartService('host', 0),
      get hostLimits() {
        return hostLimits;
      },
      adminUri,
      stopRedis: async () => {
        redis.child.kill();
        await redis.exit;
      },
      restartSync: (index) => restartService('sync', index),
    };
  } catch (error) {
    await close();
    throw error;
  }
}
