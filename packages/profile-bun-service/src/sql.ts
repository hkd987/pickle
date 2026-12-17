import type { EntityStoreTx, Row, RowValue } from '@pickle/runtime';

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

/** Each of a transaction's reads and writes, run one call at a time through `serial`. */
export function serialized(direct: EntityStoreTx, serial: <T>(work: () => Promise<T>) => Promise<T>): EntityStoreTx {
  return {
    insert: (table, values) => serial(() => direct.insert(table, values)),
    get: (table, id) => serial(() => direct.get(table, id)),
    list: (table, limit, after) => serial(() => direct.list(table, limit, after)),
    find: (table, where, limit) => serial(() => direct.find(table, where, limit)),
    update: (table, id, values) => serial(() => direct.update(table, id, values)),
    remove: (table, id) => serial(() => direct.remove(table, id)),
  };
}
