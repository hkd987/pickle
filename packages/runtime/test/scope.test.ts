import { describe, expect, test } from 'bun:test';
import type { Adapters, Scope } from '../src/ports.ts';
import { ALL, NONE, plainTx, portsFor, scopeOf, scopedStore } from '../src/scope.ts';
import { ADMIT_ALL, NO_EVENTS } from '../src/own-ports.ts';
import { memoryStore } from './memory-store.ts';

const alice: Scope = { kind: 'owner', subject: 'alice' };

async function owned() {
  const store = memoryStore();
  await store.migrate([{ name: 'note', owned: true, columns: [{ name: 'text', kind: 'text', initial: '' }] }]);
  return store;
}

describe('scopeOf', () => {
  test('a signed-in caller is the owner of their records, and nobody is none', () => {
    expect(scopeOf({ subject: 'alice' })).toEqual(alice);
    expect(scopeOf(undefined)).toEqual(NONE);
    expect(ALL).toEqual({ kind: 'all' });
  });
});

describe('scopedStore', () => {
  test('every call outside a transaction is its own transaction in the scope given', async () => {
    const store = await owned();
    const mine = scopedStore(store, alice);
    const id = await mine.insert('note', { text: 'a' });
    expect(await mine.get('note', id)).toEqual({ id, text: 'a' });
    expect(await mine.list('note', 10)).toEqual([{ id, text: 'a' }]);
    expect(await mine.find('note', { text: 'a' }, 10)).toEqual([{ id, text: 'a' }]);
    expect(await mine.update('note', id, { text: 'b' })).toBe(true);
    expect(await scopedStore(store, NONE).get('note', id)).toBeUndefined();
    expect(await scopedStore(store, NONE).remove('note', id)).toBe(false);
    expect(await mine.remove('note', id)).toBe(true);
    expect(store.rows('note')).toEqual([]);
  });

  test('a transaction gives only the reads and writes: no way to change scope or list owners', async () => {
    const store = await owned();
    const keys = await scopedStore(store, alice).transaction((tx) => Promise.resolve(Object.keys(tx).sort()));
    expect(keys).toEqual(['find', 'get', 'insert', 'list', 'lock', 'remove', 'update']);
    const plain = await store.transaction(ALL, (tx) => Promise.resolve(Object.keys(plainTx(tx)).sort()));
    expect(plain).toEqual(keys);
  });
});

describe('portsFor', () => {
  test('keeps every adapter but the store, which it puts in the scope given', async () => {
    const store = await owned();
    const adapters: Adapters = {
      store,
      auth: { authenticate: () => Promise.resolve(undefined) },
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      secrets: { get: () => 'x' },
      clock: { now: () => 7 },
      random: { id: () => 'r' },
      http: { listen: () => Promise.reject(new Error('not used')) },
      requests: ADMIT_ALL,
      events: NO_EVENTS,
    };
    const ports = portsFor(adapters, alice);
    expect(ports.clock).toBe(adapters.clock);
    expect(ports.auth).toBe(adapters.auth);
    await ports.store.insert('note', { text: 'mine' });
    expect(store.rows('note').map((r) => r['owner'])).toEqual(['alice']);
  });
});
