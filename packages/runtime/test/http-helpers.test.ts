import { describe, expect, test } from 'bun:test';
import { internalError, invalid, linkNotFound, matchPath, missingLink, notFound, preconditionFailed, refused, reply, toJson, transitionNotAllowed } from '../src/http.ts';
import { type Limit, limitReached, reachedLimit } from '../src/limits.ts';
import type { EntityStoreTx, Row } from '../src/ports.ts';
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

describe('limits', () => {
  const open: Limit = { entity: 'Loan', table: 'loan', link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 2, counting: { field: 'status', states: ['requested', 'out'] } };
  const perTool: Limit = { entity: 'Loan', table: 'loan', link: 'tool', linksTo: 'Tool', linksToTable: 'tool', atMost: 1 };

  async function loans(rows: readonly Row[]) {
    const port = memoryStore();
    await port.migrate([
      {
        name: 'loan',
        columns: [
          { name: 'member', kind: 'integer', initial: 0 },
          { name: 'tool', kind: 'integer', initial: 0 },
          { name: 'status', kind: 'text', initial: '' },
        ],
      },
    ]);
    for (const row of rows) {
      await port.all.insert('loan', row);
    }
    return port;
  }

  /** A transaction that counts the rows each find gives back, to show a limit never reads more than it needs. */
  function counted(tx: EntityStoreTx, seen: number[]): EntityStoreTx {
    return {
      insert: (table, values) => tx.insert(table, values),
      get: (table, id) => tx.get(table, id),
      list: (table, limit, after) => tx.list(table, limit, after),
      update: (table, id, values) => tx.update(table, id, values),
      remove: (table, id) => tx.remove(table, id),
      lock: (table, id) => tx.lock(table, id),
      find: async (table, where, limit, after) => {
        const rows = await tx.find(table, where, limit, after);
        seen.push(rows.length);
        return rows;
      },
    };
  }

  test('limitReached is a 422 naming the limit, the record and the most, with the limit in words', () => {
    expect(limitReached(open, 7)).toEqual({
      status: 422,
      body: { error: 'limit-reached', limit: 'Loan.member', id: 7, atMost: 2, message: 'At most 2 of the Loan records may name Member 7 as their member while their status is requested or out.' },
    });
    expect(limitReached(perTool, 3).body).toEqual({ error: 'limit-reached', limit: 'Loan.tool', id: 3, atMost: 1, message: 'At most 1 of the Loan records may name Tool 3 as their tool.' });
  });

  test('a new record that would be one too many is refused; one fewer is not', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'requested' },
      { member: 2, tool: 11, status: 'out' },
    ]);
    const fresh = { member: 1, tool: 12, status: 'requested' };
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], undefined, fresh))).toBeUndefined();
    await port.all.insert('loan', { member: 1, tool: 13, status: 'out' });
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], undefined, fresh))).toEqual(limitReached(open, 1));
  });

  test('only records in the counted states count, and every record counts when the limit names no states', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'returned' },
      { member: 1, tool: 10, status: 'returned' },
      { member: 1, tool: 11, status: 'out' },
    ]);
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], undefined, { member: 1, tool: 12, status: 'out' }))).toBeUndefined();
    expect(await port.all.transaction((tx) => reachedLimit(tx, [perTool], undefined, { member: 3, tool: 10, status: 'returned' }))).toEqual(limitReached(perTool, 10));
    expect(await port.all.transaction((tx) => reachedLimit(tx, [perTool], undefined, { member: 3, tool: 12, status: 'returned' }))).toBeUndefined();
  });

  test('a record that does not count after the write breaks nothing, however full the limit', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'out' },
      { member: 1, tool: 11, status: 'out' },
    ]);
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], undefined, { member: 1, tool: 12, status: 'returned' }))).toBeUndefined();
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], undefined, { member: null, tool: 12, status: 'out' }))).toBeUndefined();
  });

  test('a record that already counted toward the same record is not counted again, even past the limit', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'requested' },
      { member: 1, tool: 11, status: 'out' },
      { member: 1, tool: 12, status: 'out' },
    ]);
    const before = { member: 1, tool: 10, status: 'requested' };
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], before, { member: 1, tool: 10, status: 'out' }))).toBeUndefined();
  });

  test('moving into a counted state, or to another record, is checked against the record it counts toward after', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'out' },
      { member: 1, tool: 11, status: 'out' },
      { member: 2, tool: 12, status: 'out' },
    ]);
    const returned = { member: 2, tool: 13, status: 'returned' };
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], returned, { member: 2, tool: 13, status: 'out' }))).toBeUndefined();
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], { member: 1, tool: 14, status: 'returned' }, { member: 1, tool: 14, status: 'out' }))).toEqual(limitReached(open, 1));
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open], { member: 2, tool: 12, status: 'out' }, { member: 1, tool: 12, status: 'out' }))).toEqual(limitReached(open, 1));
  });

  test('the first limit the write would break is the one replied', async () => {
    const port = await loans([
      { member: 1, tool: 10, status: 'out' },
      { member: 1, tool: 11, status: 'out' },
    ]);
    const row = { member: 1, tool: 10, status: 'out' };
    expect(await port.all.transaction((tx) => reachedLimit(tx, [perTool, open], undefined, row))).toEqual(limitReached(perTool, 10));
    expect(await port.all.transaction((tx) => reachedLimit(tx, [open, perTool], undefined, row))).toEqual(limitReached(open, 1));
  });

  test('a count reads no more rows than the limit allows', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ member: 1, tool: 100 + i, status: i % 2 === 0 ? 'requested' : 'out' }));
    const port = await loans(many);
    const seen: number[] = [];
    const reply = await port.all.transaction((tx) => reachedLimit(counted(tx, seen), [open], undefined, { member: 1, tool: 1, status: 'out' }));
    expect(reply).toEqual(limitReached(open, 1));
    expect(seen).toEqual([2]);
    const few = await loans([{ member: 1, tool: 10, status: 'out' }]);
    const looked: number[] = [];
    expect(await few.all.transaction((tx) => reachedLimit(counted(tx, looked), [open], undefined, { member: 1, tool: 1, status: 'out' }))).toBeUndefined();
    expect(looked).toEqual([0, 1]);
  });
});

