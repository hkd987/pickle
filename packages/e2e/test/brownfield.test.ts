// The reverse path, from a running service to a pickle project (docs/adr/0014-brownfield-from-a-running-service.md),
// run the way a person would: the pickle command line against the database of examples/legacy-lending.
// The tests run in order, each on what the one before it wrote: the snapshot, then the draft, then
// a service built from the draft that runs beside the old one.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO, type Reply, client, pickle, releaseBuild, scratch, serve } from '../src/index.ts';
import { identityProvider } from '../src/identity.ts';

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

const project = (): string => join(folder.dir, 'lending');

describe('pickle schema', () => {
  test("writes the lending service's tables to schema.lock.json, the same bytes each time", async () => {
    const file = join(project(), 'schema.lock.json');
    const first = await pickle(['schema', '--dir', project()], { PICKLE_DATABASE_URL: url });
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
            { defaulted: true, initial: 'out', name: 'status', nullable: false, type: 'text', values: ['out', 'returned'] },
            { defaulted: true, initial: 0, name: 'late_fee_cents', nullable: false, type: 'bigint' },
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
          columns: [id, { defaulted: false, name: 'name', nullable: false, type: 'text' }, { defaulted: true, initial: 0, name: 'deposit_cents', nullable: false, type: 'bigint' }],
          key: ['id'],
          links: [],
          name: 'tools',
        },
      ],
    });
    const again = await pickle(['schema', '--dir', project()], { PICKLE_DATABASE_URL: url });
    expect(again.code).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(text);
  }, 60_000);

  test('a database it cannot reach writes nothing and says why', async () => {
    const parsed = new URL(url);
    parsed.pathname = '/no_such_database_here';
    const elsewhere = join(folder.dir, 'unreachable');
    const run = await pickle(['schema', '--dir', elsewhere], { PICKLE_DATABASE_URL: parsed.toString() });
    expect(run.code).toBe(1);
    expect(run.out).toStartWith("pickle: cannot read the database's schema: ");
    expect(await Bun.file(join(elsewhere, 'schema.lock.json')).exists()).toBe(false);
  }, 60_000);
});

const DRAFT = `# A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was
# read from. Add what only you know: who may call what, the operations and their rules, and how
# each machine's states may change.
entities:
  Loan:
    member: Member
    tool: Tool
    days: int
    status: LoanStatus
    lateFee: money
  Member:
    name: text
    email?: text
  Tool:
    name: text
    deposit: money

machines:
  LoanStatus:
    states: [out, returned]
    transitions: []

tables:
  Loan:
    table: loans
    columns:
      member: member_id
      tool: tool_id
      lateFee: late_fee_cents
  Member:
    table: members
  Tool:
    table: tools
    columns:
      deposit: deposit_cents

fields:
  Loan.days: {limit: 2147483647}
  Loan.lateFee: {default: 0, limit: 9007199254740991}
  Member.name: {limit: 1000000000}
  Member.email: {limit: 1000000000}
  Tool.name: {limit: 1000000000}
  Tool.deposit: {default: 0, limit: 9007199254740991}
`;

describe('pickle reverse', () => {
  test('drafts a shape that adopts each table, and says what it left out', async () => {
    const run = await pickle(['reverse', '--dir', project()]);
    const shape = join(project(), 'shape.yaml');
    expect(run).toEqual({
      code: 0,
      out: [
        'warning: The column "members.joined_at" is left out: pickle has no field for its type, "timestamp with time zone". The database fills it in for new records.',
        `wrote ${shape}: 3 entities, 1 machine`,
        '',
      ].join('\n'),
      err: '',
    });
    expect(await readFile(shape, 'utf8')).toBe(DRAFT);
    const again = await pickle(['reverse', '--dir', project()]);
    expect(again.code).toBe(0);
    expect(again.out).toEndWith(`${DRAFT}pickle: ${shape} is already there, so the draft above was not written\n`);
  }, 60_000);
});

