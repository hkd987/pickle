// The acceptance test of examples/legacy-lending: a lending service written by hand, without
// pickle, that pickle's reverse path starts from (docs/adr/0014-brownfield-from-a-running-service.md).
// It runs the service on a Postgres database of its own and checks what it was written to do, so
// that what the reverse path finds is compared with a service known to work.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import { REPO, type Reply, type Service, client, serve } from '../src/index.ts';

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `legacy_lending_${process.pid}`;
let db: SQL;
let service: Service;
const call = client(() => service, null);

interface Stored {
  readonly id: number;
  readonly [field: string]: unknown;
}

function stored(reply: Reply, status = 201): Stored {
  expect(reply.status).toBe(status);
  const body = reply.body;
  if (typeof body !== 'object' || body === null || !('id' in body) || typeof body.id !== 'number') {
    throw new Error(`expected a record, got ${JSON.stringify(body)}`);
  }
  return { ...body, id: body.id };
}

const member = async (name: string): Promise<Stored> => stored(await call('POST', '/members', { name }));
const tool = async (name: string, deposit = 0): Promise<Stored> => stored(await call('POST', '/tools', { name, deposit_cents: deposit }));
const lend = (who: Stored, what: Stored, days = 7): Promise<Reply> => call('POST', '/loans', { member_id: who.id, tool_id: what.id, days });

async function count(query: string, ...values: readonly number[]): Promise<number> {
  const [row] = await db.unsafe<{ n: number }[]>(query, [...values]);
  return row?.n ?? -1;
}

const loanCount = (): Promise<number> => count('SELECT count(*)::int AS n FROM loans');

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  const admin = new SQL(server);
  await admin.unsafe(`CREATE DATABASE ${database}`);
  await admin.close();
  const parsed = new URL(server);
  parsed.pathname = `/${database}`;
  db = new SQL({ url: parsed.toString(), max: 2 });
  service = await serve(join(REPO, 'examples', 'legacy-lending'), { DATABASE_URL: parsed.toString() });
}, 60_000);

afterAll(async () => {
  await service.stop();
  await db.close();
});

describe('members and tools', () => {
  test('a member is stored with a name and an email that may be left out; a blank name is refused', async () => {
    const ada = stored(await call('POST', '/members', { name: 'Ada', email: 'ada@example.com' }));
    expect(ada).toEqual({ id: ada.id, name: 'Ada', email: 'ada@example.com' });
    const bo = await member('Bo');
    expect(bo['email']).toBeNull();
    expect((await call('GET', `/members/${bo.id}`)).body).toEqual({ id: bo.id, name: 'Bo', email: null });
    for (const body of [{}, { name: '' }, { name: '   ' }, { name: 3 }]) {
      expect(await call('POST', '/members', body)).toEqual({ status: 400, body: { error: 'name must be a non-empty string' } });
    }
    expect(await call('GET', '/members/999999')).toEqual({ status: 404, body: { error: 'member not found' } });
    const [row] = await db.unsafe<{ joined_at: unknown }[]>('SELECT joined_at FROM members WHERE id = $1', [bo.id]);
    expect(row?.joined_at).toBeInstanceOf(Date);
  });

  test('a tool has a deposit in cents, none unless given; a deposit below zero is refused', async () => {
    const drill = await tool('Drill', 2500);
    expect(drill).toEqual({ id: drill.id, name: 'Drill', deposit_cents: 2500 });
    expect(stored(await call('POST', '/tools', { name: 'Saw' }))['deposit_cents']).toBe(0);
    for (const deposit of [-1, 2.5, '10']) {
      expect((await call('POST', '/tools', { name: 'Hammer', deposit_cents: deposit })).status).toBe(400);
    }
  });

  test('a route or a method it does not have, or an id that is not a whole number from 1, is not found', async () => {
    for (const [method, path] of [
      ['GET', '/members'],
      ['GET', '/nothing'],
      ['DELETE', '/loans'],
      ['GET', '/loans/1/return'],
      ['GET', '/members/0'],
      ['GET', '/tools/abc'],
    ] as const) {
      expect(await call(method, path)).toEqual({ status: 404, body: { error: 'not found' } });
    }
  });
});

