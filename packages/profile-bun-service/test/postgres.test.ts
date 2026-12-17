// The Postgres store against a real server: the store contract, and what only a server shares with
// other processes. It needs PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts` sets (and
// `bun run check` uses); this file makes its own database there and drops it afterwards.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import type { EntityStore, Scope, TableSpec } from '@pickle/runtime';
import { ALL } from '@pickle/runtime';
import { storeFor } from '../src/index.ts';
import { OWNER_POLICY, RLS_ROLE, postgresStore } from '../src/postgres.ts';
import type { Tested } from './store-contract.ts';
import { failure, storeContract, tested } from './store-contract.ts';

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
    const store = tested(await fresh([]));
    expect((await failure(store.get('missing', 1))).message).toContain('"missing" does not exist');
    await store.close();
  });

  test('keeps data for the next store that opens the database', async () => {
    const first = tested(await fresh([counters]));
    await first.insert('counters', { value: 42 });
    await first.close();
    const second = tested(postgresStore(url));
    await second.migrate([counters]);
    expect(await second.list('counters', 10)).toEqual([{ id: 1, value: 42 }]);
    await second.close();
  });

  test('whole numbers at the ends of the money and int ranges, and of safe integers, come back exactly', async () => {
    const store = tested(await fresh([counters]));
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
    const store = tested(await fresh([counters]));
    await direct().unsafe('INSERT INTO counters (value) VALUES (9007199254740993)');
    expect((await failure(store.get('counters', 1))).message).toBe('A stored whole number is too large to read exactly: 9007199254740993');
    await direct().unsafe('ALTER TABLE counters ADD COLUMN flag BOOLEAN NOT NULL DEFAULT true');
    await direct().unsafe('INSERT INTO counters (value) VALUES (1)');
    expect((await failure(store.get('counters', 2))).message).toBe('Unexpected stored value of type boolean');
    await store.close();
  });

  test('a column another copy of the service adds while this store is open does not break its reads', async () => {
    const store = tested(await fresh([counters]));
    const id = await store.insert('counters', { value: 1 });
    expect(await store.get('counters', id)).toEqual({ id, value: 1 });
    const newer = postgresStore(url);
    await newer.migrate([{ ...counters, columns: [...counters.columns, { name: 'note', kind: 'text', initial: '' }] }]);
    await newer.close();
    expect(await store.get('counters', id)).toEqual({ id, value: 1, note: '' });
    expect(await store.list('counters', 10)).toEqual([{ id, value: 1, note: '' }]);
    await store.close();
  });

  test('transactions from two stores, as from two processes, never interleave', async () => {
    const a = tested(await fresh([counters]));
    const b = tested(postgresStore(url));
    await b.migrate([counters]);
    const id = await a.insert('counters', { value: 0 });
    const bump = (store: Tested) =>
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
    expect(await tested(a).insert('notes', { body: 'x' })).toBe(1);
    expect(await tested(b).get('notes', 1)).toEqual({ id: 1, body: 'x', stars: 0 });
    await Promise.all([a.close(), b.close()]);
  });

  test('the profile keeps records in Postgres when PICKLE_DATABASE_URL is set, and in SQLite when it is empty', async () => {
    await emptied();
    const store = tested(storeFor({ PICKLE_DATABASE_URL: url, PICKLE_DATABASE: ':memory:' }));
    await store.migrate([counters]);
    await store.insert('counters', { value: 7 });
    expect(await direct().unsafe('SELECT value FROM counters')).toEqual([{ value: '7' }]);
    await store.close();
    const local = tested(storeFor({ PICKLE_DATABASE_URL: '', PICKLE_DATABASE: ':memory:' }));
    await local.migrate([counters]);
    expect(await local.list('counters', 5)).toEqual([]);
    await local.close();
  });
});

/** A raw query's rows, as plain values. */
async function rowsOf(query: Promise<unknown>): Promise<unknown> {
  const result: unknown = await query;
  return JSON.parse(JSON.stringify(result));
}

/** How many rows a raw statement touched. */
async function countOf(query: Promise<unknown>): Promise<number> {
  const result: unknown = await query;
  return typeof result === 'object' && result !== null && 'count' in result ? Number(result.count) : -1;
}

