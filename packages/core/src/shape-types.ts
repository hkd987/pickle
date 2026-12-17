import type { Field, FieldType, Problem, ValueType } from './model.ts';
import { SCALAR_TYPES } from './model.ts';
import type { Json } from './json.ts';
import { isObject } from './json.ts';
import { isCamelName, isReservedName } from './self/index.ts';

/** Readers for the names and types the shape file uses: shared by records, operations and functions. */

export function problem(code: string, message: string): Problem {
  return { severity: 'error', code, message };
}

export function entries(value: Json | undefined): readonly (readonly [string, Json])[] {
  return isObject(value) ? Object.entries(value) : [];
}

export function checkName(kind: string, name: string, wellFormed: (name: string) => boolean, form: string, problems: Problem[]): void {
  if (!wellFormed(name)) {
    problems.push(problem('bad-name', `${kind} "${name}" must be written ${form}.`));
  } else if (isReservedName(name)) {
    problems.push(problem('reserved-name', `${kind} "${name}" uses a reserved word; choose another name.`));
  }
}

export function readType(where: string, value: Json, machines: ReadonlySet<string>, problems: Problem[]): FieldType | undefined {
  if (typeof value !== 'string') {
    problems.push(problem('bad-type', `${where} must name a type: one of ${SCALAR_TYPES.join(', ')} or a machine.`));
    return undefined;
  }
  const scalar = SCALAR_TYPES.find((t) => t === value);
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
  problems.push(problem('unknown-type', `${where} has type "${value}", which is neither ${SCALAR_TYPES.join(', ')} nor a declared machine.`));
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

/** A function's parameter or result type: a field type, or a list of one written with `[]`, such as `text[]`. */
export function readValueType(where: string, value: Json, machines: ReadonlySet<string>, problems: Problem[]): ValueType | undefined {
  if (typeof value === 'string' && value.trim().endsWith('[]')) {
    const of = readValueType(where, value.trim().slice(0, -2), machines, problems);
    return of === undefined ? undefined : { kind: 'list', of };
  }
  return readType(where, value, machines, problems);
}

/** A type as the shape file writes it: `money`, `CartStatus`, `text[]`. */
export function typeText(type: ValueType): string {
  switch (type.kind) {
    case 'scalar':
      return type.scalar;
    case 'machine':
      return type.machine;
    case 'list':
      return `${typeText(type.of)}[]`;
  }
}
