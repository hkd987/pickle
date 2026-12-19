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
import { readFile } from 'node:fs/promises';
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
let app = '';
let token = '';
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
  app = await releaseBuild(join(REPO, 'examples', 'lending'), join(root.dir, 'lending'));
  idp = await identityProvider('lending');
  token = await idp.tokenFor('ada');
  services.old = await serveOld('old');
  services.new = await serveNew('new');
  const old = services.old;
  const fresh = services.new;
  calls.old = client(() => old, null);
  calls.new = client(() => fresh, token);
}, 180_000);

/** The old service on a database: its own, or the new service's. */
function serveOld(on: Side): Promise<Service> {
  return serve(join(REPO, 'examples', 'legacy-lending'), { DATABASE_URL: urlOf(DATABASES[on]) });
}

/** The new service on a database: its own, or the old service's. */
function serveNew(on: Side): Promise<Service> {
  return serve(app, { PICKLE_DATABASE_URL: urlOf(DATABASES[on]), PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: 'lending' });
}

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
 * shape file's tables section maps. A column the draft left out (a member's join time) is not
 * compared.
 */
const FIELDS: Readonly<Record<Exclude<Kind, 'Loans'>, Readonly<Record<string, string>>>> = {
  Member: { id: 'id', name: 'name', email: 'email' },
  Tool: { id: 'id', name: 'name', deposit: 'deposit_cents' },
  Loan: { id: 'id', member: 'member_id', tool: 'tool_id', days: 'days', status: 'status', lateFee: 'late_fee_cents' },
};
const TABLES = { Member: 'members', Tool: 'tools', Loan: 'loans' } as const;

/** The most days past a loan's days whose late fee, 50 cents a day, fits in 2^53 - 1 cents (features/returning.feature). */
const MOST_DAYS_PAST = 180_143_985_094_819;

/** A value as an ask says it: long text by its length. */
const said = (value: unknown): string => (typeof value === 'string' && value.length > 40 ? `${JSON.stringify(value.slice(0, 10))}... (${String(value.length)} characters)` : JSON.stringify(value));

