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
  storeContract(async (tables, left) => {
    const store = sqliteStore(':memory:', left);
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

describe('adopting a table made by hand', () => {
  const members: TableSpec = {
    name: 'members',
    adopts: 'staff',
    columns: [
      { name: 'name', kind: 'text', initial: '', column: 'full_name' },
      { name: 'age', kind: 'integer', initial: 0 },
    ],
  };

  /** A database file holding the tables the statements make. */
  async function made(...statements: readonly string[]): Promise<string> {
    const path = await tempFile();
    const db = new Database(path);
    for (const statement of statements) {
      db.run(statement);
    }
    db.close();
    return path;
  }

  test('reads and writes it through the columns the spec names, leaving the others to the table', async () => {
    const path = await made(
      "CREATE TABLE staff (id INTEGER PRIMARY KEY, full_name VARCHAR(80) NOT NULL, team TEXT NOT NULL DEFAULT 'core', nickname TEXT, age INT NOT NULL DEFAULT 0)",
      "INSERT INTO staff (full_name, nickname, age) VALUES ('Ada', 'ace', 36)",
    );
    const store = tested(sqliteStore(path));
    await store.migrate([members]);
    expect(await store.list('members', 10)).toEqual([{ id: 1, name: 'Ada', age: 36 }]);
    const bo = await store.insert('members', { name: 'Bo' });
    await store.close();
    const db = new Database(path, { readonly: true });
    expect(db.query('SELECT full_name, team, nickname, age FROM staff WHERE id = $id').get({ $id: bo })).toEqual({ full_name: 'Bo', team: 'core', nickname: null, age: 0 });
    expect(db.query('SELECT name FROM pragma_table_info($table)').all({ $table: 'staff' })).toEqual(['id', 'full_name', 'team', 'nickname', 'age'].map((name) => ({ name })));
    db.close();
  });

  test('refuses a column that may hold null or holds another kind, and one that needs a value no field gives', async () => {
    const path = await made('CREATE TABLE staff (id INTEGER PRIMARY KEY, full_name TEXT, badge TEXT NOT NULL, age REAL NOT NULL DEFAULT 0)');
    const store = sqliteStore(path);
    expect((await failure(store.migrate([members]))).message).toBe(
      'The table staff, adopted for members records, cannot hold them: its column full_name may hold null, which the field name never does; its column age does not hold whole numbers, as the field age needs; its column badge needs a value, and no field fills it in: give it a default, or let it hold null.',
    );
    await store.close();
  });

  test('refuses an id that does not fill itself in, or is not a whole number, or is missing', async () => {
    const path = await made(
      'CREATE TABLE staff (id INT PRIMARY KEY, full_name TEXT NOT NULL, age INTEGER NOT NULL)',
      'CREATE TABLE badges (id TEXT PRIMARY KEY, full_name TEXT NOT NULL, age INTEGER NOT NULL)',
      'CREATE TABLE people (code INTEGER PRIMARY KEY, full_name TEXT NOT NULL, age INTEGER NOT NULL)',
    );
    const store = sqliteStore(path);
    const reason = async (adopts: string): Promise<string> => (await failure(store.migrate([{ ...members, adopts }]))).message.split(': ').slice(1).join(': ');
    expect(await reason('staff')).toBe('its id column does not fill itself in, so a new record would have no id: make it an identity column or give it a default.');
    expect(await reason('badges')).toBe('its id column does not hold whole numbers.');
    expect(await reason('people')).toBe('it has no id column.');
    await store.close();
  });
});
