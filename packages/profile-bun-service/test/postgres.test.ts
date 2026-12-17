// The Postgres store against a real server: the store contract, and what only a server shares with
// other processes. It needs PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts` sets (and
// `bun run check` uses); this file makes its own database there and drops it afterwards.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import type { EntityStore, TableSpec } from '@pickle/runtime';
import { storeFor } from '../src/index.ts';
import { postgresStore } from '../src/postgres.ts';
import { failure, storeContract } from './store-contract.ts';

const counters: TableSpec = { name: 'counters', columns: [{ name: 'value', kind: 'integer', initial: 0 }] };

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `pickle_store_${crypto.randomUUID().replaceAll('-', '')}`;
let url = '';
let admin: SQL | undefined;

/** A connection to this file's database, for setting up what a store would not do itself. */
function direct(): SQL {
  if (admin === undefined) {
    throw new Error('The test database is not ready.');
  }
  return admin;
}

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  const root = new SQL(server);
  await root.unsafe(`CREATE DATABASE ${database}`);
  await root.close();
  const parsed = new URL(server);
  parsed.pathname = `/${database}`;
  url = parsed.toString();
  admin = new SQL({ url, max: 1 });
});

afterAll(async () => {
  await admin?.close();
  if (server.length > 0) {
    const root = new SQL(server);
    await root.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await root.close();
  }
});

/** Empties the database: every table goes. */
async function emptied(): Promise<void> {
  await direct().unsafe('DROP SCHEMA public CASCADE');
  await direct().unsafe('CREATE SCHEMA public');
}

async function fresh(tables: readonly TableSpec[]): Promise<EntityStore> {
  await emptied();
  const store = postgresStore(url);
  await store.migrate(tables);
  return store;
}

describe('the Postgres store', () => {
  storeContract(fresh);

  test('a table that was never migrated is named in the error', async () => {
    const store = await fresh([]);
    expect((await failure(store.get('missing', 1))).message).toContain('"missing" does not exist');
    await store.close();
  });

  test('keeps data for the next store that opens the database', async () => {
    const first = await fresh([counters]);
    await first.insert('counters', { value: 42 });
    await first.close();
    const second = postgresStore(url);
    await second.migrate([counters]);
    expect(await second.list('counters', 10)).toEqual([{ id: 1, value: 42 }]);
    await second.close();
  });

  test('whole numbers at the ends of the money and int ranges, and of safe integers, come back exactly', async () => {
    const store = await fresh([counters]);
    const values = [9_999_999_999_999, -9_999_999_999_999, 999_999_999_999_999, -999_999_999_999_999, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER];
    const ids = [];
    for (const value of values) {
      ids.push(await store.insert('counters', { value }));
    }
    expect((await store.list('counters', 10)).map((row) => row['value'])).toEqual(values);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6]);
    await store.close();
  });

  test('refuses a stored value the port cannot carry exactly', async () => {
    const store = await fresh([counters]);
    await direct().unsafe('INSERT INTO counters (value) VALUES (9007199254740993)');
    expect((await failure(store.get('counters', 1))).message).toBe('A stored whole number is too large to read exactly: 9007199254740993');
    await direct().unsafe('ALTER TABLE counters ADD COLUMN flag BOOLEAN NOT NULL DEFAULT true');
    await direct().unsafe('INSERT INTO counters (value) VALUES (1)');
    expect((await failure(store.get('counters', 2))).message).toBe('Unexpected stored value of type boolean');
    await store.close();
  });

  test('transactions from two stores, as from two processes, never interleave', async () => {
    const a = await fresh([counters]);
    const b = postgresStore(url);
    const id = await a.insert('counters', { value: 0 });
    const bump = (store: EntityStore) =>
      store.transaction(async (tx) => {
        const row = await tx.get('counters', id);
        await new Promise((resolve) => setTimeout(resolve, 2));
        await tx.update('counters', id, { value: Number(row?.['value'] ?? 0) + 1 });
      });
    await Promise.all(Array.from({ length: 10 }, (_, i) => bump(i % 2 === 0 ? a : b)));
    expect(await a.get('counters', id)).toEqual({ id, value: 10 });
    await Promise.all([a.close(), b.close()]);
  });

  test('two stores migrating at once both succeed, and create each table once', async () => {
    await emptied();
    const a = postgresStore(url);
    const b = postgresStore(url);
    const spec: TableSpec = { name: 'notes', columns: [{ name: 'body', kind: 'text', initial: '' }, { name: 'stars', kind: 'integer', initial: 0 }] };
    await Promise.all([a.migrate([spec, counters]), b.migrate([counters, spec])]);
    expect(await a.insert('notes', { body: 'x' })).toBe(1);
    expect(await b.get('notes', 1)).toEqual({ id: 1, body: 'x', stars: 0 });
    await Promise.all([a.close(), b.close()]);
  });

  test('the profile keeps records in Postgres when PICKLE_DATABASE_URL is set, and in SQLite when it is empty', async () => {
    await emptied();
    const store = storeFor({ PICKLE_DATABASE_URL: url, PICKLE_DATABASE: ':memory:' });
    await store.migrate([counters]);
    await store.insert('counters', { value: 7 });
    expect(await direct().unsafe('SELECT value FROM counters')).toEqual([{ value: '7' }]);
    await store.close();
    const local = storeFor({ PICKLE_DATABASE_URL: '', PICKLE_DATABASE: ':memory:' });
    await local.migrate([counters]);
    expect(await local.list('counters', 5)).toEqual([]);
    await local.close();
  });
});
