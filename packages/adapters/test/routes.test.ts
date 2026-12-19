// The route reader, on the ways TypeScript services declare routes, and on the old lending service
// that pickle's brownfield path starts from.
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { typescriptRoutes } from '../src/routes.ts';
import { routesIn, routesInFiles } from '../src/typescript-routes.ts';

/** The routes of a source, without the functions their handlers reach. */
const plain = (source: string): unknown[] => routesIn('app.ts', source).map(({ reaches: _reaches, ...route }) => route);

describe('routes declared by calls', () => {
  test('Express: the body read from req.body, by destructuring and by property, and the query', () => {
    const source = [
      "import express from 'express';",
      'const app = express();',
      "app.post('/members', async (req, res) => {",
      '  const { name, email: address } = req.body;',
      '  res.status(201).json({ name, address });',
      '});',
      "app.get('/members/:id', readMember);",
      "app.put('/members/:id', auth, (req, res) => { res.json({ nick: req.body.nick, ['x']: req.body['team'] }); });",
      "app.get('/search', (req, res) => { res.json([req.query.q, req.query['page']]); });",
      "app.all('/health', (_req, res) => res.send('ok'));",
      'function readMember(req, res) { res.json({ id: req.params.id }); }',
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/members', line: 3, body: ['name', 'email'], query: [] },
      { method: 'GET', path: '/members/:id', line: 7, body: [], query: [] },
      { method: 'PUT', path: '/members/:id', line: 8, body: ['nick', 'team'], query: [] },
      { method: 'GET', path: '/search', line: 9, body: [], query: ['q', 'page'] },
      { method: 'ANY', path: '/health', line: 10, body: [], query: [] },
    ]);
    expect(routesIn('app.ts', source)[1]?.reaches).toEqual([{ name: 'readMember', line: 11 }]);
  });

  test('Hono: the body read from c.req.json(), and the query from c.req.query', () => {
    const source = [
      "import { Hono } from 'hono';",
      'const app = new Hono();',
      "app.post('/tools', async (c) => {",
      '  const body = await c.req.json();',
      "  return c.json({ name: body.name, deposit: body['deposit_cents'], limit: c.req.query('limit') }, 201);",
      '});',
      "app.delete('/tools/:id', (c) => c.body(null, 204));",
      "app.patch('/tools/:id', async (c) => { const { name } = await c.req.json(); return c.json({ name }); });",
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/tools', line: 3, body: ['name', 'deposit_cents'], query: ['limit'] },
      { method: 'DELETE', path: '/tools/:id', line: 7, body: [], query: [] },
      { method: 'PATCH', path: '/tools/:id', line: 8, body: ['name'], query: [] },
    ]);
  });

  test('a call with a path but no handler is not a route', () => {
    const source = [
      "const hit = cache.get('/members');",
      "cache.delete('/members/1', 1);",
      "headers.get('/x', 'y');",
      "app.get('members', (req, res) => res.end());",
      'app.get(path, (req, res) => res.end());',
    ].join('\n');
    expect(plain(source)).toEqual([]);
  });
});

