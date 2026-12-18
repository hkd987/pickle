// Acceptance tests for examples/team-tracker on Postgres: projects, members, tasks and comments that
// link to each other, roles that decide who may start a project or move a task, members kept in a
// staff table the people team made before the service existed, and a limit of three open tasks for
// each member. They are
// written by hand from what its feature and shape files mean, not from the code pickle generated,
// and they never use the model-written steps: they start the release build against a database of
// their own, sign callers in with roles through an identity provider on this machine, use the
// service over HTTP as a client would, and read the rows it keeps straight from Postgres. They need
// PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts` sets (and `bun run check` uses).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { join } from 'node:path';
import type { IdentityProvider } from '../src/identity.ts';
import { identityProvider } from '../src/identity.ts';
import type { Call, Reply, Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve } from '../src/index.ts';

const AUDIENCE = 'team-tracker-api';
/** The claim the service is told to read roles from; identity providers name it differently. */
const ROLES_CLAIM = 'groups';
const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const database = `team_tracker_acceptance_${crypto.randomUUID().replaceAll('-', '')}`;

/**
 * The staff table as the people team keeps it, before the service first starts: a serial id, the
 * full name the service calls a member's name, and columns the service never names.
 */
const STAFF_TABLE = `CREATE TABLE staff (
  id serial PRIMARY KEY,
  full_name text NOT NULL,
  email text,
  department text NOT NULL DEFAULT 'engineering',
  hired_on date NOT NULL DEFAULT current_date
)`;
const STAFF_COLUMNS = ['id', 'full_name', 'email', 'department', 'hired_on'];

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let url = '';
let db: SQL;
let service: Service;
let idp: IdentityProvider;
let call: Call;
/** Tokens for callers who hold some roles, or none. ada, whom `call` signs in as, is a lead and a member. */
let asMember = '';
let asNobody = '';

type Fields = Readonly<Record<string, string | number>>;
/** A record as the service replies with it: its id and its fields. */
type Stored = Fields & { readonly id: number };

function recordOf(body: unknown): Stored {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('id' in body) || typeof body.id !== 'number') {
    throw new Error(`Not a record: ${JSON.stringify(body)}`);
  }
  const fields = Object.entries(body).filter((entry): entry is [string, string | number] => typeof entry[1] === 'string' || typeof entry[1] === 'number');
  return { ...Object.fromEntries(fields), id: body.id };
}

/** Creates a record through the service and returns it as the reply gives it. */
async function make(collection: string, fields: Fields): Promise<Stored> {
  const created = await call('POST', `/${collection}`, fields);
  expect(created.status).toBe(201);
  return recordOf(created.body);
}

const project = (name: string): Promise<Stored> => make('projects', { name });
const member = (name: string): Promise<Stored> => make('members', { name });
const task = (inProject: Stored, title: string, assignee: Stored): Promise<Stored> => make('tasks', { project: inProject.id, title, assignee: assignee.id });
const comment = (on: Stored, author: Stored, message: string): Promise<Stored> => make('comments', { task: on.id, author: author.id, message });

/** The row Postgres holds, read without the service, as JSON: each bigint column is a number. */
async function stored(table: string, id: number): Promise<unknown> {
  const rows: { row: unknown }[] = await db.unsafe(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
  return rows[0]?.row;
}

async function count(table: string): Promise<number> {
  const [row] = await db.unsafe<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
  return Number(row?.n ?? -1);
}

/** Moves a task's status through its machine, one transition at a time. */
async function moveStatus(on: Stored, ...to: readonly string[]): Promise<void> {
  for (const state of to) {
    expect((await call('POST', `/tasks/${on.id}/status`, { to: state })).status).toBe(200);
  }
}

/** A task already done: it no longer counts toward its member's three open tasks. */
async function finished(inProject: Stored, title: string, assignee: Stored): Promise<Stored> {
  const made = await task(inProject, title, assignee);
  await moveStatus(made, 'doing', 'done');
  return { ...made, status: 'done' };
}

/** The operation's rules said no, for this reason: 422, and the reason the shape lists. */
function refused(reply: Reply, reason: string): void {
  expect(reply.status).toBe(422);
  expect(reply.body).toEqual({ error: 'refused', reason });
}

function linkNotFound(reply: Reply, field: string, entity: string, id: number): void {
  expect(reply.status).toBe(422);
  expect(reply.body).toEqual({ error: 'link-not-found', field, entity, id, message: `No ${entity} has id ${id}.` });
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
  await db.unsafe(STAFF_TABLE);
  await db.unsafe("INSERT INTO staff (full_name, email, department) VALUES ('Grace Hopper', 'grace@example.com', 'research'), ('Alan Turing', NULL, 'research')");
  idp = await identityProvider(AUDIENCE);
  call = client(() => service, await idp.tokenFor('ada', { [ROLES_CLAIM]: ['lead', 'member'] }));
  asMember = await idp.tokenFor('bo', { [ROLES_CLAIM]: 'member' });
  asNobody = await idp.tokenFor('cy');
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'team-tracker'), join(root.dir, 'team-tracker'));
  service = await serve(app, { PICKLE_DATABASE_URL: url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_AUTH_ROLES_CLAIM: ROLES_CLAIM });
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

