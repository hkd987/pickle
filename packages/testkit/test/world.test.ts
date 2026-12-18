import { describe, expect, test } from 'bun:test';
import type { FunctionCall, JsonValue } from '@pickle/runtime';
import { isFields } from '@pickle/runtime';
import type { ServiceUnderTest } from '../src/world.ts';
import { AssertionFailure, createWorld, nothingReached, routeNamed } from '../src/world.ts';
import { rejection, thrown } from './helpers.ts';

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly accept: string | null;
  readonly body: string;
}

/** A service that records every request and answers by path. */
function recordingService(): { readonly service: ServiceUnderTest; readonly seen: Seen[] } {
  const seen: Seen[] = [];
  const service: ServiceUnderTest = {
    async handle(request) {
      const body = await request.text();
      const { headers } = request;
      seen.push({
        method: request.method,
        url: request.url,
        authorization: headers.get('authorization'),
        contentType: headers.get('content-type'),
        accept: headers.get('accept'),
        body,
      });
      const path = new URL(request.url).pathname;
      if (path === '/empty') {
        return new Response(null, { status: 204 });
      }
      if (path === '/text') {
        return new Response('not json', { status: 500 });
      }
      return Response.json({ path, method: request.method, echo: body });
    },
    close() {
      return Promise.resolve();
    },
  };
  return { service, seen };
}

const reply: JsonValue = { cart: { total: 1250, items: [{ name: 'tea' }, { name: 'cake' }] }, note: null };

describe('requests', () => {
  test('a signed-in request carries the token and a JSON body', async () => {
    const { service, seen } = recordingService();
    const world = createWorld(service, 'tok-123');
    const answer = await world.request('POST', '/orders', { item: 'tea', qty: 2 });
    expect(answer).toEqual({ status: 200, body: { path: '/orders', method: 'POST', echo: '{"item":"tea","qty":2}' } });
    expect(seen).toEqual([
      { method: 'POST', url: 'http://service.test/orders', authorization: 'Bearer tok-123', contentType: 'application/json', accept: 'application/json', body: '{"item":"tea","qty":2}' },
    ]);
  });

  test('an anonymous request has no credentials, and no body means no content type', async () => {
    const { service, seen } = recordingService();
    const world = createWorld(service, 'tok-123');
    await world.requestAnonymously('GET', '/orders?page=2');
    expect(seen).toEqual([{ method: 'GET', url: 'http://service.test/orders?page=2', authorization: null, contentType: null, accept: 'application/json', body: '' }]);
  });

  test('a request with roles carries the token for those roles, and the plain request keeps every role', async () => {
    const { service, seen } = recordingService();
    const world = createWorld(service, 'tok-all', (roles) => `tok-${roles.join('+') || 'none'}`);
    await world.requestWithRoles(['member'], 'POST', '/projects', { name: 'x' });
    await world.requestWithRoles([], 'GET', '/projects');
    await world.request('GET', '/projects');
    expect(seen.map((s) => [s.method, s.authorization, s.body])).toEqual([
      ['POST', 'Bearer tok-member', '{"name":"x"}'],
      ['GET', 'Bearer tok-none', ''],
      ['GET', 'Bearer tok-all', ''],
    ]);
    expect(world.last()).toMatchObject({ status: 200 });
  });

  test('without a token for each set of roles, a request with roles signs in as the plain request does', async () => {
    const { service, seen } = recordingService();
    await createWorld(service, 'tok-123').requestWithRoles(['lead'], 'GET', '/projects');
    expect(seen[0]?.authorization).toBe('Bearer tok-123');
  });

  test('an empty reply reads as null and a non-JSON reply as text', async () => {
    const world = createWorld(recordingService().service, 't');
    expect(await world.request('GET', '/empty')).toEqual({ status: 204, body: null });
    expect(await world.request('GET', '/text')).toEqual({ status: 500, body: 'not json' });
  });

  test('a path must start with a slash', async () => {
    const { service, seen } = recordingService();
    const error = await rejection(createWorld(service, 't').request('GET', 'orders'));
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AssertionFailure);
    expect(error).toHaveProperty('message', 'A path must start with "/": orders');
    expect(seen).toHaveLength(0);
  });

  test('last is the latest reply, and an error before any request', async () => {
    const world = createWorld(recordingService().service, 't');
    const before = thrown(() => world.last());
    expect(before).not.toBeInstanceOf(AssertionFailure);
    expect(before).toHaveProperty('message', 'No request has been made yet in this scenario.');
    await world.request('GET', '/first');
    await world.requestAnonymously('GET', '/empty');
    expect(world.last()).toEqual({ status: 204, body: null });
  });
});

