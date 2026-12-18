// The typed client a service build writes (docs/adr/0015-a-typed-client-from-the-contract.md).
// test/clients holds the client the release build of hello, lending and team-tracker writes, so
// this file is type-checked against it: each line marked @ts-expect-error is a misuse the client's
// types must refuse, and the type check fails when one is let through. The first test proves the
// committed clients are what the build writes, byte for byte; the rest drive each running service,
// on Postgres, only through its client. It needs PICKLE_TEST_POSTGRES_URL, which
// `bun tools/with-postgres.ts` sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { IdentityProvider } from '../src/identity.ts';
import { identityProvider } from '../src/identity.ts';
import type { Service } from '../src/index.ts';
import { REPO, pickle, releaseBuild, scratch, serve } from '../src/index.ts';
import { createClient as helloClient } from './clients/hello.ts';
import { createClient as lendingClient } from './clients/lending.ts';
import type { ClientFetch, ClientReply, Task, ServiceClient as TeamTracker } from './clients/team-tracker.ts';
import { createClient as teamTrackerClient } from './clients/team-tracker.ts';

const APPS = ['hello', 'lending', 'team-tracker'] as const;
type App = (typeof APPS)[number];
const AUDIENCE = 'client-acceptance';
const ROLES_CLAIM = 'groups';
const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const tag = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const DATABASES = { lending: `client_lending_${tag}`, 'team-tracker': `client_team_${tag}` } as const;
const STAFF_TABLE = 'CREATE TABLE staff (id serial PRIMARY KEY, full_name text NOT NULL, email text)';

let root: Awaited<ReturnType<typeof scratch>>;
let idp: IdentityProvider;
const built: Partial<Record<App, string>> = {};
/** The release build of examples/notes, a library, which has no client. */
let library = '';
const services: Partial<Record<App, Service>> = {};
/** ada is a lead and a member, bo only a member, and cy holds no role. */
const tokens = { ada: '', bo: '', cy: '' };

function urlOf(name: string): string {
  const parsed = new URL(server);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

function running(app: App): Service {
  const service = services[app];
  if (service === undefined) {
    throw new Error(`${app} is not running`);
  }
  return service;
}

/** A team-tracker client that signs in as `who`, or sends no token for null. */
function teamTracker(who: keyof typeof tokens | null): TeamTracker {
  return teamTrackerClient({ url: running('team-tracker').url, token: () => (who === null ? null : tokens[who]) });
}

/** The value of a reply the service took; fails with what it said instead. */
function value<T, Reason extends string>(reply: ClientReply<T, Reason>): T {
  if (!reply.ok) {
    throw new Error(`${reply.status} ${reply.error}: ${JSON.stringify(reply.body)}`);
  }
  return reply.value;
}

/** What a reply the service did not take says: its status, error and reason. */
function failure<T, Reason extends string>(reply: ClientReply<T, Reason>): { status: number; error: string; reason?: Reason } {
  if (reply.ok) {
    throw new Error(`the service took it: ${JSON.stringify(reply.value)}`);
  }
  return { status: reply.status, error: reply.error, ...(reply.reason === undefined ? {} : { reason: reply.reason }) };
}

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  const admin = new SQL(server);
  for (const name of Object.values(DATABASES)) {
    await admin.unsafe(`CREATE DATABASE ${name}`);
  }
  await admin.close();
  const lendingDb = new SQL({ url: urlOf(DATABASES.lending), max: 1 });
  await lendingDb.unsafe(await Bun.file(join(REPO, 'examples', 'legacy-lending', 'schema.sql')).text());
  await lendingDb.close();
  const teamDb = new SQL({ url: urlOf(DATABASES['team-tracker']), max: 1 });
  await teamDb.unsafe(STAFF_TABLE);
  await teamDb.close();
  idp = await identityProvider(AUDIENCE);
  tokens.ada = await idp.tokenFor('ada', { [ROLES_CLAIM]: ['lead', 'member'] });
  tokens.bo = await idp.tokenFor('bo', { [ROLES_CLAIM]: ['member'] });
  tokens.cy = await idp.tokenFor('cy');
  root = await scratch();
  for (const app of APPS) {
    built[app] = await releaseBuild(join(REPO, 'examples', app), join(root.dir, app));
  }
  library = await releaseBuild(join(REPO, 'examples', 'notes'), join(root.dir, 'notes'));
  const auth = { PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_AUTH_ROLES_CLAIM: ROLES_CLAIM };
  services.hello = await serve(built.hello ?? '', { PICKLE_DATABASE: join(root.dir, 'hello.sqlite'), PICKLE_API_TOKENS: '' });
  services.lending = await serve(built.lending ?? '', { PICKLE_DATABASE_URL: urlOf(DATABASES.lending), ...auth });
  services['team-tracker'] = await serve(built['team-tracker'] ?? '', { PICKLE_DATABASE_URL: urlOf(DATABASES['team-tracker']), ...auth });
}, 240_000);

