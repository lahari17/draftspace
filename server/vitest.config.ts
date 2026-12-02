import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // The Vercel entry (api/index.mjs) imports the compiled server; in tests, use the source so the
    // entry can be tested without a build.
    alias: [{ find: /^\.\.\/server\/dist\/app\.js$/, replacement: path.resolve(import.meta.dirname, 'src/app.ts') }],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    env: { NODE_ENV: 'test' },
    // Validates server/.env.test and migrates the local test database before any test runs.
    globalSetup: ['test/globalSetup.ts'],
    // Loads and re-validates the test environment in each worker before test files import the app.
    setupFiles: ['test/setupEnv.ts'],
    // Integration tests share one test database, so run files serially.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
