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

export function readMoney(source: Source, key: string, problems: string[]): number | undefined {
  const value = source[key];
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }
  problems.push(`"${key}" must be a whole number of cents.`);
  return undefined;
}

export function readInt(source: Source, key: string, problems: string[]): number | undefined {
  const value = source[key];
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }
  problems.push(`"${key}" must be a whole number.`);
  return undefined;
}

export function readText(source: Source, key: string, problems: string[]): string | undefined {
  const value = source[key];
  if (typeof value === 'string' && value.length <= MAX_TEXT) {
    return value;
  }
  problems.push(`"${key}" must be text of at most ${MAX_TEXT} characters.`);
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
