// An entity store kept in memory, for the runtime's own tests. It keeps the port's promises that
// the tests rely on: ids in insert order, never reused; transactions that do not interleave; and
// a failed transaction leaving no write behind.
import type { EntityStore, EntityStoreTx, Row, TableSpec } from '../src/ports.ts';

interface Table {
  readonly spec: TableSpec;
  next: number;
  rows: Row[];
}

function copyTables(tables: ReadonlyMap<string, Table>): Map<string, Table> {
  return new Map([...tables].map(([key, t]) => [key, { spec: t.spec, next: t.next, rows: [...t.rows] }]));
}

export interface MemoryStore extends EntityStore {
  /** Every row of a table, for assertions. */
  rows(table: string): readonly Row[];
}

export function memoryStore(): MemoryStore {
  let tables = new Map<string, Table>();
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  };

  const table = (key: string): Table => {
    const found = tables.get(key);
    if (found === undefined) {
      throw new Error(`no such table: ${key}`);
    }
    return found;
  };

  const direct: EntityStoreTx = {
    insert(key, values) {
      const t = table(key);
      t.next += 1;
      const initials = Object.fromEntries(t.spec.columns.map((c) => [c.name, c.initial]));
      t.rows.push({ ...initials, ...values, id: t.next });
      return Promise.resolve(t.next);
    },
    get(key, id) {
      return Promise.resolve(table(key).rows.find((r) => r['id'] === id));
    },
    list(key, limit, after = 0) {
      return Promise.resolve(
        table(key)
          .rows.filter((r) => Number(r['id']) > after)
          .slice(0, limit),
      );
    },
    find(key, where, limit) {
      return Promise.resolve(
        table(key)
          .rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v))
          .slice(0, limit),
      );
    },
    update(key, id, values) {
      const t = table(key);
      const index = t.rows.findIndex((r) => r['id'] === id);
      const row = t.rows[index];
      if (row === undefined) {
        return Promise.resolve(false);
      }
      t.rows = t.rows.map((r, i) => (i === index ? { ...row, ...values, id } : r));
      return Promise.resolve(true);
    },
    remove(key, id) {
      const t = table(key);
      const before = t.rows.length;
      t.rows = t.rows.filter((r) => r['id'] !== id);
      return Promise.resolve(t.rows.length < before);
    },
  };

  return {
    insert: (key, values) => serial(() => direct.insert(key, values)),
    get: (key, id) => serial(() => direct.get(key, id)),
    list: (key, limit, after) => serial(() => direct.list(key, limit, after)),
    find: (key, where, limit) => serial(() => direct.find(key, where, limit)),
    update: (key, id, values) => serial(() => direct.update(key, id, values)),
    remove: (key, id) => serial(() => direct.remove(key, id)),
    migrate: (specs) =>
      serial(() => {
        for (const spec of specs) {
          if (!tables.has(spec.name)) {
            tables.set(spec.name, { spec, next: 0, rows: [] });
          }
        }
        return Promise.resolve();
      }),
    transaction: (work) =>
      serial(async () => {
        const saved = copyTables(tables);
        try {
          return await work(direct);
        } catch (error) {
          tables = saved;
          throw error;
        }
      }),
    close: () => Promise.resolve(),
    rows: (key) => table(key).rows,
  };
}
