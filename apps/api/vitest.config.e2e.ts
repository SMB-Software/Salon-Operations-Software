import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['test/setup-env.ts'],
    // Database tests share one database; run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    // Suites that boot the app and seed several businesses need more than the 10 s default.
    hookTimeout: 60_000,
  },
});
