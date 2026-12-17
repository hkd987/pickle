import { afterAll, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TableSpec } from '@pickle/runtime';
import { sqliteStore } from '../src/store.ts';
import { failure, storeContract, tested } from './store-contract.ts';

const counters: TableSpec = { name: 'counters', columns: [{ name: 'value', kind: 'integer', initial: 0 }] };

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempFile(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'pickle-store-'));
  dirs.push(dir);
  return join(dir, 'data.sqlite');
}

describe('the SQLite store', () => {
  storeContract(async (tables) => {
    const store = sqliteStore(':memory:');
    await store.migrate(tables);
    return store;
  });

  test('a table that was never migrated is named in the error', async () => {
    const store = tested(sqliteStore(':memory:'));
    await store.migrate([]);
    expect((await failure(store.get('missing', 1))).message).toContain('no such table');
    await store.close();
  });

  test('refuses a transaction before it has migrated, since only migrate says which tables are owned', async () => {
    const store = sqliteStore(':memory:');
    expect((await failure(store.transaction({ kind: 'all' }, () => Promise.resolve()))).message).toContain('must be migrated');
    await store.close();
  });
});

describe('file-backed store', () => {
  test('keeps data across reopening and uses write-ahead logging', async () => {
    const path = await tempFile();
    const store = tested(sqliteStore(path));
    await store.migrate([counters]);
    await store.insert('counters', { value: 42 });
    await store.close();

    const reopened = tested(sqliteStore(path));
    await reopened.migrate([counters]);
    expect(await reopened.list('counters', 10)).toEqual([{ id: 1, value: 42 }]);
    await reopened.close();

    const db = new Database(path, { readonly: true });
    expect(db.query('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    db.close();
  });

  test('refuses a stored value the port cannot carry', async () => {
    const path = await tempFile();
    const store = tested(sqliteStore(path));
    await store.migrate([counters]);
    const db = new Database(path);
    db.query('INSERT INTO counters (value) VALUES ($value)').run({ $value: new Uint8Array([1, 2, 3]) });
    db.close();
    const thrown = await failure(store.get('counters', 1));
    expect(thrown instanceof Error ? thrown.message : '').toBe('Unexpected stored value of type object');
    await store.close();
  });
});
