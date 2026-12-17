import { Database } from 'bun:sqlite';
import type { EntityStore, EntityStoreTx, Row, TableSpec } from '@pickle/runtime';
import { columnDefault, name, serialQueue, serialized, toRow } from './sql.ts';

type Binding = Readonly<Record<string, string | number | null>>;

function bindings(values: Row): Binding {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => {
      name(k);
      return [`$${k}`, v];
    }),
  );
}

function operations(db: Database): EntityStoreTx {
  return {
    insert(table: string, values: Row): Promise<number> {
      const keys = Object.keys(values);
      const sql =
        keys.length === 0
          ? `INSERT INTO ${name(table)} DEFAULT VALUES`
          : `INSERT INTO ${name(table)} (${keys.map(name).join(', ')}) VALUES (${keys.map((k) => `$${k}`).join(', ')})`;
      const result = db.query(sql).run(bindings(values));
      return Promise.resolve(Number(result.lastInsertRowid));
    },
    get(table: string, id: number): Promise<Row | undefined> {
      const found: unknown = db.query(`SELECT * FROM ${name(table)} WHERE id = $id`).get({ $id: id });
      return Promise.resolve(found === null || found === undefined ? undefined : toRow(found));
    },
    list(table: string, limit: number, after = 0): Promise<readonly Row[]> {
      const rows: unknown[] = db.query(`SELECT * FROM ${name(table)} WHERE id > $after ORDER BY id LIMIT $limit`).all({ $after: after, $limit: limit });
      return Promise.resolve(rows.map(toRow));
    },
    find(table: string, where: Row, limit: number): Promise<readonly Row[]> {
      const keys = Object.keys(where);
      const filter = keys.length === 0 ? '' : ` WHERE ${keys.map((k) => `${name(k)} IS ?`).join(' AND ')}`;
      const rows: unknown[] = db.query(`SELECT * FROM ${name(table)}${filter} ORDER BY id LIMIT ?`).all(...keys.map((k) => where[k] ?? null), limit);
      return Promise.resolve(rows.map(toRow));
    },
    remove(table: string, id: number): Promise<boolean> {
      const result = db.query(`DELETE FROM ${name(table)} WHERE id = $id`).run({ $id: id });
      return Promise.resolve(result.changes > 0);
    },
    update(table: string, id: number, values: Row): Promise<boolean> {
      const keys = Object.keys(values).filter((k) => k !== 'id');
      if (keys.length === 0) {
        const found: unknown = db.query(`SELECT 1 FROM ${name(table)} WHERE id = $id`).get({ $id: id });
        return Promise.resolve(found !== null && found !== undefined);
      }
      const sql = `UPDATE ${name(table)} SET ${keys.map((k) => `${name(k)} = $${k}`).join(', ')} WHERE id = $id`;
      const changed: Row = Object.fromEntries(keys.map((k) => [k, values[k] ?? null]));
      const result = db.query(sql).run({ ...bindings(changed), $id: id });
      return Promise.resolve(result.changes > 0);
    },
  };
}

function columnNames(db: Database, table: string): ReadonlySet<string> {
  const rows: unknown[] = db.query(`PRAGMA table_info(${name(table)})`).all();
  return new Set(rows.map((c) => (typeof c === 'object' && c !== null && 'name' in c && typeof c.name === 'string' ? c.name : '')));
}

/**
 * The entity store on SQLite (bun:sqlite). Calls are serialized, so a transaction that awaits never
 * interleaves with another caller's reads or writes.
 */
export function sqliteStore(path: string): EntityStore {
  const db = new Database(path, { create: true });
  if (path !== ':memory:') {
    db.run('PRAGMA journal_mode = WAL');
  }
  db.run('PRAGMA busy_timeout = 5000');
  const direct = operations(db);
  const serial = serialQueue();
  return {
    ...serialized(direct, serial),
    migrate(tables: readonly TableSpec[]): Promise<void> {
      return serial(() => {
        for (const table of tables) {
          db.run(`CREATE TABLE IF NOT EXISTS ${name(table.name)} (id INTEGER PRIMARY KEY AUTOINCREMENT)`);
          const existing = columnNames(db, table.name);
          for (const column of table.columns) {
            if (!existing.has(column.name)) {
              const type = column.kind === 'integer' ? 'INTEGER' : 'TEXT';
              db.run(`ALTER TABLE ${name(table.name)} ADD COLUMN ${name(column.name)} ${type} NOT NULL DEFAULT ${columnDefault(column.initial)}`);
            }
          }
        }
        return Promise.resolve();
      });
    },
    transaction<T>(work: (tx: EntityStoreTx) => Promise<T>): Promise<T> {
      return serial(async () => {
        db.run('BEGIN IMMEDIATE');
        try {
          const result = await work(direct);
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