describe('the other ways services declare routes', () => {
  test("Fastify's route objects, each method of a list, and the body and query its schema declares", () => {
    const source = [
      "import { z } from 'zod';",
      'const Grant = z.object({ name: z.string(), seats: z.number() });',
      'export const registerGrants = async (server) => {',
      '  server.route({',
      "    method: ['POST', 'PUT'],",
      "    url: '/grants',",
      '    schema: { body: Grant.extend({ note: z.string() }).strict(), querystring: z.object({ dryRun: z.boolean() }) },',
      '    handler: async (req) => grant(req.body),',
      '  });',
      "  server.route({ method: 'GET', url: '/grants/:id', schema: { querystring: { type: 'object', properties: { expand: { type: 'string' } } } }, handler(req) { return req.params.id; } });",
      "  server.route({ method: 'HEAD', url: '/grants', handler: () => null });",
      '};',
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/grants', line: 4, body: ['name', 'seats', 'note'], query: ['dryRun'] },
      { method: 'PUT', path: '/grants', line: 4, body: ['name', 'seats', 'note'], query: ['dryRun'] },
      { method: 'GET', path: '/grants/:id', line: 10, body: [], query: ['expand'] },
    ]);
  });

  test("NestJS controllers: the controller's path, each method's, and the fields of a DTO, its base and its mapped types", () => {
    const source = [
      "@Controller({ path: 'v2/teams' })",
      'export class TeamsController {',
      "  @Post('/') @HttpCode(201)",
      '  create(@Body() body: CreateTeam, @Query(\'dryRun\') dry: string) { return this.teams.create(body); }',
      "  @Patch(':id')",
      '  update(@Param(\'id\') id: string, @Body() body: UpdateTeam) { return body; }',
      "  @Get(['', 'all'])",
      '  list(@Query() page: Page) { return page; }',
      '  helper() { return 1; }',
      '}',
      'class Named { name: string; }',
      'class CreateTeam extends Named { slug: string; private: boolean; }',
      "class UpdateTeam extends PartialType(OmitType(CreateTeam, ['slug'])) {}",
      'class Page { limit?: number; after?: string; }',
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/v2/teams', line: 3, body: ['name', 'slug', 'private'], query: ['dryRun'] },
      { method: 'PATCH', path: '/v2/teams/:id', line: 5, body: ['name', 'private'], query: [] },
      { method: 'GET', path: '/v2/teams', line: 7, body: [], query: ['limit', 'after'] },
    ]);
  });

  test("Express's router.route chains, Hono's on, basePath and zValidator, and a schema's parse of the body", () => {
    const source = [
      "import { Hono } from 'hono';",
      "const api = new Hono().basePath('/api');",
      "const Book = z.object({ title: z.string(), pages: z.number() }).omit({ pages: true });",
      "api.post('/books', zValidator('json', Book), zValidator('param', z.object({ id: z.string() })), (c) => c.json(c.req.valid('json')));",
      "api.on(['PUT', 'patch'], '/books/:id', async (c) => { const book = Book.parse(await c.req.json()); return c.json(book.title); });",
      "router.route('/shelves').get(listShelves).post(validate(z.object({ label: z.string() })), addShelf);",
      "api.get('/search', zValidator('query', z.object({ q: z.string() })), (c) => c.json([]));",
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/api/books', line: 4, body: ['title'], query: [] },
      { method: 'PUT', path: '/api/books/:id', line: 5, body: ['title'], query: [] },
      { method: 'PATCH', path: '/api/books/:id', line: 5, body: ['title'], query: [] },
      { method: 'POST', path: '/shelves', line: 6, body: ['label'], query: [] },
      { method: 'GET', path: '/shelves', line: 6, body: [], query: [] },
      { method: 'GET', path: '/api/search', line: 7, body: [], query: ['q'] },
    ]);
  });

  test('Next.js: the handlers a route file exports, under the folders after app, and the default export of a file under pages/api', () => {
    const route = [
      'export async function POST(request: Request) { const { title, done } = await request.json(); return Response.json({ title, done }); }',
      "export const GET = withAuth(async (request) => Response.json(new URL(request.url).searchParams.get('page')));",
      'const remove = (request) => new Response(null);',
      'export { remove as DELETE, helper };',
    ].join('\n');
    const at = (path: string, source: string): unknown[] => routesInFiles([{ path, source }], '/repo').map(({ reaches: _reaches, file: _file, ...r }) => r);
    expect(at('apps/web/app/api/(admin)/teams/[teamId]/todos/route.ts', route)).toEqual([
      { method: 'POST', path: '/api/teams/:teamId/todos', line: 1, body: ['title', 'done'], query: [] },
      { method: 'GET', path: '/api/teams/:teamId/todos', line: 2, body: [], query: ['page'] },
      { method: 'DELETE', path: '/api/teams/:teamId/todos', line: 4, body: [], query: [] },
    ]);
    expect(at('src/app/api/files/[...path]/route.ts', 'export function GET() { return new Response(); }')).toEqual([{ method: 'GET', path: '/api/files/*', line: 1, body: [], query: [] }]);
    expect(at('src/app/_lib/route.ts', 'export function GET() { return new Response(); }')).toEqual([]);
    expect(at('src/pages/api/users/[id].ts', 'export default function handler(req, res) { res.json(req.body.name); }')).toEqual([
      { method: 'ANY', path: '/api/users/:id', line: 1, body: ['name'], query: [] },
    ]);
    expect(at('src/components/route.ts', 'export function GET() { return 1; }')).toEqual([]);
  });
});