afterAll(async () => {
  for (const service of Object.values(services)) {
    await service.stop();
  }
  await idp.stop();
  await root.cleanup();
  const admin = new SQL(server);
  for (const name of Object.values(DATABASES)) {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }
  await admin.close();
});

describe('the client is what the build writes', () => {
  test.each(APPS)('the release build of %s writes the committed client, and pickle client writes it again from the contract', async (app) => {
    const committed = await Bun.file(join(import.meta.dir, 'clients', `${app}.ts`)).text();
    const dir = built[app] ?? '';
    // To update a committed client after changing its template, copy the one the build wrote.
    expect(await Bun.file(join(dir, 'src', 'client', 'index.ts')).text()).toBe(committed);
    const to = join(root.dir, `${app}-client.ts`);
    const run = await pickle(['client', '--from', join(dir, 'contract.json'), '--to', to]);
    expect(run.code).toBe(0);
    const calls = ((await Bun.file(join(dir, 'contract.json')).json()) as { calls: unknown[] }).calls.length;
    expect(run.out).toBe(`wrote ${to}: ${String(calls)} call${calls === 1 ? '' : 's'}\n`);
    expect(await Bun.file(to).text()).toBe(committed);
  });

  test('pickle client refuses a contract it cannot read, and writes nothing', async () => {
    const from = join(root.dir, 'old-contract.json');
    await Bun.write(from, JSON.stringify({ service: 'hello', money: 'whole cents', routes: [] }));
    const to = join(root.dir, 'old-client.ts');
    const run = await pickle(['client', '--from', from, '--to', to]);
    expect(run.code).toBe(1);
    expect(run.out).toBe(`pickle: ${from} is not a contract pickle can read: the contract has no records or calls; build the service again with this pickle, which writes them\n`);
    expect(await Bun.file(to).exists()).toBe(false);
  });

  test("a library's build writes no client, and pickle client refuses its contract", async () => {
    expect(await Bun.file(join(library, 'src', 'client', 'index.ts')).exists()).toBe(false);
    const from = join(library, 'contract.json');
    const to = join(root.dir, 'notes-client.ts');
    const run = await pickle(['client', '--from', from, '--to', to]);
    expect(run.code).toBe(1);
    expect(run.out).toBe(`pickle: ${from} is a library's contract; a library is imported, not called, so it has no client\n`);
    expect(await Bun.file(to).exists()).toBe(false);
  });
});