describe('linked records are kept in Postgres', () => {
  test('a link is a whole-number column holding the id of the record it names', async () => {
    const columns: { table_name: string; column_name: string; data_type: string }[] = await db.unsafe(
      "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_name IN ('task', 'comment') ORDER BY table_name, ordinal_position",
    );
    expect(columns.map((c) => [c.table_name, c.column_name, c.data_type])).toEqual([
      ['comment', 'id', 'bigint'],
      ['comment', 'task', 'bigint'],
      ['comment', 'author', 'bigint'],
      ['comment', 'message', 'text'],
      ['task', 'id', 'bigint'],
      ['task', 'project', 'bigint'],
      ['task', 'title', 'text'],
      ['task', 'assignee', 'bigint'],
      ['task', 'status', 'text'],
    ]);
  });

  test('a task made in a project, for a member, is stored and read back with both links', async () => {
    const launch = await project('Launch');
    const ada = await member('Ada');
    const made = await task(launch, 'Write the plan', ada);
    expect(made).toEqual({ id: made.id, project: launch.id, title: 'Write the plan', assignee: ada.id, status: 'todo' });
    expect(await stored('task', made.id)).toEqual(made);
    expect((await call('GET', `/tasks/${made.id}`)).body).toEqual(made);
    const said = await comment(made, ada, 'Started');
    expect(await stored('comment', said.id)).toEqual({ id: said.id, task: made.id, author: ada.id, message: 'Started' });
  });
});

describe('a link must name a record that exists, or nothing is stored', () => {
  test('a task whose project or assignee does not exist is refused with the first missing link', async () => {
    const launch = await project('Launch');
    const ada = await member('Ada');
    const before = await count('task');
    linkNotFound(await call('POST', '/tasks', { project: 99_999_999, title: 'x', assignee: ada.id }), 'project', 'Project', 99_999_999);
    linkNotFound(await call('POST', '/tasks', { project: launch.id, title: 'x', assignee: 99_999_999 }), 'assignee', 'Member', 99_999_999);
    linkNotFound(await call('POST', '/tasks', { project: 88_888_888, title: 'x', assignee: 99_999_999 }), 'project', 'Project', 88_888_888);
    for (const id of [0, -1]) {
      linkNotFound(await call('POST', '/tasks', { project: id, title: 'x', assignee: ada.id }), 'project', 'Project', id);
    }
    expect(await count('task')).toBe(before);
  });

  test('a link names a record of its own entity, not any record with that id', async () => {
    const launch = await project('Launch');
    let ada = await member('Ada');
    const [last] = await db.unsafe<{ n: string }[]>('SELECT max(id)::text AS n FROM project');
    while (ada.id <= Number(last?.n ?? 0)) {
      ada = await member('Ada');
    }
    const before = await count('task');
    linkNotFound(await call('POST', '/tasks', { project: ada.id, title: 'x', assignee: ada.id }), 'project', 'Project', ada.id);
    expect(await count('task')).toBe(before);
    expect((await call('POST', '/tasks', { project: launch.id, title: 'x', assignee: ada.id })).status).toBe(201);
  });

  test('a comment on a task that does not exist, or by a member who does not, is refused', async () => {
    const ada = await member('Ada');
    const plan = await task(await project('Launch'), 'Plan', ada);
    const before = await count('comment');
    linkNotFound(await call('POST', '/comments', { task: 99_999_999, author: ada.id, message: 'x' }), 'task', 'Task', 99_999_999);
    linkNotFound(await call('POST', '/comments', { task: plan.id, author: 99_999_999, message: 'x' }), 'author', 'Member', 99_999_999);
    expect(await count('comment')).toBe(before);
  });

  test('a link that is not a whole number is a bad request, not a missing record', async () => {
    const ada = await member('Ada');
    const before = await count('task');
    for (const link of ['1', 1.5, null, true, [1], { id: 1 }]) {
      expect((await call('POST', '/tasks', { project: link, title: 'x', assignee: ada.id })).status).toBe(400);
    }
    expect((await call('POST', '/tasks', { title: 'x', assignee: ada.id })).status).toBe(400);
    expect(await count('task')).toBe(before);
  });

  test('a caller who is not signed in learns nothing about which records exist', async () => {
    const ada = await member('Ada');
    for (const link of [ada.id, 99_999_999]) {
      expect((await call('POST', '/tasks', { project: link, title: 'x', assignee: ada.id }, null)).status).toBe(401);
    }
  });
});

describe('assigning a task that is not done gives it to the member named; a done task is refused', () => {
  test('a task to do or in progress changes hands, and Postgres holds the new assignee', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const launch = await project('Launch');
    const toDo = await task(launch, 'Draft', ada);
    const doing = await task(launch, 'Review', ada);
    await moveStatus(doing, 'doing');
    for (const each of [toDo, doing]) {
      const reply = await call('POST', `/tasks/${each.id}/assign`, { member: bo.id });
      expect(reply.status).toBe(200);
      expect(await stored('task', each.id)).toEqual({ ...each, assignee: bo.id, status: each === doing ? 'doing' : 'todo' });
      expect(reply.body).toEqual({ task: await stored('task', each.id) });
    }
    // Assigning a task to the member who has it keeps it with them.
    expect((await call('POST', `/tasks/${toDo.id}/assign`, { member: bo.id })).status).toBe(200);
    expect(await stored('task', toDo.id)).toMatchObject({ assignee: bo.id });
  });

  test('assigning a done task is refused as taskDone, and Postgres keeps the member who did it', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const shipped = await task(await project('Launch'), 'Ship', ada);
    await moveStatus(shipped, 'doing', 'done');
    const row = await stored('task', shipped.id);
    refused(await call('POST', `/tasks/${shipped.id}/assign`, { member: bo.id }), 'taskDone');
    expect(await stored('task', shipped.id)).toEqual(row);
    expect(row).toMatchObject({ assignee: ada.id, status: 'done' });
    // Once the task is reopened, the same request is no longer refused.
    await moveStatus(shipped, 'doing');
    expect((await call('POST', `/tasks/${shipped.id}/assign`, { member: bo.id })).status).toBe(200);
    expect(await stored('task', shipped.id)).toMatchObject({ assignee: bo.id, status: 'doing' });
  });

  test('a member who does not exist is refused before any rule runs, for any task, and nothing changes', async () => {
    const ada = await member('Ada');
    const launch = await project('Launch');
    const toDo = await task(launch, 'Draft', ada);
    const done = await task(launch, 'Ship', ada);
    await moveStatus(done, 'doing', 'done');
    for (const each of [toDo, done]) {
      const row = await stored('task', each.id);
      linkNotFound(await call('POST', `/tasks/${each.id}/assign`, { member: 99_999_999 }), 'member', 'Member', 99_999_999);
      expect(await stored('task', each.id)).toEqual(row);
    }
    expect((await call('POST', '/tasks/99999999/assign', { member: ada.id })).status).toBe(404);
    expect((await call('POST', `/tasks/${toDo.id}/assign`, { member: '2' })).status).toBe(400);
  });
});

