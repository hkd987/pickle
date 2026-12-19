// What the runtime does with the ports a project may bind to watch the service: requests and events.
import type { Adapters, EntityStore, Events, Incoming, Logger, RecordChange, RequestOutcome, Requests, Scope, ScopedTx } from './ports.ts';

/** Lets every request through and hears none: the requests port when a project binds none. */
export const ADMIT_ALL: Requests = { admit: () => Promise.resolve(undefined), done: () => undefined };

/** Hears no change: the events port when a project binds none. */
export const NO_EVENTS: Events = { committed: () => Promise.resolve() };

/** What `requests.done` threw is logged, never thrown: the caller already has their answer. */
export function heard(adapters: Adapters, request: Incoming, outcome: RequestOutcome): void {
  const failed = (error: unknown): void => {
    adapters.logger.warn('requests-failed', { requestId: request.requestId, message: error instanceof Error ? error.message : String(error) });
  };
  try {
    Promise.resolve(adapters.requests.done(request, outcome)).catch(failed);
  } catch (error) {
    failed(error);
  }
}

/** A response the requests port answered with, carrying the request id like every other. */
export function withRequestId(response: Response, requestId: string): Response {
  const answered = new Response(response.body, { status: response.status, statusText: response.statusText });
  response.headers.forEach((value, name) => {
    answered.headers.append(name, value);
  });
  answered.headers.set('x-request-id', requestId);
  return answered;
}

/** The subject a scope makes changes among. */
function ownerOf(scope: Scope): string | undefined {
  return scope.kind === 'owner' ? scope.subject : undefined;
}

/** The transaction, keeping each change it makes to one of `tables` in `changes`. */
function recordingTx(tx: ScopedTx, tables: ReadonlySet<string>, scope: Scope, changes: RecordChange[]): ScopedTx {
  let subject = ownerOf(scope);
  const keep = (table: string, id: number, change: RecordChange['change'], values: RecordChange['values']): void => {
    if (tables.has(table)) {
      changes.push({ table, id, change, values, subject });
    }
  };
  return {
    ...tx,
    insert: async (table, values) => {
      const id = await tx.insert(table, values);
      keep(table, id, 'created', values);
      return id;
    },
    // pickle's operations write a record whole, so the record is read first to tell only what changed.
    update: async (table, id, values) => {
      const before = tables.has(table) ? await tx.get(table, id) : undefined;
      const changed = await tx.update(table, id, values);
      const differ = Object.entries(values).filter(([name, value]) => JSON.stringify(before?.[name]) !== JSON.stringify(value));
      if (changed && differ.length > 0) {
        keep(table, id, 'updated', Object.fromEntries(differ));
      }
      return changed;
    },
    remove: async (table, id) => {
      const removed = await tx.remove(table, id);
      if (removed) {
        keep(table, id, 'removed', {});
      }
      return removed;
    },
    // A job acts as each owner in turn: what it changes then is among that owner's records.
    actAs: async (next) => {
      await tx.actAs(next);
      subject = ownerOf(next);
    },
  };
}

/**
 * The store, telling `events` which records of the shape's tables each transaction created,
 * updated or removed, once it has committed: an update tells only the fields whose values it
 * changed, and nothing when it changed none. A transaction that fails tells nothing. The runtime's
 * own tables, such as a job's queue, are left out. With no events port bound, the store is as it was.
 */
export function publishingStore(store: EntityStore, tables: readonly string[], events: Events, logger: Logger): EntityStore {
  if (events === NO_EVENTS) {
    return store;
  }
  const shape: ReadonlySet<string> = new Set(tables);
  return {
    ...store,
    transaction: async (scope, work) => {
      const changes: RecordChange[] = [];
      const result = await store.transaction(scope, (tx) => work(recordingTx(tx, shape, scope, changes)));
      if (changes.length > 0) {
        try {
          await events.committed(changes);
        } catch (error) {
          logger.error('events-failed', { changes: changes.length, message: error instanceof Error ? error.message : String(error) });
        }
      }
      return result;
    },
  };
}
