// Acceptance tests for examples/todo on Postgres. They are written by hand from what its feature and
// shape files mean, not from the code pickle generated, and they never use the model-written steps:
// they start the release build against a database of their own, sign in through an identity
// provider on this machine, use the service over HTTP as a client would, and read the rows it keeps
// straight from Postgres. They need PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts`
// sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { IdentityProvider } from '../src/identity.ts';
import { identityProvider } from '../src/identity.ts';
import type { Call, Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve } from '../src/index.ts';

const AUDIENCE = 'todos-api';
const MAX_TEXT = 10_000;
const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `todo_acceptance_${crypto.randomUUID().replaceAll('-', '')}`;

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let url = '';
let db: SQL;
let service: Service;
let idp: IdentityProvider;
/** Ada and Bo, two people signed in through the identity provider; most tests act as Ada. */
let call: Call;
let asBo: Call;
const env = (): Record<string, string> => ({ PICKLE_DATABASE_URL: url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, TODOS_ENVIRONMENT: 'acceptance' });

interface Todo {
  readonly id: number;
  readonly title: string;
  readonly status: string;
}

function todoOf(body: unknown): Todo {
  const value = typeof body === 'object' && body !== null && 'todo' in body ? body.todo : body;
  if (typeof value !== 'object' || value === null || !('id' in value) || !('title' in value) || !('status' in value)) {
    throw new Error(`Not a todo: ${JSON.stringify(body)}`);
  }
  const { id, title, status } = value;
  if (typeof id !== 'number' || typeof title !== 'string' || typeof status !== 'string') {
    throw new Error(`Not a todo: ${JSON.stringify(body)}`);
  }
  return { id, title, status };
}

async function create(title: string): Promise<Todo> {
  const created = await call('POST', '/todos', { title });
  expect(created.status).toBe(201);
  return todoOf(created.body);
}

async function move(id: number, to: string): Promise<number> {
  return (await call('POST', `/todos/${id}/status`, { to })).status;
}

/** The row Postgres holds for a todo, read without the service. */
async function stored(id: number): Promise<Todo | undefined> {
  const rows: { id: string; title: string; status: string }[] = await db.unsafe('SELECT id::text AS id, title, status FROM todo WHERE id = $1', [id]);
  const [row] = rows;
  return row === undefined ? undefined : { id: Number(row.id), title: row.title, status: row.status };
}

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
  idp = await identityProvider(AUDIENCE);
  call = client(() => service, await idp.tokenFor('ada'));
  asBo = client(() => service, await idp.tokenFor('bo'));
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'todo'), join(root.dir, 'todo'));
  service = await serve(app, env());
}, 180_000);

afterAll(async () => {
  await service.stop();
  await idp.stop();
  await db.close();
  const admin = new SQL(server);
  await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.close();
  await root.cleanup();
});

describe('todos are kept in Postgres', () => {
  test('the service made its table on an empty database', async () => {
    const columns: { column_name: string; data_type: string }[] = await db.unsafe(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'todo' ORDER BY ordinal_position",
    );
    expect(columns.map((c) => [c.column_name, c.data_type])).toEqual([
      ['id', 'bigint'],
      ['title', 'text'],
      ['status', 'text'],
      ['owner', 'text'],
    ]);
  });

  test('a new todo is open, keeps its title as given, and is stored as the reply says', async () => {
    for (const title of ['Buy milk', '  padded  ', '', 'Zoë 李 👋🏽', 'line\nbreak', "it's \"quoted\"; DROP TABLE todo; --", 'x'.repeat(MAX_TEXT)]) {
      const todo = await create(title);
      expect(todo).toMatchObject({ title, status: 'open' });
      expect(await stored(todo.id)).toEqual(todo);
      expect((await call('GET', `/todos/${todo.id}`)).body).toEqual(todo);
    }
  });

  test('a title longer than a request may carry is refused, and nothing is stored', async () => {
    const [before] = await db.unsafe<{ n: string }[]>('SELECT count(*)::text AS n FROM todo');
    expect(await call('POST', '/todos', { title: 'x'.repeat(MAX_TEXT + 1) })).toMatchObject({ status: 400 });
    const [after] = await db.unsafe<{ n: string }[]>('SELECT count(*)::text AS n FROM todo');
    expect(after?.n).toBe(before?.n);
  });

  test('the list holds the todos made, in the order they were made', async () => {
    const made = [await create('first'), await create('second')];
    const listed = await call('GET', '/todos');
    expect(listed.status).toBe(200);
    const items: unknown = typeof listed.body === 'object' && listed.body !== null && 'items' in listed.body ? listed.body.items : [];
    const ids = Array.isArray(items) ? items.map((item: unknown) => todoOf(item).id) : [];
    expect(ids.filter((id) => made.some((t) => t.id === id))).toEqual(made.map((t) => t.id));
  });
});

