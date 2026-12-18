// The proof by difference (docs/adr/0014-brownfield-from-a-running-service.md, step 4):
// examples/lending, which pickle builds from the old service's tables and the rules read from its
// code, against examples/legacy-lending itself. Each test says one thing a client asks once, sends
// it to each service in that service's own words, on a database of its own made from the same
// schema.sql, and compares whether each took it, what each replied, and at the end the rows each
// left. The old service is the oracle: the new one must agree with it, except where pickle cannot
// say yet what the old service does, and each of those is listed by name at the end, so a change to
// pickle that removes one fails here until the list says so. It needs PICKLE_TEST_POSTGRES_URL,
// which `bun tools/with-postgres.ts` sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { IdentityProvider } from '../src/identity.ts';
import { identityProvider } from '../src/identity.ts';
import type { Call, Reply, Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve } from '../src/index.ts';

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const tag = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const DATABASES = { old: `lending_old_${tag}`, new: `lending_new_${tag}` } as const;
type Side = keyof typeof DATABASES;

let root: Awaited<ReturnType<typeof scratch>>;
let idp: IdentityProvider;
const services: Partial<Record<Side, Service>> = {};
const calls: Partial<Record<Side, Call>> = {};
const databases: Partial<Record<Side, SQL>> = {};

function urlOf(name: string): string {
  const parsed = new URL(server);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  const schema = await Bun.file(join(REPO, 'examples', 'legacy-lending', 'schema.sql')).text();
  const admin = new SQL(server);
  for (const name of Object.values(DATABASES)) {
    await admin.unsafe(`CREATE DATABASE ${name}`);
  }
  await admin.close();
  for (const side of ['old', 'new'] as const) {
    const db = new SQL({ url: urlOf(DATABASES[side]), max: 2 });
    await db.unsafe(schema);
    databases[side] = db;
  }
  root = await scratch();
  const app = await releaseBuild(join(REPO, 'examples', 'lending'), join(root.dir, 'lending'));
  idp = await identityProvider('lending');
  services.old = await serve(join(REPO, 'examples', 'legacy-lending'), { DATABASE_URL: urlOf(DATABASES.old) });
  services.new = await serve(app, { PICKLE_DATABASE_URL: urlOf(DATABASES.new), PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: 'lending' });
  const old = services.old;
  const fresh = services.new;
  calls.old = client(() => old, null);
  calls.new = client(() => fresh, await idp.tokenFor('ada'));
}, 180_000);

afterAll(async () => {
  await services.old?.stop();
  await services.new?.stop();
  await idp.stop();
  await databases.old?.close();
  await databases.new?.close();
  await root.cleanup();
  const admin = new SQL(server);
  for (const name of Object.values(DATABASES)) {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }
  await admin.close();
});

type Request = readonly [method: string, path: string, body?: unknown];
type Kind = 'Member' | 'Tool' | 'Loan' | 'Loans';

/** One thing a client asks, in words, and in each service's own words. */
interface Ask {
  readonly says: string;
  readonly old: Request;
  readonly new: Request;
  /** What a reply that takes it holds: one record, or a list of loans. */
  readonly gives: Kind;
  /** The key the new service's reply holds the record under, when it does not hold it as it is. */
  readonly under?: string;
}

/**
 * Each field of the new service's records, and the old service's name for it: the columns the
 * shape file's tables section maps. A column the draft left out (a member's email and join time)
 * is not compared.
 */
const FIELDS: Readonly<Record<Exclude<Kind, 'Loans'>, Readonly<Record<string, string>>>> = {
  Member: { id: 'id', name: 'name' },
  Tool: { id: 'id', name: 'name', deposit: 'deposit_cents' },
  Loan: { id: 'id', member: 'member_id', tool: 'tool_id', days: 'days', status: 'status', lateFee: 'late_fee_cents' },
};
const TABLES = { Member: 'members', Tool: 'tools', Loan: 'loans' } as const;