describe('pickle routes', () => {
  test("reads the old service's routes from its syntax tree, and shows the one the draft has no route for", async () => {
    const main = join(REPO, 'examples', 'legacy-lending', 'src', 'main.ts');
    const lines = (await readFile(main, 'utf8')).split('\n');
    const at = (path: string): number => lines.findIndex((line) => line.includes(`'${path}': {`)) + 1;
    const file = join(project(), 'routes.lock.json');
    const run = await pickle(['routes', '--dir', project(), '--from', main]);
    expect(run).toEqual({
      code: 0,
      out: [
        `POST /members (line ${at('/members')}), body: name, email`,
        '  the shape: Create a Member.',
        `GET /members/:id (line ${at('/members/:id')})`,
        '  the shape: Read one Member.',
        `POST /tools (line ${at('/tools')}), body: name, deposit_cents`,
        '  the shape: Create a Tool.',
        `GET /tools/:id (line ${at('/tools/:id')})`,
        '  the shape: Read one Tool.',
        `POST /loans (line ${at('/loans')}), body: member_id, tool_id, days`,
        '  the shape: Create a Loan.',
        `GET /loans (line ${at('/loans')}), query: member_id`,
        '  the shape: List Loan records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before; member, the id of a Member, for only those that link to it; tool, the id of a Tool, for only those that link to it.',
        `GET /loans/:id (line ${at('/loans/:id')})`,
        '  the shape: Read one Loan.',
        `POST /loans/:id/return (line ${at('/loans/:id/return')}), body: days_kept`,
        '  the shape has no route for it',
        'only the shape has: POST /loans/:id/status',
        'only the shape has: GET /members',
        'only the shape has: GET /tools',
        `wrote ${file}: 8 routes`,
        '',
      ].join('\n'),
      err: '',
    });
    const lock = JSON.parse(await readFile(file, 'utf8')) as { routes: { method: string; path: string; reaches: { name: string }[] }[] };
    expect(lock.routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      'POST /members',
      'GET /members/:id',
      'POST /tools',
      'GET /tools/:id',
      'POST /loans',
      'GET /loans',
      'GET /loans/:id',
      'POST /loans/:id/return',
    ]);
    // What the return runs: the handler and the functions it calls, for whoever writes its rules.
    expect(lock.routes[7]?.reaches.map((f) => f.name)).toEqual(['handle', 'giveBack', 'id', 'send', 'readBody', 'whole', 'plain']);
  }, 60_000);
});