describe('a task still to do moves to the project named; moving one in progress or done is refused', () => {
  test('moving a task to do changes its project, and the lists of both projects follow', async () => {
    const ada = await member('Ada');
    const [launch, website] = [await project('Launch'), await project('Website')];
    const draft = await task(launch, 'Draft', ada);
    const reply = await call('POST', `/tasks/${draft.id}/move`, { to: website.id });
    expect(reply.status).toBe(200);
    expect(await stored('task', draft.id)).toMatchObject({ project: website.id });
    expect(await titles(`/tasks?project=${launch.id}`)).toEqual([]);
    expect(await titles(`/tasks?project=${website.id}`)).toEqual(['Draft']);
  });

  test('moving a task in progress or done is refused as taskStarted, and it stays in its project', async () => {
    const ada = await member('Ada');
    const [launch, website] = [await project('Launch'), await project('Website')];
    const doing = await task(launch, 'Review', ada);
    await moveStatus(doing, 'doing');
    const done = await task(launch, 'Ship', ada);
    await moveStatus(done, 'doing', 'done');
    for (const each of [doing, done]) {
      const row = await stored('task', each.id);
      refused(await call('POST', `/tasks/${each.id}/move`, { to: website.id }), 'taskStarted');
      expect(await stored('task', each.id)).toEqual(row);
    }
    expect(await titles(`/tasks?project=${website.id}`)).toEqual([]);
  });

  test('a missing project is found before the logic refuses, so a started task names the missing link', async () => {
    const ada = await member('Ada');
    const doing = await task(await project('Launch'), 'Review', ada);
    await moveStatus(doing, 'doing');
    linkNotFound(await call('POST', `/tasks/${doing.id}/move`, { to: 99_999_999 }), 'to', 'Project', 99_999_999);
  });

  test('a project that does not exist is refused, and the task stays where it was', async () => {
    const ada = await member('Ada');
    const launch = await project('Launch');
    const draft = await task(launch, 'Draft', ada);
    linkNotFound(await call('POST', `/tasks/${draft.id}/move`, { to: 99_999_999 }), 'to', 'Project', 99_999_999);
    expect(await stored('task', draft.id)).toMatchObject({ project: launch.id });
  });
});

/** Archives or reopens a project, which only a lead may do. */
async function setProject(which: Stored, step: 'archive' | 'reopen'): Promise<void> {
  expect((await call('POST', `/projects/${which.id}/${step}`, {})).status).toBe(200);
}

