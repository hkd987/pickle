import { Database } from 'bun:sqlite';
import type { EntityStore, Row, Scope, ScopedTx, TableSpec } from '@pickle/runtime';
import type { ColumnInfo, Ownership, Places } from './sql.ts';
import {
  OWNER,
  addColumn,
  checkAdoption,
  checkKept,
  checkStranded,
  checkedScope,
  columnIn,
  columnsOf,
  learn,
  learnPlaces,
  name,
  ownerUntouched,
  ownership,
  places,
  selected,
  serialQueue,
  shown,
  tableIn,
  toRow,
  withOwner,
} from './sql.ts';

type Binding = Readonly<Record<string, string | number | null>>;

function bindings(values: Row): Binding {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => {
      name(k);
      return [`$${k}`, v];
    }),
  );
}

/**
 * The condition that keeps a query to the records the scope may see, for an owned table: the
 * scope's owner's records, none, or all. SQLite has no row-level security, so this store filters in
 * every query instead. `$_owner` cannot clash with a column: column names start with a letter.
 */
function ownerFilter(ownershipOf: Ownership, table: string, scope: Scope): { readonly sql: string; readonly bind: Binding } {
  if (!ownershipOf.owned.has(table) || scope.kind === 'all') {
    return { sql: '', bind: {} };
  }
  if (scope.kind === 'none') {
    return { sql: ' AND 0', bind: {} };
  }
  return { sql: ` AND ${name(OWNER)} = $_owner`, bind: { $_owner: scope.subject } };
}

function operations(db: Database, ownershipOf: Ownership, placesOf: Places, scope: () => Scope): Omit<ScopedTx, 'actAs'> {
  const filter = (table: string) => ownerFilter(ownershipOf, table, scope());
  const shownRows = (table: string, rows: unknown[]): readonly Row[] => rows.map((row) => shown(ownershipOf, table, toRow(row)));
  const from = (table: string): string => `${selected(placesOf, table)} FROM ${tableIn(placesOf, table)}`;
  return {
    insert(table: string, given: Row): Promise<number> {
      const values = withOwner(ownershipOf, table, given, scope());
      const keys = Object.keys(values);
      const sql =
        keys.length === 0
          ? `INSERT INTO ${tableIn(placesOf, table)} DEFAULT VALUES`
          : `INSERT INTO ${tableIn(placesOf, table)} (${keys.map((k) => columnIn(placesOf, table, k)).join(', ')}) VALUES (${keys.map((k) => `$${k}`).join(', ')})`;
      const result = db.query(sql).run(bindings(values));
      return Promise.resolve(Number(result.lastInsertRowid));
    },
    get(table: string, id: number): Promise<Row | undefined> {
      const only = filter(table);
      const found: unknown = db.query(`SELECT ${from(table)} WHERE id = $id${only.sql}`).get({ $id: id, ...only.bind });
      return Promise.resolve(found === null || found === undefined ? undefined : shown(ownershipOf, table, toRow(found)));
    },
    list(table: string, limit: number, after = 0): Promise<readonly Row[]> {
      const only = filter(table);
      const rows: unknown[] = db.query(`SELECT ${from(table)} WHERE id > $after${only.sql} ORDER BY id LIMIT $limit`).all({ $after: after, $limit: limit, ...only.bind });
      return Promise.resolve(shownRows(table, rows));
    },
    find(table: string, where: Row, limit: number, after = 0): Promise<readonly Row[]> {
      ownerUntouched(ownershipOf, table, where);
      const keys = Object.keys(where);
      const only = filter(table);
      const conditions = keys.map((k) => ` AND ${columnIn(placesOf, table, k)} IS $${k}`).join('');
      const rows: unknown[] = db
        .query(`SELECT ${from(table)} WHERE id > $_after${conditions}${only.sql} ORDER BY id LIMIT $_limit`)
        .all({ ...bindings(where), ...only.bind, $_after: after, $_limit: limit });
      return Promise.resolve(shownRows(table, rows));
    },
    // Every transaction begins IMMEDIATE, which already holds off every other writer of the file.
    lock(): Promise<void> {
      return Promise.resolve();
    },
    remove(table: string, id: number): Promise<boolean> {
      const only = filter(table);
      const result = db.query(`DELETE FROM ${tableIn(placesOf, table)} WHERE id = $id${only.sql}`).run({ $id: id, ...only.bind });
      return Promise.resolve(result.changes > 0);
    },
    update(table: string, id: number, values: Row): Promise<boolean> {
      ownerUntouched(ownershipOf, table, values);
      const only = filter(table);
      const keys = Object.keys(values).filter((k) => k !== 'id');
      if (keys.length === 0) {
        const found: unknown = db.query(`SELECT 1 FROM ${tableIn(placesOf, table)} WHERE id = $id${only.sql}`).get({ $id: id, ...only.bind });
        return Promise.resolve(found !== null && found !== undefined);
      }
      const sql = `UPDATE ${tableIn(placesOf, table)} SET ${keys.map((k) => `${columnIn(placesOf, table, k)} = $${k}`).join(', ')} WHERE id = $id${only.sql}`;
      const changed: Row = Object.fromEntries(keys.map((k) => [k, values[k] ?? null]));
      const result = db.query(sql).run({ ...bindings(changed), $id: id, ...only.bind });
      return Promise.resolve(result.changes > 0);
    },
    owners(table: string): Promise<readonly string[] | undefined> {
      if (!ownershipOf.owned.has(table)) {
        return Promise.resolve(undefined);
      }
      const only = filter(table);
      const rows: unknown[] = db.query(`SELECT DISTINCT ${name(OWNER)} AS owner FROM ${tableIn(placesOf, table)} WHERE ${name(OWNER)} <> ''${only.sql} ORDER BY 1`).all(only.bind);
      return Promise.resolve(rows.map((row) => String(toRow(row)['owner'])));
    },
  };
}

