import type { Adapters, EntityStore, EntityStoreTx, Ports, Principal, Scope, ScopedTx, Store } from './ports.ts';

/** The runtime's own work: its job tables, and finding which owners have records. */
export const ALL: Scope = { kind: 'all' };
/** Nobody signed in, or a command run by hand. */
export const NONE: Scope = { kind: 'none' };

/** A signed-in caller sees their own records; nobody sees none. */
export function scopeOf(principal: Principal | undefined): Scope {
  return principal === undefined ? NONE : { kind: 'owner', subject: principal.subject };
}

/** Only the reads and writes: generated code cannot change its scope or list owners. */
export function plainTx(tx: ScopedTx): EntityStoreTx {
  return {
    insert: (table, values) => tx.insert(table, values),
    get: (table, id) => tx.get(table, id),
    list: (table, limit, after) => tx.list(table, limit, after),
    find: (table, where, limit, after) => tx.find(table, where, limit, after),
    update: (table, id, values) => tx.update(table, id, values),
    remove: (table, id) => tx.remove(table, id),
    lock: (table, id) => tx.lock(table, id),
  };
}

/** The store as generated code sees it: every call is a transaction in `scope`. */
export function scopedStore(store: EntityStore, scope: Scope): Store {
  const transaction = <T>(work: (tx: EntityStoreTx) => Promise<T>): Promise<T> => store.transaction(scope, (tx) => work(plainTx(tx)));
  return {
    insert: (table, values) => transaction((tx) => tx.insert(table, values)),
    get: (table, id) => transaction((tx) => tx.get(table, id)),
    list: (table, limit, after) => transaction((tx) => tx.list(table, limit, after)),
    find: (table, where, limit, after) => transaction((tx) => tx.find(table, where, limit, after)),
    update: (table, id, values) => transaction((tx) => tx.update(table, id, values)),
    remove: (table, id) => transaction((tx) => tx.remove(table, id)),
    lock: (table, id) => transaction((tx) => tx.lock(table, id)),
    transaction,
  };
}

/**
 * The ports generated code is given for one caller: the adapters, with the store in that caller's
 * scope. The request pipeline makes them for each request, so a handler cannot reach a scope but
 * its caller's.
 */
export function portsFor(adapters: Adapters, scope: Scope): Ports {
  return { ...adapters, store: scopedStore(adapters.store, scope) };
}
