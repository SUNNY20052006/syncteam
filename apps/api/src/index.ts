import { database, logger } from '@syncteam/server';
import { createApp } from './app.js';
const { client, db } = await database();
const port = Number(process.env.PORT ?? 4000);
const server = createApp(db).listen(port, process.env.HOST ?? '127.0.0.1', () =>
  logger.info({ port }, 'API listening'),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  });
