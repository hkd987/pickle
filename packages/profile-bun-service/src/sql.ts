import type { ColumnSpec, Row, RowValue, Scope, TableSpec } from '@pickle/runtime';

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/u;

/** Table and column names come from the shape file; this refuses anything else before it reaches SQL. */
export function name(text: string): string {
  if (!NAME.test(text)) {
    throw new Error(`Not a valid table or column name: ${JSON.stringify(text)}`);
  }
  return `"${text}"`;
}

function rowValue(value: unknown): RowValue {
  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new Error(`A stored whole number is too large to read exactly: ${String(value)}`);
    }
    return Number(value);
  }
  if (typeof value === 'number' || typeof value === 'string' || value === null) {
    return value;
  }
  throw new Error(`Unexpected stored value of type ${typeof value}`);
}

/** A stored row as the port carries it: whole numbers, text and null. */
export function toRow(value: unknown): Row {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Unexpected stored row');
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rowValue(v)]));
}

/** A column default as an SQL literal. */
export function columnDefault(value: number | string): string {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`A column default must be a whole number: ${String(value)}`);
    }
    return String(value);
  }
  return `'${value.replace(/'/gu, "''")}'`;
}

/**
 * Runs work one call at a time, in the order it was asked for. A call that fails does not block the
 * ones after it.
 */
export function serialQueue(): <T>(work: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
}

/** The column that holds an owned record's owner. Only the store reads or writes it; rows never show it. */
export const OWNER = 'owner';

/** The owner column an owned table gets. A record from before its table was owned belongs to nobody. */
export const OWNER_COLUMN: ColumnSpec = { name: OWNER, kind: 'text', initial: '' };

/** A table's columns, with the owner column when it is owned. */
export function columnsOf(table: TableSpec): readonly ColumnSpec[] {
  return table.owned === true ? [...table.columns, OWNER_COLUMN] : table.columns;
}

/** What a store knows about owners: which tables are owned, learned from migrate, and whether it has migrated. */
export interface Ownership {
  readonly owned: Set<string>;
  migrated: boolean;
}

export function ownership(): Ownership {
  return { owned: new Set(), migrated: false };
}

/** Learns the owned tables from a migration. */
export function learn(ownershipOf: Ownership, tables: readonly TableSpec[]): void {
  for (const table of tables) {
    if (table.owned === true) {
      ownershipOf.owned.add(table.name);
    }
  }
  ownershipOf.migrated = true;
}

/**
 * The scope a transaction starts in, checked: the store refuses to run before it has migrated,
 * since only migrate tells it which tables are owned, and an owner must have a subject.
 */
export function checkedScope(ownershipOf: Ownership, scope: Scope): Scope {
  if (!ownershipOf.migrated) {
    throw new Error('The store must be migrated before a transaction: only migrate tells it which tables are owned.');
  }
  if (scope.kind === 'owner' && scope.subject.length === 0) {
    throw new Error('An owner scope needs a subject.');
  }
  return scope;
}

/** A row as the port shows it: an owned table's owner column left out. */
export function shown(ownershipOf: Ownership, table: string, row: Row): Row {
  return ownershipOf.owned.has(table) ? Object.fromEntries(Object.entries(row).filter(([k]) => k !== OWNER)) : row;
}

/** Refuses values that name an owned table's owner column: only the store sets it. */
export function ownerUntouched(ownershipOf: Ownership, table: string, values: Row): void {
  if (ownershipOf.owned.has(table) && OWNER in values) {
    throw new Error(`The owner of a ${table} record is set by the store, never by a caller.`);
  }
}

/** The values to insert: for an owned table, with the owner the scope gives. A scope with no single owner cannot insert one. */
export function withOwner(ownershipOf: Ownership, table: string, values: Row, scope: Scope): Row {
  if (!ownershipOf.owned.has(table)) {
    return values;
  }
  ownerUntouched(ownershipOf, table, values);
  if (scope.kind !== 'owner') {
    throw new Error(`A ${table} record belongs to whoever creates it, and this transaction is in scope ${scope.kind}, which has no single owner.`);
  }
  return { ...values, owner: scope.subject };
}
