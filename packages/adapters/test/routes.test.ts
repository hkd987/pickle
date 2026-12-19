// The route reader, on the ways TypeScript services declare routes, and on the old lending service
// that pickle's brownfield path starts from.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { typescriptRoutes } from '../src/routes.ts';
import { routesIn } from '../src/typescript-routes.ts';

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
});