describe('memory', () => {
  test('remembers values, null included, and fails on an unknown key', () => {
    const world = createWorld(recordingService().service, 't');
    world.remember('order', { id: 'o-1' });
    world.remember('nothing', null);
    expect(world.recall('order')).toEqual({ id: 'o-1' });
    expect(world.recall('nothing')).toBeNull();
    const error = thrown(() => world.recall('missing'));
    expect(error).not.toBeInstanceOf(AssertionFailure);
    expect(error).toHaveProperty('message', 'Nothing was remembered as "missing" in this scenario.');
  });

  test('each world has its own memory', () => {
    const { service } = recordingService();
    createWorld(service, 't').remember('k', 1);
    expect(thrown(() => createWorld(service, 't').recall('k'))).toBeInstanceOf(Error);
  });
});

describe('reading replies', () => {
  const world = createWorld(recordingService().service, 't');

  test('get follows dotted paths through objects and lists', () => {
    expect(world.get(reply, 'cart.items.1.name')).toBe('cake');
    expect(world.get(reply, 'cart.items')).toEqual([{ name: 'tea' }, { name: 'cake' }]);
    expect(world.get(reply, 'note')).toBeNull();
    expect(world.number(reply, 'cart.total')).toBe(1250);
    expect(world.text(reply, 'cart.items.0.name')).toBe('tea');
  });

  test('a missing path is an assertion failure that shows the reply', () => {
    for (const path of ['cart.items.x', 'cart.items.5', 'cart.total.cents', 'nothing']) {
      const error = thrown(() => world.get(reply, path));
      expect(error).toBeInstanceOf(AssertionFailure);
      expect(error).toHaveProperty('message', `The reply has no "${path}": {"cart":{"items":[{"name":"tea"},{"name":"cake"}],"total":1250},"note":null}`);
    }
  });

  test('number and text check the type they find', () => {
    const notNumber = thrown(() => world.number(reply, 'cart.items.0.name'));
    expect(notNumber).toBeInstanceOf(AssertionFailure);
    expect(notNumber).toHaveProperty('message', '"cart.items.0.name" is not a number: "tea"');
    const notText = thrown(() => world.text(reply, 'cart.total'));
    expect(notText).toBeInstanceOf(AssertionFailure);
    expect(notText).toHaveProperty('message', '"cart.total" is not text: 1250');
  });

  test('cents converts dollars as written in a step', () => {
    expect(world.cents(12.5)).toBe(1250);
    expect(world.cents(0.29)).toBe(29);
    expect(world.cents(19.99)).toBe(1999);
    expect(world.cents(0)).toBe(0);
  });
});

describe('expectations', () => {
  const world = createWorld(recordingService().service, 't');

  test('expectEqual ignores key order but not list order', () => {
    expect(() => {
      world.expectEqual({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }, 'same');
    }).not.toThrow();
    const error = thrown(() => {
      world.expectEqual([1, 2], [2, 1], 'order');
    });
    expect(error).toBeInstanceOf(AssertionFailure);
    expect(error).toHaveProperty('message', 'order: expected [2,1], got [1,2]');
    expect(thrown(() => {
      world.expectEqual({ total: 2 }, { total: 1 }, 'total');
    })).toHaveProperty('message', 'total: expected {"total":1}, got {"total":2}');
  });

  test('expectStatus fails with the reply body', () => {
    expect(() => {
      world.expectStatus({ status: 201, body: null }, 201);
    }).not.toThrow();
    const error = thrown(() => {
      world.expectStatus({ status: 400, body: { error: 'bad' } }, 201);
    });
    expect(error).toBeInstanceOf(AssertionFailure);
    expect(error).toHaveProperty('message', 'Expected status 201, got 400: {"error":"bad"}');
  });

  test('an AssertionFailure is an Error with its own name', () => {
    const failure = new AssertionFailure('nope');
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe('AssertionFailure');
    expect(failure.message).toBe('nope');
  });
});

/** The message of what a call threw, failing the test when it threw something other than an Error. */
function messageOf(error: unknown): string {
  if (!(error instanceof Error)) {
    throw new Error(`expected an Error, got ${String(error)}`);
  }
  return error.message;
}