describe('renaming an open todo gives it the new title, with the white space at both ends removed', () => {
  test.each([
    ['a new title', 'Buy oat milk'],
    ['spaces around it', '   Call Grace   '],
    ['tabs and line breaks around it', '\t\n Call Grace \r\n\t'],
    ['spaces inside it, which stay', 'Call   Grace  Hopper'],
    ['another script', '  李小龍 '],
    ['the longest title a request may carry', 'y'.repeat(MAX_TEXT)],
  ])('%s', async (_case, title) => {
    const todo = await create('Old title');
    const renamed = await call('POST', `/todos/${todo.id}/rename`, { title });
    expect(renamed).toEqual({ status: 200, body: { todo: { id: todo.id, title: title.trim(), status: 'open' } } });
    expect(await stored(todo.id)).toEqual({ id: todo.id, title: title.trim(), status: 'open' });
  });

  test('a title that is empty once trimmed leaves the title as it was', async () => {
    const todo = await create('Water plants');
    for (const title of ['', ' ', '\n\n', '\t \r\n ']) {
      expect(await call('POST', `/todos/${todo.id}/rename`, { title })).toEqual({ status: 200, body: { todo } });
    }
    expect(await stored(todo.id)).toEqual(todo);
  });
});

describe('a todo that is done or archived keeps its title when it is renamed', () => {
  test('done, archived, and open again', async () => {
    const todo = await create('File taxes');
    expect(await move(todo.id, 'done')).toBe(200);
    expect((await call('POST', `/todos/${todo.id}/rename`, { title: 'File taxes again' })).body).toEqual({ todo: { ...todo, status: 'done' } });
    expect(await move(todo.id, 'open')).toBe(200);
    expect((await call('POST', `/todos/${todo.id}/rename`, { title: 'File taxes again' })).body).toEqual({ todo: { ...todo, title: 'File taxes again' } });
    expect(await move(todo.id, 'done')).toBe(200);
    expect(await move(todo.id, 'archived')).toBe(200);
    expect((await call('POST', `/todos/${todo.id}/rename`, { title: 'New plan' })).body).toEqual({ todo: { ...todo, title: 'File taxes again', status: 'archived' } });
    expect(await stored(todo.id)).toEqual({ id: todo.id, title: 'File taxes again', status: 'archived' });
  });
});

describe('a todo moves open to done, done to open, and done to archived, and nowhere else', () => {
  test.each([
    [[], 'done', 200],
    [[], 'archived', 409],
    [[], 'open', 409],
    [['done'], 'open', 200],
    [['done'], 'archived', 200],
    [['done'], 'done', 409],
    [['done', 'archived'], 'open', 409],
    [['done', 'archived'], 'done', 409],
    [['done', 'archived'], 'archived', 409],
  ])('after %p, moving to %p replies %p', async (before, to, status) => {
    const todo = await create('Move me');
    for (const step of before) {
      expect(await move(todo.id, step)).toBe(200);
    }
    expect(await move(todo.id, to)).toBe(status);
    expect((await stored(todo.id))?.status).toBe(status === 200 ? to : (before.at(-1) ?? 'open'));
  });
});

describe('requests', () => {
  test('bad bodies are refused', async () => {
    const todo = await create('Keep me');
    for (const body of [{}, { title: 3 }, { title: null }, { title: 'x', status: 'done' }, [], 'not json']) {
      expect((await call('POST', '/todos', body)).status).toBe(400);
    }
    for (const body of [{}, { title: 3 }, { title: 'x', extra: 1 }]) {
      expect((await call('POST', `/todos/${todo.id}/rename`, body)).status).toBe(400);
    }
    expect((await call('POST', `/todos/${todo.id}/status`, { to: 'deleted' })).status).toBe(400);
    expect(await stored(todo.id)).toEqual(todo);
  });

  test('a todo that does not exist is not found', async () => {
    expect((await call('GET', '/todos/99999999')).status).toBe(404);
    expect((await call('POST', '/todos/99999999/rename', { title: 'x' })).status).toBe(404);
    expect((await call('POST', '/todos/99999999/status', { to: 'done' })).status).toBe(404);
    expect((await call('GET', '/todos/zero')).status).toBe(400);
  });

  test('every route needs a valid token from the identity provider, and a refused call changes nothing', async () => {
    const todo = await create('Private');
    const routes: readonly (readonly [string, string, unknown])[] = [
      ['POST', '/todos', { title: 'x' }],
      ['GET', '/todos', undefined],
      ['GET', `/todos/${todo.id}`, undefined],
      ['POST', `/todos/${todo.id}/status`, { to: 'done' }],
      ['POST', `/todos/${todo.id}/rename`, { title: 'Public' }],
    ];
    const refused = [
      null,
      'wrong',
      await idp.forgedFor('ada'),
      await idp.tokenFor('ada', { aud: 'another-api' }),
      await idp.tokenFor('ada', { iss: 'https://id.example.test' }),
      await idp.tokenFor('ada', { exp: Math.floor(Date.now() / 1000) - 3600 }),
      await idp.tokenFor(''),
    ];
    for (const [method, path, body] of routes) {
      for (const token of refused) {
        expect((await call(method, path, body, token)).status).toBe(401);
      }
    }
    expect(await stored(todo.id)).toEqual(todo);
  });
});

