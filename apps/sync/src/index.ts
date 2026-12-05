import { database, logger } from '@syncteam/server';
import { createSyncServer } from './server.js';
async function start() {
  const { client, db } = await database();
  const service = await createSyncServer(db);
  const port = Number(process.env.SYNC_PORT ?? 4001);
  service.http.listen(port, process.env.HOST ?? '127.0.0.1', () =>
    logger.info({ port }, 'Sync listening'),
  );
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, async () => {
      setTimeout(() => process.exit(1), 40000).unref();
      await service.close();
      await client.close();
      process.exit(0);
    });
}
void start().catch((error) => {
  logger.fatal({ err: error }, 'Sync startup failed. Check environment and database services.');
  process.exit(1);
});