// The build's misbound-rules gate reads what each scenario reached (spec/pickle/features/rule-reports.feature).
describe('what a scenario reached', () => {
  const routes = [
    { name: 'listOrders', method: 'GET', path: '/orders' },
    { name: 'getOrder', method: 'GET', path: '/orders/:id' },
    { name: 'placeOrder', method: 'POST', path: '/orders' },
  ];

  test('a request names the first route of its method whose segments match, the query left out', () => {
    expect(routeNamed(routes, 'GET', '/orders?limit=5')).toBe('listOrders');
    expect(routeNamed(routes, 'GET', '/orders/42')).toBe('getOrder');
    expect(routeNamed(routes, 'POST', '/orders')).toBe('placeOrder');
    expect(routeNamed(routes, 'GET', '/orders/')).toBeUndefined();
    expect(routeNamed(routes, 'GET', '/orders/42/items')).toBeUndefined();
    expect(routeNamed(routes, 'POST', '/orders/42')).toBeUndefined();
    expect(routeNamed([], 'GET', '/orders')).toBeUndefined();
  });

  test('requests add the routes they reach, each once, in the order first reached', async () => {
    const reached = nothingReached();
    const world = createWorld({ ...recordingService().service, routes }, 't', () => 't', reached);
    await world.request('POST', '/orders', { item: 'tea' });
    await world.request('GET', '/orders/1');
    await world.requestAnonymously('POST', '/orders', {});
    await world.request('GET', '/health');
    expect(reached).toEqual({ names: ['placeOrder', 'getOrder'], commanded: false });
  });

  test('a service with no routes reaches nothing', async () => {
    const reached = nothingReached();
    await createWorld(recordingService().service, 't', () => 't', reached).request('GET', '/orders');
    expect(reached).toEqual({ names: [], commanded: false });
  });
});

describe('calling a library function', () => {
  const words: FunctionCall<JsonValue, JsonValue> = {
    name: 'words',
    params: ['name'],
    input: { kind: 'object', fields: { name: { kind: 'text' } } },
    output: { kind: 'list', of: { kind: 'text' } },
    call: (input) => {
      const name = isFields(input) ? input['name'] : undefined;
      const text = typeof name === 'string' ? name : '';
      if (text === 'boom') {
        throw new Error('exploded');
      }
      return text === 'bad' ? [1] : text.split(' ');
    },
  };
  const library: ServiceUnderTest = {
    handle: () => Promise.resolve(new Response(null, { status: 404 })),
    close: () => Promise.resolve(),
    calls: [words],
  };
  const world = createWorld(library, 'token');

  test('returns the result for arguments in order', () => {
    expect(world.call('words', ['apply coupon'])).toEqual(['apply', 'coupon']);
  });

  test('a call adds the function it calls to what the scenario reached, and an unknown one adds nothing', () => {
    const reached = nothingReached();
    const recorded = createWorld(library, 'token', () => 'token', reached);
    recorded.call('words', ['a b']);
    thrown(() => recorded.call('nope', ['x']));
    recorded.call('words', ['c']);
    expect(reached).toEqual({ names: ['words'], commanded: false });
  });

  test('a call the step got wrong is an error, not a failure of the code', () => {
    for (const [fn, args, message] of [
      ['nope', ['x'], 'There is no function named "nope"; the functions are words.'],
      ['words', [], 'words takes 1 argument(s) (name); the step passed 0.'],
      ['words', [3], 'words was called with the wrong arguments: the arguments.name must be text, got 3'],
    ] as const) {
      const error = thrown(() => world.call(fn, args));
      expect(error).not.toBeInstanceOf(AssertionFailure);
      expect(messageOf(error)).toBe(message);
    }
    expect(messageOf(thrown(() => createWorld({ ...library, calls: [] }, 't').call('words', ['a'])))).toBe('There are no functions to call here, so none named "words".');
  });

  test('a function that throws or returns the wrong type fails the scenario', () => {
    const threw = thrown(() => world.call('words', ['boom']));
    expect(threw).toBeInstanceOf(AssertionFailure);
    expect(messageOf(threw)).toBe('words threw: exploded');
    const wrong = thrown(() => world.call('words', ['bad']));
    expect(wrong).toBeInstanceOf(AssertionFailure);
    expect(messageOf(wrong)).toBe('words returned a value of the wrong type: the result[0] must be text, got 1');
  });
});
