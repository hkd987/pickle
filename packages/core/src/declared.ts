import type { Fn, Problem, RecordField, Shape, TypeDecl, ValueType } from './model.ts';
import type { Json } from './self/index.ts';
import { isCamelName, isJsonArray, isObject, isPascalName } from './self/index.ts';
import { isStringArray } from './lists.ts';
import type { TypeScope } from './shape-types.ts';
import { checkName, entries, problem, readValueType } from './shape-types.ts';

/**
 * Types declared under `types` in the shape file. A list of text is an enum; a mapping of field
 * names to types is a record, where a field written `name?` may be left out.
 */

function readEnum(where: string, value: readonly Json[], problems: Problem[]): readonly string[] | undefined {
  if (!isStringArray(value) || value.length === 0 || value.some((v) => v.length === 0)) {
    problems.push(problem('bad-enum', `${where} must list at least one value, each a non-empty piece of text.`));
    return undefined;
  }
  for (const [i, v] of value.entries()) {
    if (value.indexOf(v) !== i) {
      problems.push(problem('duplicate-value', `Value "${v}" is listed twice in ${where}.`));
    }
  }
  return value;
}

function readRecord(where: string, value: Json, scope: TypeScope, problems: Problem[]): readonly RecordField[] {
  const fields: RecordField[] = [];
  const pairs = entries(value);
  if (pairs.length === 0) {
    problems.push(problem('empty-type', `${where} needs at least one field.`));
  }
  for (const [key, typeValue] of pairs) {
    const optional = key.endsWith('?');
    const name = optional ? key.slice(0, -1) : key;
    checkName(`Field ${where}.${name}`, name, isCamelName, 'in camelCase, starting with a lowercase letter', problems);
    if (fields.some((f) => f.name === name)) {
      problems.push(problem('duplicate-field', `${where} has the field "${name}" twice.`));
    }
    const type = readValueType(`${where}.${name}`, typeValue, scope, problems);
    if (type !== undefined) {
      fields.push({ name, type, optional });
    }
  }
  return fields;
}

/** Names the types module defines itself, which a declared type may not take. */
const BUILT_IN_TYPES = ['Json', 'JsonObject', 'Money', 'Result'];

function readDecl(name: string, value: Json, scope: TypeScope, problems: Problem[]): TypeDecl | undefined {
  const where = `types.${name}`;
  if (isJsonArray(value)) {
    const values = readEnum(where, value, problems);
    return values === undefined ? undefined : { kind: 'enum', name, values };
  }
  if (!isObject(value)) {
    problems.push(problem('bad-type-decl', `${where} must be a list of values (an enum) or a mapping of field names to types (a record).`));
    return undefined;
  }
  return { kind: 'record', name, fields: readRecord(where, value, scope, problems) };
}

/** The declared types a type refers to, directly or inside lists and results. */
export function namedIn(type: ValueType): readonly string[] {
  switch (type.kind) {
    case 'named':
      return [type.name];
    case 'list':
      return namedIn(type.of);
    case 'result':
      return [...namedIn(type.value), ...namedIn(type.error)];
    case 'scalar':
    case 'machine':
    case 'json':
      return [];
  }
}

/** The declared types a declaration's fields refer to. */
function uses(decl: TypeDecl): readonly string[] {
  return decl.kind === 'record' ? decl.fields.flatMap((f) => namedIn(f.type)) : [];
}

/** The chain of fields by which a declared type contains itself, if it does. */
function cycleFrom(start: string, byName: ReadonlyMap<string, TypeDecl>): readonly string[] | undefined {
  const seen = new Set<string>();
  const walk = (name: string, path: readonly string[]): readonly string[] | undefined => {
    const decl = byName.get(name);
    for (const next of decl === undefined ? [] : uses(decl)) {
      if (next === start) {
        return [...path, next];
      }
      if (byName.has(next) && !seen.has(next)) {
        seen.add(next);
        const found = walk(next, [...path, next]);
        if (found !== undefined) {
          return found;
        }
      }
    }
    return undefined;
  };
  return walk(start, [start]);
}

