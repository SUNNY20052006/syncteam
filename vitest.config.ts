import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 300000,
    hookTimeout: 180000,
    fileParallelism: false,
  },
});
