// Acceptance tests for the three jobs of examples/todo, on Postgres: the digest made every minute,
// the nightly archive, and the notice made each time a todo becomes done. Like
// todo-acceptance.test.ts, they are written by hand from what the shape and feature files mean, not
// from the code pickle generated: they start the release build against a database of their own,
// use it as a client and from its command line, and read what it keeps straight from Postgres.
// They need PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts` sets for `bun run check`.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { Service } from '../src/index.ts';
import { REPO, client, releaseBuild, runApp, scratch, serve } from '../src/index.ts';

const TOKEN = 'jobs-token';
const MAX_TEXT = 10_000;
/** A notice holds at most this many characters of a title, each Unicode code point one character. */
const NOTICE_CHARACTERS = 100;
const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `todo_jobs_${crypto.randomUUID().replaceAll('-', '')}`;

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let url = '';
let db: SQL;
let first: Service | undefined;
let second: Service | undefined;
const env = (): Record<string, string> => ({ PICKLE_DATABASE_URL: url, PICKLE_API_TOKENS: `someone=${TOKEN}` });
const running = (service: Service | undefined): Service => {
  if (service === undefined) {
    throw new Error('The service is not running.');
  }
  return service;
};
const call = client(() => running(first), TOKEN);
const callSecond = client(() => running(second), TOKEN);

interface Counts {
  readonly open: number;
  readonly done: number;
  readonly archived: number;
}

interface Stored {
  readonly id: number;
  readonly title: string;
  readonly status: string;
}

async function number(query: string, values: readonly unknown[] = []): Promise<number> {
  const [row] = await db.unsafe<{ n: string | null }[]>(query, [...values]);
  return Number(row?.n ?? 0);
}

/** How many todos Postgres holds in each status, counted without the service. */
async function statusCounts(): Promise<Counts> {
  const rows = await db.unsafe<{ status: string; n: string }[]>('SELECT status, count(*)::text AS n FROM todo GROUP BY status');
  const of = (status: string): number => Number(rows.find((row) => row.status === status)?.n ?? 0);
  return { open: of('open'), done: of('done'), archived: of('archived') };
}

async function todos(): Promise<readonly Stored[]> {
  const rows = await db.unsafe<{ id: string; title: string; status: string }[]>('SELECT id::text AS id, title, status FROM todo ORDER BY id');
  return rows.map((row) => ({ id: Number(row.id), title: row.title, status: row.status }));
}

/** Writes a todo straight into Postgres, as another program sharing the database might. */
async function insertTodo(title: string, status: string): Promise<number> {
  return number('INSERT INTO todo (title, status) VALUES ($1, $2) RETURNING id::text AS n', [title, status]);
}

async function insertMessage(record: number): Promise<number> {
  return number("INSERT INTO pickle_message (job, record, state, attempts, error) VALUES ('announce-done', $1, 'pending', 0, '') RETURNING id::text AS n", [record]);
}

async function notices(): Promise<readonly string[]> {
  const rows = await db.unsafe<{ message: string }[]>('SELECT message FROM notice ORDER BY id');
  return rows.map((row) => row.message);
}

async function create(title: string, as = call): Promise<number> {
  const reply = await as('POST', '/todos', { title });
  expect(reply.status).toBe(201);
  const body = reply.body;
  if (typeof body !== 'object' || body === null || !('id' in body) || typeof body.id !== 'number') {
    throw new Error(`Not a todo: ${JSON.stringify(body)}`);
  }
  return body.id;
}

async function move(id: number, to: string, as = call): Promise<number> {
  return (await as('POST', `/todos/${String(id)}/status`, { to })).status;
}

interface JobRun {
  readonly code: number;
  readonly result: unknown;
}

async function runJob(name: string): Promise<JobRun> {
  const run = await runApp(app, ['run', name], env());
  return { code: run.code, result: run.out.trim() === '' ? null : JSON.parse(run.out) };
}

/** Polls `probe` until it gives a value, for up to `ms`. */
async function waitFor<T>(what: string, probe: () => Promise<T | undefined>, ms = 10_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`Gave up waiting for ${what}.`);
    }
    await Bun.sleep(100);
  }
}

/** Waits until no message waits in the queue, then a little longer, so any late notice shows. */
async function queueSettles(): Promise<void> {
  await waitFor('the queue to empty', async () => ((await number("SELECT count(*)::text AS n FROM pickle_message WHERE state = 'pending'")) === 0 ? true : undefined));
  await Bun.sleep(500);
}

/** The notice made after `before` notices: waits for exactly one more, and gives its message. */
async function nextNotice(before: number): Promise<string> {
  const all = await waitFor(`notice ${String(before + 1)}`, async () => {
    const now = await notices();
    return now.length > before ? now : undefined;
  });
  await queueSettles();
  expect(await notices()).toHaveLength(before + 1);
  return all[before] ?? '';
}

const noticeFor = (title: string): string => `Done: ${Array.from(title).slice(0, NOTICE_CHARACTERS).join('')}`;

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
  db = new SQL({ url, max: 2 });
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'todo'), join(root.dir, 'todo'));
}, 180_000);

