import type { JsonFields, JsonValue } from './json.ts';
import { isFields } from './json.ts';
import type { Row } from './ports.ts';

/** A source of named values: a request body or a stored row. */
export type Source = Readonly<Record<string, JsonValue | undefined>>;

export const MAX_TEXT = 10_000;

export function readObject(value: JsonValue | undefined, problems: string[]): JsonFields {
  if (isFields(value)) {
    return value;
  }
  problems.push('The request must be an object of named values.');
  return {};
}

/** Reports every key of `source` that is not in `allowed`, so a misspelt field is never ignored. */
export function onlyKeys(source: Source, allowed: readonly string[], problems: string[]): void {
  for (const key of Object.keys(source)) {
    if (!allowed.includes(key)) {
      problems.push(`"${key}" is not a field here; expected only: ${allowed.join(', ') || 'none'}.`);
    }
  }
}

/**
 * The most an `int` may be, either way from zero: fifteen nines. A sum of a few ints is still a
 * whole number JavaScript holds exactly, and so is a millisecond time.
 */
export const INT_LIMIT = 999_999_999_999_999;

/**
 * The most cents a `money` value may be, either way from zero: $99,999,999,999.99. A percent of it,
 * worked out in whole cents, is still exact.
 */
export const MONEY_LIMIT = 9_999_999_999_999;

/*
 * A field holds values up to a limit of its own when the shape file gives it one
 * (`fields: {Tool.deposit: {limit: ...}}`), lower than its type's or higher, up to the largest
 * whole number JavaScript holds exactly. Past the type's limit, sums and percents of it are no
 * longer sure to be exact.
 */

/** Whether a value is a whole number JavaScript holds exactly, no further from zero than `limit`: an int or money field with a limit of its own. */
export function isWithin(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= limit;
}

/** Whether a value is an `int`: a whole number no further from zero than INT_LIMIT. */
export function isInt(value: unknown): value is number {
  return isWithin(value, INT_LIMIT);
}

/** Whether a value is `money`: a whole number of cents no further from zero than MONEY_LIMIT. */
export function isMoney(value: unknown): value is number {
  return isWithin(value, MONEY_LIMIT);
}

export function readMoney(source: Source, key: string, problems: string[], limit: number = MONEY_LIMIT): number | undefined {
  const value = source[key];
  if (isWithin(value, limit)) {
    return value;
  }
  problems.push(`"${key}" must be a whole number of cents, at most ${limit} either way from zero.`);
  return undefined;
}

export function readInt(source: Source, key: string, problems: string[], limit: number = INT_LIMIT): number | undefined {
  const value = source[key];
  if (isWithin(value, limit)) {
    return value;
  }
  problems.push(`"${key}" must be a whole number, at most ${limit} either way from zero.`);
  return undefined;
}

/** A text of at most the field's limit of characters: MAX_TEXT unless the field has a limit of its own. */
export function readText(source: Source, key: string, problems: string[], limit: number = MAX_TEXT): string | undefined {
  const value = source[key];
  if (typeof value === 'string' && value.length <= limit) {
    return value;
  }
  problems.push(`"${key}" must be text of at most ${limit} characters.`);
  return undefined;
}

export function readBool(source: Source, key: string, problems: string[]): boolean | undefined {
  const value = source[key];
  if (typeof value === 'boolean') {
    return value;
  }
  problems.push(`"${key}" must be true or false.`);
  return undefined;
}

/** A stored boolean: 0 or 1. */
export function readFlag(source: Source, key: string, problems: string[]): boolean | undefined {
  const value = source[key];
  if (value === 0 || value === 1) {
    return value === 1;
  }
  problems.push(`"${key}" must be stored as 0 or 1.`);
  return undefined;
}

export function readEnum<T extends string>(source: Source, key: string, values: readonly T[], problems: string[]): T | undefined {
  const value = source[key];
  const found = values.find((v) => v === value);
  if (found === undefined) {
    problems.push(`"${key}" must be one of: ${values.join(', ')}.`);
  }
  return found;
}