const ask = {
  addMember: (name: string, email?: string): Ask => ({
    says: `add the member ${JSON.stringify(name)}`,
    old: ['POST', '/members', { name, ...(email === undefined ? {} : { email }) }],
    new: ['POST', '/members', { name }],
    gives: 'Member',
  }),
  addTool: (name: string, deposit: number): Ask => ({
    says: `add the tool ${JSON.stringify(name)} with a deposit of ${String(deposit)} cents`,
    old: ['POST', '/tools', { name, deposit_cents: deposit }],
    new: ['POST', '/tools', { name, deposit }],
    gives: 'Tool',
  }),
  lend: (member: number, tool: number, days: number): Ask => ({
    says: `lend tool ${String(tool)} to member ${String(member)} for ${String(days)} days`,
    old: ['POST', '/loans', { member_id: member, tool_id: tool, days }],
    new: ['POST', '/loans', { member, tool, days }],
    gives: 'Loan',
  }),
  giveBack: (loan: number, daysKept: number): Ask => ({
    says: `give back loan ${String(loan)} after ${String(daysKept)} days`,
    old: ['POST', `/loans/${String(loan)}/return`, { days_kept: daysKept }],
    new: ['POST', `/loans/${String(loan)}/give-back`, { daysKept }],
    gives: 'Loan',
    under: 'loan',
  }),
  read: (kind: Exclude<Kind, 'Loans'>, id: number): Ask => ({
    says: `read ${kind} ${String(id)}`,
    old: ['GET', `/${TABLES[kind]}/${String(id)}`],
    new: ['GET', `/${TABLES[kind]}/${String(id)}`],
    gives: kind,
  }),
  loansOf: (member: number): Ask => ({
    says: `list the loans of member ${String(member)}`,
    old: ['GET', `/loans?member_id=${String(member)}`],
    new: ['GET', `/loans?member=${String(member)}`],
    gives: 'Loans',
  }),
};

interface Outcome {
  readonly old: Reply;
  readonly new: Reply;
}

const taken = (reply: Reply): boolean => reply.status >= 200 && reply.status < 300;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A record as the old service would say it, from the new service's reply. */
function inOldWords(kind: Exclude<Kind, 'Loans'>, body: unknown): Record<string, unknown> {
  const record = isObject(body) ? body : {};
  return Object.fromEntries(Object.entries(FIELDS[kind]).map(([field, column]) => [column, record[field]]));
}

/** What the old service's reply holds of the fields the new service knows. */
function known(kind: Exclude<Kind, 'Loans'>, body: unknown): Record<string, unknown> {
  const record = isObject(body) ? body : {};
  return Object.fromEntries(Object.values(FIELDS[kind]).map((column) => [column, record[column]]));
}

function loanIds(side: Side, body: unknown): unknown {
  const items = side === 'old' ? body : isObject(body) ? body['items'] : undefined;
  return Array.isArray(items) ? items.map((item: unknown) => (isObject(item) ? item['id'] : item)) : body;
}

async function send(a: Ask): Promise<Outcome> {
  const [old, fresh] = await Promise.all([calls.old?.(...a.old), calls.new?.(...a.new)]);
  if (old === undefined || fresh === undefined) {
    throw new Error('the services are not running');
  }
  return { old, new: fresh };
}

/** How the two replies differ, in words; nothing when they agree. */
function difference(a: Ask, outcome: Outcome): string | undefined {
  const said = (reply: Reply): string => `${String(reply.status)} ${JSON.stringify(reply.body)}`;
  if (taken(outcome.old) !== taken(outcome.new)) {
    return `${a.says}: the old service answered ${said(outcome.old)}, the new one ${said(outcome.new)}`;
  }
  if (!taken(outcome.old)) {
    return undefined;
  }
  const [old, fresh] =
    a.gives === 'Loans'
      ? [loanIds('old', outcome.old.body), loanIds('new', outcome.new.body)]
      : [known(a.gives, outcome.old.body), inOldWords(a.gives, a.under === undefined || !isObject(outcome.new.body) ? outcome.new.body : outcome.new.body[a.under])];
  return Bun.deepEquals(old, fresh) ? undefined : `${a.says}: the old service gave ${JSON.stringify(old)}, the new one ${JSON.stringify(fresh)}`;
}

/** Sends each ask to both services in turn, and returns every difference and how many each took. */
async function run(asks: readonly Ask[]): Promise<{ readonly differences: readonly string[]; readonly taken: number }> {
  const differences: string[] = [];
  let count = 0;
  for (const a of asks) {
    const outcome = await send(a);
    const found = difference(a, outcome);
    if (found !== undefined) {
      differences.push(found);
    }
    count += taken(outcome.old) ? 1 : 0;
  }
  return { differences, taken: count };
}

/** Every row each database holds, of the columns the new service knows, in id order. */
async function rows(side: Side): Promise<Record<string, unknown[]>> {
  const db = databases[side];
  if (db === undefined) {
    throw new Error('the databases are not open');
  }
  const entries = await Promise.all(
    (Object.keys(TABLES) as (keyof typeof TABLES)[]).map(async (kind): Promise<[string, unknown[]]> => {
      const columns = Object.values(FIELDS[kind]).join(', ');
      const found: Record<string, unknown>[] = await db.unsafe(`SELECT ${columns} FROM ${TABLES[kind]} ORDER BY id`);
      return [TABLES[kind], found.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'bigint' ? Number(value) : value])))];
    }),
  );
  return Object.fromEntries(entries);
}

