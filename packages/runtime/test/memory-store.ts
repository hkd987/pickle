// An entity store kept in memory, for the runtime's own tests. It keeps the port's promises that
// the tests rely on: ids in insert order, never reused; transactions that do not interleave; a
// failed transaction leaving no write behind; and owned tables kept to the transaction's scope.
import type { EntityStore, Row, Scope, ScopedTx, Store, TableSpec } from '../src/ports.ts';
import { ALL, scopedStore } from '../src/scope.ts';

interface Table {
  readonly spec: TableSpec;
  next: number;
  rows: Row[];
}

function copyTables(tables: ReadonlyMap<string, Table>): Map<string, Table> {
  return new Map([...tables].map(([key, t]) => [key, { spec: t.spec, next: t.next, rows: [...t.rows] }]));
}

export interface MemoryStore extends EntityStore {
  /** The store as generated code sees it, in scope `all`: for setting up and reading back. */
  readonly all: Store;
  /** Every row of a table as stored, owner included, for assertions. */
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

  const operations = (scope: () => Scope): Omit<ScopedTx, 'actAs'> => {
    const owned = (key: string): boolean => table(key).spec.owned === true;
    const visible = (key: string, row: Row): boolean => {
      const current = scope();
      return !owned(key) || current.kind === 'all' || (current.kind === 'owner' && row['owner'] === current.subject);
    };
    const shown = (key: string, row: Row): Row => (owned(key) ? Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'owner')) : row);
    const seen = (key: string): readonly Row[] => table(key).rows.filter((r) => visible(key, r));
    return {
      insert(key, values) {
        const t = table(key);
        const current = scope();
        if (owned(key) && current.kind !== 'owner') {
          return Promise.reject(new Error(`no single owner for a ${key} record`));
        }
        t.next += 1;
        const initials = Object.fromEntries(t.spec.columns.map((c) => [c.name, c.initial]));
        const owner = owned(key) && current.kind === 'owner' ? { owner: current.subject } : {};
        t.rows.push({ ...initials, ...values, ...owner, id: t.next });
        return Promise.resolve(t.next);
      },
      get(key, id) {
        const row = seen(key).find((r) => r['id'] === id);
        return Promise.resolve(row === undefined ? undefined : shown(key, row));
      },
      list(key, limit, after = 0) {
        return Promise.resolve(
          seen(key)
            .filter((r) => Number(r['id']) > after)
            .slice(0, limit)
            .map((r) => shown(key, r)),
        );
      },
      find(key, where, limit, after = 0) {
        return Promise.resolve(
          seen(key)
            .filter((r) => Number(r['id']) > after && Object.entries(where).every(([k, v]) => r[k] === v))
            .slice(0, limit)
            .map((r) => shown(key, r)),
        );
      },
      update(key, id, values) {
        const t = table(key);
        const index = t.rows.findIndex((r) => r['id'] === id && visible(key, r));
        const row = t.rows[index];
        if (row === undefined) {
          return Promise.resolve(false);
        }
        t.rows = t.rows.map((r, i) => (i === index ? { ...row, ...values, id } : r));
        return Promise.resolve(true);
      },
      lock() {
        return Promise.resolve();
      },
      remove(key, id) {
        const t = table(key);
        const before = t.rows.length;
        t.rows = t.rows.filter((r) => r['id'] !== id || !visible(key, r));
        return Promise.resolve(t.rows.length < before);
      },
      owners(key) {
        if (!owned(key)) {
          return Promise.resolve(undefined);
        }
        return Promise.resolve([...new Set(seen(key).map((r) => String(r['owner'])))].filter((o) => o.length > 0).sort());
      },
    };
  };

  const store: EntityStore = {
    migrate: (specs) =>
      serial(() => {
        for (const spec of specs) {
          if (!tables.has(spec.name)) {
            tables.set(spec.name, { spec, next: 0, rows: [] });
          }
        }
        return Promise.resolve();
      }),
    transaction: (scope, work) =>
      serial(async () => {
        const saved = copyTables(tables);
        let current = scope;
        try {
          return await work({
            ...operations(() => current),
            actAs: (next) => {
              current = next;
              return Promise.resolve();
            },
          });
        } catch (error) {
          tables = saved;
          throw error;
        }
      }),
    close: () => Promise.resolve(),
  };
  return { ...store, all: scopedStore(store, ALL), rows: (key) => table(key).rows };
}
