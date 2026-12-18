import { SQL } from 'bun';
import type { EntityStore, Row, RowValue, Scope, ScopedTx, TableSpec } from '@pickle/runtime';
import type { ColumnInfo, Ownership, Places } from './sql.ts';
import {
  OWNER,
  checkAdoption,
  checkedScope,
  columnDefault,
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

/** What one statement gives back: its rows, and how many rows it touched. */
interface Outcome {
  readonly rows: readonly unknown[];
  readonly count: number;
}

type Query = (text: string, params?: readonly RowValue[]) => Promise<Outcome>;

function queryOn(sql: SQL): Query {
  return async (text, params = []) => {
    const result: unknown[] & { count?: number | null } = await sql.unsafe(text, [...params]);
    return { rows: [...result], count: result.count ?? 0 };
  };
}

/** Every pickle transaction on a database takes this lock first, so they never interleave, even across processes. */
const TRANSACTION_LOCK = "SELECT pg_advisory_xact_lock(hashtext('pickle-entity-store'))";

/**
 * The role each transaction drops to when the service connects as a user that skips row-level
 * security (a superuser, or a role with BYPASSRLS). It cannot log in, and has only the privileges
 * the service needs on its tables.
 */
export const RLS_ROLE = 'pickle_rls';

/** The one policy on every owned table. */
export const OWNER_POLICY = 'pickle_owner';

/**
 * Who may see and write a row of an owned table: every row in scope `all`, else only the rows
 * whose owner is the scope's subject. After a transaction ends, or before a scope is set, the
 * settings are empty or missing, so no row passes.
 */
const OWNER_CHECK = `current_setting('pickle.scope', true) = 'all' OR ${name(OWNER)} = NULLIF(current_setting('pickle.subject', true), '')`;

function operations(query: Query, ownershipOf: Ownership, placesOf: Places, scope: () => Scope): Omit<ScopedTx, 'actAs'> {
  const shownRows = (table: string, rows: readonly unknown[]): readonly Row[] => rows.map((row) => shown(ownershipOf, table, toRow(row)));
  const from = (table: string): string => `${selected(placesOf, table)} FROM ${tableIn(placesOf, table)}`;
  const column = (table: string) => (key: string) => columnIn(placesOf, table, key);
  return {
    async insert(table: string, given: Row): Promise<number> {
      const values = withOwner(ownershipOf, table, given, scope());
      const keys = Object.keys(values);
      const text =
        keys.length === 0
          ? `INSERT INTO ${tableIn(placesOf, table)} DEFAULT VALUES RETURNING id`
          : `INSERT INTO ${tableIn(placesOf, table)} (${keys.map(column(table)).join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id`;
      const { rows } = await query(text, keys.map((k) => values[k] ?? null));
      const [row] = rows.map(toRow);
      return Number(row?.['id']);
    },
    async get(table: string, id: number): Promise<Row | undefined> {
      const { rows } = await query(`SELECT ${from(table)} WHERE id = $1`, [id]);
      const [row] = shownRows(table, rows);
      return row;
    },
    async list(table: string, limit: number, after = 0): Promise<readonly Row[]> {
      const { rows } = await query(`SELECT ${from(table)} WHERE id > $1 ORDER BY id LIMIT $2`, [after, limit]);
      return shownRows(table, rows);
    },
    async find(table: string, where: Row, limit: number, after = 0): Promise<readonly Row[]> {
      ownerUntouched(ownershipOf, table, where);
      const keys = Object.keys(where);
      const filter = keys.map((k, i) => ` AND ${columnIn(placesOf, table, k)} IS NOT DISTINCT FROM $${String(i + 3)}`).join('');
      const { rows } = await query(`SELECT ${from(table)} WHERE id > $1${filter} ORDER BY id LIMIT $2`, [after, limit, ...keys.map((k) => where[k] ?? null)]);
      return shownRows(table, rows);
    },
    async remove(table: string, id: number): Promise<boolean> {
      const { count } = await query(`DELETE FROM ${tableIn(placesOf, table)} WHERE id = $1`, [id]);
      return count > 0;
    },
    async update(table: string, id: number, values: Row): Promise<boolean> {
      ownerUntouched(ownershipOf, table, values);
      const keys = Object.keys(values).filter((k) => k !== 'id');
      if (keys.length === 0) {
        const { rows } = await query(`SELECT 1 AS found FROM ${tableIn(placesOf, table)} WHERE id = $1`, [id]);
        return rows.length > 0;
      }
      const text = `UPDATE ${tableIn(placesOf, table)} SET ${keys.map((k, i) => `${columnIn(placesOf, table, k)} = $${String(i + 1)}`).join(', ')} WHERE id = $${String(keys.length + 1)}`;
      const { count } = await query(text, [...keys.map((k) => values[k] ?? null), id]);
      return count > 0;
    },
    async owners(table: string): Promise<readonly string[] | undefined> {
      if (!ownershipOf.owned.has(table)) {
        return undefined;
      }
      const { rows } = await query(`SELECT DISTINCT ${name(OWNER)} COLLATE "C" AS owner FROM ${tableIn(placesOf, table)} WHERE ${name(OWNER)} <> '' ORDER BY 1`);
      return rows.map(toRow).map((row) => String(row['owner']));
    },
  };
}

/** How Postgres describes a column's type, as the kind of value pickle keeps in it. */
function kindOf(dataType: string): ColumnInfo['kind'] {
  if (['smallint', 'integer', 'bigint'].includes(dataType)) {
    return 'integer';
  }
  return ['text', 'character varying', 'character'].includes(dataType) ? 'text' : 'other';
}

/** The columns of an existing table, none when there is no such table. */
async function columnsIn(query: Query, table: string): Promise<readonly ColumnInfo[]> {
  const { rows } = await query(
    'SELECT column_name, data_type, is_nullable, column_default, is_identity FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position',
    [table],
  );
  return rows.map(toRow).map((row) => ({
    name: String(row['column_name']),
    kind: kindOf(String(row['data_type'])),
    nullable: row['is_nullable'] === 'YES',
    fillsItself: row['column_default'] !== null || row['is_identity'] === 'YES',
  }));
}

async function columnNames(query: Query, table: string): Promise<ReadonlySet<string>> {
  const { rows } = await query('SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1', [table]);
  return new Set(rows.map(toRow).map((row) => String(row['column_name'])));
}

/** Sets the transaction's scope, for this transaction only, where the owner policy reads it. */
async function setScope(query: Query, scope: Scope): Promise<void> {
  await query("SELECT set_config('pickle.scope', $1, true), set_config('pickle.subject', $2, true)", [scope.kind, scope.kind === 'owner' ? scope.subject : '']);
}

/** Turns on row-level security for an owned table, forced so it binds the table's owner too, under the one owner policy. */
async function protect(query: Query, table: string): Promise<void> {
  await query(`ALTER TABLE ${name(table)} ENABLE ROW LEVEL SECURITY`);
  await query(`ALTER TABLE ${name(table)} FORCE ROW LEVEL SECURITY`);
  await query(`DROP POLICY IF EXISTS ${name(OWNER_POLICY)} ON ${name(table)}`);
  await query(`CREATE POLICY ${name(OWNER_POLICY)} ON ${name(table)} USING (${OWNER_CHECK}) WITH CHECK (${OWNER_CHECK})`);
  await query(`CREATE INDEX IF NOT EXISTS ${name(`${table.slice(0, 57)}_owner`)} ON ${name(table)} (${name(OWNER)})`);
}

/**
 * Refuses to treat a table that holds owned records as unowned: that would show every owner's
 * records to every caller, and it takes a person's decision, made by hand.
 */
async function stillOwned(query: Query, table: string): Promise<void> {
  const { rows } = await query('SELECT 1 AS found FROM pg_policies WHERE schemaname = current_schema() AND tablename = $1 AND policyname = $2', [table, OWNER_POLICY]);
  if (rows.length > 0) {
    throw new Error(
      `The table ${table} holds owned records, but it is no longer given as owned. pickle will not show every owner's records to every caller by itself: to do that, drop the policy ${OWNER_POLICY} on ${table} and turn off its row-level security by hand.`,
    );
  }
}

async function skipsRowSecurity(query: Query): Promise<boolean> {
  const { rows } = await query('SELECT CASE WHEN rolsuper OR rolbypassrls THEN 1 ELSE 0 END AS skips FROM pg_roles WHERE rolname = current_user');
  return rows.map(toRow).some((row) => row['skips'] === 1);
}

/**
 * Makes the role transactions drop to, grants it what the service needs on its tables, and checks
 * that this connection can take it.
 */
async function prepareRole(query: Query, tables: readonly TableSpec[]): Promise<void> {
  try {
    await query(`DO $$ BEGIN CREATE ROLE ${RLS_ROLE} NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`);
    const { rows } = await query('SELECT current_schema() AS schema');
    const schema = String(rows.map(toRow)[0]?.['schema']);
    await query(`GRANT USAGE ON SCHEMA ${name(schema)} TO ${RLS_ROLE}`);
    for (const table of tables) {
      await query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${name(table.adopts ?? table.name)} TO ${RLS_ROLE}`);
      if (table.adopts !== undefined) {
        // An adopted table's id may be a serial, whose sequence the role must be able to draw on.
        const found = await query('SELECT pg_get_serial_sequence($1, $2) AS sequence', [name(table.adopts), 'id']);
        const sequence = found.rows.map(toRow)[0]?.['sequence'];
        if (typeof sequence === 'string') {
          await query(`GRANT USAGE ON SEQUENCE ${sequence} TO ${RLS_ROLE}`);
        }
      }
    }
    await query(`SET LOCAL ROLE ${RLS_ROLE}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `This database user skips row-level security (it is a superuser or has BYPASSRLS), so each transaction must drop to the role ${RLS_ROLE}, and that role could not be set up: ${message}. Connect as an ordinary user that owns the service's tables, or have an administrator run CREATE ROLE ${RLS_ROLE} NOLOGIN, GRANT ${RLS_ROLE} TO the service's user, and grant ${RLS_ROLE} SELECT, INSERT, UPDATE and DELETE on the service's tables.`,
      { cause: error },
    );
  }
}

/**
 * The entity store on Postgres, over Bun's SQL client and one connection. Calls from this process
 * are serialized, as in the SQLite store, and every transaction takes one advisory lock, so
 * transactions never interleave across processes either. Integers are stored as BIGINT.
 *
 * Owned tables are protected by row-level security, so the database itself refuses another
 * owner's rows: each transaction sets its scope where the policy reads it, and drops to
 * `pickle_rls` first when the connection's user would skip the policies.
 */
export function postgresStore(url: string): EntityStore {
  // No named prepared statements: when another copy of the service adds a column, a cached
  // `SELECT *` would fail on every later call with "cached plan must not change result type".
  const sql = new SQL({ url, max: 1, bigint: true, prepare: false });
  const ownershipOf = ownership();
  const placesOf = places();
  const serial = serialQueue();
  let dropRole = false;
  return {
    migrate(tables: readonly TableSpec[]): Promise<void> {
      return serial(async () => {
        const drop = await sql.begin(async (tx) => {
          const query = queryOn(tx);
          await query(TRANSACTION_LOCK);
          for (const table of tables) {
            if (table.adopts !== undefined) {
              name(table.adopts);
              checkAdoption(table, table.adopts, await columnsIn(query, table.adopts));
              continue;
            }
            await query(`CREATE TABLE IF NOT EXISTS ${name(table.name)} (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY)`);
            const existing = await columnNames(query, table.name);
            for (const column of columnsOf(table)) {
              if (!existing.has(column.name)) {
                const type = column.kind === 'integer' ? 'BIGINT' : 'TEXT';
                await query(`ALTER TABLE ${name(table.name)} ADD COLUMN ${name(column.name)} ${type} NOT NULL DEFAULT ${columnDefault(column.initial)}`);
              }
            }
            await (table.owned === true ? protect(query, table.name) : stillOwned(query, table.name));
          }
          const owned = tables.some((t) => t.owned === true) || ownershipOf.owned.size > 0;
          const skips = owned && (await skipsRowSecurity(query));
          if (skips) {
            await prepareRole(query, tables);
          }
          return skips;
        });
        learn(ownershipOf, tables);
        learnPlaces(placesOf, tables);
        dropRole = dropRole || drop;
      });
    },
    transaction<T>(scope: Scope, work: (tx: ScopedTx) => Promise<T>): Promise<T> {
      return serial(() => {
        let current = checkedScope(ownershipOf, scope);
        return sql.begin(async (tx) => {
          const query = queryOn(tx);
          await query(TRANSACTION_LOCK);
          if (dropRole) {
            await query(`SET LOCAL ROLE ${RLS_ROLE}`);
          }
          await setScope(query, current);
          return work({
            ...operations(query, ownershipOf, placesOf, () => current),
            actAs: async (next) => {
              current = checkedScope(ownershipOf, next);
              await setScope(query, current);
            },
          });
        });
      });
    },
    close(): Promise<void> {
      return serial(() => sql.close());
    },
  };
}