describe('locks before a limit counts', () => {
  const byTool: Limit = { entity: 'Loan', table: 'loan', link: 'tool', linksTo: 'Tool', linksToTable: 'tool', atMost: 1 };
  const byMember: Limit = { entity: 'Loan', table: 'loan', link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 3 };

  /** A transaction that records each lock and each count, in the order they happen. */
  function watched(tx: EntityStoreTx, done: string[]): EntityStoreTx {
    return {
      ...tx,
      lock: (table, id) => {
        done.push(`lock ${table} ${String(id)}`);
        return tx.lock(table, id);
      },
      find: (table, where, limit, after) => {
        done.push(`count ${table}`);
        return tx.find(table, where, limit, after);
      },
    };
  }

  test('each record a row newly counts toward is locked once, by table and then id, before any count', async () => {
    const port = memoryStore();
    await port.migrate([{ name: 'loan', columns: [{ name: 'member', kind: 'integer', initial: 0 }, { name: 'tool', kind: 'integer', initial: 0 }] }]);
    const done: string[] = [];
    await port.all.transaction((tx) => reachedLimit(watched(tx, done), [byTool, byMember, byTool], undefined, { member: 9, tool: 4 }));
    expect(done).toEqual(['lock member 9', 'lock tool 4', 'count loan', 'count loan', 'count loan']);
  });

  test('a record the row already counted toward is neither locked nor counted again', async () => {
    const port = memoryStore();
    await port.migrate([{ name: 'loan', columns: [{ name: 'member', kind: 'integer', initial: 0 }, { name: 'tool', kind: 'integer', initial: 0 }] }]);
    const done: string[] = [];
    await port.all.transaction((tx) => reachedLimit(watched(tx, done), [byTool, byMember], { member: 9, tool: 4 }, { member: 9, tool: 5 }));
    expect(done).toEqual(['lock tool 5', 'count loan']);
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