describe('the routes of a folder', () => {
  test('a router mounted in another file, by import, require or register, is under its prefixes, and a schema may come from a file beside it', () => {
    const files = [
      { path: 'app.ts', source: ["import users from './routes/users';", "const app = express();", "app.use('/api', api);", "const api = express.Router();", "api.use('/users', users);", "app.use('/health', require('./routes/health.js'));"].join('\n') },
      { path: 'routes/users.ts', source: ["import { NewUser } from './schemas';", 'const router = express.Router();', "router.post('/', validate(NewUser), (req, res) => res.json(req.body));", "router.get('/:id', (req, res) => res.json(req.params.id));", 'export default router;'].join('\n') },
      { path: 'routes/schemas.ts', source: "export const NewUser = z.object({ email: z.string(), name: z.string() });" },
      { path: 'routes/health.ts', source: "module.exports = router.get('/', (req, res) => res.send('ok'));" },
      { path: 'server.ts', source: ["import { registerV1 } from './v1/index';", "await server.register(registerV1, { prefix: '/v1' });"].join('\n') },
      { path: 'v1/index.ts', source: ["import { registerKeys } from './keys';", 'export const registerV1 = async (server) => {', "  await server.register(registerKeys, { prefix: '/keys' });", "  await server.register(async (inner) => { inner.get('/ping', () => 'pong'); }, { prefix: '/x' });", '};'].join('\n') },
      { path: 'v1/keys.ts', source: ['export const registerKeys = async (server) => {', "  server.route({ method: 'POST', url: '/:keyId/decrypt', schema: { body: z.object({ ciphertext: z.string() }) }, handler: (req) => req.body });", '};'].join('\n') },
    ];
    expect(routesInFiles(files).map((r) => `${r.method} ${r.path} ${r.file}:${String(r.line)} [${r.body.join(',')}]`)).toEqual([
      'POST /api/users routes/users.ts:3 [email,name]',
      'GET /api/users/:id routes/users.ts:4 []',
      'GET /health routes/health.ts:1 []',
      'GET /v1/ping v1/index.ts:4 []',
      'POST /v1/keys/:keyId/decrypt v1/keys.ts:2 [ciphertext]',
    ]);
  });

  test('a router mounted under two prefixes is under each, and two files that mount each other end', () => {
    const files = [
      { path: 'a.ts', source: ["import b from './b';", "app.use('/one', b);", "app.use('/two', b);", "app.get('/a', h);"].join('\n') },
      { path: 'b.ts', source: ["import a from './a';", "router.use('/back', a);", "router.get('/b', h);"].join('\n') },
    ];
    expect(routesInFiles(files).map((r) => `${r.method} ${r.path}`)).toEqual(['GET /back/a', 'GET /one/b', 'GET /two/b']);
  });
});

describe("routes in the object Bun.serve takes", () => {
  test('each method of a path, a function for every method, and handlers in wrappers and other functions', () => {
    const source = [
      'type Handler = (request: Request) => Promise<Response>;',
      'const handle = (work: Handler): Handler => work;',
      'async function readBody(request: Request) { return await request.json(); }',
      'async function rename(request: Request) {',
      '  const body = await readBody(request);',
      "  return Response.json({ name: pick(body, 'name') });",
      '}',
      'function pick(body: unknown, field: string) { return field; }',
      'Bun.serve({',
      '  routes: {',
      "    '/members/:id': {",
      '      GET: handle(async (request) => Response.json(new URL(request.url).searchParams.get(\'fields\'))),',
      '      POST: handle((request) => rename(request)),',
      "      get: (request: Request) => new Response('not a method Bun takes'),",
      '    },',
      "    '/health': () => new Response('ok'),",
      "    '/favicon.ico': new Response('icon'),",
      "    '/about': 'about.html',",
      '  },',
      '});',
    ].join('\n');
    expect(plain(source)).toEqual([
      { method: 'GET', path: '/members/:id', line: 12, body: [], query: ['fields'] },
      { method: 'POST', path: '/members/:id', line: 13, body: ['name'], query: [] },
      { method: 'ANY', path: '/health', line: 16, body: [], query: [] },
    ]);
    expect(routesIn('app.ts', source)[1]?.reaches).toEqual([
      { name: 'handle', line: 2 },
      { name: 'rename', line: 4 },
      { name: 'readBody', line: 3 },
      { name: 'pick', line: 8 },
    ]);
  });
});

