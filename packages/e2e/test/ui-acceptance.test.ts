// Acceptance tests for the screens a service serves at /ui/, in a real browser. They are written by
// hand from what ADR 16 and the examples' shape files mean, not from the code pickle generated: each
// starts a release build on a Postgres database of its own, signs in by pasting a token from an
// identity provider on this machine, works the screens with a mouse and keyboard as a person would,
// and reads what was stored straight from Postgres. team-tracker uses plain, the design every
// service gets; todo binds a design of its own (examples/todo/adapters/design.ts), which proves a
// project can change how every screen looks without touching what the screens do.
//
// Set PICKLE_UI_SHOTS to a folder to keep a screenshot of each screen the tests reach. They need
// PICKLE_TEST_POSTGRES_URL, which `bun tools/with-postgres.ts` sets (and `bun run check` uses), and
// Chromium for Playwright (`bunx playwright install chromium`).
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { SQL } from 'bun';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Locator, Page } from 'playwright';
import { chromium } from 'playwright';
import type { IdentityProvider } from '../src/identity.ts';
import { identityProvider } from '../src/identity.ts';
import type { Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve } from '../src/index.ts';

const server = process.env['PICKLE_TEST_POSTGRES_URL'] ?? '';
const shots = process.env['PICKLE_UI_SHOTS'] ?? '';
const ROLES_CLAIM = 'groups';

// A browser is slower than fetch: each test drives several pages, and the first asks Bun to bundle
// the screens.
setDefaultTimeout(60_000);

let root: Awaited<ReturnType<typeof scratch>>;
let browser: Browser;

/** A database of the test's own, made empty and dropped afterwards. */
interface Database {
  readonly url: string;
  readonly sql: SQL;
  drop(): Promise<void>;
}

async function database(prefix: string): Promise<Database> {
  const name = `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`;
  const admin = new SQL(server);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await admin.close();
  const parsed = new URL(server);
  parsed.pathname = `/${name}`;
  const url = parsed.toString();
  const sql = new SQL({ url, max: 2 });
  return {
    url,
    sql,
    drop: async () => {
      await sql.close();
      const again = new SQL(server);
      await again.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await again.close();
    },
  };
}

/**
 * A browser tab on a service's screens. It keeps every error the page throws and every error it
 * logs, other than the browser's own line for a reply that is not 2xx: a refusal is an answer the
 * screens must show, not a fault.
 */
interface Tab {
  readonly page: Page;
  readonly errors: string[];
  /** Keeps a screenshot named `name` when PICKLE_UI_SHOTS is set. */
  shot(name: string): Promise<void>;
  close(): Promise<void>;
}