describe('assign and move read the project: no work changes hands in, or moves into, an archived project', () => {
  test('assigning a task in an archived project is refused as projectArchived, unless it is done, until the project is reopened', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const launch = await project('Launch');
    const draft = await task(launch, 'Draft', ada);
    const review = await task(launch, 'Review', ada);
    await moveStatus(review, 'doing');
    const shipped = await task(launch, 'Ship', ada);
    await moveStatus(shipped, 'doing', 'done');
    await setProject(launch, 'archive');
    for (const each of [draft, review]) {
      const row = await stored('task', each.id);
      refused(await call('POST', `/tasks/${each.id}/assign`, { member: bo.id }), 'projectArchived');
      expect(await stored('task', each.id)).toEqual(row);
    }
    // A done task is refused as done, whatever its project.
    refused(await call('POST', `/tasks/${shipped.id}/assign`, { member: bo.id }), 'taskDone');
    // The project is read again on each request: once it is reopened, the task changes hands.
    await setProject(launch, 'reopen');
    const reply = await call('POST', `/tasks/${draft.id}/assign`, { member: bo.id });
    expect(reply.status).toBe(200);
    expect(await stored('task', draft.id)).toMatchObject({ assignee: bo.id, project: launch.id });
    expect(reply.body).toEqual({ task: await stored('task', draft.id) });
  });

  test('moving a task into an archived project is refused as projectArchived; out of one is fine; a started task is refused as taskStarted', async () => {
    const ada = await member('Ada');
    const [launch, website, old] = [await project('Launch'), await project('Website'), await project('Old site')];
    await setProject(old, 'archive');
    const draft = await task(launch, 'Draft', ada);
    const row = await stored('task', draft.id);
    refused(await call('POST', `/tasks/${draft.id}/move`, { to: old.id }), 'projectArchived');
    expect(await stored('task', draft.id)).toEqual(row);
    expect(await titles(`/tasks?project=${old.id}`)).toEqual([]);
    const review = await task(launch, 'Review', ada);
    await moveStatus(review, 'doing');
    refused(await call('POST', `/tasks/${review.id}/move`, { to: old.id }), 'taskStarted');
    // move reads the project it is given, not the task's own: a task leaves an archived project.
    await setProject(launch, 'archive');
    const moved = await call('POST', `/tasks/${draft.id}/move`, { to: website.id });
    expect(moved.status).toBe(200);
    expect(await stored('task', draft.id)).toMatchObject({ project: website.id });
    expect(moved.body).toEqual({ task: await stored('task', draft.id) });
    // Once the project is reopened, the task moves into it, and the logic gave the project's own id.
    await setProject(old, 'reopen');
    expect((await call('POST', `/tasks/${draft.id}/move`, { to: old.id })).status).toBe(200);
    expect(await stored('task', draft.id)).toMatchObject({ project: old.id });
    expect(await titles(`/tasks?project=${old.id}`)).toEqual(['Draft']);
  });

  test("a task whose project row is gone is answered like a missing link, and one whose project row is broken is the service's error", async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const gone = await project('Gone');
    const orphan = await task(gone, 'Orphan', ada);
    await db.unsafe('DELETE FROM project WHERE id = $1', [gone.id]);
    const row = await stored('task', orphan.id);
    linkNotFound(await call('POST', `/tasks/${orphan.id}/assign`, { member: bo.id }), 'project', 'Project', gone.id);
    expect(await stored('task', orphan.id)).toEqual(row);
    const broken = await project('Broken');
    const stuck = await task(broken, 'Stuck', ada);
    await db.unsafe("UPDATE project SET status = 'lost' WHERE id = $1", [broken.id]);
    const before = await stored('task', stuck.id);
    const reply = await call('POST', `/tasks/${stuck.id}/assign`, { member: bo.id });
    expect(reply.status).toBe(500);
    expect(reply.body).toEqual({ error: 'internal', message: 'The service could not complete the request.' });
    expect(await stored('task', stuck.id)).toEqual(before);
    // The project the request names is read the same way.
    const draft = await task(await project('Launch'), 'Draft', ada);
    expect((await call('POST', `/tasks/${draft.id}/move`, { to: broken.id })).status).toBe(500);
    // Mend the row, so the lists the later tests read hold only records the service can read.
    await db.unsafe("UPDATE project SET status = 'active' WHERE id = $1", [broken.id]);
  });

  test('a list leaves out a row it cannot read, logs it with its id, and still gives the rest and the page after', async () => {
    const [cy, home] = [await member('Cy'), await project('Shelter')];
    const first = await task(home, 'First', cy);
    const lost = await task(home, 'Unreadable', cy);
    await task(home, 'Third', cy);
    await db.unsafe("UPDATE task SET status = 'lost' WHERE id = $1", [lost.id]);
    expect(await titles(`/tasks?project=${home.id}`)).toEqual(['First', 'Third']);
    // A page of one that holds only the unreadable row is empty, and its next still reads the page after it.
    expect(await pageAt(`/tasks?project=${home.id}&limit=1&after=${first.id}`)).toEqual({ items: [], next: lost.id });
    expect(await titles(`/tasks?project=${home.id}&limit=1`)).toEqual(['First', 'Third']);
    // Read on its own, the row is still the service's error.
    expect((await call('GET', `/tasks/${lost.id}`)).status).toBe(500);
    const logged = service
      .log()
      .split('\n')
      .filter((line) => line.includes('stored-record-invalid'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line['id'] === lost.id);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]).toMatchObject({ table: 'task', id: lost.id });
    await db.unsafe("UPDATE task SET status = 'todo' WHERE id = $1", [lost.id]);
    expect(await titles(`/tasks?project=${home.id}`)).toEqual(['First', 'Unreadable', 'Third']);
  });
});

/** The reply to a write that would give `who` a fourth open task. */
function limitReached(reply: Reply, who: Stored): void {
  expect(reply.status).toBe(422);
  expect(reply.body).toEqual({
    error: 'limit-reached',
    limit: 'Task.assignee',
    id: who.id,
    atMost: 3,
    message: `At most 3 of the Task records may name Member ${who.id} as their assignee while their status is todo or doing.`,
  });
}

/** The open tasks Postgres holds for a member, read without the service. */
async function openTasks(who: Stored): Promise<number> {
  const [row] = await db.unsafe<{ n: string }[]>("SELECT count(*)::text AS n FROM task WHERE assignee = $1 AND status IN ('todo', 'doing')", [who.id]);
  return Number(row?.n ?? -1);
}