describe('team-tracker, through its client', () => {
  test('a project is created, read back and listed, typed as the shape says', async () => {
    const ada = teamTracker('ada');
    const made = value(await ada.projects.create({ name: 'Launch' }));
    expect(made.status).toBe('active');
    expect(value(await ada.projects.get(made.id))).toEqual(made);
    // @ts-expect-error: a project's name is text, so the client refuses a number before the service does
    expect(failure(await ada.projects.create({ name: 7 }))).toEqual({ status: 400, error: 'invalid-request' });
    // @ts-expect-error: an id is a number
    expect(failure(await ada.projects.get('one'))).toEqual({ status: 400, error: 'invalid-request' });
    expect(failure(await ada.projects.get(999_999))).toEqual({ status: 404, error: 'not-found' });
  });

  test('a list comes in pages, each with the after that reads the next', async () => {
    const ada = teamTracker('ada');
    const names = ['Alpha', 'Beta', 'Gamma'].map((n) => `${n} ${tag}`);
    for (const name of names) {
      value(await ada.projects.create({ name }));
    }
    const seen: string[] = [];
    let page = value(await ada.projects.list({ limit: 2 }));
    expect(page.items).toHaveLength(2);
    for (;;) {
      seen.push(...page.items.map((p) => p.name));
      if (page.next === null) {
        break;
      }
      page = value(await ada.projects.list({ limit: 2, after: page.next }));
    }
    expect(seen.filter((n) => n.endsWith(tag))).toEqual(names);
    expect(value(await ada.projects.list()).items.length).toBe(seen.length);
  });

  test("a task links a project and a member, and a list keeps only the tasks of the link it is given", async () => {
    const ada = teamTracker('ada');
    const one = value(await ada.projects.create({ name: 'One' }));
    const two = value(await ada.projects.create({ name: 'Two' }));
    const grace = value(await ada.members.create({ name: 'Grace' }));
    const first = value(await ada.tasks.create({ project: one.id, title: 'Plan', assignee: grace.id }));
    value(await ada.tasks.create({ project: two.id, title: 'Ship', assignee: grace.id }));
    expect(first).toMatchObject({ project: one.id, assignee: grace.id, status: 'todo' });
    expect(value(await ada.tasks.list({ project: one.id })).items.map((t) => t.title)).toEqual(['Plan']);
    expect(failure(await ada.tasks.create({ project: 999_999, title: 'Lost', assignee: grace.id }))).toEqual({ status: 422, error: 'link-not-found' });
  });

  test('a machine field moves only as its machine allows, to a state the client names', async () => {
    const ada = teamTracker('ada');
    const p = value(await ada.projects.create({ name: 'Moves' }));
    const m = value(await ada.members.create({ name: 'Mo' }));
    const t = value(await ada.tasks.create({ project: p.id, title: 'Move me', assignee: m.id }));
    expect(failure(await ada.tasks.moveStatus(t.id, { to: 'done' }))).toEqual({ status: 409, error: 'transition-not-allowed' });
    expect(value(await ada.tasks.moveStatus(t.id, { to: 'doing' })).status).toBe('doing');
    // @ts-expect-error: finished is not one of the states of a task's status
    expect(failure(await ada.tasks.moveStatus(t.id, { to: 'finished' })).status).toBe(400);
    // @ts-expect-error: no route moves a project's status: only archive and reopen do
    expect(ada.projects.moveStatus).toBeUndefined();
  });

  test("an operation answers with its record, or refuses with a reason typed as one of the operation's own", async () => {
    const ada = teamTracker('ada');
    const p = value(await ada.projects.create({ name: 'Done with' }));
    expect(value(await ada.projects.archive(p.id)).project.status).toBe('archived');
    const again = await ada.projects.archive(p.id);
    if (again.ok) {
      throw new Error('archiving twice was taken');
    }
    expect(again.reason).toBe('alreadyArchived');
    // @ts-expect-error: notArchived is reopen's reason, not archive's
    expect(again.reason === 'notArchived').toBe(false);
    // @ts-expect-error: a reply has a value only when the service took it
    expect(again.value).toBeUndefined();
    expect(value(await ada.projects.reopen(p.id)).project.status).toBe('active');
  });

  test('a call sends the token for the caller, who needs the roles the route needs', async () => {
    expect(failure(await teamTracker('bo').projects.create({ name: 'Not mine' }))).toEqual({ status: 403, error: 'forbidden' });
    expect(failure(await teamTracker('cy').projects.create({ name: 'Nobody' }))).toEqual({ status: 403, error: 'forbidden' });
    expect(failure(await teamTracker(null).projects.list())).toEqual({ status: 401, error: 'unauthenticated' });
    expect(value(await teamTracker('bo').members.list()).items.length).toBeGreaterThan(0);
  });
});