const ask = {
  /** A member, with an email that is left out when it is undefined, and sent as it is otherwise. */
  addMember: (name: string, email?: unknown): Ask => ({
    says: `add the member ${said(name)} ${email === undefined ? 'with no email' : `with the email ${said(email)}`}`,
    old: ['POST', '/members', { name, ...(email === undefined ? {} : { email }) }],
    new: ['POST', '/members', { name, ...(email === undefined ? {} : { email }) }],
    gives: 'Member',
  }),
  addTool: (name: string, deposit?: number): Ask => ({
    says: `add the tool ${said(name)} ${deposit === undefined ? 'with no deposit' : `with a deposit of ${String(deposit)} cents`}`,
    old: ['POST', '/tools', { name, ...(deposit === undefined ? {} : { deposit_cents: deposit }) }],
    new: ['POST', '/tools', { name, ...(deposit === undefined ? {} : { deposit }) }],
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

async function send(a: Ask, to: Partial<Record<Side, Call>> = calls): Promise<Outcome> {
  const [old, fresh] = await Promise.all([to.old?.(...a.old), to.new?.(...a.new)]);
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

/**
 * Adds a member and a tool on each side, lends the tool to the member for 7 days, and gives it back
 * after `daysKept`, each service naming the records it made itself: once their ids part ways.
 */
async function lendForAWeekAndGiveBack(daysKept: number): Promise<Outcome> {
  const idOf = (kind: Exclude<Kind, 'Loans'>, outcome: Outcome): Record<Side, number> => ({
    old: Number(known(kind, outcome.old.body)['id']),
    new: Number(inOldWords(kind, outcome.new.body)['id']),
  });
  const both = (old: Ask, fresh: Ask): Ask => ({ ...old, new: fresh.new });
  const member = idOf('Member', await send(ask.addMember('Oz')));
  const tool = idOf('Tool', await send(ask.addTool('trowel', 100)));
  const lent = await send(both(ask.lend(member.old, tool.old, 7), ask.lend(member.new, tool.new, 7)));
  expect([lent.old.status, lent.new.status]).toEqual([201, 201]);
  const loan = idOf('Loan', lent);
  return send(both(ask.giveBack(loan.old, daysKept), ask.giveBack(loan.new, daysKept)));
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
      // What a record is made with: a blank name, a deposit below zero, a tool with no deposit,
      // which starts at 0, and a loan for 0, 29 and 28 days.
      ask.addMember('   '),
      ask.addMember(''),
      ask.addTool(' ', 100),
      ask.addTool('file', -1),
      ask.addTool('tape'),
      ask.read('Tool', 6),
      ask.lend(2, 6, 0),
      ask.lend(2, 6, 29),
      ask.lend(2, 6, 28),
      // An email may be left out or null, and is then null; a blank one, or one that is not text,
      // is refused.
      ask.addMember('Cy', null),
      ask.addMember('Di', ' '),
      ask.addMember('Ed', ''),
      ask.addMember('Flo', 5),
      ask.addMember('Gus', ' gus@example.com '),
      ask.read('Member', 2),
      ask.read('Member', 3),
      ask.read('Member', 4),
    ];
    const result = await run(day);
    expect(result.differences).toEqual([]);
    expect(result.taken).toBe(32);
    expect(await rows('new')).toEqual(await rows('old'));
  }, 60_000);

  test('four hundred asks drawn at random agree, and leave the same rows', async () => {
    let seed = 20_261_218;
    const draw = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor(seed / 65_536) % n;
    };
    const names = ['Cy', 'Di', 'Ed', 'Flo', 'hammer', 'level', 'wrench', 'pliers'];
    // Now and then a blank name, a deposit below zero or left out, or days outside 1 to 28; and
    // past the types' limits, a name longer than 10,000 characters, a deposit near or past 2^53 - 1
    // cents, and days kept near the most whose late fee fits.
    const name = (from: number): string => {
      const roll = draw(10);
      return roll === 0 ? (['', ' ', '  \t'][draw(3)] ?? '') : roll === 1 ? 'n'.repeat(10_001 + draw(100)) : (names[from + draw(4)] ?? 'Cy');
    };
    // An email left out, null, blank or an address.
    const email = (): string | null | undefined => {
      const roll = draw(8);
      return roll < 2 ? undefined : roll === 2 ? null : roll === 3 ? (['', '  '][draw(2)] ?? '') : `${names[draw(4)] ?? 'cy'}@example.com`;
    };
    const deposit = (): number | undefined => {
      const roll = draw(10);
      return roll === 0 ? undefined : roll === 1 ? -1 - draw(100) : roll === 2 ? Number.MAX_SAFE_INTEGER - draw(1000) : roll === 3 ? 2 ** 53 + 2 * draw(1000) : draw(5000);
    };
    const daysKept = (): number => (draw(20) === 0 ? MOST_DAYS_PAST - draw(1000) : draw(61) - 1);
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
          ? ask.addMember(name(0), email())
          : roll < 4
            ? ask.addTool(name(4), deposit())
            : roll < 11
              ? ask.lend(id(held.Member), id(held.Tool), draw(30))
              : roll < 16
                ? ask.giveBack(id(held.Loan), daysKept())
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

  // A field holds what the old service's column holds, past its type's limit: the shape's fields
  // give a name and an email a limit of 1,000,000,000 characters, so a request's size is what
  // stops them, and a deposit and a late fee 2^53 - 1 cents. Past that, both refuse a deposit.
  test("past the types' limits: a long name and email, and a deposit and a late fee near 2^53 - 1 cents", async () => {
    const before = await counts();
    const [member, longest] = [before.Member + 1, before.Member + 2];
    const [awl, anvil] = [before.Tool + 1, before.Tool + 2];
    const loan = before.Loan + 1;
    const result = await run([
      ask.addMember('n'.repeat(10_001), `${'e'.repeat(10_001)}@example.com`),
      ask.addMember('m'.repeat(900_000)),
      ask.addTool('awl', 10_000_000_000_000),
      ask.addTool('anvil', Number.MAX_SAFE_INTEGER),
      ask.addTool('vise', 2 ** 53),
      ask.addTool('rasp', -Number.MAX_SAFE_INTEGER),
      ask.read('Member', member),
      ask.read('Member', longest),
      ask.read('Tool', awl),
      ask.read('Tool', anvil),
      ask.lend(member, anvil, 7),
      ask.giveBack(loan, 7 + MOST_DAYS_PAST),
      ask.read('Loan', loan),
      ask.loansOf(member),
    ]);
    expect(result.differences).toEqual([]);
    expect(result.taken).toBe(12);
    const held = await rows('old');
    // Postgres gives a bigint column as text, so the row's numbers are read back as numbers.
    expect(Number((held['tools']?.at(-1) as Record<string, unknown> | undefined)?.['deposit_cents'])).toBe(Number.MAX_SAFE_INTEGER);
    expect(Number((held['loans']?.at(-1) as Record<string, unknown> | undefined)?.['late_fee_cents'])).toBe(MOST_DAYS_PAST * 50);
    expect(await rows('new')).toEqual(held);
  }, 60_000);

  // Both databases hold the same rows now. The old service on the new one's database, and the new
  // service on the old one's, answer every read as each answers on its own: each reads the records
  // the other stored, those past the types' limits too, one at a time and in lists.
  test('each service reads every record the other stored, as it reads its own', async () => {
    const oldOnNew = await serveOld('new');
    try {
      const newOnOld = await serveNew('old');
      try {
        const across: Record<Side, Call> = { old: client(() => oldOnNew, null), new: client(() => newOnOld, token) };
        const held = await counts();
        const ids = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);
        const asks = [
          ...ids(held.Member).map((id) => ask.read('Member', id)),
          ...ids(held.Tool).map((id) => ask.read('Tool', id)),
          ...ids(held.Loan).map((id) => ask.read('Loan', id)),
          ...ids(held.Member).map((id) => ask.loansOf(id)),
        ];
        const differences: string[] = [];
        for (const a of asks) {
          const [own, other] = [await send(a), await send(a, across)];
          for (const side of ['old', 'new'] as const) {
            if (!Bun.deepEquals(other[side], own[side])) {
              differences.push(`${a.says}: the ${side} service answered ${String(own[side].status)} on its own database, and ${String(other[side].status)} on the other's`);
            }
          }
        }
        expect(differences).toEqual([]);
        expect(asks.length).toBeGreaterThan(100);
      } finally {
        await newOnOld.stop();
      }
    } finally {
      await oldOnNew.stop();
    }
  }, 120_000);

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
      const outcomes = await Promise.all(lends.map((a) => send(a)));
      const tookOld = outcomes.filter((outcome) => taken(outcome.old)).length;
      const tookNew = outcomes.filter((outcome) => taken(outcome.new)).length;
      expect([tookOld, tookNew]).toEqual(lends === lendsOfOneTool ? [1, 1] : [3, 3]);
    }
  }, 60_000);

  // Only giving a loan back sets its late fee, in both services. They refuse a lend that names
  // one differently: the old service ignores a field it does not read, and the new one refuses
  // any field its create does not take. The loans' ids part ways after it.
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
  // A late fee must fit in its field, 2^53 - 1 cents, so the new service refuses days kept past the
  // loan's days plus the most days whose fee fits (features/returning.feature). The old service
  // takes them, and charges a fee past 2^53 - 1 cents, where a JavaScript number no longer holds
  // every whole number.
  test('a loan of 7 days kept one day past the most whose late fee fits: the old service charges a fee past 2^53 - 1 cents, the new one refuses', async () => {
    const back = await lendForAWeekAndGiveBack(7 + MOST_DAYS_PAST + 1);
    expect([back.old.status, back.new.status]).toEqual([200, 422]);
    expect(back.new.body).toMatchObject({ error: 'precondition-failed' });
    expect(JSON.stringify(back.new.body)).toContain("the days kept is at most the loan's days before plus 180143985094819");
    const fee = Number(known('Loan', back.old.body)['late_fee_cents']);
    expect(fee).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
  }, 60_000);

  test('days kept far past the most whose late fee fits: the old service charges a fee past 2^53 - 1 cents, the new one refuses', async () => {
    const back = await lendForAWeekAndGiveBack(999_999_999_999_999);
    expect([back.old.status, back.new.status]).toEqual([200, 422]);
    expect(back.new.body).toMatchObject({ error: 'precondition-failed' });
    const fee = Number(known('Loan', back.old.body)['late_fee_cents']);
    expect(fee).toBe((999_999_999_999_999 - 7) * 50);
    expect(fee).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
  }, 60_000);
});

