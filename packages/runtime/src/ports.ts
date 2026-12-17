import type { JsonValue } from './json.ts';

/**
 * The ports generated code calls. Generated business logic imports none of them: it is pure. The
 * template-generated request handlers use them, and a profile binds each to an adapter.
 * Version 1 of the port contract; a change here is a major profile change.
 */
export const PORT_CONTRACT_VERSION = 1;

/** A stored value: integers, text and null. Booleans are stored as 0 and 1. */
export type RowValue = string | number | null;
export type Row = Readonly<Record<string, RowValue>>;

export interface ColumnSpec {
  readonly name: string;
  readonly kind: 'integer' | 'text';
  /** The value existing records get when the column is added. Columns are NOT NULL, so never null. */
  readonly initial: number | string;
}

export interface TableSpec {
  readonly name: string;
  readonly columns: readonly ColumnSpec[];
}

/** Reads and writes inside one transaction. */
export interface EntityStoreTx {
  insert(table: string, values: Row): Promise<number>;
  get(table: string, id: number): Promise<Row | undefined>;
  /** Rows in id order, at most `limit` of them; with `after`, only rows whose id is greater. */
  list(table: string, limit: number, after?: number): Promise<readonly Row[]>;
  /** Rows whose columns equal every value in `where`, in id order, at most `limit` of them. */
  find(table: string, where: Row, limit: number): Promise<readonly Row[]>;
  update(table: string, id: number, values: Row): Promise<boolean>;
  /** Deletes the row with this id; false when there is none. */
  remove(table: string, id: number): Promise<boolean>;
}

/**
 * Records of the shape file's entities, by numeric id. Deliberately narrow, so SQLite and Postgres
 * adapters can both pass its conformance suite: no SQL crosses the port.
 */
export interface EntityStore extends EntityStoreTx {
  /** Creates missing tables and adds missing columns. Never drops or changes a column. */
  migrate(tables: readonly TableSpec[]): Promise<void>;
  /**
   * Runs `work` atomically: every write in it lands, or none does. Transactions do not interleave.
   * Inside `work`, use only `tx`: a call on the store itself waits for this transaction to end, so it
   * never returns.
   */
  transaction<T>(work: (tx: EntityStoreTx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface Principal {
  readonly subject: string;
}

export interface Auth {
  /** The caller named by the Authorization header, or undefined when it names none. */
  authenticate(authorization: string | undefined): Principal | undefined;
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

export interface HttpServer {
  listen(handler: Handler, port: number): Promise<Listening>;
}

export interface Ports {
  readonly store: EntityStore;
  readonly auth: Auth;
  readonly logger: Logger;
  readonly secrets: Secrets;
  readonly clock: Clock;
  readonly random: Random;
  readonly http: HttpServer;
}

/** Process settings a profile reads when it binds ports: environment variables, already parsed. */
export type Settings = Readonly<Record<string, string | undefined>>;

export type BindPorts = (settings: Settings) => Ports;
