import { SQL } from 'bun';
import type { Json, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';

/** A live database's schema, as the JSON a snapshot is read from (spec/pickle/features/schema-snapshot.feature). */
export interface DatabaseSchema {
  schema(): Promise<Result<Json, string>>;
}

interface ColumnRow {
  readonly table_name: string;
  readonly name: string;
  readonly type: string;
  readonly nullable: boolean;
  readonly defaulted: boolean;
  readonly default_expression: string | null;
  readonly enum_labels: readonly string[] | null;
}

interface KeyRow {
  readonly table_name: string;
  readonly columns: readonly string[];
}

interface LinkRow {
  readonly table_name: string;
  readonly columns: readonly string[];
  readonly references_table: string;
  readonly references: readonly string[];
}

interface CheckRow {
  readonly table_name: string;
  readonly column_name: string;
  readonly definition: string;
}

const IN_SCHEMA = "n.nspname = current_schema() AND c.relkind IN ('r', 'p')";

/** The names of a constraint's columns, in its order: `keys` is conkey or confkey, on `rel`. */
const names = (keys: string, rel: string): string =>
  `ARRAY(SELECT a.attname::text FROM unnest(con.${keys}) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid = con.${rel} AND a.attnum = k.attnum ORDER BY k.ord)`;

const COLUMNS = `
  SELECT c.relname::text AS table_name, a.attname::text AS name, format_type(a.atttypid, a.atttypmod) AS type,
    NOT a.attnotnull AS nullable, (a.atthasdef OR a.attidentity <> '' OR a.attgenerated <> '') AS defaulted,
    CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS default_expression,
    CASE WHEN t.typtype = 'e' THEN ARRAY(SELECT e.enumlabel::text FROM pg_enum e WHERE e.enumtypid = t.oid ORDER BY e.enumsortorder) END AS enum_labels
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE ${IN_SCHEMA} AND a.attnum > 0 AND NOT a.attisdropped
  ORDER BY c.relname, a.attnum`;

const KEYS = `
  SELECT c.relname::text AS table_name, ${names('conkey', 'conrelid')} AS columns
  FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE ${IN_SCHEMA} AND con.contype = 'p'`;

const LINKS = `
  SELECT c.relname::text AS table_name, ${names('conkey', 'conrelid')} AS columns, r.relname::text AS references_table, ${names('confkey', 'confrelid')} AS references
  FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_class r ON r.oid = con.confrelid
  WHERE ${IN_SCHEMA} AND con.contype = 'f'
  ORDER BY c.relname, con.conname`;

const CHECKS = `
  SELECT c.relname::text AS table_name, a.attname::text AS column_name, pg_get_constraintdef(con.oid) AS definition
  FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
  WHERE ${IN_SCHEMA} AND con.contype = 'c' AND cardinality(con.conkey) = 1
  ORDER BY c.relname, con.conname`;

/** A quoted SQL literal with a cast, such as 'out'::text or 'it''s'::character varying. */
const LITERAL = String.raw`'((?:[^']|'')*)'::[a-z ]+`;
/**
 * The only check whose values a snapshot keeps: one column equal to one of a list of literals,
 * which is how Postgres writes `status IN ('out', 'returned')`, for text and for varchar columns.
 */
const ANY_OF = new RegExp(String.raw`^CHECK \(+"?(\w+)"?\)?(?:::[a-z ]+)? = ANY \(\(?ARRAY\[(${LITERAL}(?:, ${LITERAL})*)\](?:\)::[a-z ]+\[\])?\)\)+$`, 'u');

/** The values a check lists for its column, or undefined when it is any other kind of check. */
export function checkedValues(definition: string, column: string): readonly string[] | undefined {
  const match = ANY_OF.exec(definition);
  if (match?.[1] !== column) {
    return undefined;
  }
  return [...(match[2] ?? '').matchAll(new RegExp(LITERAL, 'gu'))].map((literal) => (literal[1] ?? '').replaceAll("''", "'"));
}

const NUMBER = /^-?\d+(?:\.\d+)?$/u;
/** A quoted literal and the type it is cast to, as Postgres writes a default such as 'out'::text or '-5'::integer. */
const CAST = /^'((?:[^']|'')*)'::([\w ."]+)$/su;
const NUMBER_TYPES = new Set(['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']);
const TEXT_TYPES = new Set(['text', 'character varying', 'character', 'bpchar']);

/** A number Postgres wrote, when JavaScript holds it exactly enough: a whole number up to 2^53, or a decimal below it. */
function number(text: string): number | undefined {
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

/**
 * The value the database fills in for a column whose default is this expression, when it is a
 * constant: a number, a text, true or false. A function such as now(), a sequence, an expression,
 * and a generated column's formula are not constants. `enumType` is the column's type when it is
 * an enum, whose labels are written as a literal cast to it.
 */
export function constantDefault(expression: string | null, enumType: string | undefined): Json | undefined {
  if (expression === null) {
    return undefined;
  }
  if (expression === 'true' || expression === 'false') {
    return expression === 'true';
  }
  if (NUMBER.test(expression)) {
    return number(expression);
  }
  const cast = CAST.exec(expression);
  if (cast === null) {
    return undefined;
  }
  const literal = (cast[1] ?? '').replaceAll("''", "'");
  const type = cast[2] ?? '';
  if (NUMBER_TYPES.has(type)) {
    return NUMBER.test(literal) ? number(literal) : undefined;
  }
  return TEXT_TYPES.has(type) || type === enumType ? literal : undefined;
}

/**
 * Reads the schema of the Postgres database a URL names: the tables of its current schema, in order
 * of their names, each with its columns in their order, its primary key, its foreign keys, the
 * constant each column's default fills in, and the values a one-column check or an enum lists. It
 * only reads the catalog.
 */
export function postgresSchema(url: string): DatabaseSchema {
  return {
    async schema() {
      const sql = new SQL({ url, max: 1 });
      try {
        const columns: ColumnRow[] = await sql.unsafe(COLUMNS);
        const keys: KeyRow[] = await sql.unsafe(KEYS);
        const links: LinkRow[] = await sql.unsafe(LINKS);
        const checks: CheckRow[] = await sql.unsafe(CHECKS);
        const tables = [...new Set(columns.map((column) => column.table_name))].sort();
        return ok({
          tables: tables.map((table) => ({
            name: table,
            columns: columns
              .filter((column) => column.table_name === table)
              .map((column) => {
                const listed =
                  column.enum_labels ??
                  checks.filter((check) => check.table_name === table).reduce<readonly string[] | undefined>((found, check) => found ?? checkedValues(check.definition, column.name), undefined);
                const initial = constantDefault(column.default_expression, column.enum_labels === null ? undefined : column.type);
                return {
                  name: column.name,
                  type: column.type,
                  nullable: column.nullable,
                  defaulted: column.defaulted,
                  ...(initial === undefined ? {} : { initial }),
                  ...(listed === undefined ? {} : { values: [...listed] }),
                };
              }),
            key: [...(keys.find((key) => key.table_name === table)?.columns ?? [])],
            links: links.filter((link) => link.table_name === table).map((link) => ({ columns: [...link.columns], table: link.references_table, references: [...link.references] })),
          })),
        });
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      } finally {
        await sql.close();
      }
    },
  };
}