describe('row-level security on Postgres', () => {
  const todos: TableSpec = { name: 'todos', owned: true, columns: [{ name: 'title', kind: 'text', initial: '' }] };
  const alice: Scope = { kind: 'owner', subject: 'alice' };
  const bob: Scope = { kind: 'owner', subject: 'bob' };
  const asAlice = "SELECT set_config('pickle.scope', 'owner', true), set_config('pickle.subject', 'alice', true)";

  async function seeded(): Promise<EntityStore> {
    const port = await fresh([todos]);
    await tested(port, alice).insert('todos', { title: 'milk' });
    await tested(port, bob).insert('todos', { title: 'eggs' });
    return port;
  }

  /** A URL for another database in the test server, as another user. */
  function urlAs(user: string, db: string): string {
    const parsed = new URL(server);
    parsed.username = user;
    parsed.pathname = `/${db}`;
    return parsed.toString();
  }

  /** Runs `work` with a new login role, made by the superuser with `options`, that owns a new database of its own; both go afterwards. */
  async function asOwnUser(options: string, work: (url: string, user: string) => Promise<void>): Promise<void> {
    const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const user = `pickle_app_${suffix}`;
    const db = `pickle_own_${suffix}`;
    const root = new SQL(server);
    await root.unsafe(`CREATE ROLE ${user} LOGIN ${options}`);
    await root.unsafe(`CREATE DATABASE ${db} OWNER ${user}`);
    try {
      await work(urlAs(user, db), user);
    } finally {
      await root.unsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
      await root.unsafe(`DROP ROLE IF EXISTS ${user}`);
      await root.close();
    }
  }

  test('migrate turns on forced row-level security, with the one owner policy', async () => {
    const port = await seeded();
    expect(await direct().unsafe("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'todos'")).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    expect(await direct().unsafe("SELECT policyname, cmd FROM pg_policies WHERE tablename = 'todos'")).toEqual([{ policyname: OWNER_POLICY, cmd: 'ALL' }]);
    expect(await direct().unsafe("SELECT title, owner FROM todos ORDER BY id")).toEqual([
      { title: 'milk', owner: 'alice' },
      { title: 'eggs', owner: 'bob' },
    ]);
    await port.close();
  });

  test("the database itself keeps each owner to their own rows, whatever SQL reaches it", async () => {
    const port = await seeded();
    const seen = await direct().begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
      const unset = await rowsOf(tx.unsafe('SELECT title FROM todos ORDER BY id'));
      await tx.unsafe(asAlice);
      const mine = await rowsOf(tx.unsafe('SELECT title FROM todos ORDER BY id'));
      const changed = await countOf(tx.unsafe("UPDATE todos SET title = 'gone' WHERE title = 'eggs'"));
      const removed = await countOf(tx.unsafe("DELETE FROM todos WHERE title = 'eggs'"));
      return { unset, mine, changed, removed };
    });
    expect(seen).toEqual({ unset: [], mine: [{ title: 'milk' }], changed: 0, removed: 0 });
    const planted = await failure(
      direct().begin(async (tx) => {
        await tx.unsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
        await tx.unsafe(asAlice);
        await tx.unsafe("INSERT INTO todos (title, owner) VALUES ('planted', 'bob')");
      }),
    );
    expect(planted.message).toContain('row-level security policy');
    const moved = await failure(
      direct().begin(async (tx) => {
        await tx.unsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
        await tx.unsafe(asAlice);
        await tx.unsafe("UPDATE todos SET owner = 'bob' WHERE title = 'milk'");
      }),
    );
    expect(moved.message).toContain('row-level security policy');
    expect(await tested(port, ALL).list('todos', 10)).toEqual([
      { id: 1, title: 'milk' },
      { id: 2, title: 'eggs' },
    ]);
    await port.close();
  });

  test('a scope lasts for its transaction only: the next one on the same connection sees nothing until it sets its own', async () => {
    const port = await seeded();
    await direct().begin(async (tx) => {
      await tx.unsafe(asAlice);
    });
    const after = await direct().begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
      return rowsOf(tx.unsafe('SELECT title FROM todos'));
    });
    expect(after).toEqual([]);
    await port.close();
  });

  test('a service that connects as an ordinary user owning its tables is held by the forced policy, with no role to drop to', () =>
    asOwnUser('', async (own) => {
      const port = postgresStore(own);
      await port.migrate([todos, counters]);
      const milk = await tested(port, alice).insert('todos', { title: 'milk' });
      await tested(port, bob).insert('todos', { title: 'eggs' });
      expect(await tested(port, alice).list('todos', 10)).toEqual([{ id: milk, title: 'milk' }]);
      expect(await tested(port, bob).get('todos', milk)).toBeUndefined();
      await port.close();
      const raw = new SQL({ url: own, max: 1 });
      try {
        expect(await rowsOf(raw.unsafe('SELECT title FROM todos'))).toEqual([]);
        const mine = await raw.begin(async (tx) => {
          await tx.unsafe(asAlice);
          return rowsOf(tx.unsafe('SELECT title FROM todos'));
        });
        expect(mine).toEqual([{ title: 'milk' }]);
      } finally {
        await raw.close();
      }
    }));

  test('a service whose user skips row-level security and cannot drop to the role is refused at migrate, saying what to do', () =>
    asOwnUser('BYPASSRLS', async (own) => {
      const port = postgresStore(own);
      const error = await failure(port.migrate([todos]));
      expect(error.message).toContain('skips row-level security');
      expect(error.message).toContain(`CREATE ROLE ${RLS_ROLE} NOLOGIN`);
      expect((await failure(port.transaction(alice, () => Promise.resolve()))).message).toContain('must be migrated');
      await port.close();
    }));

  test('a table that holds owned records is not opened to every caller because the shape stopped saying it is owned', async () => {
    const port = await seeded();
    await port.close();
    const again = postgresStore(url);
    const error = await failure(again.migrate([{ name: 'todos', columns: todos.columns }]));
    expect(error.message).toContain('no longer given as owned');
    await again.close();
  });

  test('a service with no owned table needs no role and sets no policy', async () => {
    await fresh([counters]).then((port) => port.close());
    expect(await direct().unsafe('SELECT count(*)::int AS policies FROM pg_policies')).toEqual([{ policies: 0 }]);
  });
});