/** A record id from a path parameter: a positive whole number. */
export function readId(params: Readonly<Record<string, string>>, problems: string[]): number | undefined {
  const value = params['id'] ?? '';
  if (/^[1-9][0-9]{0,14}$/u.test(value)) {
    return Number(value);
  }
  problems.push('The record id must be a positive whole number.');
  return undefined;
}

/** A stored id: the `id` column of a row. */
export function rowId(row: Row): number | undefined {
  const id = row['id'];
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** The most records a list route gives at once, and how many it gives when not asked for fewer. */
export const PAGE_LIMIT = 100;

/** What a list route was asked for: at most `limit` records that hold `where`, whose ids are greater than `after`. */
export interface ListQuery {
  readonly limit: number;
  readonly after: number;
  readonly where: Row;
}

/**
 * A query parameter that is a whole number from `least` to `most`, written plainly: digits only, no
 * leading zero. `fallback` when it is absent. Only the query's own names count, so a parameter
 * named like an object's built-in property is never found when it was not given.
 */
function wholeParam(query: Readonly<Record<string, string>>, key: string, range: readonly [number, number], fallback: number | undefined, problems: string[]): number | undefined {
  if (!Object.hasOwn(query, key)) {
    return fallback;
  }
  const value = query[key] ?? '';
  const number = Number(value);
  const [least, most] = range;
  if (/^(0|[1-9][0-9]{0,14})$/u.test(value) && number >= least && number <= most) {
    return number;
  }
  problems.push(`"${key}" must be a whole number from ${least} to ${most}.`);
  return undefined;
}

/**
 * Reads a list route's query parameters:
 * - `limit`: how many records, from 1 to PAGE_LIMIT; PAGE_LIMIT when it is absent.
 * - `after`: an id; only records with greater ids are listed. 0 when it is absent.
 * - each of `filters`: a link the records must hold, as the linked record's id.
 * Any other name is a problem, so a misspelt filter never lists every record.
 */
export function readList(query: Readonly<Record<string, string>>, filters: readonly string[], problems: string[]): ListQuery | undefined {
  const before = problems.length;
  const allowed = ['limit', 'after', ...filters];
  for (const key of Object.keys(query)) {
    if (!allowed.includes(key)) {
      problems.push(`"${key}" is not a query parameter here; expected only: ${allowed.join(', ')}.`);
    }
  }
  const limit = wholeParam(query, 'limit', [1, PAGE_LIMIT], PAGE_LIMIT, problems);
  const after = wholeParam(query, 'after', [0, INT_LIMIT], 0, problems);
  const where = filters.flatMap((name) => {
    const id = wholeParam(query, name, [1, INT_LIMIT], undefined, problems);
    return id === undefined ? [] : [[name, id] as const];
  });
  if (limit === undefined || after === undefined || problems.length > before) {
    return undefined;
  }
  return { limit, after, where: Object.fromEntries(where) };
}

/**
 * The `next` of a list reply, given the rows read with one more than `limit`: when there are more
 * rows than `limit`, the id of the last row on the page, to pass as `after` for the next page;
 * otherwise null, since this page is the last.
 */
export function nextAfter(rows: readonly Row[], limit: number): number | null {
  const last = rows.length > limit ? rows[limit - 1] : undefined;
  return last === undefined ? null : (rowId(last) ?? null);
}

export function flag(value: boolean): number {
  return value ? 1 : 0;
}

/** True when `from -> to` is one of the machine's declared transitions. */
export function canTransition(transitions: readonly (readonly [string, string])[], from: string, to: string): boolean {
  return transitions.some(([a, b]) => a === from && b === to);
}

/** Whether every value an operation returned is of its declared type: generated code checks outputs. */
export function isWhole(value: number): boolean {
  return Number.isSafeInteger(value);
}
