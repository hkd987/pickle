// The Postgres schema reader, against a real Postgres. It needs PICKLE_TEST_POSTGRES_URL, which
// `bun tools/with-postgres.ts` sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import { checkedValues, constantDefault, postgresSchema } from '../src/database.ts';

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `schema_reader_${process.pid}`;
let url = '';

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  const admin = new SQL(server);
  await admin.unsafe(`CREATE DATABASE ${database}`);
  await admin.close();
  const parsed = new URL(server);
  parsed.pathname = `/${database}`;
  url = parsed.toString();
  const db = new SQL({ url, max: 1 });
  // The lending service's own tables, and what it does not have: an enum, a varchar check, a key
  // of two columns with a foreign key to it, an identity column, a check that lists nothing, and a
  // default of each kind: constants and what is not a constant.
  await db.unsafe(await Bun.file(join(import.meta.dir, '..', '..', '..', 'examples', 'legacy-lending', 'schema.sql')).text());
  await db.unsafe(`
    CREATE TYPE mood AS ENUM ('calm', 'busy', 'it''s late');
    CREATE TABLE shelves (aisle INTEGER NOT NULL, slot INTEGER NOT NULL, label VARCHAR(40) NOT NULL CHECK (label IN ('top', 'bottom')), PRIMARY KEY (aisle, slot));
    CREATE TABLE bins (id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, aisle INTEGER NOT NULL, slot INTEGER NOT NULL, mood mood DEFAULT 'it''s late', size INTEGER DEFAULT 5 CHECK (size BETWEEN 1 AND 9),
      fragile BOOLEAN NOT NULL DEFAULT false, note VARCHAR(20) DEFAULT 'it''s', weight NUMERIC(6,2) DEFAULT -0.5, added TIMESTAMPTZ DEFAULT now(), big BIGINT DEFAULT 99999999999999999,
      total INTEGER GENERATED ALWAYS AS (aisle + slot) STORED, FOREIGN KEY (aisle, slot) REFERENCES shelves (aisle, slot));
    CREATE VIEW open_loans AS SELECT * FROM loans WHERE status = 'out';
  `);
  await db.close();
});

afterAll(async () => {
  const admin = new SQL(server);
  await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.close();
});

describe('postgresSchema', () => {
  test('reads every table, in order of their names, with columns, keys, foreign keys and listed values; views are left out', async () => {
    const read = await postgresSchema(url).schema();
    expect(read).toEqual({
      ok: true,
      value: {
        tables: [
          {
            name: 'bins',
            columns: [
              { name: 'id', type: 'integer', nullable: false, defaulted: true },
              { name: 'aisle', type: 'integer', nullable: false, defaulted: false },
              { name: 'slot', type: 'integer', nullable: false, defaulted: false },
              { name: 'mood', type: 'mood', nullable: true, defaulted: true, initial: "it's late", values: ['calm', 'busy', "it's late"] },
              { name: 'size', type: 'integer', nullable: true, defaulted: true, initial: 5 },
              { name: 'fragile', type: 'boolean', nullable: false, defaulted: true, initial: false },
              { name: 'note', type: 'character varying(20)', nullable: true, defaulted: true, initial: "it's" },
              { name: 'weight', type: 'numeric(6,2)', nullable: true, defaulted: true, initial: -0.5 },
              { name: 'added', type: 'timestamp with time zone', nullable: true, defaulted: true },
              { name: 'big', type: 'bigint', nullable: true, defaulted: true },
              { name: 'total', type: 'integer', nullable: true, defaulted: true },
            ],
            key: ['id'],
            links: [{ columns: ['aisle', 'slot'], table: 'shelves', references: ['aisle', 'slot'] }],
          },
          {
            name: 'loans',
            columns: [
              { name: 'id', type: 'bigint', nullable: false, defaulted: true },
              { name: 'member_id', type: 'bigint', nullable: false, defaulted: false },
              { name: 'tool_id', type: 'bigint', nullable: false, defaulted: false },
              { name: 'days', type: 'integer', nullable: false, defaulted: false },
              { name: 'status', type: 'text', nullable: false, defaulted: true, initial: 'out', values: ['out', 'returned'] },
              { name: 'late_fee_cents', type: 'bigint', nullable: false, defaulted: true, initial: 0 },
            ],
            key: ['id'],
            links: [
              { columns: ['member_id'], table: 'members', references: ['id'] },
              { columns: ['tool_id'], table: 'tools', references: ['id'] },
            ],
          },
          {
            name: 'members',
            columns: [
              { name: 'id', type: 'bigint', nullable: false, defaulted: true },
              { name: 'name', type: 'text', nullable: false, defaulted: false },
              { name: 'email', type: 'text', nullable: true, defaulted: false },
              { name: 'joined_at', type: 'timestamp with time zone', nullable: false, defaulted: true },
            ],
            key: ['id'],
            links: [],
          },
          {
            name: 'shelves',
            columns: [
              { name: 'aisle', type: 'integer', nullable: false, defaulted: false },
              { name: 'slot', type: 'integer', nullable: false, defaulted: false },
              { name: 'label', type: 'character varying(40)', nullable: false, defaulted: false, values: ['top', 'bottom'] },
            ],
            key: ['aisle', 'slot'],
            links: [],
          },
          {
            name: 'tools',
            columns: [
              { name: 'id', type: 'bigint', nullable: false, defaulted: true },
              { name: 'name', type: 'text', nullable: false, defaulted: false },
              { name: 'deposit_cents', type: 'bigint', nullable: false, defaulted: true, initial: 0 },
            ],
            key: ['id'],
            links: [],
          },
        ],
      },
    });
  });

  test('a database that cannot be reached is an error, not a throw', async () => {
    const parsed = new URL(url);
    parsed.pathname = '/no_such_database_here';
    const read = await postgresSchema(parsed.toString()).schema();
    expect(read.ok).toBe(false);
  });
});