describe('each person sees and changes only their own todos', () => {
  test("Bo can neither see nor change Ada's todo, and it stays as Ada left it", async () => {
    const todo = await create("Ada's secret");
    expect((await asBo('GET', `/todos/${todo.id}`)).status).toBe(404);
    expect((await asBo('POST', `/todos/${todo.id}/rename`, { title: 'Mine now' })).status).toBe(404);
    expect((await asBo('POST', `/todos/${todo.id}/status`, { to: 'done' })).status).toBe(404);
    expect((await call('GET', `/todos/${todo.id}`)).body).toEqual(todo);
    expect(await stored(todo.id)).toEqual(todo);
  });

  test("each list holds its owner's todos and none of anyone else's", async () => {
    const ada = await create('Ada only');
    const created = await asBo('POST', '/todos', { title: 'Bo only' });
    expect(created.status).toBe(201);
    const bo = todoOf(created.body);
    const listed = async (as: Call): Promise<readonly number[]> => {
      const body = (await as('GET', '/todos')).body;
      const items: unknown = typeof body === 'object' && body !== null && 'items' in body ? body.items : [];
      return Array.isArray(items) ? items.map((item: unknown) => todoOf(item).id) : [];
    };
    const [adas, bos] = [await listed(call), await listed(asBo)];
    expect(adas).toContain(ada.id);
    expect(adas).not.toContain(bo.id);
    expect(bos).toEqual([bo.id]);
  });

  test('Postgres keeps who owns each todo beside it, and no reply shows it', async () => {
    const todo = await create('Whose is this?');
    const [row] = await db.unsafe<{ owner: string }[]>('SELECT owner FROM todo WHERE id = $1', [todo.id]);
    expect(row?.owner).toBe('ada');
    expect(Object.keys((await call('GET', `/todos/${todo.id}`)).body as object).sort()).toEqual(['id', 'status', 'title']);
    expect((await call('POST', '/todos', { title: 'Sneaky', owner: 'bo' })).status).toBe(400);
  });

  test("the database itself holds a connection acting for Bo to Bo's rows, whatever SQL it sends", async () => {
    const todo = await create('Guarded by the database');
    const asRole = new SQL({ url, max: 1 });
    try {
      const seen = await asRole.begin(async (tx) => {
        await tx.unsafe('SET LOCAL ROLE pickle_rls');
        await tx.unsafe("SELECT set_config('pickle.scope', 'owner', true), set_config('pickle.subject', 'bo', true)");
        const rows = await tx.unsafe<{ id: string }[]>('SELECT id::text AS id FROM todo WHERE id = $1', [todo.id]);
        const updated = await tx.unsafe<{ id: string }[]>("UPDATE todo SET title = 'taken' WHERE id = $1 RETURNING id::text AS id", [todo.id]);
        const deleted = await tx.unsafe<{ id: string }[]>('DELETE FROM todo WHERE id = $1 RETURNING id::text AS id', [todo.id]);
        // A refused statement aborts its transaction, so the insert runs in a savepoint of its own.
        let inserted = 'stored';
        try {
          await tx.savepoint(async (sp) => { await sp.unsafe("INSERT INTO todo (owner, title, status) VALUES ('ada', 'planted', 'open')"); });
        } catch (error) {
          inserted = error instanceof Error ? error.message : String(error);
        }
        return { rows: rows.length, updated: updated.length, deleted: deleted.length, inserted };
      });
      expect({ ...seen, inserted: seen.inserted.includes('row-level security') }).toEqual({ rows: 0, updated: 0, deleted: 0, inserted: true });
    } finally {
      await asRole.close();
    }
    expect(await stored(todo.id)).toEqual(todo);
  });
});