async function tab(service: Service, example: string): Promise<Tab> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text());
    }
  });
  await page.goto(`${service.url}/ui/`);
  return {
    page,
    errors,
    shot: async (name) => {
      if (shots !== '') {
        await mkdir(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${example}-${name}.png`), fullPage: true });
      }
    },
    close: () => context.close(),
  };
}

/** Pastes a token into the sign-in field, as a person given one by their identity provider would. */
async function signIn(on: Tab, token: string): Promise<void> {
  await on.page.getByLabel('Token').fill(token);
  await on.page.getByRole('button', { name: 'Sign in' }).click();
}

/** Opens a screen by its address within the page, as following a link to it would. */
async function open(on: Tab, hash: string): Promise<void> {
  // The callback runs in the browser; this package is not typed for one, so it names what it uses.
  await on.page.evaluate((to) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = to;
  }, hash);
}

/** Waits until the element is on the screen; fails the test if it does not come within 10 seconds. */
async function shown(element: Locator): Promise<void> {
  await element.waitFor({ state: 'visible', timeout: 10_000 });
}

async function rows<T>(sql: SQL, query: string, ...values: unknown[]): Promise<T[]> {
  return sql.unsafe<T[]>(query, values);
}

beforeAll(async () => {
  if (server.length === 0) {
    throw new Error('PICKLE_TEST_POSTGRES_URL is not set. Run the tests with `bun tools/with-postgres.ts bun test`, or `bun run check`.');
  }
  root = await scratch();
  browser = await chromium.launch();
}, 60_000);

afterAll(async () => {
  await browser.close();
  await root.cleanup();
});

describe('hello, an operation on its own that needs no sign-in', () => {
  let service: Service;

  beforeAll(async () => {
    const app = await releaseBuild(join(REPO, 'examples', 'hello'), join(root.dir, 'hello'));
    service = await serve(app, { PICKLE_DATABASE: join(root.dir, 'hello.sqlite') });
  }, 180_000);

  afterAll(async () => {
    await service.stop();
  });

  test('its form asks for no sign-in, shows what the operation gave back, and can be sent again', async () => {
    const on = await tab(service, 'hello');
    expect(await on.page.getByLabel('Token').count()).toBe(0);
    const greet = on.page.getByRole('button', { name: 'Greet' });
    await on.page.locator('[name=name]').fill('Ada');
    await greet.click();
    await shown(on.page.getByText('Hello, Ada!'));
    // Ready again: the button is not left waiting on a reply that has come.
    await on.page.locator('[name=name]').fill('Grace');
    await greet.click();
    await shown(on.page.getByText('Hello, Grace!'));
    expect(await greet.isEnabled()).toBe(true);
    await on.shot('1-greeted');
    expect(on.errors).toEqual([]);
    await on.close();
  });
});

describe('team-tracker on plain, the design every service gets', () => {
  const AUDIENCE = 'team-tracker-api';
  let db: Database;
  let idp: IdentityProvider;
  let service: Service;
  let asAda = '';
  let asBo = '';

  beforeAll(async () => {
    db = await database('ui_team_tracker');
    await db.sql.unsafe('CREATE TABLE staff (id serial PRIMARY KEY, full_name text NOT NULL, email text)');
    await db.sql.unsafe("INSERT INTO staff (full_name, email) VALUES ('Grace Hopper', 'grace@example.com'), ('Alan Turing', NULL)");
    idp = await identityProvider(AUDIENCE);
    asAda = await idp.tokenFor('ada', { [ROLES_CLAIM]: ['lead', 'member'] });
    asBo = await idp.tokenFor('bo', { [ROLES_CLAIM]: ['member'] });
    const app = await releaseBuild(join(REPO, 'examples', 'team-tracker'), join(root.dir, 'team-tracker'));
    service = await serve(app, { PICKLE_DATABASE_URL: db.url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_AUTH_ROLES_CLAIM: ROLES_CLAIM });
  }, 180_000);

  afterAll(async () => {
    await service.stop();
    await idp.stop();
    await db.drop();
  });

  test('the service serves its screens at /ui/, beside its API, and sends /ui there', async () => {
    const page = await fetch(`${service.url}/ui/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    const html = await page.text();
    expect(html).toContain('<title>team-tracker</title>');
    const script = /<script[^>]+src="([^"]+)"/u.exec(html)?.[1] ?? '';
    expect(script).not.toBe('');
    const bundle = await fetch(new URL(script, `${service.url}/ui/`));
    expect(bundle.status).toBe(200);
    expect(await bundle.text()).toContain('team-tracker');
    const bare = await fetch(`${service.url}/ui`, { redirect: 'manual' });
    expect(bare.status).toBe(308);
    expect(bare.headers.get('location')).toBe('/ui/');
    const api = await fetch(`${service.url}/projects`);
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: 'unauthenticated', message: 'Sign in to call this route.' });
  });

  test('a person signs in by pasting a token, sees who they are, and can sign out', async () => {
    const on = await tab(service, 'team-tracker');
    await shown(on.page.getByLabel('Token'));
    await on.shot('0-signed-out');
    await signIn(on, asAda);
    await shown(on.page.getByText('Signed in as ada'));
    for (const place of ['Projects', 'Members', 'Tasks', 'Comments']) {
      await shown(on.page.getByRole('link', { name: place, exact: true }));
    }
    await on.page.getByRole('button', { name: 'Sign out' }).click();
    await shown(on.page.getByLabel('Token'));
    expect(await on.page.evaluate(() => sessionStorage.length)).toBe(0);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a token the identity provider did not sign is not taken: the screens ask to sign in', async () => {
    const on = await tab(service, 'team-tracker');
    await signIn(on, `${asAda.slice(0, -4)}AAAA`);
    await open(on, '#/projects');
    await shown(on.page.getByText('Sign in to do this.'));
    expect(await rows(db.sql, 'SELECT id FROM project')).toEqual([]);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a form checks what it can before sending, and stores only what passes', async () => {
    const on = await tab(service, 'team-tracker');
    await signIn(on, asAda);
    await open(on, '#/projects');
    await shown(on.page.getByText('No projects yet.'));
    await on.shot('1-projects-empty');
    // A task must name its project: with none chosen, the form says so and sends nothing.
    await open(on, '#/tasks/new');
    await on.page.locator('input[name=title]').fill('Draft the plan');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText('Check the fields marked below.'));
    await shown(on.page.locator('[role=alert]').filter({ hasText: 'Give a value.' }).first());
    await on.shot('2-new-task-errors');
    expect(await rows(db.sql, 'SELECT id FROM task')).toEqual([]);
    // A name may be as long as the service's limit, and no longer.
    await open(on, '#/projects');
    await on.page.getByRole('button', { name: /New project/u }).click();
    expect(await on.page.locator('input[name=name]').getAttribute('maxlength')).toBe('10000');
    await on.page.locator('input[name=name]').fill('Website launch');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created project \d+\./u));
    expect(await rows(db.sql, 'SELECT name, status FROM project')).toEqual([{ name: 'Website launch', status: 'active' }]);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a task is made by choosing its project and member, then moved along its machine', async () => {
    const ada = client(() => service, asAda);
    const launch = await ada('POST', '/projects', { name: 'Billing revamp' });
    expect(launch.status).toBe(201);
    const on = await tab(service, 'team-tracker');
    await signIn(on, asAda);
    await open(on, '#/tasks/new');
    await on.page.locator('select[name=project]').selectOption({ label: 'Billing revamp' });
    await on.page.locator('input[name=title]').fill('Map the invoice states');
    await on.page.locator('select[name=assignee]').selectOption({ label: 'Grace Hopper' });
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created task \d+\./u));
    const [made] = await rows<{ id: string; title: string; status: string; full_name: string }>(
      db.sql,
      'SELECT task.id::text, title, status, full_name FROM task JOIN staff ON staff.id = task.assignee',
    );
    expect(made).toEqual({ id: made?.id ?? '', title: 'Map the invoice states', status: 'todo', full_name: 'Grace Hopper' });
    await open(on, `#/tasks/${made?.id ?? ''}`);
    await shown(on.page.getByText('Now todo.'));
    await on.shot('3-task');
    await on.page.getByRole('button', { name: /Move to doing/u }).click();
    await shown(on.page.getByText('Moved to doing.'));
    expect(await rows(db.sql, 'SELECT status FROM task WHERE id = $1', made?.id)).toEqual([{ status: 'doing' }]);
    await shown(on.page.getByRole('button', { name: /Move to done/u }));
    await shown(on.page.getByRole('button', { name: /Move to todo/u }));
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a refusal from the service is shown in plain words, and nothing changes', async () => {
    const ada = client(() => service, asAda);
    const project = await ada('POST', '/projects', { name: 'Office move' });
    const members = await ada('GET', '/members');
    const [grace, alan] = (members.body as { items: { id: number }[] }).items;
    const projectId = (project.body as { id: number }).id;
    const made = await ada('POST', '/tasks', { project: projectId, title: 'Book the van', assignee: grace?.id });
    const taskId = (made.body as { id: number }).id;
    const on = await tab(service, 'team-tracker');
    await signIn(on, asAda);
    await open(on, `#/projects/${projectId}`);
    await on.page.getByRole('button', { name: /Archive/u }).click();
    await shown(on.page.getByText('Archive: done.'));
    await on.shot('4-project-archived');
    expect(await rows(db.sql, 'SELECT status FROM project WHERE id = $1', projectId)).toEqual([{ status: 'archived' }]);
    await open(on, `#/tasks/${taskId}`);
    await on.page.locator('select[name=member]').selectOption(String(alan?.id));
    await on.page.getByRole('button', { name: 'Assign' }).click();
    await shown(on.page.getByText('Refused: project archived.'));
    await on.shot('5-assign-refused');
    expect(await rows(db.sql, 'SELECT assignee::int FROM task WHERE id = $1', taskId)).toEqual([{ assignee: grace?.id }]);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a person without the role is told who may, and the service refuses them anyway', async () => {
    const on = await tab(service, 'team-tracker');
    await signIn(on, asBo);
    await open(on, '#/projects');
    expect(await on.page.getByRole('button', { name: /New project/u }).textContent()).toContain('lead only');
    const before = await rows(db.sql, 'SELECT count(*)::int AS n FROM project');
    await on.page.getByRole('button', { name: /New project/u }).click();
    await on.page.locator('input[name=name]').fill('Not mine to start');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText('Only a lead may do this.'));
    await on.shot('6-not-a-lead');
    expect(await rows(db.sql, 'SELECT count(*)::int AS n FROM project')).toEqual(before);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('when the service cannot be reached the screens say so instead of breaking', async () => {
    const on = await tab(service, 'team-tracker');
    await signIn(on, asAda);
    await open(on, '#/projects');
    await shown(on.page.getByText('Office move'));
    await on.page.route('**/projects**', (route) => route.abort('connectionrefused'));
    await on.page.getByRole('button', { name: /New project/u }).click();
    await on.page.locator('input[name=name]').fill('Lost in transit');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText('The service could not be reached.'));
    await on.shot('7-unreachable');
    expect(await rows(db.sql, "SELECT id FROM project WHERE name = 'Lost in transit'")).toEqual([]);
    expect(on.errors).toEqual([]);
    await on.close();
  });
});

