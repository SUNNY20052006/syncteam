import { defineConfig } from 'tsup';
export default defineConfig({
  entry: { index: 'src/index.ts', 'password-worker': 'src/password-worker.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: ['@syncteam/server', '@syncteam/shared'],
  external: [
    'mongodb',
    'redis',
    'pino',
    'jsonwebtoken',
    'prom-client',
    'yjs',
    'dotenv',
    'dotenv/config',
    'zod',
  ],
});
