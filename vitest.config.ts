import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    // Unit/integration tests must never inherit a real operator email account.
    // The account and invitation suites explicitly configure their loopback SMTP fixtures.
    env: {
      SMTP_URL: '',
      BREVO_API_KEY: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      INVITE_FROM: '',
    },
    include: ['tests/**/*.test.ts'],
    testTimeout: 300000,
    hookTimeout: 180000,
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: [
        'apps/api/src/**/*.ts',
        'apps/sync/src/**/*.ts',
        'packages/server/src/**/*.ts',
        'packages/shared/src/**/*.ts',
      ],
      reportsDirectory: '.cache/coverage/backend',
      reporter: ['text', 'json', 'json-summary', 'html'],
      thresholds: { lines: 80, statements: 80, functions: 80 },
    },
  },
});
