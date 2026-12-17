// Acceptance tests for examples/pilot. They are written by hand from what its feature file and shape
// file mean, not from the code pickle generated, and they never use the model-written steps: they
// start the release build and use it over HTTP, as a client would, against its own SQLite file.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Service } from '../src/index.ts';
import { REPO, client, releaseBuild, scratch, serve, wholeNumbers } from '../src/index.ts';

const TOKEN = 'acceptance-token';
/** The most cents money may be, either way from zero: $99,999,999,999.99. */
const MONEY_LIMIT = 9_999_999_999_999;

/** The intended total after a coupon: the percent taken off, rounded down to the cent, worked out exactly. */
function discounted(total: number, percent: number): number {
  return Number((BigInt(total) * BigInt(100 - percent)) / 100n);
}

function idOf(body: unknown): number {
  const id: unknown = typeof body === 'object' && body !== null && 'id' in body ? body.id : undefined;
  if (typeof id !== 'number') {
    throw new Error(`No id in ${JSON.stringify(body)}`);
  }
  return id;
}

let root: Awaited<ReturnType<typeof scratch>>;
let app: string;
let service: Service;
const env = (): Record<string, string> => ({ PICKLE_DATABASE: join(root.dir, 'pilot.sqlite'), PICKLE_API_TOKENS: `acceptance=${TOKEN}` });
const call = client(() => service, TOKEN);

async function cart(total: number): Promise<number> {
  const created = await call('POST', '/carts', { total });
  expect(created).toMatchObject({ status: 201, body: { total, status: 'open' } });
  return idOf(created.body);
}

async function totalOf(id: number): Promise<unknown> {
  const read = await call('GET', `/carts/${id}`);
  expect(read.status).toBe(200);
  return read.body;
}

beforeAll(async () => {
  root = await scratch();
  app = await releaseBuild(join(REPO, 'examples', 'pilot'), join(root.dir, 'pilot'));
  service = await serve(app, env());
}, 180_000);

afterAll(async () => {
  await service.stop();
  await root.cleanup();
});

