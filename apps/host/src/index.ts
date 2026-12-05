import './profile.js';
import { randomBytes } from 'node:crypto';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { database, logger } from '@syncteam/server';
import { createApp } from '../../api/src/app.js';
import { canvasAssets } from '../../api/src/canvas-assets.js';
import { createSyncServer } from '../../sync/src/server.js';

async function start() {
  const webRoot = resolve(
    process.env.WEB_DIST_DIR ?? resolve(import.meta.dirname, '../../web/dist'),
  );
  await access(resolve(webRoot, 'index.html'));
  const { client, db } = await database();
  await canvasAssets(undefined, db).check();
  const app = createApp(db, { webRoot, publicMetrics: false });
  const service = await createSyncServer(db, {
    requestHandler: app,
    metricsToken: process.env.HOST_METRICS_TOKEN ?? randomBytes(32).toString('hex'),
  });
  const port = Number(process.env.PORT ?? 4000);
  service.http.listen(port, process.env.HOST ?? '0.0.0.0', () =>
    logger.info({ port }, 'Compact API, sync and frontend listening'),
  );
  let closing = false;
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, async () => {
      if (closing) return;
      closing = true;
      setTimeout(() => process.exit(1), 40000).unref();
      await service.close();
      await app.locals.close?.();
      await client.close();
      process.exit(0);
    });
}
void start().catch((error) => {
  logger.fatal(
    { err: error },
    'Compact host startup failed. Check database, HTTPS origin, email and storage configuration.',
  );
  process.exit(1);
});
