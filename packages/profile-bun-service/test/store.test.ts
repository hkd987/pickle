import { describe, expect, test } from 'bun:test';
import type { EntityStore, TableSpec } from '@pickle/runtime';
import { sqliteStore } from '../src/store.ts';

const carts: TableSpec = {
  name: 'carts',
  columns: [
    { name: 'total', kind: 'integer', initial: 0 },
    { name: 'status', kind: 'text', initial: 'open' },
  ],
};

async function failure(work: Promise<unknown>): Promise<Error> {
  try {
    await work;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw new Error(`rejected with a non-Error: ${String(error)}`, { cause: error });
  }
  throw new Error('expected the work to fail');
}

async function withStore(run: (store: EntityStore) => Promise<void>, tables: readonly TableSpec[] = [carts]): Promise<void> {
  const store = sqliteStore(':memory:');
  try {
    await store.migrate(tables);
    await run(store);
  } finally {
    await store.close();
  }
}

describe('insert, get and list', () => {
  test('insert returns increasing ids and get reads the row back with its id', () =>
    withStore(async (store) => {
      expect(await store.insert('carts', { total: 1250, status: 'open' })).toBe(1);
      expect(await store.insert('carts', { total: 99, status: 'paid' })).toBe(2);
      expect(await store.get('carts', 1)).toEqual({ id: 1, total: 1250, status: 'open' });
      expect(await store.get('carts', 2)).toEqual({ id: 2, total: 99, status: 'paid' });
    }));

  test('insert with no values stores the column initials', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', {});
      expect(await store.get('carts', id)).toEqual({ id, total: 0, status: 'open' });
    }));

  test('insert with some values fills the rest from the initials', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 5 });
      expect(await store.get('carts', id)).toEqual({ id, total: 5, status: 'open' });
    }));

  test('text that looks like SQL is stored verbatim', () =>
    withStore(async (store) => {
      const text = "x'); DROP TABLE carts; --";
      const id = await store.insert('carts', { status: text });
      expect((await store.get('carts', id))?.['status']).toBe(text);
      expect(await store.list('carts', 10)).toHaveLength(1);
    }));

  test('get of a missing id is undefined', () =>
    withStore(async (store) => {
      expect(await store.get('carts', 1)).toBeUndefined();
      await store.insert('carts', {});
      expect(await store.get('carts', 2)).toBeUndefined();
    }));

  test('list returns rows in id order, up to the limit', () =>
    withStore(async (store) => {
      for (const total of [30, 10, 20]) {
        await store.insert('carts', { total });
      }
      expect((await store.list('carts', 10)).map((r) => r['total'])).toEqual([30, 10, 20]);
      expect((await store.list('carts', 2)).map((r) => r['id'])).toEqual([1, 2]);
      expect(await store.list('carts', 0)).toEqual([]);
    }));

  test('list of an empty table is empty', () =>
    withStore(async (store) => {
      expect(await store.list('carts', 5)).toEqual([]);
    }));
});

describe('update', () => {
  test('changes only the given columns and reports a change', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 100, status: 'open' });
      expect(await store.update('carts', id, { status: 'paid' })).toBe(true);
      expect(await store.get('carts', id)).toEqual({ id, total: 100, status: 'paid' });
    }));

  test('reports false for a missing id and writes nothing', () =>
    withStore(async (store) => {
      expect(await store.update('carts', 41, { total: 1 })).toBe(false);
      expect(await store.list('carts', 10)).toEqual([]);
    }));

  test('never changes the id, even when the values carry one', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 1 });
      expect(await store.update('carts', id, { id: 99, total: 2 })).toBe(true);
      expect(await store.get('carts', id)).toEqual({ id, total: 2, status: 'open' });
      expect(await store.get('carts', 99)).toBeUndefined();
    }));

  test('values with nothing to change leave an existing row as it was', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 6 });
      expect(await store.update('carts', id, {})).toBe(true);
      expect(await store.update('carts', id, { id })).toBe(true);
      expect(await store.get('carts', id)).toEqual({ id, total: 6, status: 'open' });
    }));

  test('a whole row read back can be written back unchanged', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 7, status: 'paid' });
      const row = await store.get('carts', id);
      if (row === undefined) {
        throw new Error('row missing');
      }
      expect(await store.update('carts', id, row)).toBe(true);
      expect(await store.get('carts', id)).toEqual(row);
    }));
});