describe('checkedValues', () => {
  test('keeps the values of a check that one column is one of a list, for text and varchar', () => {
    expect(checkedValues("CHECK ((status = ANY (ARRAY['out'::text, 'returned'::text])))", 'status')).toEqual(['out', 'returned']);
    expect(checkedValues("CHECK (((label)::text = ANY ((ARRAY['top'::character varying, 'bottom'::character varying])::text[])))", 'label')).toEqual(['top', 'bottom']);
    expect(checkedValues("CHECK ((\"Status\" = ANY (ARRAY['a b'::text, 'it''s'::text])))", 'Status')).toEqual(['a b', "it's"]);
  });

  test('keeps nothing from any other check, or from a check on another column', () => {
    expect(checkedValues('CHECK (((size >= 1) AND (size <= 9)))', 'size')).toBeUndefined();
    expect(checkedValues("CHECK ((status = 'out'::text))", 'status')).toBeUndefined();
    expect(checkedValues("CHECK ((status = ANY (ARRAY['out'::text, 'returned'::text])))", 'kind')).toBeUndefined();
    expect(checkedValues("CHECK (((status = ANY (ARRAY['out'::text])) OR (days > 3)))", 'status')).toBeUndefined();
  });
});

describe('constantDefault', () => {
  test('keeps a constant number, text, true or false, as Postgres writes it', () => {
    expect(constantDefault('0', undefined)).toBe(0);
    expect(constantDefault('7', undefined)).toBe(7);
    expect(constantDefault("'-5'::integer", undefined)).toBe(-5);
    expect(constantDefault("'-0.5'::numeric", undefined)).toBe(-0.5);
    expect(constantDefault('1.5', undefined)).toBe(1.5);
    expect(constantDefault("'out'::text", undefined)).toBe('out');
    expect(constantDefault("'it''s'::character varying", undefined)).toBe("it's");
    expect(constantDefault("'abc'::bpchar", undefined)).toBe('abc');
    expect(constantDefault("''::text", undefined)).toBe('');
    expect(constantDefault("'a\nb'::text", undefined)).toBe('a\nb');
    expect(constantDefault("'5'::text", undefined)).toBe('5');
    expect(constantDefault('true', undefined)).toBe(true);
    expect(constantDefault('false', undefined)).toBe(false);
    expect(constantDefault("'calm'::mood", 'mood')).toBe('calm');
    expect(constantDefault(`'calm'::"Mood"`, '"Mood"')).toBe('calm');
  });

  test('keeps nothing that is not a constant, or that JavaScript cannot hold', () => {
    expect(constantDefault(null, undefined)).toBeUndefined();
    expect(constantDefault('now()', undefined)).toBeUndefined();
    expect(constantDefault("nextval('d_id_seq'::regclass)", undefined)).toBeUndefined();
    expect(constantDefault('(2 + 3)', undefined)).toBeUndefined();
    expect(constantDefault("('x'::text || 'y'::text)", undefined)).toBeUndefined();
    expect(constantDefault("'99999999999999999'::bigint", undefined)).toBeUndefined();
    expect(constantDefault('99999999999999999', undefined)).toBeUndefined();
    expect(constantDefault("'calm'::mood", undefined)).toBeUndefined();
    expect(constantDefault("'x'::integer", undefined)).toBeUndefined();
    expect(constantDefault("'2026-01-01'::date", undefined)).toBeUndefined();
    expect(constantDefault('NULL::text', undefined)).toBeUndefined();
  });
});