afterAll(async () => {
  await first?.stop();
  await second?.stop();
  await db.close();
  const admin = new SQL(server);
  await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.close();
  await root.cleanup();
});

describe('the command line', () => {
  test('lists the three jobs, with when each runs', async () => {
    const help = await runApp(app, ['help'], env());
    expect(help.out).toContain('Jobs:\n');
    expect(help.out).toContain('archive-finished');
    expect(help.out).toContain('at "0 3 * * *": Runs archive on every Todo.');
    expect(help.out).toContain('count-todos');
    expect(help.out).toContain('at "* * * * *": Makes a Digest by running tally for every Todo.');
    expect(help.out).toContain('announce-done');
    expect(help.out).toContain('from its queue: Makes a Notice by running announce for each Todo whose status becomes done.');
  });

  test('a job that runs when a todo becomes done cannot be run by hand', async () => {
    const run = await runApp(app, ['run', 'announce-done'], env());
    expect(run.code).toBe(2);
    expect(run.out + run.err).toContain('announce-done runs from its queue while the service serves; it cannot be run by hand.');
  });
});

describe('count-todos makes a digest of the todos', () => {
  test('a run on an empty database makes the tables and no digest', async () => {
    expect(await runJob('count-todos')).toEqual({ code: 0, result: { records: 0, used: 0, created: null } });
    expect(await number('SELECT count(*)::text AS n FROM digest')).toBe(0);
    expect(await number('SELECT count(*)::text AS n FROM todo')).toBe(0);
  });

  test('a run counts every todo, past the first hundred, into one stored digest', async () => {
    await db.unsafe("INSERT INTO todo (title, status) SELECT 'todo ' || g, (ARRAY['open', 'done', 'archived'])[g % 3 + 1] FROM generate_series(1, 230) AS g");
    await insertTodo('open again', 'open');
    const counts = await statusCounts();
    expect(counts).toEqual({ open: 77, done: 77, archived: 77 });
    const run = await runJob('count-todos');
    expect(run).toMatchObject({ code: 0, result: { records: 231, used: 231, created: counts } });
    const created = (run.result as { created: { id: number } }).created;
    const [stored] = await db.unsafe<{ open: string; done: string; archived: string }[]>(
      'SELECT open::text, done::text, archived::text FROM digest WHERE id = $1',
      [created.id],
    );
    expect({ open: Number(stored?.open), done: Number(stored?.done), archived: Number(stored?.archived) }).toEqual(counts);
  });

  test('two copies of the service make one digest each minute between them', async () => {
    first = await serve(app, env());
    second = await serve(app, env());
    // Keep clear of a minute that is about to turn: the copies must both be up before it does.
    const untilTurn = 60_000 - (Date.now() % 60_000);
    if (untilTurn < 3_000) {
      await Bun.sleep(untilTurn + 3_000);
    }
    const turn = Math.ceil(Date.now() / 60_000) * 60_000;
    const before = await number('SELECT coalesce(max(id), 0)::text AS n FROM digest');
    const counts = await statusCounts();
    await Bun.sleep(turn + 5_000 - Date.now());
    const made = await db.unsafe<{ open: string; done: string; archived: string }[]>(
      'SELECT open::text, done::text, archived::text FROM digest WHERE id > $1 ORDER BY id',
      [before],
    );
    expect(made.map((d) => ({ open: Number(d.open), done: Number(d.done), archived: Number(d.archived) }))).toEqual([counts]);
    const claims = await db.unsafe<{ slot: string }[]>("SELECT slot::text AS slot FROM pickle_job WHERE name = 'count-todos'");
    expect(claims.map((c) => Number(c.slot))).toEqual([turn]);
  }, 90_000);
});

describe('archive-finished archives the done todos', () => {
  test('a run archives every done todo, past the first hundred, keeps their titles, and changes nothing else', async () => {
    const before = await todos();
    const done = before.filter((t) => t.status === 'done').length;
    expect(done).toBeGreaterThan(0);
    expect(await runJob('archive-finished')).toEqual({ code: 0, result: { records: before.length, changed: done } });
    expect(await todos()).toEqual(before.map((t) => (t.status === 'done' ? { ...t, status: 'archived' } : t)));
  });

  test('a second run finds nothing left to archive', async () => {
    const before = await todos();
    expect(await runJob('archive-finished')).toEqual({ code: 0, result: { records: before.length, changed: 0 } });
    expect(await todos()).toEqual(before);
  });

  test('a stored todo the service cannot read fails the whole run, and keeps none of its changes', async () => {
    const done = await insertTodo('Finished first', 'done');
    const broken = await insertTodo('Broken', 'lost');
    const before = await todos();
    const run = await runJob('archive-finished');
    expect(run.code).toBe(1);
    expect(run.result).toEqual({ error: 'job-failed', message: 'Job archive-finished failed, and none of its changes were kept.' });
    expect(await todos()).toEqual(before);
    await db.unsafe("UPDATE todo SET status = 'open' WHERE id = $1", [broken]);
    expect(await runJob('archive-finished')).toMatchObject({ code: 0, result: { changed: 1 } });
    expect((await todos()).find((t) => t.id === done)?.status).toBe('archived');
  });
});

