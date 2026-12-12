import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { databaseTarget, E2eDatabaseError, resolveE2eDatabaseUrl } from './db-guard.ts';

const E2E = 'postgresql://pekarna:pekarna@localhost:5434/pekarna_e2e?schema=public';
const DEV = 'postgresql://pekarna:pekarna@localhost:5434/pekarna?schema=public';

describe('resolveE2eDatabaseUrl (pojistka DB pro e2e)', () => {
  it('pustí samostatnou testovací DB', () => {
    assert.equal(resolveE2eDatabaseUrl({ E2E_DATABASE_URL: E2E, DATABASE_URL: DEV }), E2E);
    const ci = 'postgresql://ci:ci@localhost:5432/ci_e2e?schema=public';
    assert.equal(
      resolveE2eDatabaseUrl({ E2E_DATABASE_URL: ci, DATABASE_URL: 'postgresql://ci:ci@localhost:5432/ci' }),
      ci,
    );
    assert.equal(
      resolveE2eDatabaseUrl({ E2E_DATABASE_URL: 'postgres://u@db.local/app_test' }),
      'postgres://u@db.local/app_test',
    );
  });

  it('bez E2E_DATABASE_URL odmítne (žádný fallback na DATABASE_URL)', () => {
    assert.throws(() => resolveE2eDatabaseUrl({ DATABASE_URL: E2E }), E2eDatabaseError);
    assert.throws(() => resolveE2eDatabaseUrl({ E2E_DATABASE_URL: '  ' }), E2eDatabaseError);
  });

  it('odmítne DB, jejíž název nekončí _e2e ani _test', () => {
    for (const name of ['pekarna', 'ci', 'pekarna_e2e_backup', 'e2e', 'pekarna-e2e']) {
      assert.throws(
        () => resolveE2eDatabaseUrl({ E2E_DATABASE_URL: `postgresql://u:p@localhost:5432/${name}` }),
        E2eDatabaseError,
        name,
      );
    }
  });

  it('odmítne neplatnou URL', () => {
    for (const url of [
      'pekarna_e2e',
      'mysql://u@localhost/x_e2e',
      'postgresql://u@localhost/',
      'postgresql://u@localhost/a/b_e2e',
    ]) {
      assert.throws(() => resolveE2eDatabaseUrl({ E2E_DATABASE_URL: url }), E2eDatabaseError, url);
    }
  });

  it('odmítne stejnou DB jako DATABASE_URL i při jiném zápisu (host, port, parametry, CI)', () => {
    const variants = [
      'postgresql://pekarna:pekarna@localhost:5432/pekarna_e2e',
      'postgresql://jiny:heslo@127.0.0.1/pekarna_e2e?schema=public',
      'postgres://pekarna@[::1]:5432/pekarna_e2e?connection_limit=1',
      'postgresql://pekarna@LOCALHOST:5432/pekarna_e2e',
    ];
    for (const dev of variants) {
      for (const extra of [{}, { CI: 'true' }, { GITHUB_ACTIONS: 'true' }]) {
        assert.throws(
          () =>
            resolveE2eDatabaseUrl({
              E2E_DATABASE_URL: 'postgresql://pekarna:pekarna@localhost/pekarna_e2e?schema=public',
              DATABASE_URL: dev,
              ...extra,
            }),
          E2eDatabaseError,
          dev,
        );
      }
    }
  });

  it('jiný port nebo host je jiná databáze', () => {
    const e2e = 'postgresql://u@localhost:5434/pekarna_e2e';
    assert.equal(
      resolveE2eDatabaseUrl({ E2E_DATABASE_URL: e2e, DATABASE_URL: 'postgresql://u@localhost:5432/pekarna_e2e' }),
      e2e,
    );
    assert.equal(
      resolveE2eDatabaseUrl({ E2E_DATABASE_URL: e2e, DATABASE_URL: 'postgresql://u@db.local:5434/pekarna_e2e' }),
      e2e,
    );
  });

  it('databaseTarget normalizuje loopback a výchozí port', () => {
    assert.deepEqual(databaseTarget('postgresql://u:p@127.0.0.1/pekarna_e2e?schema=public'), {
      host: 'localhost',
      port: '5432',
      database: 'pekarna_e2e',
    });
  });
});
