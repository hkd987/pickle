import type { Fn, Json, Problem, RecordField, Shape, TypeDecl, ValueType, Variant } from './self/index.ts';
import { isCamelName, isJsonArray, isObject, isPascalName } from './self/index.ts';
import { isStringArray } from './lists.ts';
import type { TypeScope } from './shape-types.ts';
import { checkForm, entries, problem, readValueType } from './shape-types.ts';

/**
 * Types declared under `types` in the shape file. A list of text is an enum; a mapping of field
 * names to types is a record, where a field written `name?` may be left out; and a mapping with the
 * one key `union` is a union, whose variants are records told apart by their `kind` field. A variant
 * lists its fields, or names a declared record, which then always carries that variant's `kind`.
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

/** A record's fields. A union's variant may have none, and none of its fields may be called `kind`. */
function readRecord(where: string, value: Json, scope: TypeScope, variant: boolean, problems: Problem[]): readonly RecordField[] {
  const fields: RecordField[] = [];
  const pairs = entries(value);
  if (pairs.length === 0 && !variant) {
    problems.push(problem('empty-type', `${where} needs at least one field.`));
  }
  for (const [key, typeValue] of pairs) {
    const optional = key.endsWith('?');
    const name = optional ? key.slice(0, -1) : key;
    checkForm(`Field ${where}.${name}`, name, isCamelName, 'in camelCase, starting with a lowercase letter', problems);
    if (variant && name === 'kind') {
      problems.push(problem('kind-field', `${where} has a field called "kind"; in a union, kind names the variant.`));
    }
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

/** A variant's name is its `kind` value: lowercase words joined by hyphens, such as `round-trip`. */
const VARIANT_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

function readUnion(where: string, value: Json | undefined, scope: TypeScope, problems: Problem[]): readonly Variant[] {
  const pairs = isObject(value) ? entries(value) : [];
  if (pairs.length === 0) {
    problems.push(problem('bad-union', `${where}.union must map each variant's name to its fields ({} for none), with at least one variant.`));
    return [];
  }
  return pairs.map(([name, fields]) => {
    if (!VARIANT_NAME.test(name)) {
      problems.push(problem('bad-name', `Variant ${where}.${name} must be lowercase words joined by hyphens.`));
    }
    if (typeof fields === 'string') {
      // Resolved once every type is read: see tagRecords.
      return { name, fields: [], record: fields };
    }
    if (!isObject(fields)) {
      problems.push(problem('bad-union', `Variant ${where}.${name} must map its field names to types ({} for none), or name a declared record.`));
    }
    return { name, fields: readRecord(`${where}.${name}`, fields, scope, true, problems) };
  });
}

/**
 * Resolves the variants that name a declared record: each takes the record's fields, and the record
 * takes the variant's name as its `kind`. A record has one kind, so every union that names it must
 * give it the same variant name.
 */
function tagRecords(types: readonly TypeDecl[], problems: Problem[]): readonly TypeDecl[] {
  const byName = new Map(types.map((t) => [t.name, t]));
  const tags = new Map<string, { readonly tag: string; readonly where: string }>();
  for (const t of types) {
    for (const v of t.kind === 'union' ? t.variants : []) {
      if (v.record === undefined) {
        continue;
      }
      const target = byName.get(v.record);
      const where = `${t.name}.${v.name}`;
      if (target?.kind !== 'record') {
        problems.push(problem('bad-union', `Variant types.${where} names ${v.record}, which must be a record declared under types.`));
        continue;
      }
      const earlier = tags.get(v.record);
      if (earlier !== undefined && earlier.tag !== v.name) {
        problems.push(problem('kind-clash', `${v.record} is variant "${earlier.tag}" of ${earlier.where} and variant "${v.name}" of ${where}; a record has one kind.`));
        continue;
      }
      if (target.fields.some((f) => f.name === 'kind')) {
        problems.push(problem('kind-field', `${v.record} has a field called "kind"; as a variant of ${t.name}, its kind is "${v.name}".`));
      }
      tags.set(v.record, { tag: v.name, where });
    }
  }
  const resolve = (v: Variant): Variant => {
    const target = v.record === undefined ? undefined : byName.get(v.record);
    return target?.kind === 'record' ? { ...v, fields: target.fields } : v;
  };
  return types.map((t): TypeDecl => {
    switch (t.kind) {
      case 'record': {
        const tag = tags.get(t.name)?.tag;
        return tag === undefined ? t : { ...t, tag };
      }
      case 'union':
        return { ...t, variants: t.variants.map(resolve) };
      case 'enum':
        return t;
    }
  });
}

function readDecl(name: string, value: Json, scope: TypeScope, problems: Problem[]): TypeDecl | undefined {
  const where = `types.${name}`;
  if (isJsonArray(value)) {
    const values = readEnum(where, value, problems);
    return values === undefined ? undefined : { kind: 'enum', name, values };
  }
  if (!isObject(value)) {
    problems.push(problem('bad-type-decl', `${where} must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }.`));
    return undefined;
  }
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === 'union') {
    return { kind: 'union', name, variants: readUnion(where, value['union'], scope, problems) };
  }
  return { kind: 'record', name, fields: readRecord(where, value, scope, false, problems) };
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

/** The fields of a declaration: a record's, or every variant's of a union. */
export function declFields(decl: TypeDecl): readonly RecordField[] {
  switch (decl.kind) {
    case 'record':
      return decl.fields;
    case 'union':
      return decl.variants.flatMap((v) => v.fields);
    case 'enum':
      return [];
  }
}

/** The declared types a declaration refers to: those its fields name, and the records its variants name. */
function uses(decl: TypeDecl): readonly string[] {
  const records = decl.kind === 'union' ? decl.variants.flatMap((v) => (v.record === undefined ? [] : [v.record])) : [];
  return [...records, ...declFields(decl).flatMap((f) => namedIn(f.type))];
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

/**
 * The declared types that have a finite value. Lists may be empty and optional fields left out, so
 * only required fields count; a union needs one variant whose required fields all have one.
 */
export function finiteTypes(types: readonly TypeDecl[]): ReadonlySet<string> {
  const declared = new Set(types.map((t) => t.name));
  const finite = new Set<string>();
  const has = (type: ValueType): boolean => {
    switch (type.kind) {
      case 'named':
        // An undeclared name is reported where it is used, so it does not count against the type here.
        return finite.has(type.name) || !declared.has(type.name);
      case 'result':
        return has(type.value) || has(type.error);
      case 'scalar':
      case 'machine':
      case 'json':
      case 'list':
        return true;
    }
  };
  const required = (fields: readonly RecordField[]): boolean => fields.every((f) => f.optional || has(f.type));
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of types) {
      // A union without variants is reported where it is read, so it does not count here either.
      const ok = t.kind === 'enum' || (t.kind === 'record' ? required(t.fields) : t.variants.length === 0 || t.variants.some((v) => required(v.fields)));
      if (ok && !finite.has(t.name)) {
        finite.add(t.name);
        grew = true;
      }
    }
  }
  return finite;
}

/** Reports each declared type that contains itself with no way to stop, so no value of it is finite. */
function checkFinite(types: readonly TypeDecl[], problems: Problem[]): void {
  const finite = finiteTypes(types);
  const byName = new Map(types.map((t) => [t.name, t]));
  for (const t of types.filter((d) => !finite.has(d.name))) {
    const cycle = cycleFrom(t.name, byName) ?? [t.name];
    problems.push(
      problem(
        'no-finite-value',
        `Type ${t.name} has no finite value: it always contains another (${cycle.join(' → ')}). Make one of those fields optional or a list, or give a union a variant without it.`,
      ),
    );
  }
}

/** Reads the `types` section. Types may refer to each other, and to themselves, in any order. */
export function readTypes(value: Json | undefined, scope: TypeScope, problems: Problem[]): readonly TypeDecl[] {
  if (value !== undefined && !isObject(value)) {
    problems.push(problem('bad-types', '"types" must map type names to records or enums.'));
    return [];
  }
  const types: TypeDecl[] = [];
  for (const [name, declValue] of entries(value)) {
    checkForm(`Type ${name}`, name, isPascalName, 'in PascalCase', problems);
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
  const tagged = tagRecords(types, problems);
  checkFinite(tagged, problems);
  return tagged;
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
  const reached = [...signatureTypes(shape, fn), ...types.flatMap((t) => declFields(t).map((f) => f.type))];
  const machines = new Set(reached.flatMap(machinesIn));
  return {
    entities: [],
    operations: [],
    machines: shape.machines.filter((m) => machines.has(m.name)),
    functions: shape.functions.filter((f) => f.name === fn.name || fn.uses.includes(f.name)),
    types,
  };
}