/** Reports each declared type that contains itself. */
function checkCycles(types: readonly TypeDecl[], problems: Problem[]): void {
  const byName = new Map(types.map((t) => [t.name, t]));
  for (const t of types) {
    const cycle = cycleFrom(t.name, byName);
    if (cycle !== undefined) {
      problems.push(problem('recursive-type', `Type ${t.name} contains itself (${cycle.join(' → ')}); recursive types are not supported yet.`));
    }
  }
}

/** Reads the `types` section. Types may refer to each other in any order, but not in a cycle. */
export function readTypes(value: Json | undefined, scope: TypeScope, problems: Problem[]): readonly TypeDecl[] {
  if (value !== undefined && !isObject(value)) {
    problems.push(problem('bad-types', '"types" must map type names to records or enums.'));
    return [];
  }
  const types: TypeDecl[] = [];
  for (const [name, declValue] of entries(value)) {
    checkName(`Type ${name}`, name, isPascalName, 'in PascalCase', problems);
    if (scope.machines.has(name)) {
      problems.push(problem('name-clash', `"${name}" is both a type and a machine.`));
    }
    if (BUILT_IN_TYPES.includes(name)) {
      problems.push(problem('name-clash', `"${name}" is a type pickle defines itself; choose another name.`));
    }
    const decl = readDecl(name, declValue, scope, problems);
    if (decl !== undefined) {
      types.push(decl);
    }
  }
  checkCycles(types, problems);
  return types;
}

/**
 * Every declared type the given types reach, in shape-file order: the types they name, and the types
 * those types' fields name, and so on.
 */
export function reachableTypes(types: readonly TypeDecl[], from: readonly ValueType[]): readonly TypeDecl[] {
  const byName = new Map(types.map((t) => [t.name, t]));
  const reached = new Set<string>();
  const queue = from.flatMap(namedIn);
  while (queue.length > 0) {
    const name = queue.pop();
    const decl = name === undefined ? undefined : byName.get(name);
    if (decl !== undefined && !reached.has(decl.name)) {
      reached.add(decl.name);
      queue.push(...uses(decl));
    }
  }
  return types.filter((t) => reached.has(t.name));
}

/** The types in the signatures of a function and of the functions it uses: what its body works with. */
export function signatureTypes(shape: Shape, fn: Fn): readonly ValueType[] {
  const used = shape.functions.filter((f) => fn.uses.includes(f.name));
  return [fn, ...used].flatMap((f) => [...f.params.map((p) => p.type), f.output]);
}

/** The declared types a function's body works with: those its signature and its helpers' reach. */
export function functionTypes(shape: Shape, fn: Fn): readonly TypeDecl[] {
  return reachableTypes(shape.types, signatureTypes(shape, fn));
}

/** The machines a type names, directly or inside lists and results. */
export function machinesIn(type: ValueType): readonly string[] {
  switch (type.kind) {
    case 'machine':
      return [type.machine];
    case 'list':
      return machinesIn(type.of);
    case 'result':
      return [...machinesIn(type.value), ...machinesIn(type.error)];
    case 'scalar':
    case 'json':
    case 'named':
      return [];
  }
}

/**
 * The part of the shape a function's body works with: the function, the functions it uses, and the
 * declared types and machines their signatures reach. The logic prompt shows this view and the cache
 * key reads it, so the two always agree.
 */
export function functionView(shape: Shape, fn: Fn): Shape {
  const types = functionTypes(shape, fn);
  const reached = [...signatureTypes(shape, fn), ...types.flatMap((t) => (t.kind === 'record' ? t.fields.map((f) => f.type) : []))];
  const machines = new Set(reached.flatMap(machinesIn));
  return {
    entities: [],
    operations: [],
    machines: shape.machines.filter((m) => machines.has(m.name)),
    functions: shape.functions.filter((f) => f.name === fn.name || fn.uses.includes(f.name)),
    types,
  };
}