describe('a member has at most three open tasks: to do or in progress', () => {
  test('a fourth task for a member is refused and not stored; another member, or a finished task, makes room', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const launch = await project('Launch');
    const [first, second] = [await task(launch, 'one', ada), await task(launch, 'two', ada)];
    await task(launch, 'three', ada);
    await moveStatus(second, 'doing');
    const before = await count('task');
    limitReached(await call('POST', '/tasks', { project: launch.id, title: 'four', assignee: ada.id }), ada);
    expect(await count('task')).toBe(before);
    expect(await openTasks(ada)).toBe(3);
    // The limit is per member: Bo has none yet.
    expect((await task(launch, 'four', bo))['assignee']).toBe(bo.id);
    // A missing link is still named before the limit is counted.
    linkNotFound(await call('POST', '/tasks', { project: 99_999_999, title: 'four', assignee: ada.id }), 'project', 'Project', 99_999_999);
    // A done task does not count, so finishing one makes room for one more, and only one.
    await moveStatus(second, 'done');
    expect((await task(launch, 'four', ada))['title']).toBe('four');
    limitReached(await call('POST', '/tasks', { project: launch.id, title: 'five', assignee: ada.id }), ada);
    // Starting a task that was to do keeps the count as it was, however full it is.
    expect((await call('POST', `/tasks/${first.id}/status`, { to: 'doing' })).status).toBe(200);
    expect(await openTasks(ada)).toBe(3);
  });

  test('moving a done task back to in progress counts it again, so it is refused while the member has three open tasks', async () => {
    const ada = await member('Ada');
    const launch = await project('Launch');
    const shipped = await finished(launch, 'shipped', ada);
    const open = [await task(launch, 'one', ada), await task(launch, 'two', ada), await task(launch, 'three', ada)];
    const reopen = await call('POST', `/tasks/${shipped.id}/status`, { to: 'doing' });
    limitReached(reopen, ada);
    expect(await stored('task', shipped.id)).toMatchObject({ status: 'done', assignee: ada.id });
    // A move the machine does not allow is still a 409 first, wherever the limit stands.
    expect((await call('POST', `/tasks/${shipped.id}/status`, { to: 'todo' })).status).toBe(409);
    await moveStatus(open[0] ?? shipped, 'doing', 'done');
    expect((await call('POST', `/tasks/${shipped.id}/status`, { to: 'doing' })).status).toBe(200);
    expect(await openTasks(ada)).toBe(3);
  });

  test('assigning a task to a member with three open tasks is refused; the rules refuse first; moving a task between projects is not counted', async () => {
    const [ada, bo] = [await member('Ada'), await member('Bo')];
    const launch = await project('Launch');
    const website = await project('Website');
    const bos = [await task(launch, 'one', bo), await task(launch, 'two', bo), await task(launch, 'three', bo)];
    const draft = await task(launch, 'draft', ada);
    const row = await stored('task', draft.id);
    limitReached(await call('POST', `/tasks/${draft.id}/assign`, { member: bo.id }), bo);
    expect(await stored('task', draft.id)).toEqual(row);
    // A task Bo already has stays theirs: it counted toward Bo before the write too.
    expect((await call('POST', `/tasks/${bos[0]?.id ?? 0}/assign`, { member: bo.id })).status).toBe(200);
    // A done task is refused by the rules as taskDone before the limit is counted.
    const shipped = await finished(launch, 'shipped', ada);
    refused(await call('POST', `/tasks/${shipped.id}/assign`, { member: bo.id }), 'taskDone');
    // Moving one of Bo's tasks to another project changes no assignee, so it is not counted.
    expect((await call('POST', `/tasks/${bos[1]?.id ?? 0}/move`, { to: website.id })).status).toBe(200);
    // Once Bo finishes one, the same request goes through.
    await moveStatus(bos[2] ?? draft, 'doing', 'done');
    expect((await call('POST', `/tasks/${draft.id}/assign`, { member: bo.id })).status).toBe(200);
    expect(await openTasks(bo)).toBe(3);
  });

  test('requests that race, to one service or to two sharing the database, never leave a member more than three open tasks', async () => {
    const launch = await project('Launch');
    const second = await serve(app, { PICKLE_DATABASE_URL: url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_AUTH_ROLES_CLAIM: ROLES_CLAIM });
    try {
      const elsewhere = client(() => second, await idp.tokenFor('ada', { [ROLES_CLAIM]: ['lead', 'member'] }));
      // One service, then two sharing the database, eight times. Each round can catch two writes
      // from two processes that interleave only as the third open task is stored, so it takes
      // many rounds: with one, a store whose transactions interleave was not caught.
      const rounds = [[call], ...Array.from({ length: 8 }, () => [call, elsewhere])];
      for (const callers of rounds) {
        const cy = await member('Cy');
        const replies = await Promise.all(
          Array.from({ length: 20 }, (_, n) => (callers[n % callers.length] ?? call)('POST', '/tasks', { project: launch.id, title: `rush ${n}`, assignee: cy.id })),
        );
        expect(replies.filter((r) => r.status === 201).length).toBe(3);
        for (const refusedReply of replies.filter((r) => r.status !== 201)) {
          limitReached(refusedReply, cy);
        }
        expect(await openTasks(cy)).toBe(3);
        // Assignments that race are held to the same limit.
        const dee = await member('Dee');
        const loose: Stored[] = [];
        for (let n = 0; n < 12; n += 1) {
          loose.push(await task(launch, `loose ${n}`, await member(`Helper ${n}`)));
        }
        const assigned = await Promise.all(loose.map((each, n) => (callers[n % callers.length] ?? call)('POST', `/tasks/${each.id}/assign`, { member: dee.id })));
        expect(assigned.filter((r) => r.status === 200).length).toBe(3);
        expect(await openTasks(dee)).toBe(3);
      }
    } finally {
      await second.stop();
    }
  }, 60_000);
});

describe('editing a comment gives it the new message, trimmed; an empty one changes nothing', () => {
  test('the message is trimmed, and a blank one leaves the comment as it was', async () => {
    const ada = await member('Ada');
    const said = await comment(await task(await project('Launch'), 'Plan', ada), ada, 'Shipped on Monday');
    expect((await call('POST', `/comments/${said.id}/edit`, { message: '  Shipped on Tuesday \n' })).status).toBe(200);
    expect(await stored('comment', said.id)).toMatchObject({ message: 'Shipped on Tuesday' });
    for (const message of ['', '   ', '\n\t']) {
      expect((await call('POST', `/comments/${said.id}/edit`, { message })).status).toBe(200);
      expect(await stored('comment', said.id)).toMatchObject({ message: 'Shipped on Tuesday', task: said['task'], author: ada.id });
    }
  });
});

/** The titles of every task a list gives, page after page, in order. */
async function titles(path: string): Promise<readonly string[]> {
  return (await pages(path)).flatMap((page) => page.items.map((item) => String(item['title'])));
}

interface Page {
  readonly items: readonly Stored[];
  readonly next: number | null;
}

async function pageAt(path: string): Promise<Page> {
  const reply = await call('GET', path);
  expect(reply.status).toBe(200);
  const body = reply.body;
  if (typeof body !== 'object' || body === null || !('items' in body) || !Array.isArray(body.items) || !('next' in body)) {
    throw new Error(`Not a page: ${JSON.stringify(body)}`);
  }
  const next = body.next;
  if (next !== null && typeof next !== 'number') {
    throw new Error(`Not a page: ${JSON.stringify(body)}`);
  }
  return { items: body.items.map(recordOf), next };
}

/** Every page of a list, following each page's next. */
async function pages(path: string): Promise<readonly Page[]> {
  const all: Page[] = [];
  let after: number | null = 0;
  while (after !== null && all.length < 100) {
    const page = await pageAt(after === 0 ? path : `${path}${path.includes('?') ? '&' : '?'}after=${after}`);
    all.push(page);
    after = page.next;
  }
  return all;
}

