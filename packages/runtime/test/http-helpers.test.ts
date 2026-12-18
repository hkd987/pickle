import { describe, expect, test } from 'bun:test';
import { internalError, invalid, linkNotFound, matchPath, missingLink, notFound, preconditionFailed, refused, reply, toJson, transitionNotAllowed } from '../src/http.ts';
import { memoryStore } from './memory-store.ts';

describe('links', () => {
  test('linkNotFound is a 422 naming the field, the entity and the id', () => {
    expect(linkNotFound('project', 'Project', 7)).toEqual({
      status: 422,
      body: { error: 'link-not-found', field: 'project', entity: 'Project', id: 7, message: 'No Project has id 7.' },
    });
  });

  async function store() {
    const port = memoryStore();
    await port.migrate([
      { name: 'project', columns: [{ name: 'name', kind: 'text', initial: '' }] },
      { name: 'note', owned: true, columns: [{ name: 'text', kind: 'text', initial: '' }] },
    ]);
    const project = await port.all.insert('project', { name: 'Apollo' });
    const note = await port.transaction({ kind: 'owner', subject: 'ada' }, (tx) => tx.insert('note', { text: 'mine' }));
    return { port, project, note };
  }

  test('missingLink finds nothing missing when every link names a record', async () => {
    const { port, project } = await store();
    expect(await port.all.transaction((tx) => missingLink(tx, []))).toBeUndefined();
    expect(await port.all.transaction((tx) => missingLink(tx, [{ field: 'project', entity: 'Project', table: 'project', id: project }]))).toBeUndefined();
  });

  test('missingLink replies for the first link that names no record, in order', async () => {
    const { port, project } = await store();
    const links = [
      { field: 'project', entity: 'Project', table: 'project', id: project },
      { field: 'parent', entity: 'Project', table: 'project', id: 99 },
      { field: 'other', entity: 'Project', table: 'project', id: 98 },
    ];
    expect(await port.all.transaction((tx) => missingLink(tx, links))).toEqual(linkNotFound('parent', 'Project', 99));
  });

  test("missingLink sees only what the transaction's scope sees: another owner's record is missing", async () => {
    const { port, note } = await store();
    const link = [{ field: 'note', entity: 'Note', table: 'note', id: note }];
    expect(await port.transaction({ kind: 'owner', subject: 'ada' }, (tx) => missingLink(tx, link))).toBeUndefined();
    expect(await port.transaction({ kind: 'owner', subject: 'bo' }, (tx) => missingLink(tx, link))).toEqual(linkNotFound('note', 'Note', note));
  });
});

describe('reply helpers', () => {
  test('reply carries status and body', () => {
    expect(reply(201, { id: 1 })).toEqual({ status: 201, body: { id: 1 } });
  });

  test('invalid is a 400 listing the problems', () => {
    expect(invalid(['a', 'b'])).toEqual({ status: 400, body: { error: 'invalid-request', problems: ['a', 'b'] } });
  });

  test('notFound is a 404 with a message', () => {
    expect(notFound('No cart 3.')).toEqual({ status: 404, body: { error: 'not-found', message: 'No cart 3.' } });
  });

  test('preconditionFailed is a 422 listing unmet assumptions', () => {
    expect(preconditionFailed(['cart is open'])).toEqual({ status: 422, body: { error: 'precondition-failed', unmet: ['cart is open'] } });
  });

  test('refused is a 422 naming the reason, with the status of a broken assumption', () => {
    expect(refused('notEnoughPoints')).toEqual({ status: 422, body: { error: 'refused', reason: 'notEnoughPoints' } });
    expect(refused('x').status).toBe(preconditionFailed([]).status);
  });

  test('transitionNotAllowed is a 409 naming the field and states', () => {
    expect(transitionNotAllowed('status', 'paid', 'open')).toEqual({
      status: 409,
      body: { error: 'transition-not-allowed', field: 'status', from: 'paid', to: 'open' },
    });
  });

  test('internalError is a generic 500', () => {
    expect(internalError()).toEqual({ status: 500, body: { error: 'internal', message: 'The service could not complete the request.' } });
  });
});

describe('matchPath', () => {
  test('matches a static path with no params', () => {
    expect(matchPath('/carts', '/carts')).toEqual({});
    expect(matchPath('/', '/')).toEqual({});
  });

  test('extracts named params', () => {
    expect(matchPath('/carts/:id/apply-coupon', '/carts/12/apply-coupon')).toEqual({ id: '12' });
    expect(matchPath('/a/:x/b/:y', '/a/1/b/2')).toEqual({ x: '1', y: '2' });
  });

  test('decodes percent-encoded params', () => {
    expect(matchPath('/tags/:name', '/tags/a%20b')).toEqual({ name: 'a b' });
    expect(matchPath('/tags/:name', '/tags/a%2Fb')).toEqual({ name: 'a/b' });
  });

  test('refuses a different number of segments', () => {
    expect(matchPath('/carts/:id', '/carts')).toBeUndefined();
    expect(matchPath('/carts/:id', '/carts/1/extra')).toBeUndefined();
    expect(matchPath('/carts', '/carts/')).toBeUndefined();
  });

  test('refuses a different static segment', () => {
    expect(matchPath('/carts/:id/pay', '/carts/1/refund')).toBeUndefined();
    expect(matchPath('/carts', '/Carts')).toBeUndefined();
  });

  test('refuses an empty param segment', () => {
    expect(matchPath('/carts/:id', '/carts/')).toBeUndefined();
    expect(matchPath('/carts/:id/pay', '/carts//pay')).toBeUndefined();
  });
});

describe('toJson', () => {
  test('keeps JSON primitives', () => {
    expect(toJson(null)).toBeNull();
    expect(toJson('a')).toBe('a');
    expect(toJson(1.5)).toBe(1.5);
    expect(toJson(false)).toBe(false);
  });

  test('converts nested arrays and objects', () => {
    const parsed: unknown = JSON.parse('{"a":[1,{"b":null}],"c":{"d":"e"}}');
    expect(toJson(parsed)).toEqual({ a: [1, { b: null }], c: { d: 'e' } });
  });

  test('turns values JSON cannot carry into null', () => {
    expect(toJson(undefined)).toBeNull();
    expect(toJson(() => 1)).toBeNull();
    expect(toJson(10n)).toBeNull();
    expect(toJson(Symbol('s'))).toBeNull();
    expect(toJson({ a: undefined, b: [undefined] })).toEqual({ a: null, b: [null] });
  });
});
