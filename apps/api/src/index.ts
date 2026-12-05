import { database, logger } from '@syncteam/server';
import { createApp } from './app.js';
import { canvasAssets } from './canvas-assets.js';
async function start() {
  const { client, db } = await database();
  await canvasAssets(undefined, db).check();
  const port = Number(process.env.PORT ?? 4000);
  const app = createApp(db);
  const server = app.listen(port, process.env.HOST ?? '127.0.0.1', () =>
    logger.info({ port }, 'API listening'),
  );
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      server.close(async () => {
        await app.locals.close?.();
        await client.close();
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10000).unref();
    });
}
void start().catch((error) => {
  logger.fatal(
    { err: error },
    'API startup failed. Check environment, database, and image storage.',
  );
  process.exit(1);
});