describe('todo, with a design of its own', () => {
  const AUDIENCE = 'todos-api';
  let db: Database;
  let idp: IdentityProvider;
  let service: Service;
  let asAda = '';
  let asBo = '';

  beforeAll(async () => {
    db = await database('ui_todo');
    idp = await identityProvider(AUDIENCE);
    asAda = await idp.tokenFor('ada');
    asBo = await idp.tokenFor('bo');
    const app = await releaseBuild(join(REPO, 'examples', 'todo'), join(root.dir, 'todo'));
    service = await serve(app, { PICKLE_DATABASE_URL: db.url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, TODOS_ENVIRONMENT: 'acceptance' });
  }, 180_000);

  afterAll(async () => {
    await service.stop();
    await idp.stop();
    await db.drop();
  });

  test("the screens are drawn through the project's design, not plain", async () => {
    const on = await tab(service, 'todo');
    await signIn(on, asAda);
    await shown(on.page.getByText('Signed in as ada'));
    expect(await on.page.locator('header.t-bar').count()).toBe(1);
    expect(await on.page.locator('.p-frame').count()).toBe(0);
    const bar = await on.page.locator('header.t-bar').evaluate((e) => (globalThis as unknown as { getComputedStyle(of: unknown): { backgroundColor: string } }).getComputedStyle(e).backgroundColor);
    expect(bar).toBe('rgb(47, 107, 79)');
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test('a person makes a todo, marks it done and archives it; each step is stored as theirs', async () => {
    const on = await tab(service, 'todo');
    await signIn(on, asAda);
    await open(on, '#/todos/new');
    await on.page.locator('input[name=title]').fill('Buy milk');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created todo \d+\./u));
    const [made] = await rows<{ id: string; title: string; status: string; owner: string }>(db.sql, 'SELECT id::text, title, status, owner FROM todo');
    expect(made).toEqual({ id: made?.id ?? '', title: 'Buy milk', status: 'open', owner: 'ada' });
    await open(on, '#/todos');
    await shown(on.page.locator('.t-card').filter({ hasText: 'Buy milk' }));
    await on.shot('1-todos');
    await open(on, `#/todos/${made?.id ?? ''}`);
    // Renaming starts from the title the todo has.
    const title = on.page.locator('[name=title]');
    await shown(title);
    expect(await title.inputValue()).toBe('Buy milk');
    await title.fill('Buy oat milk');
    await on.page.getByRole('button', { name: 'Rename' }).click();
    await shown(on.page.getByText('Rename: done.'));
    expect(await rows(db.sql, 'SELECT title FROM todo WHERE id = $1', made?.id)).toEqual([{ title: 'Buy oat milk' }]);
    await on.page.getByRole('button', { name: /Move to done/u }).click();
    await shown(on.page.getByText('Moved to done.'));
    await on.shot('2-todo-done');
    expect(await rows(db.sql, 'SELECT status FROM todo WHERE id = $1', made?.id)).toEqual([{ status: 'done' }]);
    await on.page.getByRole('button', { name: /Archive/u }).click();
    await shown(on.page.getByText('Archive: done.'));
    expect(await rows(db.sql, 'SELECT status FROM todo WHERE id = $1', made?.id)).toEqual([{ status: 'archived' }]);
    expect(on.errors).toEqual([]);
    await on.close();
  });

  test("another person sees none of ada's todos, and cannot open one by its address", async () => {
    const [mine] = await rows<{ id: string }>(db.sql, "SELECT id::text FROM todo WHERE owner = 'ada'");
    const on = await tab(service, 'todo');
    await signIn(on, asBo);
    await open(on, '#/todos');
    await shown(on.page.getByText('No todos yet.'));
    await open(on, `#/todos/${mine?.id ?? ''}`);
    await shown(on.page.getByText('There is no such record.'));
    await on.shot('3-not-yours');
    expect(on.errors).toEqual([]);
    await on.close();
  });
});

