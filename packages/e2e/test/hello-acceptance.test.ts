// Acceptance tests for examples/hello. They are written by hand from what its feature file and shape
// file mean, not from the code pickle generated, and they never use the model-written steps: they
// start the release build and use it over HTTP and from its command line, as a client would.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Service } from '../src/index.ts';
import { REPO, client, releaseBuild, runApp, scratch, serve } from '../src/index.ts';

/** The longest text a request may carry in one field. */
const MAX_TEXT = 10_000;

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let service: Service;
const env = (): Record<string, string> => ({ PICKLE_DATABASE: join(root.dir, 'hello.sqlite'), PICKLE_API_TOKENS: 'someone=a-token' });
const call = client(() => service, null);
const greet = (body: unknown): ReturnType<typeof call> => call('POST', '/operations/greet', body);

beforeAll(async () => {
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'hello'), join(root.dir, 'hello'));
  service = await serve(app, env());
}, 180_000);

afterAll(async () => {
  await service.stop();
  await root.cleanup();
});

describe('a greeting is "Hello, ", the name and "!"', () => {
  test.each([
    ['a name', 'Ada'],
    ['a name of two words', 'Grace Hopper'],
    ['an empty name', ''],
    ['a name with spaces around it', '  two spaces each side  '],
    ['accented letters', 'Zoë Ñúñez'],
    ['another script', '李小龍'],
    ['emoji', '👋🏽 Ada'],
    ['quotes, markup and a backslash', '"quoted" <b>bold</b> & \\ back'],
    ['a line break and a tab', 'line\nbreak\ttab'],
    ['the longest name a request may carry', 'x'.repeat(MAX_TEXT)],
  ])('greets %s by name, exactly', async (_case, name) => {
    expect(await greet({ name })).toEqual({ status: 200, body: { message: `Hello, ${name}!` } });
  });

  test('needs no sign-in, and a token does not change the greeting', async () => {
    expect(await call('POST', '/operations/greet', { name: 'Ada' }, 'a-token')).toEqual({ status: 200, body: { message: 'Hello, Ada!' } });
    expect(await call('POST', '/operations/greet', { name: 'Ada' }, 'not-a-token')).toMatchObject({ status: 200 });
  });

  test('from the command line too', async () => {
    const run = await runApp(app, ['run', 'greet', JSON.stringify({ name: 'Grace' })], env());
    expect({ code: run.code, reply: JSON.parse(run.out) as unknown }).toEqual({ code: 0, reply: { message: 'Hello, Grace!' } });
  });
});

describe('requests', () => {
  test.each([
    [{}],
    [{ name: 3 }],
    [{ name: null }],
    [{ name: ['Ada'] }],
    [{ name: 'Ada', extra: true }],
    [{ name: 'x'.repeat(MAX_TEXT + 1) }],
    [[]],
    ['not json'],
  ])('refuses %p', async (body) => {
    expect(await greet(body)).toMatchObject({ status: 400, body: { error: 'invalid-request' } });
  });

  test('only POST greets, and other paths are not found', async () => {
    expect((await call('GET', '/operations/greet')).status).toBe(405);
    expect((await call('POST', '/operations/wave', { name: 'Ada' })).status).toBe(404);
  });
});
