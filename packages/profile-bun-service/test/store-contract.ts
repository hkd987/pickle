// The entity store's contract, which every store adapter must pass: the SQLite store in
// store.test.ts and the Postgres store in postgres.test.ts run it against their own storage.
import { describe, expect, test } from 'bun:test';
import type { EntityStore, TableSpec } from '@pickle/runtime';

const carts: TableSpec = {
  name: 'carts',
  columns: [
    { name: 'total', kind: 'integer', initial: 0 },
    { name: 'status', kind: 'text', initial: 'open' },
  ],
};

const counters: TableSpec = { name: 'counters', columns: [{ name: 'value', kind: 'integer', initial: 0 }] };

/** Opens a store on empty storage and migrates it with the tables given. */
export type OpenStore = (tables: readonly TableSpec[]) => Promise<EntityStore>;

export async function failure(work: Promise<unknown>): Promise<Error> {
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

export function storeContract(open: OpenStore): void {
  async function withStore(run: (store: EntityStore) => Promise<void>, tables: readonly TableSpec[] = [carts]): Promise<void> {
    const store = await open(tables);
    try {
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

    test('list after an id gives the rows whose id is greater, so pages cover every row once', () =>
      withStore(async (store) => {
        for (const total of [1, 2, 3, 4, 5]) {
          await store.insert('carts', { total });
        }
        expect((await store.list('carts', 2, 0)).map((r) => r['id'])).toEqual([1, 2]);
        expect((await store.list('carts', 2, 2)).map((r) => r['id'])).toEqual([3, 4]);
        expect((await store.list('carts', 2, 4)).map((r) => r['id'])).toEqual([5]);
        expect(await store.list('carts', 2, 5)).toEqual([]);
        expect((await store.list('carts', 10, 3)).map((r) => r['total'])).toEqual([4, 5]);
      }));
  });

  describe('find', () => {
    test('gives the rows whose columns equal every value given, in id order, up to the limit', () =>
      withStore(async (store) => {
        await store.insert('carts', { total: 1, status: 'open' });
        await store.insert('carts', { total: 2, status: 'paid' });
        await store.insert('carts', { total: 1, status: 'paid' });
        await store.insert('carts', { total: 1, status: 'paid' });
        expect((await store.find('carts', { status: 'paid' }, 10)).map((r) => r['id'])).toEqual([2, 3, 4]);
        expect((await store.find('carts', { status: 'paid', total: 1 }, 10)).map((r) => r['id'])).toEqual([3, 4]);
        expect((await store.find('carts', { status: 'paid', total: 1 }, 1)).map((r) => r['id'])).toEqual([3]);
        expect(await store.find('carts', { status: 'gone' }, 10)).toEqual([]);
        expect(await store.find('carts', { total: 1, status: 'open' }, 10)).toEqual([{ id: 1, total: 1, status: 'open' }]);
      }));

    test('with no values gives every row, as list does', () =>
      withStore(async (store) => {
        await store.insert('carts', { total: 8 });
        await store.insert('carts', { total: 9 });
        expect(await store.find('carts', {}, 10)).toEqual(await store.list('carts', 10));
      }));

    test('can match on the id', () =>
      withStore(async (store) => {
        await store.insert('carts', { total: 8 });
        const id = await store.insert('carts', { total: 9 });
        expect(await store.find('carts', { id }, 10)).toEqual([{ id, total: 9, status: 'open' }]);
      }));

    test('matches text exactly, even text that looks like SQL', () =>
      withStore(async (store) => {
        const text = "x' OR '1'='1";
        await store.insert('carts', { status: 'open' });
        const id = await store.insert('carts', { status: text });
        expect((await store.find('carts', { status: text }, 10)).map((r) => r['id'])).toEqual([id]);
        expect(await store.find('carts', { status: 'Open' }, 10)).toEqual([]);
      }));

    test('refuses a bad column name', async () => {
      const store = await open([carts]);
      try {
        expect((await failure(store.find('carts', { 'total; --': 1 }, 10))).message).toContain('Not a valid table or column name');
      } finally {
        await store.close();
      }
    });
  });

  describe('remove', () => {
    test('deletes one row and reports whether there was one', () =>
      withStore(async (store) => {
        const first = await store.insert('carts', { total: 1 });
        const second = await store.insert('carts', { total: 2 });
        expect(await store.remove('carts', first)).toBe(true);
        expect(await store.get('carts', first)).toBeUndefined();
        expect(await store.list('carts', 10)).toEqual([{ id: second, total: 2, status: 'open' }]);
        expect(await store.remove('carts', first)).toBe(false);
        expect(await store.remove('carts', 99)).toBe(false);
      }));

    test('never reuses the id of a deleted row', () =>
      withStore(async (store) => {
        await store.insert('carts', { total: 1 });
        const last = await store.insert('carts', { total: 2 });
        await store.remove('carts', last);
        expect(await store.insert('carts', { total: 3 })).toBe(last + 1);
      }));

    test('inside a transaction that fails, the row stays', () =>
      withStore(async (store) => {
        const id = await store.insert('carts', { total: 1 });
        const error = await failure(
          store.transaction(async (tx) => {
            await tx.remove('carts', id);
            throw new Error('stop');
          }),
        );
        expect(error.message).toBe('stop');
        expect(await store.get('carts', id)).toEqual({ id, total: 1, status: 'open' });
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

    test('a valid name of a table that was never migrated fails', () =>
      withStore(async (store) => {
        expect(await failure(store.get('missing', 1))).toBeInstanceOf(Error);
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

  describe('transaction', () => {
    test('commits every write and returns the work result', async () => {
      const store = await open([counters]);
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
      const store = await open([counters]);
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
      const store = await open([counters]);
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
      const store = await open([counters]);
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
      const store = await open([counters]);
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
      const store = await open([counters]);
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
      const store = await open([counters]);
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
}
