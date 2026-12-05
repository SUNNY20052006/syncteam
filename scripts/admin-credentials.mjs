import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const path = '.data/admin-owner-credentials.json';
await mkdir('.data', { recursive: true });
try {
  await writeFile(
    path,
    JSON.stringify(
      {
        username: 'owner',
        password: randomBytes(24).toString('base64url'),
        setupCode: randomBytes(32).toString('base64url'),
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  console.log(`Admin credentials created in ${path}. Open the file locally.`);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log(`Use the existing ${path} file for the initial owner credentials.`);
}
