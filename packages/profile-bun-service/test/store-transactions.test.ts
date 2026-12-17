import { afterAll, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EntityStore, TableSpec } from '@pickle/runtime';
import { sqliteStore } from '../src/store.ts';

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

async function memoryStore(): Promise<EntityStore> {
  const store = sqliteStore(':memory:');
  await store.migrate([counters]);
  return store;
}

/** A promise the test opens when it chooses. */
function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let resolve: () => void = () => undefined;
  const opened = new Promise<void>((r) => {
    resolve = r;
  });
  return {
    opened,
    open: () => {
      resolve();
    },
  };
}

function ticks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

async function failure(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error('expected the work to fail');
}

describe('transaction', () => {
  test('commits every write and returns the work result', async () => {
    const store = await memoryStore();
    const result = await store.transaction(async (tx) => {
      const id = await tx.insert('counters', { value: 1 });
      await tx.update('counters', id, { value: 2 });
      return { id, row: await tx.get('counters', id), rows: await tx.list('counters', 10) };
    });
    expect(result).toEqual({ id: 1, row: { id: 1, value: 2 }, rows: [{ id: 1, value: 2 }] });
    expect(await store.get('counters', 1)).toEqual({ id: 1, value: 2 });
    await store.close();
  });

  test('rolls back every write when the work throws, and rethrows the same error', async () => {
    const store = await memoryStore();
    const existing = await store.insert('counters', { value: 10 });
    const boom = new Error('rule broken');
    const thrown = await failure(
      store.transaction(async (tx) => {
        await tx.insert('counters', { value: 1 });
        await tx.update('counters', existing, { value: 11 });
        throw boom;
      }),
    );
    expect(thrown).toBe(boom);
    expect(await store.list('counters', 10)).toEqual([{ id: existing, value: 10 }]);
    await store.close();
  });

  test('rolls back when a write inside it fails', async () => {
    const store = await memoryStore();
    const thrown = await failure(
      store.transaction(async (tx) => {
        await tx.insert('counters', { value: 1 });
        await tx.insert('bad name', {});
      }),
    );
    expect(thrown).toBeInstanceOf(Error);
    expect(await store.list('counters', 10)).toEqual([]);
    await store.close();
  });

  test('transactions do not interleave, and plain calls wait for the open transaction', async () => {
    const store = await memoryStore();
    const order: string[] = [];
    const g = gate();
    const first = store.transaction(async (tx) => {
      order.push('first:start');
      await tx.insert('counters', { value: 1 });
      await g.opened;
      order.push('first:end');
      return 'first';
    });
    const second = store.transaction(async (tx) => {
      order.push('second:start');
      order.push(`second:saw ${String((await tx.list('counters', 10)).length)}`);
      return 'second';
    });
    const read = store.list('counters', 10).then((rows) => {
      order.push(`read:saw ${String(rows.length)}`);
    });
    await ticks();
    expect(order).toEqual(['first:start']);
    g.open();
    expect(await Promise.all([first, second, read])).toEqual(['first', 'second', undefined]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:saw 1', 'read:saw 1']);
    await store.close();
  });

  test('a concurrent read-modify-write in transactions loses no update', async () => {
    const store = await memoryStore();
    const id = await store.insert('counters', { value: 0 });
    const bump = () =>
      store.transaction(async (tx) => {
        const row = await tx.get('counters', id);
        await ticks();
        await tx.update('counters', id, { value: Number(row?.['value'] ?? 0) + 1 });
      });
    await Promise.all([bump(), bump(), bump(), bump()]);
    expect(await store.get('counters', id)).toEqual({ id, value: 4 });
    await store.close();
  });

  test('a failed call does not block the calls queued after it', async () => {
    const store = await memoryStore();
    const failed = store.transaction(() => Promise.reject(new Error('first fails')));
    const bad = store.get('not a name', 1);
    const next = store.insert('counters', { value: 5 });
    expect(await failure(failed)).toBeInstanceOf(Error);
    expect(await failure(bad)).toBeInstanceOf(Error);
    expect(await next).toBe(1);
    expect(await store.transaction((tx) => tx.get('counters', 1))).toEqual({ id: 1, value: 5 });
    await store.close();
  });
});

describe('close', () => {
  test('waits for an open transaction, then refuses further calls', async () => {
    const store = await memoryStore();
    const g = gate();
    const work = store.transaction(async (tx) => {
      await g.opened;
      return tx.insert('counters', { value: 1 });
    });
    const closed = store.close();
    await ticks();
    g.open();
    expect(await work).toBe(1);
    await closed;
    expect(await failure(store.get('counters', 1))).toBeInstanceOf(Error);
  });
});

describe('file-backed store', () => {
  test('keeps data across reopening and uses write-ahead logging', async () => {
    const path = await tempFile();
    const store = sqliteStore(path);
    await store.migrate([counters]);
    await store.insert('counters', { value: 42 });
    await store.close();

    const reopened = sqliteStore(path);
    await reopened.migrate([counters]);
    expect(await reopened.list('counters', 10)).toEqual([{ id: 1, value: 42 }]);
    await reopened.close();

    const db = new Database(path, { readonly: true });
    expect(db.query('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    db.close();
  });

  test('refuses a stored value the port cannot carry', async () => {
    const path = await tempFile();
    const store = sqliteStore(path);
    await store.migrate([counters]);
    const db = new Database(path);
    db.query('INSERT INTO counters (value) VALUES ($value)').run({ $value: new Uint8Array([1, 2, 3]) });
    db.close();
    const thrown = await failure(store.get('counters', 1));
    expect(thrown instanceof Error ? thrown.message : '').toBe('Unexpected stored value of type object');
    await store.close();
  });
});