describe('a list filters by its links, a page at a time', () => {
  let alpha: Stored;
  let beta: Stored;
  let ada: Stored;
  let bo: Stored;
  const inAlpha: Stored[] = [];

  beforeAll(async () => {
    [alpha, beta] = [await project('Alpha'), await project('Beta')];
    [ada, bo] = [await member('Ada'), await member('Bo')];
    // Each task is done as soon as it is made: a member may have only three open tasks, and Ada
    // and Bo have far more than that here.
    for (let n = 0; n < 25; n += 1) {
      inAlpha.push(await finished(alpha, `alpha ${n}`, n % 3 === 0 ? bo : ada));
      if (n % 5 === 0) {
        await finished(beta, `beta ${n}`, ada);
      }
    }
  });

  test("a project's tasks are only its own, oldest first", async () => {
    const [page] = await pages(`/tasks?project=${alpha.id}`);
    expect(page?.next).toBeNull();
    expect(page?.items).toEqual(inAlpha);
    expect(await titles(`/tasks?project=${beta.id}`)).toEqual(['beta 0', 'beta 5', 'beta 10', 'beta 15', 'beta 20']);
  });

  test('a filtered list pages: every task once, in order, and next is null on the last page only', async () => {
    const read = await pages(`/tasks?project=${alpha.id}&limit=10`);
    expect(read.map((page) => page.items.length)).toEqual([10, 10, 5]);
    expect(read.flatMap((page) => page.items)).toEqual(inAlpha);
    expect(read.map((page) => page.next)).toEqual([inAlpha[9]?.id ?? -1, inAlpha[19]?.id ?? -1, null]);
  });

  test('filters combine, and the order of the query does not matter', async () => {
    const bos = inAlpha.filter((t) => t['assignee'] === bo.id);
    expect(bos.length).toBe(9);
    expect((await pages(`/tasks?project=${alpha.id}&assignee=${bo.id}`)).flatMap((p) => p.items)).toEqual(bos);
    expect((await pages(`/tasks?assignee=${bo.id}&limit=4&project=${alpha.id}`)).flatMap((p) => p.items)).toEqual(bos);
    expect(await titles(`/tasks?project=${beta.id}&assignee=${bo.id}`)).toEqual([]);
  });

  test('a filter naming a record that does not exist gives an empty list', async () => {
    expect(await pageAt('/tasks?project=99999999')).toEqual({ items: [], next: null });
  });

  test('a comment list filters by task and by author', async () => {
    const [first, second] = [inAlpha[0], inAlpha[1]];
    if (first === undefined || second === undefined) {
      throw new Error('no tasks');
    }
    const said: readonly [Stored, Stored, Stored] = [await comment(first, ada, 'one'), await comment(second, bo, 'two'), await comment(first, bo, 'three')];
    expect((await pageAt(`/comments?task=${first.id}`)).items).toEqual([said[0], said[2]]);
    expect((await pageAt(`/comments?task=${first.id}&author=${bo.id}`)).items).toEqual([said[2]]);
  });

  test('only the links of an entity filter its list; anything else is a bad request', async () => {
    for (const path of [
      '/tasks?project=abc',
      '/tasks?project=0',
      '/tasks?project=-3',
      '/tasks?project=1.5',
      '/tasks?project=',
      `/tasks?project=${alpha.id}&project=${beta.id}`,
      '/tasks?title=alpha%201',
      '/tasks?status=todo',
      '/projects?project=1',
      '/members?assignee=1',
      '/comments?project=1',
    ]) {
      expect((await call('GET', path)).status).toBe(400);
    }
  });
});

describe('the contract says which fields are links', () => {
  test('the routes name each link, its filter and the reply when it names no record', async () => {
    const contract = await Bun.file(join(app, 'contract.md')).text();
    expect(contract).toContain('"project": id of a Project');
    expect(contract).toContain('project, the id of a Project, for only those that link to it');
    expect(contract).toContain('422 {"error": "link-not-found", "field", "entity", "id"} when a link names no record');
    expect(contract).toContain('Operation assign on one Task; it reads project; it changes assignee.');
    expect(contract).toContain('Operation move on one Task; it reads to; it changes project.');
  });

  test('the routes that could give a member a fourth open task say so, and no others', async () => {
    const contract = await Bun.file(join(app, 'contract.md')).text();
    const limit = '422 {"error": "limit-reached", "limit", "id", "atMost"} when it would break a limit: at most 3 of the Task records may name one Member as their assignee while their status is todo or doing.';
    const routes = contract.split('\n').filter((line) => line.startsWith('- `'));
    const saying = routes.filter((line) => line.includes(limit)).map((line) => line.slice(0, line.indexOf('`', 3) + 1));
    expect(saying).toEqual(['- `POST /tasks`', '- `POST /tasks/:id/status`', '- `POST /tasks/:id/assign`']);
  });
});

/** The reply a caller gets who holds none of the roles a route needs. */
function forbidden(reply: Reply, message: string): void {
  expect(reply).toEqual({ status: 403, body: { error: 'forbidden', message } });
}

