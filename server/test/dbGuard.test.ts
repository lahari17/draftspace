import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabaseUrl, assertSafeTestEnvironment } from './dbGuard.js';

const TEST_URL = 'postgresql://draftspace_test_user:pw@localhost:5432/draftspace_test';

describe('test database guard', () => {
  it('accepts the local draftspace_test database', () => {
    expect(() => assertSafeTestDatabaseUrl('DATABASE_URL', TEST_URL)).not.toThrow();
    expect(() =>
      assertSafeTestDatabaseUrl('DATABASE_URL', 'postgres://u:p@127.0.0.1:5432/draftspace_test?schema=public'),
    ).not.toThrow();
  });

  it.each([
    ['the development database', 'postgresql://draftspace_dev_user:pw@localhost:5432/draftspace_dev'],
    ['a Neon host', 'postgresql://u:p@ep-cool-name-123456-pooler.us-east-2.aws.neon.tech/draftspace_test?sslmode=require'],
    ['a Neon production database', 'postgresql://u:p@ep-cool-name-123456.us-east-2.aws.neon.tech/draftspace_prod'],
    ['a remote host', 'postgresql://u:p@db.example.com:5432/draftspace_test'],
    ['a look-alike database name', 'postgresql://u:p@localhost:5432/draftspace_test_copy'],
    ['a non-PostgreSQL URL', 'mysql://u:p@localhost:3306/draftspace_test'],
    ['an invalid URL', 'not a url'],
    ['a missing URL', undefined],
  ])('rejects %s', (_label, url) => {
    expect(() => assertSafeTestDatabaseUrl('DATABASE_URL', url)).toThrow(/Refusing to run tests/);
  });

  it('requires APP_ENV=test and both URLs to be safe', () => {
    expect(() =>
      assertSafeTestEnvironment({ APP_ENV: 'test', DATABASE_URL: TEST_URL, DIRECT_URL: TEST_URL }),
    ).not.toThrow();
    expect(() =>
      assertSafeTestEnvironment({ APP_ENV: 'development', DATABASE_URL: TEST_URL, DIRECT_URL: TEST_URL }),
    ).toThrow(/APP_ENV/);
    expect(() =>
      assertSafeTestEnvironment({
        APP_ENV: 'test',
        DATABASE_URL: TEST_URL,
        DIRECT_URL: 'postgresql://u:p@localhost:5432/draftspace_dev',
      }),
    ).toThrow(/DIRECT_URL/);
  });

  it('never includes credentials in error messages', () => {
    try {
      assertSafeTestDatabaseUrl('DATABASE_URL', 'postgresql://user:s3cret@db.example.com/draftspace_dev');
    } catch (err) {
      expect(String(err)).not.toContain('s3cret');
    }
  });
});