describe('announce-done makes a notice each time a todo becomes done', () => {
  test('a todo that becomes done gets a notice that says so', async () => {
    const before = (await notices()).length;
    const id = await create('Buy milk');
    expect(await move(id, 'done')).toBe(200);
    expect(await nextNotice(before)).toBe('Done: Buy milk');
  });

  test.each([
    ['an empty title', ''],
    ['a title of 100 characters', 'x'.repeat(100)],
    ['a title of 101 characters', 'x'.repeat(101)],
    ['a title of 101 emoji, none cut in two', '👍'.repeat(101)],
    ['letters, emoji and white space', '  Zoë 李 👋🏽\nline two '],
    ['quotes and code', `it's "quoted"; DROP TABLE notice; --`],
    ['the longest title a todo may have', 'y'.repeat(MAX_TEXT)],
  ])('%s', async (_case, title) => {
    const before = (await notices()).length;
    const id = await create(title);
    expect(await move(id, 'done')).toBe(200);
    expect(await nextNotice(before)).toBe(noticeFor(title));
  });

  test('only a move into done makes a notice', async () => {
    const before = (await notices()).length;
    const id = await create('Water plants');
    expect((await call('POST', `/todos/${String(id)}/rename`, { title: 'Water the plants' })).status).toBe(200);
    expect(await move(id, 'done')).toBe(200);
    expect((await call('POST', `/todos/${String(id)}/rename`, { title: 'Still done' })).status).toBe(200);
    expect(await move(id, 'open')).toBe(200);
    expect(await move(id, 'done')).toBe(200);
    expect(await move(id, 'archived')).toBe(200);
    expect(await move(id, 'open')).toBe(409);
    await queueSettles();
    expect((await notices()).slice(before)).toEqual(['Done: Water the plants', 'Done: Water the plants']);
  });

  test('two copies of the service make one notice for each move into done', async () => {
    const before = (await notices()).length;
    const contended = await create('Contended');
    const moves = await Promise.all(Array.from({ length: 10 }, (_, i) => move(contended, 'done', i % 2 === 0 ? call : callSecond)));
    expect(moves.sort()).toEqual([200, ...Array.from({ length: 9 }, () => 409)]);
    const titles = Array.from({ length: 20 }, (_, i) => `shared ${String(i)}`);
    const ids = await Promise.all(titles.map((title, i) => create(title, i % 2 === 0 ? call : callSecond)));
    const moved = await Promise.all(ids.map((id, i) => move(id, 'done', i % 2 === 0 ? callSecond : call)));
    expect(moved.every((status) => status === 200)).toBe(true);
    await waitFor('21 notices', async () => ((await notices()).length >= before + 21 ? true : undefined));
    await queueSettles();
    const made = (await notices()).slice(before);
    expect([...made].sort()).toEqual(['Done: Contended', ...titles.map((t) => `Done: ${t}`)].sort());
  });

  test('a message whose todo cannot be read is tried five times, then kept as failed', async () => {
    const before = (await notices()).length;
    const broken = await insertTodo('Unreadable', 'lost');
    const message = await insertMessage(broken);
    const failed = await waitFor('the message to fail', async () => {
      const [row] = await db.unsafe<{ state: string; attempts: string; error: string }[]>(
        "SELECT state, attempts::text AS attempts, error FROM pickle_message WHERE id = $1 AND state = 'failed'",
        [message],
      );
      return row;
    });
    expect(failed.attempts).toBe('5');
    expect(JSON.parse(failed.error)).toMatchObject({ reason: 'stored-record-invalid', table: 'todo' });
    await db.unsafe("UPDATE todo SET status = 'open' WHERE id = $1", [broken]);
    await Bun.sleep(1_000);
    expect(await number("SELECT count(*)::text AS n FROM pickle_message WHERE id = $1 AND state = 'failed' AND attempts = 5", [message])).toBe(1);
    expect(await notices()).toHaveLength(before);
  });

  test('a message whose todo is gone is dropped, with no notice', async () => {
    const before = (await notices()).length;
    const message = await insertMessage(999_999_999);
    await waitFor('the message to go', async () => ((await number('SELECT count(*)::text AS n FROM pickle_message WHERE id = $1', [message])) === 0 ? true : undefined));
    expect(await notices()).toHaveLength(before);
  });

  test('a message left waiting while the service was stopped is worked when it starts again', async () => {
    await running(first).stop();
    await running(second).stop();
    first = undefined;
    second = undefined;
    const before = (await notices()).length;
    const left = await insertTodo('Left behind', 'done');
    await insertMessage(left);
    first = await serve(app, env());
    expect(await nextNotice(before)).toBe('Done: Left behind');
  }, 30_000);
});