/** How many rows each table holds, so a test can ask for ids that exist and one that does not. */
async function counts(): Promise<Record<keyof typeof TABLES, number>> {
  const held = await rows('old');
  return { Member: held['members']?.length ?? 0, Tool: held['tools']?.length ?? 0, Loan: held['loans']?.length ?? 0 };
}

describe('the new lending service beside the old one', () => {
  test('a day at the library: every route and rule of the old service, asked of both', async () => {
    const day: Ask[] = [
      ask.addMember('Ada', 'ada@example.com'),
      ask.addMember('Bo'),
      ask.addTool('drill', 2500),
      ask.addTool('saw', 0),
      ask.addTool('ladder', 4000),
      ask.addTool('sander', 1500),
      ask.addTool('clamp', 300),
      ask.read('Member', 1),
      ask.read('Tool', 1),
      ask.read('Member', 99),
      ask.read('Tool', 99),
      // A loan, and a tool that is out cannot be lent again, to anyone.
      ask.lend(1, 1, 7),
      ask.lend(2, 1, 3),
      ask.lend(1, 1, 3),
      // A member has at most three tools out.
      ask.lend(1, 2, 14),
      ask.lend(1, 3, 28),
      ask.lend(1, 4, 1),
      ask.lend(2, 4, 1),
      // A member or a tool that does not exist.
      ask.lend(99, 5, 7),
      ask.lend(2, 99, 7),
      ask.read('Loan', 1),
      ask.read('Loan', 99),
      ask.loansOf(1),
      ask.loansOf(2),
      ask.loansOf(99),
      // Back on time, late, twice, with days kept below zero, and a loan that does not exist.
      ask.giveBack(1, 7),
      ask.giveBack(2, 17),
      ask.giveBack(2, 20),
      ask.giveBack(3, -1),
      ask.giveBack(3, 0),
      ask.giveBack(99, 1),
      // A tool back on the shelf can be lent again, and a member under the limit can borrow.
      ask.lend(2, 1, 5),
      ask.lend(1, 5, 2),
      ask.read('Loan', 2),
      ask.loansOf(1),
    ];
    const result = await run(day);
    expect(result.differences).toEqual([]);
    expect(result.taken).toBe(24);
    expect(await rows('new')).toEqual(await rows('old'));
  }, 60_000);

  test('four hundred asks drawn at random agree, and leave the same rows', async () => {
    let seed = 20_261_218;
    const draw = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor(seed / 65_536) % n;
    };
    const names = ['Cy', 'Di', 'Ed', 'Flo', 'hammer', 'level', 'wrench', 'pliers'];
    const differences: string[] = [];
    let took = 0;
    for (let i = 0; i < 400; i += 1) {
      const held = await counts();
      // An id that exists, now and then one past the last.
      const id = (count: number): number => 1 + draw(Math.max(1, count + (draw(8) === 0 ? 1 : 0)));
      const readOne = (kind: Exclude<Kind, 'Loans'>): Ask => ask.read(kind, id(held[kind]));
      const roll = draw(20);
      const a =
        roll < 2
          ? ask.addMember(names[draw(4)] ?? 'Cy')
          : roll < 4
            ? ask.addTool(names[4 + draw(4)] ?? 'hammer', draw(5000))
            : roll < 11
              ? ask.lend(id(held.Member), id(held.Tool), 1 + draw(28))
              : roll < 16
                ? ask.giveBack(id(held.Loan), draw(61) - 1)
                : roll < 19
                  ? readOne((['Member', 'Tool', 'Loan'] as const)[draw(3)] ?? 'Loan')
                  : ask.loansOf(id(held.Member));
      const result = await run([a]);
      differences.push(...result.differences);
      took += result.taken;
    }
    expect(differences).toEqual([]);
    expect(took).toBeGreaterThan(150);
    expect(took).toBeLessThan(350);
    expect(await rows('new')).toEqual(await rows('old'));
  }, 180_000);

  test('lends sent at once lend a tool once, and never leave a member four tools out', async () => {
    const before = await counts();
    const made = await run([
      ...['Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu', 'Mo'].map((name) => ask.addMember(name)),
      ...['router', 'jigsaw', 'planer', 'chisel', 'vise'].map((name) => ask.addTool(name, 100)),
    ]);
    expect(made.differences).toEqual([]);
    const [firstMember, firstTool] = [before.Member + 1, before.Tool + 1];
    const lendsOfOneTool = Array.from({ length: 6 }, (_, i) => ask.lend(firstMember + i, firstTool, 7));
    const lendsToOneMember = Array.from({ length: 4 }, (_, i) => ask.lend(firstMember + 6, firstTool + 1 + i, 7));
    for (const lends of [lendsOfOneTool, lendsToOneMember]) {
      const outcomes = await Promise.all(lends.map(send));
      const tookOld = outcomes.filter((outcome) => taken(outcome.old)).length;
      const tookNew = outcomes.filter((outcome) => taken(outcome.new)).length;
      expect([tookOld, tookNew]).toEqual(lends === lendsOfOneTool ? [1, 1] : [3, 3]);
    }
  }, 60_000);

  // Only giving a loan back sets its late fee, in both services. They refuse a lend that names
  // one differently: the old service ignores a field it does not read, and the new one refuses
  // any field its create does not take. This comes last: the loans' ids part ways after it.
  test('a lend cannot set the late fee: neither service stores one', async () => {
    const before = await counts();
    const made = await run([ask.addMember('Ned'), ask.addTool('clamp', 100)]);
    expect(made.differences).toEqual([]);
    const [member, tool] = [before.Member + 1, before.Tool + 1];
    const loansBefore = { old: (await rows('old'))['loans']?.length, new: (await rows('new'))['loans']?.length };
    const replies = await send({
      says: 'lend a tool, saying its late fee is 5.00',
      old: ['POST', '/loans', { member_id: member, tool_id: tool, days: 7, late_fee_cents: 500 }],
      new: ['POST', '/loans', { member, tool, days: 7, lateFee: 500 }],
      gives: 'Loan',
    });
    expect([replies.old.status, replies.new.status]).toEqual([201, 400]);
    expect(known('Loan', replies.old.body)['late_fee_cents']).toBe(0);
    const oldLoans = (await rows('old'))['loans'] ?? [];
    expect(oldLoans.length).toBe((loansBefore.old ?? 0) + 1);
    // Postgres gives a bigint column as text, so the row's numbers are read back as numbers.
    const lent = oldLoans.at(-1) as Record<string, unknown> | undefined;
    expect([lent?.['member_id'], lent?.['tool_id'], lent?.['late_fee_cents']].map(Number)).toEqual([member, tool, 0]);
    expect((await rows('new'))['loans']?.length).toBe(loansBefore.new);
  }, 60_000);
});

