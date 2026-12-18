// M0 exit gate: a fresh checkout of the pilot builds, verifies and serves with no model at all,
// from the committed cache alone; and two checkouts build the same app, byte for byte.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Run, Service } from '../src/index.ts';
import { REPO, checkout, pickle, scratch, serve, tree } from '../src/index.ts';

const PILOT = join(REPO, 'examples', 'pilot');
const NO_MODEL = { PICKLE_MODEL_PROVIDER: 'none' };
const TOKEN = 'e2e-token';

/** The id of a created record, from a reply body. */
function idOf(body: unknown): number {
  const id: unknown = typeof body === 'object' && body !== null && 'id' in body ? body.id : undefined;
  if (typeof id !== 'number') {
    throw new Error(`No id in ${JSON.stringify(body)}`);
  }
  return id;
}

let root: Awaited<ReturnType<typeof scratch>>;
let first: string;
let built: Run;

beforeAll(async () => {
  root = await scratch();
  first = await checkout(PILOT, join(root.dir, 'first'));
  built = await pickle(['build', '--release', '--dir', first], NO_MODEL);
}, 180_000);

afterAll(async () => {
  await root.cleanup();
});

describe('a release build of the pilot', () => {
  test('is verified without a model', async () => {
    expect({ code: built.code, tail: built.out.trim().split('\n').at(-1) }).toEqual({ code: 0, tail: 'build verified' });
    const report: unknown = JSON.parse(await readFile(join(first, '.pickle', 'build', 'report.json'), 'utf8'));
    expect(report).toMatchObject({ ok: true, mode: 'release', modelCalls: 0, failures: [], questions: [] });
  });

  test('says each rule was verified, with its property and scenarios', () => {
    expect(built.out).toContain('ok   discount-never-negative [@prove], property passed (200 runs), scenarios 1/1');
    expect(built.out).toContain('ok   discount-takes-percent-off, property passed (200 runs), scenarios 2/2');
    expect(built.out).toContain('ok   paid-cart-keeps-total, property passed (200 runs), scenarios 1/1');
    expect(built.out).toMatch(/model calls 0 \(\$0\.0000\)/u);
    expect(built.out).not.toContain('with its white space folded');
  });

  test('reports the rule tagged @prove proved on the model: Leadline re-checks the committed proof with Lean', async () => {
    expect(built.err).toContain('  prove: discount-never-negative\n');
    expect(built.out).toContain(
      '       proof: proved on the model: Leadline re-checked the proof on its model of applyCoupon in .leadline/evidence/applyCoupon/discount-never-negative: no bug found in the encoding\n',
    );
    const report: unknown = JSON.parse(await readFile(join(first, '.pickle', 'build', 'report.json'), 'utf8'));
    expect(report).toMatchObject({
      rules: [
        { id: 'discount-never-negative', verdict: 'verified', assurance: 'proved-on-model', proof: { outcome: 'proved-on-model' } },
        { id: 'discount-takes-percent-off', verdict: 'verified', assurance: 'checked' },
        { id: 'paid-cart-keeps-total', verdict: 'verified', assurance: 'checked' },
      ],
    });
  });

  test('writes no line that ends in white space', async () => {
    const app = await tree(join(first, '.pickle', 'build', 'app'));
    const trailing = [...app].flatMap(([path, text]) => text.split('\n').flatMap((line, i) => (/\s$/u.test(line) ? [`${path}:${String(i + 1)}`] : [])));
    expect(trailing).toEqual([]);
  });
});

describe('the built service', () => {
  let service: Service;
  /** `token` null sends no Authorization header (undefined would fall back to the default). */
  const call = async (method: string, path: string, body?: unknown, token: string | null = TOKEN): Promise<{ status: number; body: unknown }> => {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(token === null ? {} : { authorization: `Bearer ${token}` }) };
    const response = await fetch(`${service.url}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    service = await serve(join(first, '.pickle', 'build', 'app'), {
      PICKLE_DATABASE: join(root.dir, 'pilot.sqlite'),
      PICKLE_API_TOKENS: `e2e=${TOKEN}`,
    });
  }, 30_000);

  afterAll(async () => {
    await service.stop();
  });

  test('creates a cart and applies a coupon, rounding down to the cent', async () => {
    const created = await call('POST', '/carts', { total: 9999 });
    expect(created).toMatchObject({ status: 201, body: { total: 9999, status: 'open' } });
    const id = idOf(created.body);
    expect(await call('POST', `/carts/${id}/apply-coupon`, { percent: 15 })).toMatchObject({ status: 200, body: { cart: { total: 8499 } } });
    expect(await call('GET', `/carts/${id}`)).toMatchObject({ status: 200, body: { total: 8499 } });
  });

  test('refuses what the rules and the shape forbid', async () => {
    const id = idOf((await call('POST', '/carts', { total: 100 })).body);
    expect((await call('POST', `/carts/${id}/apply-coupon`, { percent: 150 })).status).toBe(422);
    expect((await call('POST', `/carts/${id}/status`, { to: 'paid' })).status).toBe(200);
    expect((await call('POST', `/carts/${id}/status`, { to: 'open' })).status).toBe(409);
    expect((await call('POST', '/carts', { total: 1.5 })).status).toBe(400);
    expect((await call('POST', '/carts', { total: 1, extra: true })).status).toBe(400);
    expect((await call('GET', '/carts/abc')).status).toBe(400);
    expect((await call('GET', `/carts/${id}`, undefined, null)).status).toBe(401);
    expect((await call('GET', `/carts/${id}`, undefined, 'wrong')).status).toBe(401);
  });
});

test('a second checkout builds the same app, byte for byte', async () => {
  const second = await checkout(PILOT, join(root.dir, 'second'));
  const again = await pickle(['build', '--release', '--dir', second], NO_MODEL);
  expect(again.code).toBe(0);
  const a = await tree(join(first, '.pickle', 'build', 'app'));
  const b = await tree(join(second, '.pickle', 'build', 'app'));
  expect([...b.keys()]).toEqual([...a.keys()]);
  const differing = [...a].filter(([path, text]) => b.get(path) !== text).map(([path]) => path);
  expect(differing).toEqual([]);
}, 180_000);

test('a release build with nothing cached fails, asks no model and says what to do', async () => {
  const bare = await checkout(PILOT, join(root.dir, 'bare'));
  await rm(join(bare, '.pickle', 'cache'), { recursive: true, force: true });
  const result = await pickle(['build', '--release', '--dir', bare], { PICKLE_MODEL_PROVIDER: 'claude-cli' });
  expect(result.code).toBe(1);
  expect(result.out).toContain('A release build calls no model');
  expect(result.out).toContain('Run a dev build and commit .pickle/cache.');
  expect(result.out.trim().endsWith('build failed')).toBe(true);
  expect(await readdir(join(bare, '.pickle'))).not.toContain('cache');
}, 60_000);