describe('the old lending service', () => {
  test('every route, the fields its handler reads, and the line it is declared on', async () => {
    const file = join(import.meta.dir, '..', '..', '..', 'examples', 'legacy-lending', 'src', 'main.ts');
    const source = await Bun.file(file).text();
    const lines = source.split('\n');
    const lineOf = (path: string): number => lines.findIndex((line) => line.includes(`'${path}': {`)) + 1;
    expect(plain(source)).toEqual([
      { method: 'POST', path: '/members', line: lineOf('/members'), body: ['name', 'email'], query: [] },
      { method: 'GET', path: '/members/:id', line: lineOf('/members/:id'), body: [], query: [] },
      { method: 'POST', path: '/tools', line: lineOf('/tools'), body: ['name', 'deposit_cents'], query: [] },
      { method: 'GET', path: '/tools/:id', line: lineOf('/tools/:id'), body: [], query: [] },
      { method: 'POST', path: '/loans', line: lineOf('/loans'), body: ['member_id', 'tool_id', 'days'], query: [] },
      { method: 'GET', path: '/loans', line: lineOf('/loans'), body: [], query: ['member_id'] },
      { method: 'GET', path: '/loans/:id', line: lineOf('/loans/:id'), body: [], query: [] },
      { method: 'POST', path: '/loans/:id/return', line: lineOf('/loans/:id/return'), body: ['days_kept'], query: [] },
    ]);
    const lineOfFunction = (name: string): number => lines.findIndex((line) => new RegExp(`^\\s*(async )?function ${name}\\(`).test(line)) + 1;
    expect(routesIn(file, source)[4]?.reaches.slice(0, 2)).toEqual([
      { name: 'handle', line: lineOfFunction('handle') },
      { name: 'lend', line: lineOfFunction('lend') },
    ]);
  });

  test('the port answers the routes as JSON, and an error for a file that is not there', async () => {
    const file = join(import.meta.dir, '..', '..', '..', 'examples', 'legacy-lending', 'src', 'main.ts');
    const answer = await typescriptRoutes().routes(file);
    expect(answer.ok).toBe(true);
    const routes = answer.ok && typeof answer.value === 'object' && answer.value !== null && 'routes' in answer.value ? answer.value['routes'] : null;
    expect(routes).toHaveLength(8);
    expect(await typescriptRoutes().routes('/nowhere/main.ts')).toEqual({ ok: false, error: 'there is no file /nowhere/main.ts' });
  });

  test("the port reads a folder's source files, each route with its file, and skips tests, declarations, built files and installed packages", async () => {
    const root = await mkdtemp(join(tmpdir(), 'pickle-routes-'));
    try {
      const write = async (path: string, source: string): Promise<void> => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), source);
      };
      await write('src/app.ts', "import items from './items';\napp.use('/items', items);");
      await write('src/items.js', "router.post('/', (req, res) => res.json(req.body.label));");
      await write('src/items.test.ts', "app.get('/test-only', h);");
      await write('src/e2e/items.e2e-spec.ts', "app.get('/e2e-only', h);");
      await write('src/types.d.ts', "app.get('/declared-only', h);");
      await write('node_modules/express/router.js', "app.get('/package-only', h);");
      await write('dist/app.js', "app.get('/built-only', h);");
      await write('.cache/app.ts', "app.get('/hidden-only', h);");
      const answer = await typescriptRoutes().routes(root);
      expect(answer).toEqual({ ok: true, value: { files: 2, routes: [{ method: 'POST', path: '/items', line: 1, body: ['label'], query: [], reaches: [], file: 'src/items.js' }] } });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