describe('lending', () => {
  test('a loan starts out, with no late fee; the member, the tool and the days are checked first', async () => {
    const ada = await member('Ada');
    const drill = await tool('Drill');
    const loan = stored(await lend(ada, drill, 7));
    expect(loan).toEqual({ id: loan.id, member_id: ada.id, tool_id: drill.id, days: 7, status: 'out', late_fee_cents: 0 });
    const before = await loanCount();
    expect(await call('POST', '/loans', { member_id: 999999, tool_id: drill.id, days: 7 })).toEqual({ status: 404, body: { error: 'member not found' } });
    expect(await call('POST', '/loans', { member_id: ada.id, tool_id: 999999, days: 7 })).toEqual({ status: 404, body: { error: 'tool not found' } });
    for (const days of [0, 29, 2.5]) {
      expect(await lend(ada, await tool('Saw'), days)).toEqual({ status: 400, body: { error: 'days must be a whole number from 1 to 28' } });
    }
    expect(await loanCount()).toBe(before);
  });

  test('a tool that is out cannot be lent again until it is returned', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const drill = await tool('Drill');
    const loan = stored(await lend(ada, drill));
    const before = await loanCount();
    expect(await lend(bo, drill)).toEqual({ status: 409, body: { error: 'tool is out' } });
    expect(await loanCount()).toBe(before);
    stored(await call('POST', `/loans/${loan.id}/return`, { days_kept: 3 }), 200);
    expect(stored(await lend(bo, drill))['member_id']).toBe(bo.id);
  });

  test('a member has at most three tools out; returning one makes room for one more', async () => {
    const ada = await member('Ada');
    const loans = [];
    for (const name of ['Drill', 'Saw', 'Sander']) {
      loans.push(stored(await lend(ada, await tool(name))));
    }
    expect(await lend(ada, await tool('Ladder'))).toEqual({ status: 409, body: { error: 'member has 3 tools out' } });
    expect((await lend(await member('Bo'), await tool('Ladder'))).status).toBe(201);
    stored(await call('POST', `/loans/${loans[0]?.id}/return`, { days_kept: 1 }), 200);
    expect((await lend(ada, await tool('Clamp'))).status).toBe(201);
    expect((await lend(ada, await tool('Vice'))).status).toBe(409);
  });

  test('lends that race never leave a tool out twice or a member with four tools out', async () => {
    const drill = await tool('Drill');
    const members = await Promise.all(Array.from({ length: 10 }, (_, n) => member(`M${n}`)));
    const replies = await Promise.all(members.map((each) => lend(each, drill)));
    expect(replies.filter((r) => r.status === 201).length).toBe(1);
    const cy = await member('Cy');
    const tools = await Promise.all(Array.from({ length: 10 }, (_, n) => tool(`T${n}`)));
    const mine = await Promise.all(tools.map((each) => lend(cy, each)));
    expect(mine.filter((r) => r.status === 201).length).toBe(3);
    expect(await count("SELECT count(*)::int AS n FROM loans WHERE member_id = $1 AND status = 'out'", cy.id)).toBe(3);
  });
});

describe('returning', () => {
  test('a returned loan is charged 50 cents for each day kept past its days, and cannot be returned twice', async () => {
    const ada = await member('Ada');
    const late = stored(await lend(ada, await tool('Drill'), 7));
    expect((await call('POST', `/loans/${late.id}/return`, { days_kept: 10 })).body).toEqual({ ...late, status: 'returned', late_fee_cents: 150 });
    const early = stored(await lend(ada, await tool('Saw'), 7));
    expect((await call('POST', `/loans/${early.id}/return`, { days_kept: 7 })).body).toEqual({ ...early, status: 'returned', late_fee_cents: 0 });
    expect(await call('POST', `/loans/${late.id}/return`, { days_kept: 30 })).toEqual({ status: 409, body: { error: 'already returned' } });
    const rows: unknown[] = await db.unsafe('SELECT status, late_fee_cents::int AS fee FROM loans WHERE id = $1', [late.id]);
    expect(rows).toEqual([{ status: 'returned', fee: 150 }]);
    expect(await call('POST', '/loans/999999/return', { days_kept: 1 })).toEqual({ status: 404, body: { error: 'loan not found' } });
    expect((await call('POST', `/loans/${early.id}/return`, { days_kept: -1 })).status).toBe(400);
  });

  test("a member's loans are listed oldest first", async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const first = stored(await lend(ada, await tool('Drill')));
    stored(await lend(bo, await tool('Saw')));
    const second = stored(await lend(ada, await tool('Sander')));
    const listed = await call('GET', `/loans?member_id=${ada.id}`);
    expect(listed).toEqual({ status: 200, body: [first, second] });
  });
});
