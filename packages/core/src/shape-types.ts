import type { Field, FieldType, Json, Problem, ValueType } from './self/index.ts';
import { SCALAR_TYPE_VALUES } from './self/index.ts';
import { isCamelName, isKeyword, isObject, isReservedName } from './self/index.ts';

/** Readers for the names and types the shape file uses: shared by records, operations and functions. */

export function problem(code: string, message: string): Problem {
  return { severity: 'error', code, message };
}

export function entries(value: Json | undefined): readonly (readonly [string, Json])[] {
  return isObject(value) ? Object.entries(value) : [];
}

/**
 * Checks a name that generated code uses as a variable, column or function name: its form, and that
 * it is neither a word the generated code uses itself nor a JavaScript keyword.
 */
export function checkName(kind: string, name: string, wellFormed: (name: string) => boolean, form: string, problems: Problem[]): void {
  if (checkForm(kind, name, wellFormed, form, problems) && (isReservedName(name) || isKeyword(name))) {
    problems.push(problem('reserved-name', `${kind} "${name}" uses a reserved word; choose another name.`));
  }
}

/**
 * Checks only a name's form, for names generated code uses only as a property or a type: a library's
 * record fields and declared types. Returns whether the form is right.
 */
export function checkForm(kind: string, name: string, wellFormed: (name: string) => boolean, form: string, problems: Problem[]): boolean {
  if (!wellFormed(name)) {
    problems.push(problem('bad-name', `${kind} "${name}" must be written ${form}.`));
    return false;
  }
  return true;
}

export function readType(where: string, value: Json, machines: ReadonlySet<string>, problems: Problem[]): FieldType | undefined {
  if (typeof value !== 'string') {
    problems.push(problem('bad-type', `${where} must name a type: one of ${SCALAR_TYPE_VALUES.join(', ')} or a machine.`));
    return undefined;
  }
  const scalar = SCALAR_TYPE_VALUES.find((t) => t === value);
  if (scalar !== undefined) {
    return { kind: 'scalar', scalar };
  }
  if (machines.has(value)) {
    return { kind: 'machine', machine: value };
  }
  if (value.trim().endsWith('[]')) {
    problems.push(problem('list-in-record', `${where} is a list; lists are allowed only in function signatures.`));
    return undefined;
  }
  problems.push(problem('unknown-type', `${where} has type "${value}", which is neither ${SCALAR_TYPE_VALUES.join(', ')} nor a declared machine.`));
  return undefined;
}

export function readFields(where: string, value: Json | undefined, machines: ReadonlySet<string>, problems: Problem[]): readonly Field[] {
  if (value !== undefined && !isObject(value)) {
    problems.push(problem('bad-fields', `${where} must map field names to types.`));
    return [];
  }
  const fields: Field[] = [];
  for (const [name, typeValue] of entries(value)) {
    checkName(`Field ${where}.${name}`, name, isCamelName, 'in camelCase, starting with a lowercase letter', problems);
    const type = readType(`${where}.${name}`, typeValue, machines, problems);
    if (type !== undefined) {
      fields.push({ name, type });
    }
  }
  return fields;
}

/** The names a type in a signature or a declared type may refer to. */
export interface TypeScope {
  readonly machines: ReadonlySet<string>;
  /** The names declared under `types`. */
  readonly types: ReadonlySet<string>;
}

const RESULT = /^result\s*<([\s\S]*)>$/u;

/** Splits `a, result<b, c>` at the commas that are not inside angle brackets. */
function splitTopLevel(text: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '<') {
      depth += 1;
    } else if (ch === '>') {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim());
}

function parseValueType(where: string, text: string, scope: TypeScope, problems: Problem[]): ValueType | undefined {
  if (text.endsWith('[]')) {
    const of = parseValueType(where, text.slice(0, -2).trim(), scope, problems);
    return of === undefined ? undefined : { kind: 'list', of };
  }
  const result = RESULT.exec(text);
  if (result !== null) {
    const parts = splitTopLevel(result[1] ?? '');
    const [valueText, errorText] = parts;
    if (parts.length !== 2 || valueText === undefined || errorText === undefined || valueText === '' || errorText === '') {
      problems.push(problem('bad-result', `${where} must read result<value, error>, naming two types.`));
      return undefined;
    }
    const value = parseValueType(where, valueText, scope, problems);
    const error = parseValueType(where, errorText, scope, problems);
    return value === undefined || error === undefined ? undefined : { kind: 'result', value, error };
  }
  if (text === 'json') {
    return { kind: 'json' };
  }
  const scalar = SCALAR_TYPE_VALUES.find((t) => t === text);
  if (scalar !== undefined) {
    return { kind: 'scalar', scalar };
  }
  if (scope.machines.has(text)) {
    return { kind: 'machine', machine: text };
  }
  if (scope.types.has(text)) {
    return { kind: 'named', name: text };
  }
  problems.push(problem('unknown-type', `${where} has type "${text}", which is not ${SCALAR_TYPE_VALUES.join(', ')}, json, a machine or a declared type.`));
  return undefined;
}

/**
 * The type of a function's parameter or result, or of a field of a declared type: a scalar, `json`,
 * a machine, a declared type, a list written with `[]` such as `text[]`, or `result<value, error>`.
 */
export function readValueType(where: string, value: Json, scope: TypeScope, problems: Problem[]): ValueType | undefined {
  if (typeof value !== 'string') {
    problems.push(problem('bad-type', `${where} must name a type: one of ${SCALAR_TYPE_VALUES.join(', ')}, json, a machine or a declared type.`));
    return undefined;
  }
  return parseValueType(where, value.trim(), scope, problems);
}

/** A type as the shape file writes it: `money`, `CartStatus`, `text[]`, `result<json, text>`. */
export function typeText(type: ValueType): string {
  switch (type.kind) {
    case 'scalar':
      return type.scalar;
    case 'machine':
      return type.machine;
    case 'list':
      return `${typeText(type.of)}[]`;
    case 'json':
      return 'json';
    case 'named':
      return type.name;
    case 'result':
      return `result<${typeText(type.value)}, ${typeText(type.error)}>`;
  }
}