/** The kind of value a column holds, from its declared type by SQLite's affinity rules. */
function kindOf(declared: string): ColumnInfo['kind'] {
  const type = declared.toUpperCase();
  if (type.includes('INT')) {
    return 'integer';
  }
  return ['CHAR', 'CLOB', 'TEXT'].some((word) => type.includes(word)) ? 'text' : 'other';
}

/**
 * The columns of an existing table, none when there is no such table. An INTEGER PRIMARY KEY is
 * the row id: it never holds null and fills itself in.
 */
function columnsIn(db: Database, table: string): readonly ColumnInfo[] {
  const rows = db
    .query(`PRAGMA table_info(${name(table)})`)
    .all()
    .map((found) => toRow(found));
  const keyed = rows.filter((info) => info['pk'] !== 0).length;
  return rows.map((info) => {
    const declared = String(info['type']);
    const rowId = keyed === 1 && info['pk'] === 1 && declared.toUpperCase() === 'INTEGER';
    return {
      name: String(info['name']),
      kind: kindOf(declared),
      nullable: info['notnull'] === 0 && !rowId,
      fillsItself: info['dflt_value'] !== null || rowId,
    };
  });
}

/**
 * The entity store on SQLite (bun:sqlite). Calls are serialized, so a transaction that awaits never
 * interleaves with another caller's reads or writes. Owned tables are kept to the transaction's
 * scope by a condition in every query: SQLite has no row-level security. `left` lists the columns,
 * as `table.column`, that a person has said may be left behind with no field.
 */
export function sqliteStore(path: string, left: ReadonlySet<string> = new Set()): EntityStore {
  const db = new Database(path, { create: true });
  if (path !== ':memory:') {
    db.run('PRAGMA journal_mode = WAL');
  }
  db.run('PRAGMA busy_timeout = 5000');
  const ownershipOf = ownership();
  const placesOf = places();
  const serial = serialQueue();
  return {
    migrate(tables: readonly TableSpec[]): Promise<void> {
      return serial(() => {
        db.run('BEGIN IMMEDIATE');
        try {
          checkStranded(tables.filter((table) => table.adopts === undefined).map((table) => ({ table, found: columnsIn(db, table.name) })), left);
          for (const table of tables) {
            if (table.adopts !== undefined) {
              checkAdoption(table, table.adopts, columnsIn(db, table.adopts));
              continue;
            }
            db.run(`CREATE TABLE IF NOT EXISTS ${name(table.name)} (id INTEGER PRIMARY KEY AUTOINCREMENT)`);
            const existing = columnsIn(db, table.name);
            checkKept(table, existing);
            for (const column of columnsOf(table)) {
              if (!existing.some((info) => info.name === column.name)) {
                db.run(addColumn(table.name, column, column.kind === 'integer' ? 'INTEGER' : 'TEXT'));
              }
            }
          }
          db.run('COMMIT');
        } catch (error) {
          db.run('ROLLBACK');
          throw error;
        }
        learn(ownershipOf, tables);
        learnPlaces(placesOf, tables);
        return Promise.resolve();
      });
    },
    transaction<T>(scope: Scope, work: (tx: ScopedTx) => Promise<T>): Promise<T> {
      return serial(async () => {
        let current = checkedScope(ownershipOf, scope);
        const tx: ScopedTx = {
          ...operations(db, ownershipOf, placesOf, () => current),
          actAs: (next) => {
            current = checkedScope(ownershipOf, next);
            return Promise.resolve();
          },
        };
        db.run('BEGIN IMMEDIATE');
        try {
          const result = await work(tx);
          db.run('COMMIT');
          return result;
        } catch (error) {
          db.run('ROLLBACK');
          throw error;
        }
      });
    },
    close(): Promise<void> {
      return serial(() => {
        db.close();
        return Promise.resolve();
      });
    },
  };
}