describe('lending, through its client', () => {
  const lending = (): ReturnType<typeof lendingClient> => lendingClient({ url: running('lending').url, token: () => Promise.resolve(tokens.ada) });

  test("a field that may be left out takes its default, and one that may hold null holds null", async () => {
    const ada = lending();
    expect(value(await ada.members.create({ name: 'Ada' })).email).toBeNull();
    expect(value(await ada.members.create({ name: 'Bo', email: 'bo@example.com' })).email).toBe('bo@example.com');
    expect(value(await ada.tools.create({ name: 'Drill' })).deposit).toBe(0);
    // @ts-expect-error: a member needs a name
    expect(failure(await ada.members.create({ email: null })).status).toBe(400);
  });

  test('a loan is given back once, with its late fee, and refused the second time', async () => {
    const ada = lending();
    const member = value(await ada.members.create({ name: 'Cy' }));
    const tool = value(await ada.tools.create({ name: 'Saw', deposit: 500 }));
    const loan = value(await ada.loans.create({ member: member.id, tool: tool.id, days: 7 }));
    expect(loan).toMatchObject({ status: 'out', lateFee: 0 });
    // @ts-expect-error: only giving a loan back moves its status
    expect(ada.loans.moveStatus).toBeUndefined();
    const back = value(await ada.loans.giveBack(loan.id, { daysKept: 7 }));
    expect(back.loan.status).toBe('returned');
    expect(failure(await ada.loans.giveBack(loan.id, { daysKept: 7 }))).toEqual({ status: 422, error: 'refused', reason: 'alreadyReturned' });
  });
});

describe('hello, through its client', () => {
  test('a public call sends no token, and the client asks for none, to the path the contract names', async () => {
    let asked = 0;
    const sent: string[] = [];
    const urls: string[] = [];
    const record: ClientFetch = async (url, init) => {
      sent.push(Object.keys(init.headers).join(','));
      urls.push(url);
      return fetch(url, init);
    };
    const hello = helloClient({
      url: `${running('hello').url}/`,
      token: () => {
        asked += 1;
        return 'never-sent';
      },
      fetch: record,
    });
    expect(value(await hello.operations.greet({ name: 'Ada' })).message).toContain('Ada');
    expect(asked).toBe(0);
    expect(sent).toEqual(['accept,content-type']);
    // The url was given with a slash at its end, which the client drops: hello's server would also take a doubled slash, a gateway may not.
    expect(urls).toEqual([`${running('hello').url}/operations/greet`]);
  });
});

describe('a call never throws', () => {
  test('a service that cannot be reached answers status 0 and unreachable', async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response('') });
    const url = `http://127.0.0.1:${closed.port}`;
    await closed.stop(true);
    expect(failure(await helloClient({ url }).operations.greet({ name: 'Ada' }))).toEqual({ status: 0, error: 'unreachable' });
  });

  test('a token that cannot be had answers unreachable, before anything is sent', async () => {
    let sent = 0;
    const tt = teamTrackerClient({
      url: running('team-tracker').url,
      token: () => Promise.reject(new Error('signed out')),
      fetch: (url, init) => {
        sent += 1;
        return fetch(url, init);
      },
    });
    const reply = await tt.projects.list();
    expect(failure(reply)).toEqual({ status: 0, error: 'unreachable' });
    expect(reply.ok ? null : reply.body).toBe('signed out');
    expect(sent).toBe(0);
  });

  test('a reply the service would not write answers unexpected-reply, with its text', async () => {
    const html: ClientFetch = () => Promise.resolve(new Response('<html>gateway</html>', { status: 200 }));
    const reply = await helloClient({ url: 'http://example.invalid', fetch: html }).operations.greet({ name: 'Ada' });
    expect(failure(reply)).toEqual({ status: 200, error: 'unexpected-reply' });
    expect(reply.ok ? null : reply.body).toBe('<html>gateway</html>');
  });
});

