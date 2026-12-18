// The reverse path, from a running service to a pickle project (docs/adr/0014-brownfield-from-a-running-service.md),
// run the way a person would: the pickle command line against the database of examples/legacy-lending.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO, pickle, scratch } from '../src/index.ts';

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `brownfield_${process.pid}`;
let url = '';
let folder: Awaited<ReturnType<typeof scratch>>;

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
  await db.unsafe(await Bun.file(join(REPO, 'examples', 'legacy-lending', 'schema.sql')).text());
  await db.close();
  folder = await scratch();
}, 60_000);

afterAll(async () => {
  await folder.cleanup();
  const admin = new SQL(server);
  await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.close();
});

describe('pickle schema', () => {
  test("writes the lending service's tables to schema.lock.json, the same bytes each time", async () => {
    const project = join(folder.dir, 'lending');
    const file = join(project, 'schema.lock.json');
    const first = await pickle(['schema', '--dir', project], { PICKLE_DATABASE_URL: url });
    expect(first).toEqual({ code: 0, out: `wrote ${file}: 3 tables\n`, err: '' });
    const text = await readFile(file, 'utf8');
    const id = { defaulted: true, name: 'id', nullable: false, type: 'bigint' };
    expect(JSON.parse(text)).toEqual({
      tables: [
        {
          columns: [
            id,
            { defaulted: false, name: 'member_id', nullable: false, type: 'bigint' },
            { defaulted: false, name: 'tool_id', nullable: false, type: 'bigint' },
            { defaulted: false, name: 'days', nullable: false, type: 'integer' },
            { defaulted: true, name: 'status', nullable: false, type: 'text', values: ['out', 'returned'] },
            { defaulted: true, name: 'late_fee_cents', nullable: false, type: 'bigint' },
          ],
          key: ['id'],
          links: [
            { columns: ['member_id'], references: ['id'], table: 'members' },
            { columns: ['tool_id'], references: ['id'], table: 'tools' },
          ],
          name: 'loans',
        },
        {
          columns: [
            id,
            { defaulted: false, name: 'name', nullable: false, type: 'text' },
            { defaulted: false, name: 'email', nullable: true, type: 'text' },
            { defaulted: true, name: 'joined_at', nullable: false, type: 'timestamp with time zone' },
          ],
          key: ['id'],
          links: [],
          name: 'members',
        },
        {
          columns: [id, { defaulted: false, name: 'name', nullable: false, type: 'text' }, { defaulted: true, name: 'deposit_cents', nullable: false, type: 'bigint' }],
          key: ['id'],
          links: [],
          name: 'tools',
        },
      ],
    });
    const again = await pickle(['schema', '--dir', project], { PICKLE_DATABASE_URL: url });
    expect(again.code).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(text);
  }, 60_000);

  test('a database it cannot reach writes nothing and says why', async () => {
    const parsed = new URL(url);
    parsed.pathname = '/no_such_database_here';
    const project = join(folder.dir, 'unreachable');
    const run = await pickle(['schema', '--dir', project], { PICKLE_DATABASE_URL: parsed.toString() });
    expect(run.code).toBe(1);
    expect(run.out).toStartWith("pickle: cannot read the database's schema: ");
    expect(await Bun.file(join(project, 'schema.lock.json')).exists()).toBe(false);
  }, 60_000);
});