describe('a list is read a page at a time', () => {
  /** Cy, signed in only for these tests, so their list holds exactly the todos made here. */
  let asCy: Call;
  const made: number[] = [];

  interface Page {
    readonly ids: readonly number[];
    readonly next: number | null;
  }

  async function page(as: Call, query: string): Promise<Page> {
    const listed = await as('GET', `/todos${query}`);
    expect(listed.status).toBe(200);
    const body = listed.body;
    if (typeof body !== 'object' || body === null || !('items' in body) || !('next' in body) || !Array.isArray(body.items)) {
      throw new Error(`Not a page: ${JSON.stringify(body)}`);
    }
    const { items, next } = body;
    if (next !== null && typeof next !== 'number') {
      throw new Error(`Not a next: ${JSON.stringify(next)}`);
    }
    return { ids: items.map((item: unknown) => todoOf(item).id), next };
  }

  /** Every page from the first, following next, with `limit` on each when one is given. */
  async function everyPage(as: Call, limit: number | null): Promise<readonly Page[]> {
    const pages: Page[] = [];
    let after: number | null = null;
    do {
      const query = [limit === null ? [] : [`limit=${limit}`], after === null ? [] : [`after=${after}`]].flat().join('&');
      const got = await page(as, query.length === 0 ? '' : `?${query}`);
      pages.push(got);
      after = got.next;
    } while (after !== null && pages.length < 50);
    return pages;
  }

  beforeAll(async () => {
    asCy = client(() => service, await idp.tokenFor('cy'));
    for (let i = 0; i < 150; i += 1) {
      const created = await asCy('POST', '/todos', { title: `page ${i}` });
      expect(created.status).toBe(201);
      made.push(todoOf(created.body).id);
    }
  }, 60_000);

  test('pages of 40 hold every todo once, in the order they were made, and the last page says it is the last', async () => {
    const pages = await everyPage(asCy, 40);
    expect(pages.map((p) => p.ids.length)).toEqual([40, 40, 40, 30]);
    expect(pages.flatMap((p) => p.ids)).toEqual(made);
    expect(pages.map((p) => p.next)).toEqual([...[39, 79, 119].map((i) => made[i] ?? -1), null]);
  });

  test('without a limit a page holds 100, and next goes on from the hundredth', async () => {
    const first = await page(asCy, '');
    expect(first.ids).toEqual(made.slice(0, 100));
    expect(first.next).toBe(made[99] ?? -1);
    const second = await page(asCy, `?after=${first.next}`);
    expect(second).toEqual({ ids: made.slice(100), next: null });
  });

  test('a page of exactly the last records says it is the last; after the last id the page is empty', async () => {
    expect(await page(asCy, `?limit=50&after=${made[99]}`)).toEqual({ ids: made.slice(100), next: null });
    expect(await page(asCy, `?after=${made[149]}`)).toEqual({ ids: [], next: null });
    expect(await page(asCy, '?limit=1')).toEqual({ ids: made.slice(0, 1), next: made[0] ?? -1 });
  });

  test('a todo made while someone pages through is seen once, at the end', async () => {
    const first = await page(asCy, '?limit=100');
    const late = await create('made while paging');
    const created = await asCy('POST', '/todos', { title: 'late' });
    const lateCy = todoOf(created.body).id;
    const rest = await page(asCy, `?after=${first.next}`);
    expect(rest).toEqual({ ids: [...made.slice(100), lateCy], next: null });
    expect(rest.ids).not.toContain(late.id);
    made.push(lateCy);
  });

  test("paging never reaches anyone else's todos, wherever it starts", async () => {
    const bos = await everyPage(asBo, 100);
    expect(bos.flatMap((p) => p.ids).filter((id) => made.includes(id))).toEqual([]);
    expect((await page(asBo, `?after=${(made[0] ?? 1) - 1}&limit=100`)).ids.filter((id) => made.includes(id))).toEqual([]);
  });

  test.each([
    ['?limit=0', '"limit" must be a whole number from 1 to 100.'],
    ['?limit=101', '"limit" must be a whole number from 1 to 100.'],
    ['?limit=1.5', '"limit" must be a whole number from 1 to 100.'],
    ['?after=-1', '"after" must be a whole number from 0 to 999999999999999.'],
    ['?after=', '"after" must be a whole number from 0 to 999999999999999.'],
    ['?page=2', '"page" is not a query parameter here; expected only: limit, after.'],
    ['?limit=1&limit=2', '"limit" is given more than once.'],
  ])('%s answers 400 and names the problem', async (query, problem) => {
    expect(await asCy('GET', `/todos${query}`)).toMatchObject({ status: 400, body: { error: 'invalid-request', problems: [problem] } });
  });
});

