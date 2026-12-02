/**
 * Guards that stop automated tests from ever touching a non-test database.
 * Every check must pass before any query runs (see globalSetup.ts and setupEnv.ts).
 */
export const TEST_DATABASE_NAME = 'draftspace_test';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export class UnsafeTestDatabaseError extends Error {
  constructor(reason: string) {
    super(`Refusing to run tests: ${reason}. Tests may only use the local "${TEST_DATABASE_NAME}" database.`);
    this.name = 'UnsafeTestDatabaseError';
  }
}

/** Throws unless the URL points at the local draftspace_test database. Never logs credentials. */
export function assertSafeTestDatabaseUrl(name: string, url: string | undefined): void {
  if (!url) throw new UnsafeTestDatabaseError(`${name} is not set (expected in server/.env.test)`);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeTestDatabaseError(`${name} is not a valid URL`);
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new UnsafeTestDatabaseError(`${name} is not a PostgreSQL URL`);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new UnsafeTestDatabaseError(`${name} host "${parsed.hostname}" is not local`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (database !== TEST_DATABASE_NAME) {
    throw new UnsafeTestDatabaseError(`${name} database "${database}" is not "${TEST_DATABASE_NAME}"`);
  }
}

/** Validates the full test environment: APP_ENV plus both connection URLs. */
export function assertSafeTestEnvironment(source: NodeJS.ProcessEnv): void {
  if (source.APP_ENV !== 'test') {
    throw new UnsafeTestDatabaseError(`APP_ENV is "${source.APP_ENV ?? ''}", expected "test"`);
  }
  assertSafeTestDatabaseUrl('DATABASE_URL', source.DATABASE_URL);
  assertSafeTestDatabaseUrl('DIRECT_URL', source.DIRECT_URL);
}
