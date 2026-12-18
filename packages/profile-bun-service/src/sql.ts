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
function columnDefault(value: number | string): string {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`A column default must be a whole number: ${String(value)}`);
    }
    return String(value);
  }
  return `'${value.replace(/'/gu, "''")}'`;
}

/**
 * The SQL that adds a column to a table pickle keeps: NOT NULL with its initial value as the default,
 * or, when its initial value is null, a column that may hold null.
 */
export function addColumn(table: string, column: ColumnSpec, type: string): string {
  const added = `ALTER TABLE ${name(table)} ADD COLUMN ${name(column.name)} ${type}`;
  return column.initial === null ? added : `${added} NOT NULL DEFAULT ${columnDefault(column.initial)}`;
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

/** An adopted table: the table that holds a spec's records, and the column that holds each of its names. */
interface Adopted {
  readonly table: string;
  readonly columns: ReadonlyMap<string, string>;
}

/** Where each spec's records are kept, learned from migrate: only adopted tables are listed. */
export type Places = Map<string, Adopted>;

export function places(): Places {
  return new Map();
}

/** Learns from a migration which specs adopt a table, and which column holds each of their names. */
export function learnPlaces(placesOf: Places, tables: readonly TableSpec[]): void {
  for (const table of tables) {
    if (table.adopts === undefined) {
      placesOf.delete(table.name);
    } else {
      placesOf.set(table.name, { table: table.adopts, columns: new Map(table.columns.map((c) => [c.name, c.column ?? c.name])) });
    }
  }
}

/** The quoted table that holds `table`'s records: the table it adopts, or its own. */
export function tableIn(placesOf: Places, table: string): string {
  return name(placesOf.get(table)?.table ?? table);
}

/** The quoted column that holds `column` of `table`'s records. In an adopted table, only `id` and its spec's columns have one. */
export function columnIn(placesOf: Places, table: string, column: string): string {
  const adopted = placesOf.get(table);
  if (adopted === undefined || column === 'id') {
    return name(column);
  }
  const held = adopted.columns.get(column);
  if (held === undefined) {
    throw new Error(`The table ${adopted.table}, adopted for ${table} records, has no column for ${JSON.stringify(column)}.`);
  }
  return name(held);
}

/** What a query of `table` selects: every column, or for an adopted table its id and the columns of its spec, named as the spec names them. */
export function selected(placesOf: Places, table: string): string {
  const adopted = placesOf.get(table);
  if (adopted === undefined) {
    return '*';
  }
  const columns = [...adopted.columns].map(([field, column]) => (field === column ? name(column) : `${name(column)} AS ${name(field)}`));
  return [name('id'), ...columns].join(', ');
}

/** A column of a table that already exists, as the database describes it. */
export interface ColumnInfo {
  readonly name: string;
  readonly kind: 'integer' | 'text' | 'other';
  readonly nullable: boolean;
  /** Whether a row inserted without a value for it gets one: it has a default, or is an identity. */
  readonly fillsItself: boolean;
}

/** What keeps the existing table whose columns are `found` from holding `table`'s records, in words: none when it can. */
export function adoptionProblems(table: TableSpec, found: readonly ColumnInfo[]): readonly string[] {
  if (table.owned === true) {
    return [`${table.name} records are owned, and pickle cannot add an owner to a table it adopts`];
  }
  if (found.length === 0) {
    return ['it does not exist, and pickle never creates a table it adopts'];
  }
  const byName = new Map(found.map((c) => [c.name, c]));
  const problems: string[] = [];
  const id = byName.get('id');
  if (id === undefined) {
    problems.push('it has no id column');
  } else if (id.kind !== 'integer') {
    problems.push('its id column does not hold whole numbers');
  } else if (!id.fillsItself) {
    problems.push('its id column does not fill itself in, so a new record would have no id: make it an identity column or give it a default');
  }
  const held = new Set(['id']);
  for (const spec of table.columns) {
    const column = spec.column ?? spec.name;
    held.add(column);
    const info = byName.get(column);
    const words = spec.kind === 'integer' ? 'whole numbers' : 'text';
    if (info === undefined) {
      problems.push(`it has no column ${column} for the field ${spec.name}`);
    } else if (info.kind !== spec.kind) {
      problems.push(`its column ${column} does not hold ${words}, as the field ${spec.name} needs`);
    } else if (info.nullable && spec.initial !== null) {
      problems.push(`its column ${column} may hold null, which the field ${spec.name} never does`);
    } else if (!info.nullable && spec.initial === null) {
      problems.push(`its column ${column} may not hold null, which the field ${spec.name} may`);
    }
  }
  for (const info of found) {
    if (!held.has(info.name) && !info.nullable && !info.fillsItself) {
      problems.push(`its column ${info.name} needs a value, and no field fills it in: give it a default, or let it hold null`);
    }
  }
  return problems;
}

/**
 * Why a table pickle keeps cannot hold the spec's records: a column it made before whose nullability
 * no longer matches its field. pickle adds columns, but never changes one, so a person must.
 */
export function keptProblems(table: TableSpec, found: readonly ColumnInfo[]): readonly string[] {
  const byName = new Map(found.map((info) => [info.name, info]));
  const problems: string[] = [];
  for (const spec of columnsOf(table)) {
    const info = byName.get(spec.name);
    if (info !== undefined && info.nullable !== (spec.initial === null)) {
      problems.push(
        spec.initial === null
          ? `its column ${spec.name} may not hold null, which the field ${spec.name} now may: drop its NOT NULL`
          : `its column ${spec.name} may hold null, which the field ${spec.name} now never does: fill in its nulls and make it NOT NULL`,
      );
    }
  }
  return problems;
}

/** Refuses to keep records in a table that can no longer hold them, naming everything in the way. */
export function checkKept(table: TableSpec, found: readonly ColumnInfo[]): void {
  const problems = keptProblems(table, found);
  if (problems.length > 0) {
    throw new Error(`The table ${table.name} cannot hold ${table.name} records as the shape file now says: ${problems.join('; ')}.`);
  }
}

/** Refuses to adopt a table that cannot hold the spec's records, naming everything in the way. */
export function checkAdoption(table: TableSpec, adopts: string, found: readonly ColumnInfo[]): void {
  const problems = adoptionProblems(table, found);
  if (problems.length > 0) {
    throw new Error(`The table ${adopts}, adopted for ${table.name} records, cannot hold them: ${problems.join('; ')}.`);
  }
}