/**
 * What the old service does that pickle cannot say yet, each found by this test and named for the
 * gap in pickle it comes from (examples/lending/README.md). Each entry is what both services do
 * today; when pickle learns to say it, the entry fails, and is removed. The services may disagree
 * here, so their ids part ways: each request names the records its own service made.
 */
describe('what the new service does not do yet as the old one does', () => {
  const idOf = (reply: Reply): number => {
    const id = isObject(reply.body) ? reply.body['id'] : undefined;
    if (typeof id !== 'number') {
      throw new Error(`Not a record: ${JSON.stringify(reply.body)}`);
    }
    return id;
  };
  /** A member and a tool new to both services, by each service's own ids. */
  const fresh = async (): Promise<Record<Side, { readonly member: number; readonly tool: number }>> => {
    const member = await send(ask.addMember('Nell'));
    const tool = await send(ask.addTool('awl', 100));
    return { old: { member: idOf(member.old), tool: idOf(tool.old) }, new: { member: idOf(member.new), tool: idOf(tool.new) } };
  };
  const statuses = (replies: Outcome): readonly [number, number] => [replies.old.status, replies.new.status];

  test('create-checks: the old service checks what a record is made with; pickle has no rules on create', async () => {
    expect(statuses(await send(ask.addMember('   ')))).toEqual([400, 201]);
    expect(statuses(await send(ask.addTool('file', -1)))).toEqual([400, 201]);
    for (const days of [0, 29]) {
      const ids = await fresh();
      const replies = await send({
        says: `lend a tool for ${String(days)} days`,
        old: ['POST', '/loans', { member_id: ids.old.member, tool_id: ids.old.tool, days }],
        new: ['POST', '/loans', { member: ids.new.member, tool: ids.new.tool, days }],
        gives: 'Loan',
      });
      expect(statuses(replies)).toEqual([400, 201]);
    }
  }, 60_000);

  test('create-defaults: the old service makes a tool with no deposit; pickle takes every field on create', async () => {
    const replies = await send({ says: 'add a tool with no deposit', old: ['POST', '/tools', { name: 'tape' }], new: ['POST', '/tools', { name: 'tape' }], gives: 'Tool' });
    expect([replies.old.status, taken(replies.new)]).toEqual([201, false]);
  }, 60_000);

  test("nullable-columns: a member's email is kept by the old service; pickle has no field that holds null", async () => {
    const replies = await send(ask.addMember('Ivy', 'ivy@example.com'));
    expect(statuses(replies)).toEqual([201, 201]);
    const email = async (side: Side, member: number): Promise<unknown> => {
      const found: { email: unknown }[] = (await databases[side]?.unsafe('SELECT email FROM members WHERE id = $1', [member])) ?? [];
      return found[0]?.email;
    };
    expect([await email('old', idOf(replies.old)), await email('new', idOf(replies.new))]).toEqual(['ivy@example.com', null]);
  }, 60_000);
});
