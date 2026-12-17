// Acceptance tests for examples/todo on Postgres. They are written by hand from what its feature and
// shape files mean, not from the code pickle generated, and they never use the model-written steps:
// they start the release build against a database of their own, use it over HTTP as a client
// would, and read the rows it keeps straight from Postgres. They need PICKLE_TEST_POSTGRES_URL,
// which `bun tools/with-postgres.ts` sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve } from '../src/index.ts';

const TOKEN = 'todo-token';
const MAX_TEXT = 10_000;
const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `todo_acceptance_${crypto.randomUUID().replaceAll('-', '')}`;

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let url = '';
let db: SQL;
let service: Service;
const env = (): Record<string, string> => ({ PICKLE_DATABASE_URL: url, PICKLE_API_TOKENS: `someone=${TOKEN}` });
const call = client(() => service, TOKEN);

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
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'todo'), join(root.dir, 'todo'));
  service = await serve(app, env());
}, 180_000);

afterAll(async () => {
  await service.stop();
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

  test('every route needs a valid token, and a refused call changes nothing', async () => {
    const todo = await create('Private');
    const routes: readonly (readonly [string, string, unknown])[] = [
      ['POST', '/todos', { title: 'x' }],
      ['GET', '/todos', undefined],
      ['GET', `/todos/${todo.id}`, undefined],
      ['POST', `/todos/${todo.id}/status`, { to: 'done' }],
      ['POST', `/todos/${todo.id}/rename`, { title: 'Public' }],
    ];
    for (const [method, path, body] of routes) {
      expect((await call(method, path, body, null)).status).toBe(401);
      expect((await call(method, path, body, 'wrong')).status).toBe(401);
    }
    expect(await stored(todo.id)).toEqual(todo);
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
    const other = client(() => second, TOKEN);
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
});
