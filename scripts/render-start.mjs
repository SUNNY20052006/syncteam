import { requireRenderEnvironment } from './render-check.mjs';

try {
  await requireRenderEnvironment();
  await import('../apps/host/dist/index.js');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
