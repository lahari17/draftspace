import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { assertSafeTestEnvironment } from './dbGuard.js';

export const TEST_ENV_FILE = path.resolve(import.meta.dirname, '../.env.test');

/**
 * Loads ONLY server/.env.test (overriding anything inherited from the shell), forces NODE_ENV=test,
 * and validates that the configuration targets the local test database. server/.env is never read.
 */
export function loadTestEnv(): void {
  if (!fs.existsSync(TEST_ENV_FILE)) {
    throw new Error('server/.env.test not found. Copy server/.env.test.example and fill it in (see README).');
  }
  loadDotenv({ path: TEST_ENV_FILE, override: true, quiet: true });
  process.env.NODE_ENV = 'test';
  assertSafeTestEnvironment(process.env);
}
