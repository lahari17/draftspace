import { execSync } from 'node:child_process';
import path from 'node:path';
import { loadTestEnv } from './loadTestEnv.js';

/** Validates the test environment, then applies migrations to the test database (non-destructive). */
export default function setup() {
  loadTestEnv();
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