describe('a coupon takes its percent off the cart total, rounded down to the cent', () => {
  test.each([
    [8000, 10, 7200],
    [99, 50, 49],
    [5000, 100, 0],
    [9999, 15, 8499],
    [12_345, 33, 8271],
    [1, 99, 0],
    [1, 0, 1],
    [0, 50, 0],
    [MONEY_LIMIT, 1, 9_899_999_999_999],
    [MONEY_LIMIT, 99, 99_999_999_999],
  ])('a total of %p cents with %p percent off is %p cents', async (total, percent, expected) => {
    const id = await cart(total);
    expect(await call('POST', `/carts/${id}/apply-coupon`, { percent })).toMatchObject({ status: 200, body: { cart: { id, total: expected, status: 'open' } } });
    expect(await totalOf(id)).toEqual({ id, total: expected, status: 'open' });
  });

  test('for totals across the whole range money allows, and every percent', async () => {
    const totals = wholeNumbers(0, MONEY_LIMIT, 60, 7);
    const percents = wholeNumbers(0, 100, 60, 11);
    const wrong: string[] = [];
    for (const [i, total] of totals.entries()) {
      const percent = percents[i % percents.length] ?? 0;
      const id = await cart(total);
      const applied = await call('POST', `/carts/${id}/apply-coupon`, { percent });
      const expected = discounted(total, percent);
      if (applied.status !== 200 || JSON.stringify(applied.body) !== JSON.stringify({ cart: { id, total: expected, status: 'open' } })) {
        wrong.push(`${total} at ${percent}%: expected ${expected}, got ${applied.status} ${JSON.stringify(applied.body)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('coupons applied one after another each round down', async () => {
    const id = await cart(999);
    await call('POST', `/carts/${id}/apply-coupon`, { percent: 10 });
    await call('POST', `/carts/${id}/apply-coupon`, { percent: 10 });
    expect(await totalOf(id)).toMatchObject({ total: discounted(discounted(999, 10), 10) });
    expect(discounted(discounted(999, 10), 10)).toBe(809);
  });

  test('coupons sent at the same time are each applied once, one after another', async () => {
    const id = await cart(100_000);
    const replies = await Promise.all(Array.from({ length: 12 }, () => call('POST', `/carts/${id}/apply-coupon`, { percent: 10 })));
    expect(replies.map((r) => r.status)).toEqual(Array.from({ length: 12 }, () => 200));
    let expected = 100_000;
    for (let i = 0; i < 12; i += 1) {
      expected = discounted(expected, 10);
    }
    expect(await totalOf(id)).toMatchObject({ total: expected });
  });
});

describe('a discount never makes the total negative and never raises it', () => {
  test('a full discount leaves nothing, and another coupon keeps it at nothing', async () => {
    const id = await cart(5000);
    expect((await call('POST', `/carts/${id}/apply-coupon`, { percent: 100 })).body).toMatchObject({ cart: { total: 0 } });
    expect((await call('POST', `/carts/${id}/apply-coupon`, { percent: 100 })).body).toMatchObject({ cart: { total: 0 } });
  });

  test('a percent outside 0 to 100 is refused, and the total is left as it was', async () => {
    const id = await cart(5000);
    for (const percent of [101, -1, 1000]) {
      const refused = await call('POST', `/carts/${id}/apply-coupon`, { percent });
      expect(refused).toMatchObject({ status: 422, body: { error: 'precondition-failed', unmet: ['the percent is at least 0 and at most 100'] } });
    }
    expect(await totalOf(id)).toMatchObject({ total: 5000 });
  });

  test('a cart whose total is below zero gets no coupon, and keeps its total', async () => {
    const id = await cart(-250);
    expect(await call('POST', `/carts/${id}/apply-coupon`, { percent: 10 })).toMatchObject({ status: 422, body: { error: 'precondition-failed' } });
    expect(await totalOf(id)).toMatchObject({ total: -250 });
  });
});

describe('a coupon does not change a paid cart', () => {
  test('the total stays as it was, whatever the percent', async () => {
    const id = await cart(2000);
    expect(await call('POST', `/carts/${id}/status`, { to: 'paid' })).toMatchObject({ status: 200, body: { status: 'paid', total: 2000 } });
    for (const percent of [10, 100, 0]) {
      expect(await call('POST', `/carts/${id}/apply-coupon`, { percent })).toMatchObject({ status: 200, body: { cart: { total: 2000, status: 'paid' } } });
    }
    expect(await totalOf(id)).toEqual({ id, total: 2000, status: 'paid' });
  });
});

describe('a cart moves only along its machine: open to paid, open to cancelled', () => {
  test.each([
    [[], 'paid', 200],
    [[], 'cancelled', 200],
    [[], 'open', 409],
    [['paid'], 'open', 409],
    [['paid'], 'cancelled', 409],
    [['paid'], 'paid', 409],
    [['cancelled'], 'open', 409],
    [['cancelled'], 'paid', 409],
  ])('after %p, moving to %p replies %p', async (before, to, status) => {
    const id = await cart(100);
    for (const step of before) {
      expect((await call('POST', `/carts/${id}/status`, { to: step })).status).toBe(200);
    }
    const moved = await call('POST', `/carts/${id}/status`, { to });
    expect(moved.status).toBe(status);
    expect(await totalOf(id)).toMatchObject({ status: status === 200 ? to : (before.at(-1) ?? 'open') });
  });

  test('a state the machine does not have is refused', async () => {
    const id = await cart(100);
    expect(await call('POST', `/carts/${id}/status`, { to: 'shipped' })).toMatchObject({ status: 400, body: { error: 'invalid-request' } });
    expect(await call('POST', `/carts/${id}/status`, { to: 'paid', reason: 'x' })).toMatchObject({ status: 400 });
  });
});

describe('requests', () => {
  test('a new cart must have a whole number of cents within the money range, and nothing else', async () => {
    for (const body of [{ total: 1.5 }, { total: '100' }, {}, { total: 1, status: 'paid' }, { total: MONEY_LIMIT + 1 }, { total: -MONEY_LIMIT - 1 }, [], 'not json', '{"total": 1']) {
      expect(await call('POST', '/carts', body)).toMatchObject({ status: 400 });
    }
  });

  test('a coupon must be a whole percent', async () => {
    const id = await cart(100);
    for (const body of [{ percent: 1.5 }, { percent: '10' }, {}, { percent: 10, code: 'X' }]) {
      expect(await call('POST', `/carts/${id}/apply-coupon`, body)).toMatchObject({ status: 400 });
    }
    expect(await totalOf(id)).toMatchObject({ total: 100 });
  });

  test('a cart that does not exist is not found, and an id that is not a number is refused', async () => {
    expect((await call('GET', '/carts/999999')).status).toBe(404);
    expect((await call('POST', '/carts/999999/apply-coupon', { percent: 10 })).status).toBe(404);
    expect((await call('POST', '/carts/999999/status', { to: 'paid' })).status).toBe(404);
    expect((await call('GET', '/carts/abc')).status).toBe(400);
    expect((await call('GET', '/carts/0')).status).toBe(400);
  });

  test('every route needs a valid token', async () => {
    const id = await cart(100);
    const routes: readonly (readonly [string, string, unknown])[] = [
      ['POST', '/carts', { total: 1 }],
      ['GET', '/carts', undefined],
      ['GET', `/carts/${id}`, undefined],
      ['POST', `/carts/${id}/status`, { to: 'paid' }],
      ['POST', `/carts/${id}/apply-coupon`, { percent: 50 }],
    ];
    for (const [method, path, body] of routes) {
      expect((await call(method, path, body, null)).status).toBe(401);
      expect((await call(method, path, body, 'not-the-token')).status).toBe(401);
    }
    expect(await totalOf(id)).toEqual({ id, total: 100, status: 'open' });
  });

  test('the list holds the carts made', async () => {
    const id = await cart(4242);
    const listed = await call('GET', '/carts');
    expect(listed.status).toBe(200);
    const items: unknown = typeof listed.body === 'object' && listed.body !== null && 'items' in listed.body ? listed.body.items : undefined;
    expect(Array.isArray(items) ? items.filter((item: unknown) => JSON.stringify(item) === JSON.stringify({ id, total: 4242, status: 'open' })) : []).toHaveLength(1);
  });
});

describe('the database', () => {
  test('carts, their totals and their states outlive a restart of the service', async () => {
    const open = await cart(1234);
    await call('POST', `/carts/${open}/apply-coupon`, { percent: 25 });
    const paid = await cart(500);
    await call('POST', `/carts/${paid}/status`, { to: 'paid' });
    await service.stop();
    service = await serve(app, env());
    expect(await totalOf(open)).toEqual({ id: open, total: 925, status: 'open' });
    expect(await totalOf(paid)).toEqual({ id: paid, total: 500, status: 'paid' });
    expect((await call('POST', `/carts/${paid}/status`, { to: 'open' })).status).toBe(409);
  }, 30_000);
});
