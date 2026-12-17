// examples/hello, the smallest service: one operation on no entity that needs no sign-in, and one
// rule. A fresh checkout builds it from the committed cache with no model, and the service answers.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Run, Service } from '../src/index.ts';
import { REPO, checkout, pickle, scratch, serve } from '../src/index.ts';

const HELLO = join(REPO, 'examples', 'hello');
const NO_MODEL = { PICKLE_MODEL_PROVIDER: 'none' };

let root: Awaited<ReturnType<typeof scratch>>;
let dir: string;
let built: Run;

beforeAll(async () => {
  root = await scratch();
  dir = await checkout(HELLO, join(root.dir, 'hello'));
  built = await pickle(['build', '--release', '--dir', dir], NO_MODEL);
}, 180_000);

afterAll(async () => {
  await root.cleanup();
});

describe('a release build of examples/hello', () => {
  test('is verified without a model, with no warnings', async () => {
    expect({ code: built.code, tail: built.out.trim().split('\n').at(-1) }).toEqual({ code: 0, tail: 'build verified' });
    expect(built.out).toContain('ok   greeting-names-the-visitor, property passed (200 runs), scenarios 2/2');
    expect(built.out).not.toContain('warning:');
    const report: unknown = JSON.parse(await readFile(join(dir, '.pickle', 'build', 'report.json'), 'utf8'));
    expect(report).toMatchObject({ ok: true, mode: 'release', modelCalls: 0, failures: [], questions: [] });
  });
});

describe('the built service', () => {
  let service: Service;
  const greet = async (body: unknown): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(`${service.url}/operations/greet`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    service = await serve(join(dir, '.pickle', 'build', 'app'), { PICKLE_DATABASE: join(root.dir, 'hello.sqlite'), PICKLE_API_TOKENS: '' });
  }, 30_000);

  afterAll(async () => {
    await service.stop();
  });

  test('greets a visitor by name, with no sign-in', async () => {
    expect(await greet({ name: 'Ada' })).toEqual({ status: 200, body: { message: 'Hello, Ada!' } });
  });

  test('refuses a request without a name or with other fields', async () => {
    expect((await greet({})).status).toBe(400);
    expect((await greet({ name: 'Ada', extra: true })).status).toBe(400);
    expect((await greet({ name: 3 })).status).toBe(400);
  });
});