describe('roles decide who may start a project, archive one, or move a task', () => {
  test('only a lead starts a project; nothing is stored for anyone else', async () => {
    const before = await count('project');
    forbidden(await call('POST', '/projects', { name: 'Side project' }, asMember), 'This needs the role lead.');
    forbidden(await call('POST', '/projects', { name: 'Side project' }, asNobody), 'This needs the role lead.');
    expect(await count('project')).toBe(before);
    expect((await call('POST', '/projects', { name: 'Side project' })).status).toBe(201);
    expect(await count('project')).toBe(before + 1);
  });

  test('a caller is refused before the request is read, and a caller who has not signed in is not signed in', async () => {
    forbidden(await call('POST', '/projects', { nope: true }, asMember), 'This needs the role lead.');
    forbidden(await call('POST', '/projects', 'not json', asNobody), 'This needs the role lead.');
    expect((await call('POST', '/projects', { name: 'Ghost' }, null)).status).toBe(401);
  });

  test('anyone signed in reads, lists, and makes members, tasks and comments, with no role at all', async () => {
    const home = await project('Home');
    const nobody = client(() => service, asNobody);
    expect((await nobody('GET', `/projects/${home.id}`)).status).toBe(200);
    expect((await nobody('GET', '/projects')).status).toBe(200);
    const made = await nobody('POST', '/members', { name: 'Cy' });
    expect(made.status).toBe(201);
    const cy = recordOf(made.body);
    const chore = await nobody('POST', '/tasks', { project: home.id, title: 'Dishes', assignee: cy.id });
    expect(chore.status).toBe(201);
    const note = await nobody('POST', '/comments', { task: recordOf(chore.body).id, author: cy.id, message: 'On it' });
    expect(note.status).toBe(201);
    expect((await nobody('POST', `/comments/${recordOf(note.body).id}/edit`, { message: 'Done soon' })).status).toBe(200);
    expect((await nobody('POST', `/tasks/${recordOf(chore.body).id}/assign`, { member: cy.id })).status).toBe(200);
  });

  test('a lead or a member moves a task along; a caller with neither is refused, and Postgres keeps its status', async () => {
    const launch = await project('Launch');
    const task1 = await task(launch, 'Write copy', await member('Bo'));
    forbidden(await call('POST', `/tasks/${task1.id}/status`, { to: 'doing' }, asNobody), 'This needs one of the roles lead or member.');
    expect(await stored('task', task1.id)).toMatchObject({ status: 'todo' });
    expect((await call('POST', `/tasks/${task1.id}/status`, { to: 'doing' }, asMember)).status).toBe(200);
    expect(await stored('task', task1.id)).toMatchObject({ status: 'doing' });
    expect((await call('POST', `/tasks/${task1.id}/status`, { to: 'done' })).status).toBe(200);
    expect(await stored('task', task1.id)).toMatchObject({ status: 'done' });
  });

  test('only a lead archives or reopens a project, or moves a task to another project', async () => {
    const launch = await project('Launch');
    const website = await project('Website');
    const draft = await task(launch, 'Draft', await member('Ann'));
    forbidden(await call('POST', `/projects/${launch.id}/archive`, {}, asMember), 'This needs the role lead.');
    forbidden(await call('POST', `/tasks/${draft.id}/move`, { to: website.id }, asMember), 'This needs the role lead.');
    expect(await stored('project', launch.id)).toMatchObject({ status: 'active' });
    expect(await stored('task', draft.id)).toMatchObject({ project: launch.id });
    expect((await call('POST', `/projects/${launch.id}/archive`, {})).status).toBe(200);
    expect((await call('POST', `/tasks/${draft.id}/move`, { to: website.id })).status).toBe(200);
    expect(await stored('project', launch.id)).toMatchObject({ status: 'archived' });
    expect(await stored('task', draft.id)).toMatchObject({ project: website.id });
    forbidden(await call('POST', `/projects/${launch.id}/reopen`, {}, asMember), 'This needs the role lead.');
    expect(await stored('project', launch.id)).toMatchObject({ status: 'archived' });
  });

  test("no route sets a project's status: archive and reopen move it, and refuse a project already there", async () => {
    const launch = await project('Launch');
    for (const to of ['archived', 'active']) {
      const direct = await call('POST', `/projects/${launch.id}/status`, { to });
      expect(direct).toEqual({ status: 404, body: { error: 'not-found', message: 'No such route.' } });
    }
    expect(await stored('project', launch.id)).toMatchObject({ status: 'active' });
    refused(await call('POST', `/projects/${launch.id}/reopen`, {}), 'notArchived');
    expect(await stored('project', launch.id)).toMatchObject({ status: 'active' });
    const archived = await call('POST', `/projects/${launch.id}/archive`, {});
    expect(archived).toEqual({ status: 200, body: { project: { id: launch.id, name: 'Launch', status: 'archived' } } });
    refused(await call('POST', `/projects/${launch.id}/archive`, {}), 'alreadyArchived');
    expect(await stored('project', launch.id)).toMatchObject({ status: 'archived' });
    const reopened = await call('POST', `/projects/${launch.id}/reopen`, {});
    expect(reopened).toEqual({ status: 200, body: { project: { id: launch.id, name: 'Launch', status: 'active' } } });
    expect(await stored('project', launch.id)).toEqual({ id: launch.id, name: 'Launch', status: 'active' });
    expect((await call('POST', '/projects/99999999/archive', {})).status).toBe(404);
  });

  test('roles come from the claim the service is told to read, by their exact names', async () => {
    const tries = [
      await idp.tokenFor('ed', { roles: ['lead'] }),
      await idp.tokenFor('ed', { [ROLES_CLAIM]: ['Lead', 'admin'] }),
      await idp.tokenFor('ed', { [ROLES_CLAIM]: 'leads' }),
      await idp.tokenFor('ed', { [ROLES_CLAIM]: { lead: true } }),
    ];
    for (const token of tries) {
      forbidden(await call('POST', '/projects', { name: 'Nope' }, token), 'This needs the role lead.');
    }
    const spaced = await idp.tokenFor('ed', { [ROLES_CLAIM]: 'member  lead' });
    expect((await call('POST', '/projects', { name: 'Ed project' }, spaced)).status).toBe(201);
  });

  test('the contract names the roles each route needs, and only those routes', async () => {
    const contract = await Bun.file(join(app, 'contract.md')).text();
    const needs = contract.split('\n').filter((line) => line.includes(' Roles: ')).map((line) => line.slice(0, line.indexOf('`', 3) + 1));
    expect(needs).toEqual(['- `POST /projects`', '- `POST /tasks/:id/status`', '- `POST /tasks/:id/move`', '- `POST /projects/:id/archive`', '- `POST /projects/:id/reopen`']);
    expect(contract).not.toContain('/projects/:id/status');
    expect(contract).toContain('Roles: lead, member; 403 {"error": "forbidden"} for a caller who holds none of them.');
    const json: unknown = JSON.parse(await Bun.file(join(app, 'contract.json')).text());
    expect(json).toMatchObject({ service: 'team-tracker' });
    const routes = typeof json === 'object' && json !== null && 'routes' in json && Array.isArray(json.routes) ? json.routes : [];
    const withRoles = routes.flatMap((route: unknown) =>
      typeof route === 'object' && route !== null && 'roles' in route && 'path' in route ? [[route.path, route.roles]] : [],
    );
    expect(withRoles).toEqual([
      ['/projects', ['lead']],
      ['/tasks/:id/status', ['lead', 'member']],
      ['/tasks/:id/move', ['lead']],
      ['/projects/:id/archive', ['lead']],
      ['/projects/:id/reopen', ['lead']],
    ]);
  });
});

