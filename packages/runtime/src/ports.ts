import type { JsonValue } from './json.ts';

/**
 * The ports generated code calls. Generated business logic imports none of them: it is pure. The
 * template-generated request handlers use them, and a profile binds each to an adapter.
 * Version 4 of the port contract; a change here is a major profile change. Version 2 gave every
 * store transaction a scope, and made `authenticate` return a promise; version 3 has the HTTP
 * server serve a service's pages; version 4 lets binding wait, shows sign-in the whole request, and
 * adds the `requests` and `events` ports a project binds to watch requests and changes.
 */
export const PORT_CONTRACT_VERSION = 4;

/** A stored value: integers, text and null. Booleans are stored as 0 and 1. */
export type RowValue = string | number | null;
export type Row = Readonly<Record<string, RowValue>>;

export interface ColumnSpec {
  readonly name: string;
  readonly kind: 'integer' | 'text';
  /**
   * The value existing records get when the column is added. A column is NOT NULL, except when this
   * is null: then the column may hold null, for a field that may hold null, and existing records get
   * null.
   */
  readonly initial: number | string | null;
  /** In an adopted table, the column that holds this field, when it is named otherwise. */
  readonly column?: string;
}

export interface TableSpec {
  readonly name: string;
  readonly columns: readonly ColumnSpec[];
  /**
   * Each record belongs to the subject who created it. The store keeps the owner in an `owner`
   * column that rows never show, and a transaction sees only the records its scope allows.
   */
  readonly owned?: boolean;
  /**
   * The table, which already exists, that holds these records. The store never creates, alters or
   * secures it: migrate checks that it can hold them. Callers keep using `name` and the columns'
   * names, and the store reads and writes the adopted table's own, showing no other column.
   */
  readonly adopts?: string;
}

/**
 * Whose records of owned tables a transaction may see and write. Tables that are not owned are the
 * same in every scope.
 * - `owner`: only this subject's records; a record it inserts gets this owner.
 * - `none`: no owned record at all, and none can be inserted.
 * - `all`: every record. An insert into an owned table is refused, since it would have no owner.
 */
export type Scope = { readonly kind: 'owner'; readonly subject: string } | { readonly kind: 'none' } | { readonly kind: 'all' };

/** Reads and writes inside one transaction, as generated code sees them. */
export interface EntityStoreTx {
  insert(table: string, values: Row): Promise<number>;
  get(table: string, id: number): Promise<Row | undefined>;
  /** Rows in id order, at most `limit` of them; with `after`, only rows whose id is greater. */
  list(table: string, limit: number, after?: number): Promise<readonly Row[]>;
  /**
   * Rows whose columns equal every value in `where`, in id order, at most `limit` of them; with
   * `after`, only rows whose id is greater.
   */
  find(table: string, where: Row, limit: number, after?: number): Promise<readonly Row[]>;
  update(table: string, id: number, values: Row): Promise<boolean>;
  /** Deletes the row with this id; false when there is none. */
  remove(table: string, id: number): Promise<boolean>;
  /**
   * Holds the row with this id until the transaction ends, so that any other writer that locks it,
   * in this process or another, waits for this transaction. A limit locks the record it counts
   * toward before it counts. A store whose transactions never interleave with another writer's
   * needs to do nothing.
   */
  lock(table: string, id: number): Promise<void>;
}

/** A transaction as the runtime sees it: it can also find owners and change its scope. */
export interface ScopedTx extends EntityStoreTx {
  /** The owners of an owned table's records, sorted, in scope `all`; undefined for a table that is not owned. */
  owners(table: string): Promise<readonly string[] | undefined>;
  /** Changes the scope for the rest of the transaction. */
  actAs(scope: Scope): Promise<void>;
}

/**
 * Records of the shape file's entities, by numeric id: the port a profile binds. Deliberately
 * narrow, so SQLite and Postgres adapters can both pass its conformance suite: no SQL crosses the
 * port. Every read and write happens in a transaction with a scope.
 */