describe('a service built from the draft, beside the old one', () => {
  test('reads and writes the rows the old service keeps, and changes no table', async () => {
    await writeFile(join(project(), 'pickle.json'), JSON.stringify({ schemaVersion: 1, name: 'lending', profile: { source: 'builtin:bun-service' } }));
    await mkdir(join(project(), 'features'), { recursive: true });
    await writeFile(join(project(), 'features', 'lending.feature'), 'Feature: Lending\n  Members borrow tools, and return them.\n');
    expect(await pickle(['check', '--dir', project()])).toEqual({ code: 0, out: 'lending: 1 feature file, 0 rules, 0 operations\ncheck passed\n', err: '' });
    const app = await releaseBuild(project(), join(folder.dir, 'built'));
    const before = await readFile(join(project(), 'schema.lock.json'), 'utf8');
    const idp = await identityProvider('lending');
    const old = await serve(join(REPO, 'examples', 'legacy-lending'), { DATABASE_URL: url });
    const fresh = await serve(app, { PICKLE_DATABASE_URL: url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: 'lending' });
    try {
      const callOld = client(() => old, null);
      const callNew = client(() => fresh, await idp.tokenFor('ada'));
      const body = (reply: Reply, status: number): unknown => {
        expect(reply.status).toBe(status);
        return reply.body;
      };
      const ada = body(await callNew('POST', '/members', { name: 'Ada' }), 201) as { id: number };
      expect(body(await callOld('GET', `/members/${ada.id}`), 200)).toEqual({ id: ada.id, name: 'Ada', email: null });
      // A column that may hold null is a field that may: each service reads the email the other wrote.
      const bo = body(await callOld('POST', '/members', { name: 'Bo', email: 'bo@example.com' }), 201) as { id: number };
      expect(body(await callNew('GET', `/members/${bo.id}`), 200)).toEqual({ id: bo.id, name: 'Bo', email: 'bo@example.com' });
      const cy = body(await callNew('POST', '/members', { name: 'Cy', email: 'cy@example.com' }), 201) as { id: number };
      expect(body(await callOld('GET', `/members/${cy.id}`), 200)).toEqual({ id: cy.id, name: 'Cy', email: 'cy@example.com' });
      const drill = body(await callOld('POST', '/tools', { name: 'drill', deposit_cents: 500 }), 201) as { id: number };
      expect(body(await callNew('GET', `/tools/${drill.id}`), 200)).toEqual({ id: drill.id, name: 'drill', deposit: 500 });
      const lent = body(await callOld('POST', '/loans', { member_id: ada.id, tool_id: drill.id, days: 7 }), 201) as { id: number };
      expect(body(await callNew('GET', `/loans/${lent.id}`), 200)).toEqual({ id: lent.id, member: ada.id, tool: drill.id, days: 7, status: 'out', lateFee: 0 });
      const saw = body(await callNew('POST', '/tools', { name: 'saw', deposit: 250 }), 201) as { id: number };
      // The database's constant defaults are the draft's: a tool given no deposit holds 0 cents.
      const tape = body(await callNew('POST', '/tools', { name: 'tape' }), 201) as { id: number };
      expect(body(await callOld('GET', `/tools/${tape.id}`), 200)).toEqual({ id: tape.id, name: 'tape', deposit_cents: 0 });
      const second = body(await callNew('POST', '/loans', { member: ada.id, tool: saw.id, days: 3 }), 201) as { id: number };
      expect(body(await callOld('GET', `/loans?member_id=${ada.id}`), 200)).toEqual([
        { id: lent.id, member_id: ada.id, tool_id: drill.id, days: 7, status: 'out', late_fee_cents: 0 },
        { id: second.id, member_id: ada.id, tool_id: saw.id, days: 3, status: 'out', late_fee_cents: 0 },
      ]);
      // Each field holds what its column holds: a name past 10,000 characters, which a TEXT column
      // holds, goes both ways, and days past what an INTEGER column holds are refused before the
      // database would refuse them.
      const long = body(await callOld('POST', '/members', { name: 'n'.repeat(20_000) }), 201) as { id: number };
      expect(body(await callNew('GET', `/members/${long.id}`), 200)).toEqual({ id: long.id, name: 'n'.repeat(20_000), email: null });
      const longer = body(await callNew('POST', '/members', { name: 'm'.repeat(30_000) }), 201) as { id: number };
      expect(body(await callOld('GET', `/members/${longer.id}`), 200)).toEqual({ id: longer.id, name: 'm'.repeat(30_000), email: null });
      expect((await callNew('POST', '/loans', { member: ada.id, tool: saw.id, days: 2_147_483_648 })).status).toBe(400);
      expect((await callNew('POST', '/loans', { member: ada.id, tool: saw.id, days: 2_147_483_647 })).status).toBe(201);
      // The draft keeps the links: the new service refuses a loan to a member who does not exist,
      // as the database would. Its rules are not drafted: a loan may be moved by no route yet.
      expect((await callNew('POST', '/loans', { member: 999, tool: saw.id, days: 3, lateFee: 0 })).status).toBe(422);
      expect(body(await callNew('POST', `/loans/${lent.id}/status`, { to: 'returned' }), 409)).toEqual({ error: 'transition-not-allowed', field: 'status', from: 'out', to: 'returned' });
    } finally {
      await fresh.stop();
      await old.stop();
      await idp.stop();
    }
    expect((await pickle(['schema', '--dir', project()], { PICKLE_DATABASE_URL: url })).code).toBe(0);
    expect(await readFile(join(project(), 'schema.lock.json'), 'utf8')).toBe(before);
  }, 180_000);
});