/** A fetch that answers every request with this JSON, as a service, a proxy or a stale build might. */
function answering(body: unknown, status = 200): ClientFetch {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe('a reply is checked against what the call gives back', () => {
  const task: Task = { id: 1, project: 2, title: 'Ship it', assignee: 3, status: 'todo' };
  const unexpected = { status: 200, error: 'unexpected-reply' };
  const tt = (body: unknown, status = 200): TeamTracker => teamTrackerClient({ url: 'http://example.invalid', fetch: answering(body, status) });

  test('a record of its types is given back, with fields the client does not know let through', async () => {
    expect(value(await tt(task).tasks.get(1))).toEqual(task);
    const later: unknown = value(await tt({ ...task, due: '2027-01-04' }).tasks.get(1));
    expect(later).toEqual({ ...task, due: '2027-01-04' });
  });

  test('a field of another type, a state its machine does not have, or a missing field answers unexpected-reply, with the body', async () => {
    const { assignee: _left, ...missing } = task;
    const wrong = [{ ...task, project: '2' }, { ...task, assignee: 1.5 }, { ...task, status: 'lost' }, { ...task, title: null }, missing, [task], null, 'Ship it'];
    for (const body of wrong) {
      const reply = await tt(body).tasks.get(1);
      expect(failure(reply)).toEqual(unexpected);
      expect(reply.ok ? null : reply.body).toEqual(body);
    }
  });

  test('a page is checked item by item, and its next is a whole number or null', async () => {
    expect(value(await tt({ items: [task, { ...task, id: 2 }], next: 2 }).tasks.list()).next).toBe(2);
    expect(value(await tt({ items: [], next: null }).tasks.list()).items).toEqual([]);
    for (const body of [{ items: [task, { ...task, id: 'two' }], next: null }, { items: [task], next: '1' }, { items: task, next: null }, { next: null }, { items: [task] }]) {
      expect(failure(await tt(body).tasks.list())).toEqual(unexpected);
    }
  });

  test("an operation's fields are checked, and the record among them", async () => {
    expect(value(await tt({ task }).tasks.assign(1, { member: 3 })).task).toEqual(task);
    expect(failure(await tt({ task: { ...task, status: 'lost' } }).tasks.assign(1, { member: 3 }))).toEqual(unexpected);
    expect(failure(await tt({}).tasks.assign(1, { member: 3 }))).toEqual(unexpected);
    expect(value(await helloClient({ url: 'http://example.invalid', fetch: answering({ message: 'Hello, Ada!' }) }).operations.greet({ name: 'Ada' })).message).toBe('Hello, Ada!');
    expect(failure(await helloClient({ url: 'http://example.invalid', fetch: answering({ message: 7 }) }).operations.greet({ name: 'Ada' }))).toEqual(unexpected);
  });

  test('null is let through only where a field may hold it, and money is whole cents', async () => {
    const lending = (body: unknown): ReturnType<typeof lendingClient> => lendingClient({ url: 'http://example.invalid', fetch: answering(body) });
    expect(value(await lending({ id: 1, name: 'Ada', email: null }).members.get(1)).email).toBeNull();
    expect(failure(await lending({ id: 1, name: null, email: null }).members.get(1))).toEqual(unexpected);
    expect(value(await lending({ id: 1, name: 'Saw', deposit: 1250 }).tools.get(1)).deposit).toBe(1250);
    expect(failure(await lending({ id: 1, name: 'Saw', deposit: 12.5 }).tools.get(1))).toEqual(unexpected);
  });

  test('a reply with another status is not checked against the value: its error is the one the service named', async () => {
    expect(failure(await tt({ error: 'not-found' }, 404).tasks.get(1))).toEqual({ status: 404, error: 'not-found' });
    expect(failure(await tt({ error: 'refused', reason: 'taskDone' }, 422).tasks.assign(1, { member: 3 }))).toEqual({ status: 422, error: 'refused', reason: 'taskDone' });
  });
});
