import { database } from '@syncteam/server';
import { collectUnusedImages } from '../apps/api/src/image-cleanup.ts';
if (process.env.CANVAS_ASSET_STORE !== 'mongodb')
  throw new Error(
    'Automatic cleanup supports the MongoDB asset store. Other stores and unknown legacy assets are retained.',
  );
const { client, db } = await database();
try {
  console.log(
    JSON.stringify(
      await collectUnusedImages(db, { dryRun: !process.argv.includes('--apply') }),
      null,
      2,
    ),
  );
} finally {
  await client.close();
}