/** A staff row as Postgres holds it, with the columns the people team reads. */
async function staffRow(id: number): Promise<unknown> {
  const rows: unknown[] = await db.unsafe('SELECT id, full_name, email, department FROM staff WHERE id = $1', [id]);
  return rows[0];
}

describe('members are the rows of the staff table the people team already keeps', () => {
  test('the staff already there are members, each shown with its id and name and nothing else', async () => {
    const page = await pageAt('/members?limit=2');
    expect(page.items).toEqual([
      { id: 1, name: 'Grace Hopper' },
      { id: 2, name: 'Alan Turing' },
    ]);
    expect((await call('GET', '/members/2')).body).toEqual({ id: 2, name: 'Alan Turing' });
  });

  test('a member made through the service is a staff row, whose other columns the people team fills in', async () => {
    const katherine = await member('Katherine Johnson');
    expect(katherine).toEqual({ id: katherine.id, name: 'Katherine Johnson' });
    expect(await staffRow(katherine.id)).toEqual({ id: katherine.id, full_name: 'Katherine Johnson', email: null, department: 'engineering' });
  });

  test('a task links to a staff row, whether the people team or the service made it', async () => {
    const launch = await project('Launch');
    const forGrace = await task(launch, 'Review the compiler', { id: 1 });
    expect(await stored('task', forGrace.id)).toMatchObject({ assignee: 1 });
    const [added] = await db.unsafe<{ id: number }[]>("INSERT INTO staff (full_name, department) VALUES ('Dorothy Vaughan', 'computing') RETURNING id");
    const dorothy = added?.id ?? -1;
    expect((await call('GET', `/members/${dorothy}`)).body).toEqual({ id: dorothy, name: 'Dorothy Vaughan' });
    expect((await call('POST', `/tasks/${forGrace.id}/assign`, { member: dorothy })).status).toBe(200);
    expect(await stored('task', forGrace.id)).toMatchObject({ assignee: dorothy });
    await db.unsafe("UPDATE staff SET full_name = 'Dorothy J. Vaughan' WHERE id = $1", [dorothy]);
    expect((await call('GET', `/members/${dorothy}`)).body).toEqual({ id: dorothy, name: 'Dorothy J. Vaughan' });
  });

  test('the service made no member table and left staff as the people team built it, with no owner or policy', async () => {
    const columns: { column_name: string }[] = await db.unsafe("SELECT column_name FROM information_schema.columns WHERE table_name = 'staff' ORDER BY ordinal_position");
    expect(columns.map((c) => c.column_name)).toEqual(STAFF_COLUMNS);
    expect(await db.unsafe("SELECT to_regclass('member') IS NULL AS missing")).toEqual([{ missing: true }]);
    expect(await db.unsafe("SELECT relrowsecurity FROM pg_class WHERE relname = 'staff'")).toEqual([{ relrowsecurity: false }]);
    expect(await db.unsafe("SELECT count(*)::int AS policies FROM pg_policies WHERE tablename = 'staff'")).toEqual([{ policies: 0 }]);
  });

  test('a service whose staff table cannot hold members refuses to start, naming what is in the way, and changes nothing', async () => {
    const other = `team_tracker_refused_${crypto.randomUUID().replaceAll('-', '')}`;
    const admin = new SQL(server);
    await admin.unsafe(`CREATE DATABASE ${other}`);
    const parsed = new URL(server);
    parsed.pathname = `/${other}`;
    const otherDb = new SQL({ url: parsed.toString(), max: 1 });
    try {
      await otherDb.unsafe('CREATE TABLE staff (id serial PRIMARY KEY, name text NOT NULL, badge text NOT NULL)');
      const refused = await serve(app, { PICKLE_DATABASE_URL: parsed.toString(), PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE }).then(
        async (started) => {
          await started.stop();
          return 'started';
        },
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      expect(refused).toContain('"event":"migrate-failed"');
      expect(refused).toContain(
        'The table staff, adopted for member records, cannot hold them: it has no column full_name for the field name; its column name needs a value, and no field fills it in: give it a default, or let it hold null; its column badge needs a value, and no field fills it in: give it a default, or let it hold null.',
      );
      expect(refused).not.toContain('checkAdoption');
      const columns: { column_name: string }[] = await otherDb.unsafe("SELECT column_name FROM information_schema.columns WHERE table_name = 'staff' ORDER BY ordinal_position");
      expect(columns.map((c) => c.column_name)).toEqual(['id', 'name', 'badge']);
    } finally {
      await otherDb.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${other} WITH (FORCE)`);
      await admin.close();
    }
  });
});