describe("the service logs through the project's own logger", () => {
  test('every line is in its format, a refused sign-in says why, and no token is ever written', async () => {
    const token = await idp.tokenFor('ada', { aud: 'another-api' });
    expect((await call('GET', '/todos', undefined, token)).status).toBe(401);
    await Bun.sleep(200);
    const lines = service.log().split('\n').filter((line) => line.length > 0).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(Object.keys(line).sort()).toEqual(['@timestamp', 'log.level', 'message', 'pickle', 'service']);
      expect(line['service']).toEqual({ name: 'todos', environment: 'acceptance' });
    }
    const refusals = lines.filter((line) => line['message'] === 'sign-in-refused').map((line) => [line['log.level'], line['pickle']]);
    expect(refusals).toContainEqual(['info', { reason: 'audience' }]);
    expect(service.log()).not.toContain(token.split('.')[2] ?? token);
  });
});

describe('the database is the only state', () => {
  test('todos outlive a restart of the service', async () => {
    const kept = await create('Survive a restart');
    await call('POST', `/todos/${kept.id}/rename`, { title: ' Survived ' });
    expect(await move(kept.id, 'done')).toBe(200);
    await service.stop();
    service = await serve(app, env());
    expect((await call('GET', `/todos/${kept.id}`)).body).toEqual({ id: kept.id, title: 'Survived', status: 'done' });
    expect(await move(kept.id, 'archived')).toBe(200);
  }, 30_000);

  test('two copies of the service on one database share it, and lose no change', async () => {
    const second = await serve(app, env());
    const other = client(() => second, await idp.tokenFor('ada'));
    try {
      const made = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? call : other)('POST', '/todos', { title: `todo ${String(i)}` })));
      const ids = made.map((reply) => todoOf(reply.body).id);
      expect(new Set(ids).size).toBe(20);
      const todo = await create('Contended');
      const moves = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? call : other)('POST', `/todos/${todo.id}/status`, { to: 'done' })));
      expect(moves.map((reply) => reply.status).sort()).toEqual([200, ...Array.from({ length: 9 }, () => 409)]);
      expect((await other('GET', `/todos/${todo.id}`)).body).toEqual({ ...todo, status: 'done' });
      expect(await stored(todo.id)).toEqual({ ...todo, status: 'done' });
    } finally {
      await second.stop();
    }
  }, 30_000);

  test('a renamed field stops the service until its values are moved, or a person says they may stay behind', async () => {
    const kept = await create('Not left behind');
    await service.stop();
    const refusedWith = async (more: Record<string, string>): Promise<string> => {
      try {
        await (await serve(app, { ...env(), ...more })).stop();
        return 'started';
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    };
    // What this version finds when the one before it called the field "heading".
    await db.unsafe('ALTER TABLE todo RENAME COLUMN title TO heading');
    const refused = await refusedWith({});
    expect(refused).toContain('migrate-failed');
    expect(refused).toContain('the table todo holds heading (new there: title)');
    expect(refused).toContain('PICKLE_LEAVE_COLUMNS=todo.heading');
    expect(await refusedWith({ PICKLE_LEAVE_COLUMNS: 'todo.other' })).toContain('the table todo holds heading');
    const columns: { column_name: string }[] = await db.unsafe("SELECT column_name FROM information_schema.columns WHERE table_name = 'todo' ORDER BY ordinal_position");
    expect(columns.map((c) => c.column_name)).toEqual(['id', 'heading', 'status', 'owner']);

    // Moved: the column takes the field's new name, and every value is there.
    await db.unsafe('ALTER TABLE todo RENAME COLUMN heading TO title');
    service = await serve(app, env());
    expect((await call('GET', `/todos/${kept.id}`)).body).toEqual(kept);

    // Left behind: a person says so, and the old values stay in the database, out of the service's sight.
    await service.stop();
    await db.unsafe("ALTER TABLE todo ADD COLUMN colour text NOT NULL DEFAULT 'red'");
    expect(await refusedWith({})).toContain('the table todo holds colour.');
    service = await serve(app, { ...env(), PICKLE_LEAVE_COLUMNS: 'todo.colour' });
    expect((await call('GET', `/todos/${kept.id}`)).body).toEqual(kept);
    expect(await db.unsafe('SELECT colour FROM todo WHERE id = $1', [kept.id])).toEqual([{ colour: 'red' }]);
    await db.unsafe('ALTER TABLE todo DROP COLUMN colour');
  }, 60_000);
});