describe("lending, whose fields carry settings: the form checks them before the service does", () => {
  const AUDIENCE = 'lending';
  let db: Database;
  let idp: IdentityProvider;
  let service: Service;
  let asAda = '';

  beforeAll(async () => {
    db = await database('ui_lending');
    // The tables the old, hand-written service keeps: the new one adopts them.
    await db.sql.unsafe(await Bun.file(join(REPO, 'examples', 'legacy-lending', 'schema.sql')).text());
    idp = await identityProvider(AUDIENCE);
    asAda = await idp.tokenFor('ada');
    const app = await releaseBuild(join(REPO, 'examples', 'lending'), join(root.dir, 'lending'));
    service = await serve(app, { PICKLE_DATABASE_URL: db.url, PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE });
  }, 180_000);

  afterAll(async () => {
    await service.stop();
    await idp.stop();
    await db.drop();
  });

  test('a blank name, a deposit below zero and a loan past 28 days are caught on the form; what passes is stored', async () => {
    const on = await tab(service, 'lending');
    await signIn(on, asAda);
    // Member.name: {blank: false}. The hint says so before anything is typed, and a blank name is refused.
    await open(on, '#/members/new');
    await shown(on.page.getByText('Must not be blank.').first());
    await on.page.locator('input[name=name]').fill('   ');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText('Check the fields marked below.'));
    await shown(on.page.locator('[role=alert]').filter({ hasText: 'Must not be blank.' }).first());
    await on.shot('1-member-blank');
    expect(await rows(db.sql, 'SELECT id FROM members')).toEqual([]);
    await on.page.locator('input[name=name]').fill('Ada Lovelace');
    await on.page.locator('input[name=email]').fill('ada@example.com');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created member \d+\./u));
    expect(await rows(db.sql, 'SELECT name, email FROM members')).toEqual([{ name: 'Ada Lovelace', email: 'ada@example.com' }]);

    // Tool.deposit: {default: 0, atLeast: 0}. Below zero is refused; left empty, it is 0.
    await open(on, '#/tools/new');
    await on.page.locator('input[name=name]').fill('Drill');
    await on.page.locator('input[name=deposit]').fill('-5');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.locator('[role=alert]').filter({ hasText: 'At least 0.00.' }));
    await on.shot('2-tool-deposit');
    expect(await rows(db.sql, 'SELECT id FROM tools')).toEqual([]);
    await on.page.locator('input[name=deposit]').fill('');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created tool \d+\./u));
    expect(await rows(db.sql, 'SELECT name, deposit_cents FROM tools')).toEqual([{ name: 'Drill', deposit_cents: '0' }]);

    // Loan.days: {atLeast: 1, atMost: 28}.
    await open(on, '#/loans/new');
    await shown(on.page.getByText('From 1 to 28.'));
    await on.page.locator('select[name=member]').selectOption({ label: 'Ada Lovelace' });
    await on.page.locator('select[name=tool]').selectOption({ label: 'Drill' });
    await on.page.locator('input[name=days]').fill('30');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.locator('[role=alert]').filter({ hasText: 'At most 28.' }));
    await on.shot('3-loan-days');
    expect(await rows(db.sql, 'SELECT id FROM loans')).toEqual([]);
    await on.page.locator('input[name=days]').fill('14');
    await on.page.getByRole('button', { name: 'Create' }).click();
    await shown(on.page.getByText(/Created loan \d+\./u));
    await on.shot('4-loan');
    expect(await rows(db.sql, 'SELECT days, status FROM loans')).toEqual([{ days: 14, status: 'out' }]);
    expect(on.errors).toEqual([]);
    await on.close();
  });
});
