// The entity store's contract, which every store adapter must pass: the SQLite store in
// store.test.ts and the Postgres store in postgres.test.ts run it against their own storage.
import { describe, expect, test } from 'bun:test';
import type { EntityStore, Scope, Store, TableSpec } from '@pickle/runtime';
import { ALL, scopedStore } from '@pickle/runtime';

const carts: TableSpec = {
  name: 'carts',
  columns: [
    { name: 'total', kind: 'integer', initial: 0 },
    { name: 'status', kind: 'text', initial: 'open' },
  ],
};

const counters: TableSpec = { name: 'counters', columns: [{ name: 'value', kind: 'integer', initial: 0 }] };

/** Opens a store on empty storage, which may leave these columns behind, and migrates it with the tables given. */
export type OpenStore = (tables: readonly TableSpec[], left?: ReadonlySet<string>) => Promise<EntityStore>;

/** A store as the tests use it: generated code's view in one scope, with the port's migrate and close. */
export interface Tested extends Store {
  readonly port: EntityStore;
  migrate(tables: readonly TableSpec[]): Promise<void>;
  close(): Promise<void>;
}

/** The store in `scope`, scope `all` unless another is given. */
export function tested(port: EntityStore, scope: Scope = ALL): Tested {
  return { ...scopedStore(port, scope), port, migrate: (tables) => port.migrate(tables), close: () => port.close() };
}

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
  async function withStore(run: (store: Tested) => Promise<void>, tables: readonly TableSpec[] = [carts], left: ReadonlySet<string> = new Set()): Promise<void> {
    const store = tested(await open(tables, left));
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

    // A field may hold more than its type does (its limit in the shape's fields): up to 2^53 - 1
    // either way from zero, and text as long as a request can carry.
    test('a whole number column holds every safe whole number, and a text column a million characters', () =>
      withStore(async (store) => {
        const most = Number.MAX_SAFE_INTEGER;
        const long = 'x'.repeat(1_000_000);
        const high = await store.insert('carts', { total: most, status: long });
        const low = await store.insert('carts', { total: -most });
        expect(await store.get('carts', high)).toEqual({ id: high, total: most, status: long });
        expect((await store.get('carts', low))?.['total']).toBe(-most);
        expect((await store.list('carts', 10)).map((r) => r['total'])).toEqual([most, -most]);
        expect((await store.find('carts', { total: most }, 10)).map((r) => r['id'])).toEqual([high]);
        expect(await store.update('carts', low, { total: most - 1 })).toBe(true);
        expect((await store.get('carts', low))?.['total']).toBe(most - 1);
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
        expect(await store.find('carts', {}, 1, 1)).toEqual(await store.list('carts', 1, 1));
      }));

    test('after an id gives the matching rows whose id is greater, so pages cover every match once', () =>
      withStore(async (store) => {
        for (const status of ['open', 'paid', 'open', 'open', 'paid', 'open']) {
          await store.insert('carts', { total: 1, status });
        }
        expect((await store.find('carts', { status: 'open' }, 2, 0)).map((r) => r['id'])).toEqual([1, 3]);
        expect((await store.find('carts', { status: 'open' }, 2, 3)).map((r) => r['id'])).toEqual([4, 6]);
        expect(await store.find('carts', { status: 'open' }, 2, 6)).toEqual([]);
        expect((await store.find('carts', { status: 'paid', total: 1 }, 10, 2)).map((r) => r['id'])).toEqual([5]);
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
      const store = tested(await open([carts]));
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
        expect((await failure(store.migrate([{ ...carts, columns: [...carts.columns, { name: 'a b', kind: 'text', initial: '' }] }]))).message).toContain(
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

    test('refuses to start when a renamed field would leave its values behind, naming the column and the new field, and changes nothing', () =>
      withStore(async (store) => {
        const id = await store.insert('carts', { total: 8, status: 'paid' });
        const renamed: TableSpec = { name: 'carts', columns: [{ name: 'total', kind: 'integer', initial: 0 }, { name: 'state', kind: 'text', initial: 'open' }] };
        expect((await failure(store.migrate([counters, renamed]))).message).toBe(
          'The database has columns that no field of the shape file uses: the table carts holds status (new there: state). ' +
            'If a field was renamed, rename its column to match, or the new field starts empty and the old values are left behind. ' +
            'If the values may be left behind, say so with PICKLE_LEAVE_COLUMNS=carts.status, added to any it lists already.',
        );
        expect(await store.get('carts', id)).toEqual({ id, total: 8, status: 'paid' });
        expect(await failure(store.list('counters', 1))).toBeInstanceOf(Error);
      }));

    test('names every column no field uses, of every table, in one refusal', () =>
      withStore(
        async (store) => {
          const { message } = await failure(store.migrate([{ name: 'carts', columns: [] }, { name: 'counters', columns: [] }]));
          expect(message).toContain('the table carts holds total, status; the table counters holds value.');
          expect(message).toContain('PICKLE_LEAVE_COLUMNS=carts.total,carts.status,counters.value,');
        },
        [carts, counters],
      ));

    test('leaves a column behind once a person has said it may, keeping its values, and still refuses any other', () =>
      withStore(
        async (store) => {
          const id = await store.insert('carts', { total: 8, status: 'paid' });
          await store.migrate([{ name: 'carts', columns: [{ name: 'total', kind: 'integer', initial: 0 }] }]);
          expect(await store.get('carts', id)).toEqual({ id, total: 8, status: 'paid' });
          expect(await store.insert('carts', { total: 9 })).toBe(id + 1);
          expect((await failure(store.migrate([{ name: 'carts', columns: [] }]))).message).toContain('the table carts holds total.');
        },
        [carts],
        new Set(['carts.status', 'counters.total']),
      ));

    test("an adopted table's other columns are another system's, and stop nothing", () =>
      withStore(async (store) => {
        await store.migrate([{ name: 'baskets', adopts: 'carts', columns: [{ name: 'total', kind: 'integer', initial: 0 }] }]);
        expect(await store.list('baskets', 1)).toEqual([]);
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

    test('a column whose initial is null may hold null: rows from before it, and rows not given it, hold null', () =>
      withStore(async (store) => {
        const first = await store.insert('carts', { total: 10 });
        const withNote: TableSpec = { ...carts, columns: [...carts.columns, { name: 'note', kind: 'text', initial: null }, { name: 'seats', kind: 'integer', initial: null }] };
        await store.migrate([withNote]);
        await store.migrate([withNote]);
        expect(await store.get('carts', first)).toEqual({ id: first, total: 10, status: 'open', note: null, seats: null });
        const second = await store.insert('carts', { note: 'gift', seats: 2 });
        const third = await store.insert('carts', {});
        expect(await store.get('carts', second)).toEqual({ id: second, total: 0, status: 'open', note: 'gift', seats: 2 });
        expect(await store.get('carts', third)).toEqual({ id: third, total: 0, status: 'open', note: null, seats: null });
        expect(await store.update('carts', second, { note: null })).toBe(true);
        expect(await store.find('carts', { note: 'gift' }, 10)).toEqual([]);
        expect(await store.get('carts', second)).toEqual({ id: second, total: 0, status: 'open', note: null, seats: 2 });
      }));

    test('refuses to change whether a column it made may hold null, naming each, and changes nothing', () =>
      withStore(async (store) => {
        const id = await store.insert('carts', { total: 4 });
        const nullable: TableSpec = { ...carts, columns: [{ name: 'total', kind: 'integer', initial: null }, { name: 'status', kind: 'text', initial: null }, { name: 'note', kind: 'text', initial: null }] };
        expect((await failure(store.migrate([counters, nullable]))).message).toBe(
          'The table carts cannot hold carts records as the shape file now says: its column total may not hold null, which the field total now may: drop its NOT NULL; its column status may not hold null, which the field status now may: drop its NOT NULL.',
        );
        await store.migrate([{ ...carts, columns: [...carts.columns, { name: 'note', kind: 'text', initial: null }] }]);
        expect((await failure(store.migrate([{ ...carts, columns: [...carts.columns, { name: 'note', kind: 'text', initial: '' }] }]))).message).toBe(
          'The table carts cannot hold carts records as the shape file now says: its column note may hold null, which the field note now never does: fill in its nulls and make it NOT NULL.',
        );
        expect(await store.get('carts', id)).toEqual({ id, total: 4, status: 'open', note: null });
        expect(await failure(store.list('counters', 1))).toBeInstanceOf(Error);
      }));

    test('refuses a column initial that is not a whole number', () =>
      withStore(async (store) => {
        const error = await failure(store.migrate([{ ...carts, columns: [...carts.columns, { name: 'rate', kind: 'integer', initial: 0.5 }] }]));
        expect(error.message).toBe('A column default must be a whole number: 0.5');
        expect(await store.insert('carts', {})).toBe(1);
      }));
  });

  describe('transaction', () => {
    test('commits every write and returns the work result', async () => {
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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
      const store = tested(await open([counters]));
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

  describe('owned tables', () => {
    const todos: TableSpec = { name: 'todos', owned: true, columns: [{ name: 'title', kind: 'text', initial: '' }] };
    const alice: Scope = { kind: 'owner', subject: 'alice' };
    const bob: Scope = { kind: 'owner', subject: 'bob' };
    const nobody: Scope = { kind: 'none' };

    /** A store with alice's two todos and bob's one, and each of them as the store sees them. */
    async function owners(): Promise<{ readonly port: EntityStore; readonly as: (scope: Scope) => Tested; readonly ids: { readonly a1: number; readonly a2: number; readonly b1: number } }> {
      const port = await open([todos, counters]);
      const as = (scope: Scope): Tested => tested(port, scope);
      const a1 = await as(alice).insert('todos', { title: 'milk' });
      const b1 = await as(bob).insert('todos', { title: 'eggs' });
      const a2 = await as(alice).insert('todos', { title: 'bread' });
      return { port, as, ids: { a1, a2, b1 } };
    }

    test('an owner sees only their own records, and rows never show the owner', async () => {
      const { port, as, ids } = await owners();
      expect(await as(alice).list('todos', 10)).toEqual([
        { id: ids.a1, title: 'milk' },
        { id: ids.a2, title: 'bread' },
      ]);
      expect(await as(bob).list('todos', 10)).toEqual([{ id: ids.b1, title: 'eggs' }]);
      expect(await as(alice).get('todos', ids.a1)).toEqual({ id: ids.a1, title: 'milk' });
      expect(await as(alice).find('todos', { title: 'eggs' }, 10)).toEqual([]);
      expect(await as(bob).find('todos', {}, 10)).toEqual([{ id: ids.b1, title: 'eggs' }]);
      expect(await as(alice).list('todos', 10, ids.a1)).toEqual([{ id: ids.a2, title: 'bread' }]);
      expect(await as(alice).find('todos', {}, 10, ids.a1)).toEqual([{ id: ids.a2, title: 'bread' }]);
      expect(await as(bob).find('todos', {}, 10, ids.a1)).toEqual([{ id: ids.b1, title: 'eggs' }]);
      await port.close();
    });

    test("another owner's record is as if it did not exist: get, update and remove find nothing", async () => {
      const { port, as, ids } = await owners();
      expect(await as(alice).get('todos', ids.b1)).toBeUndefined();
      expect(await as(alice).update('todos', ids.b1, { title: 'taken' })).toBe(false);
      expect(await as(alice).update('todos', ids.b1, {})).toBe(false);
      expect(await as(alice).remove('todos', ids.b1)).toBe(false);
      expect(await as(bob).get('todos', ids.b1)).toEqual({ id: ids.b1, title: 'eggs' });
      await port.close();
    });

    test('nobody sees no owned record and cannot create one, while unowned tables are the same for everyone', async () => {
      const { port, as, ids } = await owners();
      expect(await as(nobody).list('todos', 10)).toEqual([]);
      expect(await as(nobody).get('todos', ids.a1)).toBeUndefined();
      expect(await as(nobody).find('todos', { title: 'milk' }, 10)).toEqual([]);
      expect(await as(nobody).update('todos', ids.a1, { title: 'x' })).toBe(false);
      expect(await as(nobody).remove('todos', ids.a1)).toBe(false);
      expect((await failure(as(nobody).insert('todos', { title: 'x' }))).message).toContain('no single owner');
      const id = await as(nobody).insert('counters', { value: 3 });
      expect(await as(alice).get('counters', id)).toEqual({ id, value: 3 });
      expect(await as(bob).list('counters', 10)).toEqual([{ id, value: 3 }]);
      expect(await as(alice).get('todos', ids.a1)).toEqual({ id: ids.a1, title: 'milk' });
      await port.close();
    });

    test('scope all sees every record, but cannot create an owned one, which would have no owner', async () => {
      const { port, as, ids } = await owners();
      expect((await as(ALL).list('todos', 10)).map((r) => r['id'])).toEqual([ids.a1, ids.b1, ids.a2]);
      expect(await as(ALL).get('todos', ids.b1)).toEqual({ id: ids.b1, title: 'eggs' });
      expect((await failure(as(ALL).insert('todos', {}))).message).toContain('no single owner');
      await port.close();
    });

    test('owners lists who has records, sorted, and nothing for a table that is not owned', async () => {
      const { port } = await owners();
      expect(await port.transaction(ALL, (tx) => tx.owners('todos'))).toEqual(['alice', 'bob']);
      expect(await port.transaction(ALL, (tx) => tx.owners('counters'))).toBeUndefined();
      await port.close();
    });

    test('acting as each owner in turn in one transaction reads and writes as that owner, and a failure rolls back every part', async () => {
      const { port, as, ids } = await owners();
      const seen = await port.transaction(ALL, async (tx) => {
        const each: unknown[] = [];
        for (const subject of (await tx.owners('todos')) ?? []) {
          await tx.actAs({ kind: 'owner', subject });
          const mine = await tx.list('todos', 10);
          await tx.insert('todos', { title: `${String(mine.length)} for ${subject}` });
          each.push(mine.map((r) => r['id']));
        }
        return each;
      });
      expect(seen).toEqual([[ids.a1, ids.a2], [ids.b1]]);
      expect((await as(alice).list('todos', 10)).map((r) => r['title'])).toEqual(['milk', 'bread', '2 for alice']);
      expect((await as(bob).list('todos', 10)).map((r) => r['title'])).toEqual(['eggs', '1 for bob']);
      const error = await failure(
        port.transaction(alice, async (tx) => {
          await tx.insert('todos', { title: 'lost' });
          await tx.actAs(bob);
          await tx.insert('todos', { title: 'lost too' });
          throw new Error('stop');
        }),
      );
      expect(error.message).toBe('stop');
      expect(await as(ALL).find('todos', { title: 'lost' }, 10)).toEqual([]);
      expect(await as(ALL).find('todos', { title: 'lost too' }, 10)).toEqual([]);
      await port.close();
    });

    test('only the store sets the owner: values that name it are refused', async () => {
      const { port, as, ids } = await owners();
      expect((await failure(as(alice).insert('todos', { title: 'x', owner: 'bob' }))).message).toContain('set by the store');
      expect((await failure(as(alice).update('todos', ids.a1, { owner: 'bob' }))).message).toContain('set by the store');
      expect((await failure(as(ALL).find('todos', { owner: 'bob' }, 10))).message).toContain('set by the store');
      expect(await as(bob).list('todos', 10)).toEqual([{ id: ids.b1, title: 'eggs' }]);
      await port.close();
    });

    test('a table that is not owned may have a column named owner, and shows it', async () => {
      const port = await open([{ name: 'pets', columns: [{ name: 'owner', kind: 'text', initial: '' }] }]);
      const id = await tested(port, alice).insert('pets', { owner: 'carol' });
      expect(await tested(port, bob).get('pets', id)).toEqual({ id, owner: 'carol' });
      await port.close();
    });

    test('an owner scope needs a subject', async () => {
      const port = await open([todos]);
      expect((await failure(port.transaction({ kind: 'owner', subject: '' }, () => Promise.resolve()))).message).toBe('An owner scope needs a subject.');
      expect((await failure(port.transaction(ALL, (tx) => tx.actAs({ kind: 'owner', subject: '' })))).message).toBe('An owner scope needs a subject.');
      await port.close();
    });

    test('migrating again keeps every owner, and a record from before its table was owned belongs to nobody', async () => {
      const port = await open([{ name: 'todos', columns: [{ name: 'title', kind: 'text', initial: '' }] }]);
      const old = await tested(port).insert('todos', { title: 'before' });
      await port.migrate([todos]);
      const mine = await tested(port, alice).insert('todos', { title: 'after' });
      await port.migrate([todos]);
      expect(await tested(port, alice).list('todos', 10)).toEqual([{ id: mine, title: 'after' }]);
      expect(await tested(port, ALL).get('todos', old)).toEqual({ id: old, title: 'before' });
      expect(await port.transaction(ALL, (tx) => tx.owners('todos'))).toEqual(['alice']);
      await port.close();
    });
  });

  describe('adopted tables', () => {
    // The table another system already keeps: made here by migrating a spec of its own, which gives
    // it columns pickle's members never name.
    const staff: TableSpec = {
      name: 'staff',
      columns: [
        { name: 'full_name', kind: 'text', initial: '' },
        { name: 'email', kind: 'text', initial: 'none' },
        { name: 'age', kind: 'integer', initial: 0 },
      ],
    };
    const members: TableSpec = {
      name: 'members',
      adopts: 'staff',
      columns: [
        { name: 'name', kind: 'text', initial: '', column: 'full_name' },
        { name: 'age', kind: 'integer', initial: 0 },
      ],
    };

    /** A store whose staff table holds two rows from before pickle adopted it for members. */
    async function adopted(): Promise<{ readonly port: EntityStore; readonly store: Tested; readonly ada: number; readonly bo: number }> {
      const port = await open([staff]);
      const store = tested(port);
      const ada = await store.insert('staff', { full_name: 'Ada', email: 'ada@example.com', age: 36 });
      const bo = await store.insert('staff', { full_name: 'Bo', email: 'bo@example.com', age: 41 });
      await port.migrate([members]);
      return { port, store, ada, bo };
    }

    test('reads the rows already there by the names of the spec, and shows no column it does not name', async () => {
      const { port, store, ada, bo } = await adopted();
      expect(await store.get('members', ada)).toEqual({ id: ada, name: 'Ada', age: 36 });
      expect(await store.list('members', 10)).toEqual([
        { id: ada, name: 'Ada', age: 36 },
        { id: bo, name: 'Bo', age: 41 },
      ]);
      expect(await store.list('members', 10, ada)).toEqual([{ id: bo, name: 'Bo', age: 41 }]);
      expect(await store.find('members', { name: 'Bo' }, 10)).toEqual([{ id: bo, name: 'Bo', age: 41 }]);
      expect(await store.find('members', { age: 36 }, 10)).toEqual([{ id: ada, name: 'Ada', age: 36 }]);
      await port.close();
    });

    test('writes land in the columns of the adopted table, which fills in the rest itself', async () => {
      const { port, store, ada } = await adopted();
      const cy = await store.insert('members', { name: 'Cy', age: 29 });
      expect(await store.get('staff', cy)).toEqual({ id: cy, full_name: 'Cy', email: 'none', age: 29 });
      expect(await store.update('members', ada, { name: 'Ada L.' })).toBe(true);
      expect(await store.get('staff', ada)).toEqual({ id: ada, full_name: 'Ada L.', email: 'ada@example.com', age: 36 });
      expect(await store.remove('members', cy)).toBe(true);
      expect(await store.get('staff', cy)).toBeUndefined();
      const empty = await store.insert('members', {});
      expect(await store.get('members', empty)).toEqual({ id: empty, name: '', age: 0 });
      await port.close();
    });

    test('a column the spec does not name can be neither matched nor written', async () => {
      const { port, store, ada } = await adopted();
      const message = 'The table staff, adopted for members records, has no column for "email".';
      expect((await failure(store.find('members', { email: 'ada@example.com' }, 10))).message).toBe(message);
      expect((await failure(store.update('members', ada, { email: 'x' }))).message).toBe(message);
      expect((await failure(store.insert('members', { email: 'x' }))).message).toBe(message);
      expect((await failure(store.update('members', ada, { full_name: 'x' }))).message).toContain('has no column for "full_name"');
      expect(await store.get('members', ada)).toEqual({ id: ada, name: 'Ada', age: 36 });
      await port.close();
    });

    test('migrate never creates, changes or empties an adopted table, and can run again', async () => {
      const { port, store, ada, bo } = await adopted();
      await port.migrate([members]);
      await port.migrate([{ ...members, columns: [{ name: 'name', kind: 'text', initial: '', column: 'full_name' }] }]);
      expect(await store.list('staff', 10)).toEqual([
        { id: ada, full_name: 'Ada', email: 'ada@example.com', age: 36 },
        { id: bo, full_name: 'Bo', email: 'bo@example.com', age: 41 },
      ]);
      expect(await store.list('members', 10)).toEqual([
        { id: ada, name: 'Ada' },
        { id: bo, name: 'Bo' },
      ]);
      await port.close();
    });

    test('refuses a table that does not exist, and creates nothing', async () => {
      const port = await open([]);
      const error = await failure(port.migrate([counters, { ...members, adopts: 'nowhere' }]));
      expect(error.message).toBe('The table nowhere, adopted for members records, cannot hold them: it does not exist, and pickle never creates a table it adopts.');
      expect(await failure(tested(port).list('nowhere', 1))).toBeInstanceOf(Error);
      await port.close();
    });

    test('refuses a table without a column for each field, or whose column holds another kind, naming each', async () => {
      const port = await open([staff]);
      const spec: TableSpec = {
        name: 'members',
        adopts: 'staff',
        columns: [
          { name: 'name', kind: 'text', initial: '' },
          { name: 'email', kind: 'integer', initial: 0 },
          { name: 'years', kind: 'text', initial: '', column: 'age' },
        ],
      };
      const error = await failure(port.migrate([spec]));
      expect(error.message).toBe(
        'The table staff, adopted for members records, cannot hold them: it has no column name for the field name; its column email does not hold whole numbers, as the field email needs; its column age does not hold text, as the field years needs.',
      );
      await port.close();
    });

    test('refuses owned records, since pickle would have to add an owner to the table', async () => {
      const port = await open([staff]);
      const error = await failure(port.migrate([{ ...members, owned: true }]));
      expect(error.message).toBe('The table staff, adopted for members records, cannot hold them: members records are owned, and pickle cannot add an owner to a table it adopts.');
      await port.close();
    });

    test('adopts a column that may hold null for a field that may, and a field that may not needs a column that may not', async () => {
      const people: TableSpec = { name: 'people', columns: [{ name: 'full_name', kind: 'text', initial: '' }, { name: 'nickname', kind: 'text', initial: null }] };
      const port = await open([people]);
      const store = tested(port);
      const ada = await store.insert('people', { full_name: 'Ada', nickname: 'A' });
      const bo = await store.insert('people', { full_name: 'Bo' });
      const friends: TableSpec = {
        name: 'friends',
        adopts: 'people',
        columns: [
          { name: 'name', kind: 'text', initial: '', column: 'full_name' },
          { name: 'nickname', kind: 'text', initial: null },
        ],
      };
      await port.migrate([friends]);
      expect(await store.list('friends', 10)).toEqual([
        { id: ada, name: 'Ada', nickname: 'A' },
        { id: bo, name: 'Bo', nickname: null },
      ]);
      const cy = await store.insert('friends', { name: 'Cy', nickname: null });
      expect(await store.get('friends', cy)).toEqual({ id: cy, name: 'Cy', nickname: null });
      const error = await failure(
        port.migrate([
          {
            name: 'friends',
            adopts: 'people',
            columns: [
              { name: 'name', kind: 'text', initial: null, column: 'full_name' },
              { name: 'nickname', kind: 'text', initial: '' },
            ],
          },
        ]),
      );
      expect(error.message).toBe(
        'The table people, adopted for friends records, cannot hold them: its column full_name may not hold null, which the field name may; its column nickname may hold null, which the field nickname never does.',
      );
      await port.close();
    });

    test('migrates alongside tables of its own, which may link to its ids', async () => {
      const { port, store, ada } = await adopted();
      await port.migrate([members, { name: 'tasks', columns: [{ name: 'assignee', kind: 'integer', initial: 0 }] }]);
      const task = await store.insert('tasks', { assignee: ada });
      expect(await store.find('tasks', { assignee: ada }, 10)).toEqual([{ id: task, assignee: ada }]);
      expect(await store.get('members', ada)).toEqual({ id: ada, name: 'Ada', age: 36 });
      await port.close();
    });
  });
}