describe('names', () => {
  const bad = ['bad name', 'carts;', 'carts"--', '', '1carts', 'a'.repeat(64), 'naïve', 'a-b'];

  test.each(bad.map((n) => [n]))('refuses the table name %p in every operation', (table) =>
    withStore(async (store) => {
      for (const work of [store.insert(table, {}), store.get(table, 1), store.list(table, 1), store.update(table, 1, { total: 1 }), store.migrate([{ name: table, columns: [] }])]) {
        expect((await failure(work)).message).toBe(`Not a valid table or column name: ${JSON.stringify(table)}`);
      }
    }));

  test('refuses a bad column name in values and in a migration', () =>
    withStore(async (store) => {
      expect((await failure(store.insert('carts', { 'total) VALUES (1); --': 1 }))).message).toContain('Not a valid table or column name');
      const id = await store.insert('carts', {});
      expect((await failure(store.update('carts', id, { 'status = 1 --': 'x' }))).message).toContain('Not a valid table or column name');
      expect((await failure(store.migrate([{ name: 'carts', columns: [{ name: 'a b', kind: 'text', initial: '' }] }]))).message).toContain(
        'Not a valid table or column name',
      );
    }));

  test('accepts a 63-character name and underscores', () =>
    withStore(
      async (store) => {
        const id = await store.insert('_a'.padEnd(63, 'x'), { Col_9: 4 });
        expect(await store.get('_a'.padEnd(63, 'x'), id)).toEqual({ id, Col_9: 4 });
      },
      [{ name: '_a'.padEnd(63, 'x'), columns: [{ name: 'Col_9', kind: 'integer', initial: 0 }] }],
    ));

  test('a valid name of a table that was never migrated fails in SQLite', () =>
    withStore(async (store) => {
      expect((await failure(store.get('missing', 1))).message).toContain('no such table');
    }));
});

describe('migrate', () => {
  test('is idempotent', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 3 });
      await store.migrate([carts]);
      await store.migrate([carts]);
      expect(await store.get('carts', id)).toEqual({ id, total: 3, status: 'open' });
    }));

  test('adds a missing column to an existing table, giving existing rows its initial value', () =>
    withStore(async (store) => {
      const first = await store.insert('carts', { total: 10, status: 'paid' });
      await store.migrate([
        { ...carts, columns: [...carts.columns, { name: 'coupon', kind: 'text', initial: "it's free" }, { name: 'items', kind: 'integer', initial: -2 }] },
      ]);
      expect(await store.get('carts', first)).toEqual({ id: first, total: 10, status: 'paid', coupon: "it's free", items: -2 });
      const second = await store.insert('carts', { coupon: 'SAVE10', items: 3 });
      expect(await store.get('carts', second)).toEqual({ id: second, total: 0, status: 'open', coupon: 'SAVE10', items: 3 });
    }));

  test('never drops a column that the specs no longer name', () =>
    withStore(async (store) => {
      const id = await store.insert('carts', { total: 8 });
      await store.migrate([{ name: 'carts', columns: [] }]);
      expect(await store.get('carts', id)).toEqual({ id, total: 8, status: 'open' });
    }));

  test('creates several tables at once, each with its own ids', () =>
    withStore(
      async (store) => {
        expect(await store.insert('carts', {})).toBe(1);
        expect(await store.insert('coupons', { code: 'A' })).toBe(1);
        expect(await store.list('coupons', 5)).toEqual([{ id: 1, code: 'A' }]);
      },
      [carts, { name: 'coupons', columns: [{ name: 'code', kind: 'text', initial: '' }] }],
    ));

  test('refuses a column initial that is not a whole number', () =>
    withStore(async (store) => {
      const error = await failure(store.migrate([{ name: 'carts', columns: [{ name: 'rate', kind: 'integer', initial: 0.5 }] }]));
      expect(error.message).toBe('A column default must be a whole number: 0.5');
      expect(await store.insert('carts', {})).toBe(1);
    }));
});