/**
 * What the old service does that pickle cannot say yet, each found by this test and named for the
 * gap in pickle it comes from (examples/lending/README.md). Each entry is what both services do
 * today; when pickle learns to say it, the entry fails, and is removed. The services may disagree
 * here, so their ids part ways: each request names the records its own service made.
 */
describe('both services on one database', () => {
  // The old service locks a member's and a tool's rows before it counts their loans. The new one
  // used to count them under a lock of its own only, so a lend sent to each service at the same
  // moment could lend one tool twice: it now locks the record a limit counts toward, as the old
  // service does. Each round sends lends to both services at once, half to each.
  test('lends sent at once to both lend a tool once, and never leave a member four tools out', async () => {
    const name = `lending_shared_${tag}`;
    const admin = new SQL(server);
    await admin.unsafe(`CREATE DATABASE ${name}`);
    await admin.close();
    const db = new SQL({ url: urlOf(name), max: 2 });
    const old = await serve(join(REPO, 'examples', 'legacy-lending'), { DATABASE_URL: urlOf(name) });
    try {
      // The old service makes the tables; the new one adopts them, so it starts second.
      const fresh = await serve(app, { PICKLE_DATABASE_URL: urlOf(name), PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: 'lending' });
      try {
        const sides: Record<Side, Call> = { old: client(() => old, null), new: client(() => fresh, token) };
        const lendOn = (side: Side, member: number, tool: number): Promise<Reply> => sides[side](...ask.lend(member, tool, 7)[side]);
        const ROUNDS = 20;
        const LENDS = 8;
        // Members 1 to ROUNDS * LENDS lend one tool each round; the members after them lend many.
        await db.unsafe(`INSERT INTO members (name) SELECT 'member ' || n FROM generate_series(1, ${String(ROUNDS * LENDS + ROUNDS)}) AS n`);
        await db.unsafe(`INSERT INTO tools (name) SELECT 'tool ' || n FROM generate_series(1, ${String(ROUNDS + ROUNDS * 6)}) AS n`);
        const replies: Reply[] = [];
        for (let round = 0; round < ROUNDS; round += 1) {
          const tool = round + 1;
          const oneTool = Array.from({ length: LENDS }, (_, i) => lendOn(i % 2 === 0 ? 'old' : 'new', round * LENDS + i + 1, tool));
          const member = ROUNDS * LENDS + round + 1;
          const oneMember = Array.from({ length: 6 }, (_, i) => lendOn(i % 2 === 0 ? 'new' : 'old', member, ROUNDS + round * 6 + i + 1));
          replies.push(...(await Promise.all([...oneTool, ...oneMember])));
        }
        const twice: unknown[] = await db.unsafe("SELECT tool_id, count(*)::int AS n FROM loans WHERE status = 'out' GROUP BY tool_id HAVING count(*) > 1");
        const fourOut: unknown[] = await db.unsafe("SELECT member_id, count(*)::int AS n FROM loans WHERE status = 'out' GROUP BY member_id HAVING count(*) > 3");
        const [lent] = await db.unsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM loans WHERE status = 'out'");
        expect({ twice, fourOut }).toEqual({ twice: [], fourOut: [] });
        // Each round lends its tool once and its member three tools; every other lend is refused, and none fails.
        expect(lent?.n).toBe(ROUNDS * 4);
        expect(replies.filter((reply) => ![201, 409, 422].includes(reply.status)).map((reply) => `${String(reply.status)} ${JSON.stringify(reply.body)}`)).toEqual([]);
      } finally {
        await fresh.stop();
      }
    } finally {
      await old.stop();
      await db.close();
      const cleanup = new SQL(server);
      await cleanup.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await cleanup.close();
    }
  }, 120_000);
});

describe("the new service's late fee, proved", () => {
  test('back-late is proved on the model: the release build has Leadline re-check its committed proof with Lean', async () => {
    const report: unknown = JSON.parse(await readFile(join(root.dir, 'lending', '.pickle', 'build', 'report.json'), 'utf8'));
    expect(report).toMatchObject({
      rules: [
        { id: 'back-on-time', verdict: 'verified', assurance: 'checked' },
        {
          id: 'back-late',
          verdict: 'verified',
          assurance: 'proved-on-model',
          proof: {
            outcome: 'proved-on-model',
            reason: 'Leadline re-checked the proof on its model of giveBack in .leadline/evidence/giveBack/back-late: no bug found in the encoding',
          },
        },
        { id: 'back-twice', verdict: 'verified', assurance: 'checked' },
      ],
    });
  });
});

describe('what the new service does not do yet as the old one does', () => {
  test('request-size: the old service takes a request of more than 1 MB; the new one refuses it', async () => {
    const replies = await send(ask.addMember('n'.repeat(1_000_001)));
    expect([replies.old.status, replies.new.status]).toEqual([201, 413]);
  }, 60_000);
});