export interface EntityStore {
  /**
   * Creates missing tables and adds missing columns. Never drops or changes a column, and refuses,
   * changing nothing, a table it keeps that has a column no spec names: a renamed field's values are
   * in it. A person can say that a column may be left behind. Tables it is given as owned get their
   * owner column and, where the database can, a policy that enforces it. Call it before any
   * transaction: the store learns which tables are owned from it.
   */
  migrate(tables: readonly TableSpec[]): Promise<void>;
  /**
   * Runs `work` atomically in `scope`: every write in it lands, or none does. Transactions do not
   * interleave. Inside `work`, use only `tx`: another call on the store waits for this transaction
   * to end, so it never returns.
   */
  transaction<T>(scope: Scope, work: (tx: ScopedTx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * The store as generated code sees it. Each call runs in the scope of the request that makes it,
 * which the runtime sets, so generated code never chooses whose records it sees. A call outside
 * `transaction` is a transaction of its own.
 */
export interface Store extends EntityStoreTx {
  /** Runs `work` atomically. Inside `work`, use only `tx`. */
  transaction<T>(work: (tx: EntityStoreTx) => Promise<T>): Promise<T>;
}

/**
 * Why a database refused a write that pickle's own checks let through: the table a shape adopts
 * can hold rules of its own that pickle does not know, such as a unique index or a foreign key.
 * A value another record already holds is `duplicate`; a value naming a row that does not exist is
 * `missing-link`; removing a row other rows still name is `still-linked`; and any other rule of the
 * table, such as a check, is `invalid`.
 */
export type DatabaseReason = 'duplicate' | 'missing-link' | 'still-linked' | 'invalid';

/**
 * A store throws this when the database refuses a write for one of its own rules. The runtime
 * answers it as a refusal, 409 `database-refused`, not as a failure of the service.
 */
export class DatabaseRefused extends Error {
  readonly reason: DatabaseReason;
  /** The name of the database rule that refused it, when the database gives one. It is logged, never sent. */
  readonly rule: string | undefined;

  constructor(reason: DatabaseReason, rule: string | undefined, message: string) {
    super(message);
    this.name = 'DatabaseRefused';
    this.reason = reason;
    this.rule = rule;
  }
}

/**
 * Whether an error is a database refusal. It checks the name and reason, not the class, since the
 * store and the runtime can each load their own copy of this module.
 */
export function isDatabaseRefused(error: unknown): error is DatabaseRefused {
  return error instanceof Error && error.name === 'DatabaseRefused' && 'reason' in error && typeof error.reason === 'string' && REASONS.has(error.reason);
}

const REASONS: ReadonlySet<string> = new Set<DatabaseReason>(['duplicate', 'missing-link', 'still-linked', 'invalid']);

export interface Principal {
  readonly subject: string;
  /**
   * The roles the caller holds, as their sign-in gave them. Left out, or empty, they hold none: a
   * route that needs a role refuses them.
   */
  readonly roles?: readonly string[];
}

/**
 * A request as a project's modules see it. They never see its body, which only the service reads,
 * or its query string.
 */
export interface Incoming {
  readonly requestId: string;
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  /** The route that will answer it, as `GET /todos/:id`; undefined when no route matches. */
  readonly route: string | undefined;
}

export interface Auth {
  /**
   * The caller the request names, or undefined when it names none or is not valid. The runtime
   * always gives the request; the profile's own sign-in reads only the Authorization header.
   */
  authenticate(authorization: string | undefined, request?: Incoming): Promise<Principal | undefined>;
}

/** How a request ended, once the service has answered it. */
export interface RequestOutcome {
  readonly status: number;
  /** Milliseconds from when the request arrived to when it was answered. */
  readonly ms: number;
  /** The caller's subject, when they signed in. */
  readonly subject: string | undefined;
}

/**
 * Hears every request: before it is routed, and once it is answered. A project binds it to count,
 * trace or limit requests. The profile's own lets every request through and hears nothing.
 */
export interface Requests {
  /**
   * A response that answers the request in place of the service, such as 429 when a caller sends
   * too many; undefined lets it through. If this throws, the request is answered 500, so a module
   * that should let requests through when its own server is down must catch that itself.
   */
  admit(request: Incoming): Promise<Response | undefined>;
  /** Called once the request is answered. It is not awaited, and what it throws is only logged. */
  done(request: Incoming, outcome: RequestOutcome): void | Promise<void>;
}

/** A record a transaction created, updated or removed. */
export interface RecordChange {
  /** The shape's name for the table. */
  readonly table: string;
  readonly id: number;
  readonly change: 'created' | 'updated' | 'removed';
  /** The values written: those of a new record, the changed ones of an update, none for a removal. */
  readonly values: Row;
  /** The subject whose records the change was made among; undefined outside an owner's scope. */
  readonly subject: string | undefined;
}

/**
 * Hears the records each transaction changed, once it has committed: never those of a transaction
 * that failed. A project binds it to audit changes or tell other services about them. The request
 * waits for it, but the changes are already kept: what it throws is logged, and the caller still
 * gets the answer. A change that must never be lost belongs in a queue job, which commits with it.
 */
export interface Events {
  committed(changes: readonly RecordChange[]): Promise<void>;
}

export type LogFields = Readonly<Record<string, JsonValue>>;

export interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export interface Secrets {
  get(name: string): string | undefined;
}

export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
}

export interface Random {
  /** An opaque unique id, for request ids. */
  id(): string;
}

export type Handler = (request: Request) => Promise<Response>;

export interface Listening {
  readonly port: number;
  stop(): Promise<void>;
}

/** A page a service serves, as an HTML import gives it: the HTTP server bundles it with its scripts. */
export interface Page {
  readonly index: string;
}

/** The pages a service serves beside its routes, by path, such as its screens at /ui/. */
export type Pages = Readonly<Record<string, Page>>;

export interface HttpServer {
  /** Serves the pages at their paths, and every other request through the handler. */
  listen(handler: Handler, port: number, pages: Pages): Promise<Listening>;
}

/** The adapters bound before the store and sign-in: what a project's logger and secrets are given. */
export interface Basics {
  readonly logger: Logger;
  readonly secrets: Secrets;
  readonly clock: Clock;
  readonly random: Random;
}

/** The adapters a profile binds, one for each port. */
export interface Adapters extends Basics {
  readonly store: EntityStore;
  readonly auth: Auth;
  readonly http: HttpServer;
  readonly requests: Requests;
  readonly events: Events;
}

/**
 * The ports as generated code sees them: the adapters, with the store scoped by the runtime. Only
 * the runtime calls `requests` and `events`.
 */
export interface Ports extends Omit<Adapters, 'store' | 'requests' | 'events'> {
  readonly store: Store;
}

/** Process settings a profile reads when it binds ports: environment variables, already parsed. */
export type Settings = Readonly<Record<string, string | undefined>>;

/**
 * A module a project writes to bind a port itself (ADR 8). It is given the settings and the
 * adapters bound before it, and returns its adapter, or a promise of it when it must first fetch
 * something, such as secrets from a vault: the service starts once it resolves.
 */
export type OwnAdapter<T, Bound = Adapters> = (settings: Settings, bound: Bound) => T | Promise<T>;

/**
 * The ports a project may bind itself, bound in this order: the logger, given the profile's basics;
 * secrets, given those with the project's logger. The profile then opens the store and its own
 * sign-in with the secrets PICKLE_DATABASE_URL and PICKLE_API_TOKENS, read through the secrets
 * port, and logging to the project's logger. Then sign-in, requests and events, each given every
 * adapter bound before it.
 */
export interface OwnAdapters {
  readonly logger?: OwnAdapter<Logger, Basics>;
  readonly secrets?: OwnAdapter<Secrets, Basics>;
  readonly auth?: OwnAdapter<Auth>;
  readonly requests?: OwnAdapter<Requests>;
  readonly events?: OwnAdapter<Events>;
}

/** What a profile exports to bind every port: its own adapters, and the project's over them. */
export type BindPorts = (settings: Settings, own?: OwnAdapters) => Promise<Adapters>;
