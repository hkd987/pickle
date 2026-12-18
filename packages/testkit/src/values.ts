import fc from 'fast-check';
import type { Arbitrary } from 'fast-check';
import type { JsonValue, ValueSpec, ValueTypes } from '@pickle/runtime';
import { INT_LIMIT, MONEY_LIMIT, isFields, isJsonList, isJsonValue, isWithin } from '@pickle/runtime';

/** A value as JSON with object keys sorted, so equal values print the same. */
export function canonical(value: JsonValue | undefined): string {
  if (isJsonList(value)) {
    return `[${value.map((v) => canonical(v)).join(',')}]`;
  }
  if (isFields(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The most items a generated list has: enough to reach every branch, few enough to shrink fast. */
const LIST_LENGTH = 8;

/** The most a value of each kind of whole number may be, either way from zero: what the codec accepts. */
export function limitOf(kind: 'money' | 'int'): number {
  return kind === 'money' ? MONEY_LIMIT : INT_LIMIT;
}

/**
 * The range to draw whole numbers from: the whole range the codec accepts, so the checks reach its
 * edges, narrowed by the bounds given. A lone bound beyond the limit gives a range of that bound
 * alone, so it is never empty. fast-check favours zero and both ends of the range.
 */
export function integerRange(min: number | undefined, max: number | undefined, limit: number = INT_LIMIT): { readonly min: number; readonly max: number } {
  const lo = min ?? Math.min(-limit, max ?? -limit);
  const hi = max ?? Math.max(limit, lo);
  return { min: lo, max: hi };
}

/**
 * Any JSON value, a few levels deep: scalars (whole and fractional numbers), lists and objects. Every
 * value survives JSON.stringify and JSON.parse unchanged, so -0 is never drawn.
 */
const JSON_VALUE: Arbitrary<JsonValue> = fc.letrec<{ json: JsonValue }>((tie) => ({
  json: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.constant(null),
    fc.boolean(),
    fc.integer({ min: -1_000_000, max: 1_000_000 }),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((d) => (Object.is(d, -0) ? 0 : d)),
    fc.string({ maxLength: 20 }),
    fc.array(tie('json'), { maxLength: 4 }),
    fc.dictionary(fc.string({ maxLength: 8 }), tie('json'), { maxKeys: 4 }),
  ),
})).json;

/**
 * How many declared types deep a generated value goes. Lists inside declared types get shorter with
 * each level, and past the last level a declared type takes its smallest value, so a type that
 * contains itself always gives a finite value, and a small one.
 */
const TYPE_DEPTH = 5;

function lookup(types: ValueTypes, name: string): ValueSpec {
  const spec = types[name];
  if (spec === undefined) {
    throw new Error(`There is no declared type named "${name}".`);
  }
  return spec;
}

/** Adds a union value's `kind` to its variant's fields. */
function withKind(kind: string, fields: JsonValue): JsonValue {
  return { kind, ...(isFields(fields) ? fields : {}) };
}

/**
 * The smallest value of a spec: zero, empty text, false, the first enum value, an empty list, null
 * for json and for a nullable value, an object with only its required fields, a union's first variant
 * that has a finite value. Undefined when the spec has no finite value, which the shape file reader
 * rules out.
 */
export function smallest(spec: ValueSpec, types: ValueTypes, visiting: readonly string[] = []): JsonValue | undefined {
  switch (spec.kind) {
    case 'money':
    case 'int': {
      const range = integerRange(spec.min, spec.max, limitOf(spec.kind));
      return Math.min(Math.max(0, range.min), range.max);
    }
    case 'text':
      return '';
    case 'bool':
      return false;
    case 'enum':
      return spec.values[0];
    case 'list':
      return [];
    case 'json':
    case 'nullable':
      return null;
    case 'object': {
      const optional = spec.optional ?? [];
      const fields: [string, JsonValue][] = [];
      for (const [name, field] of Object.entries(spec.fields).filter(([n]) => !optional.includes(n))) {
        const value = smallest(field, types, visiting);
        if (value === undefined) {
          return undefined;
        }
        fields.push([name, value]);
      }
      return Object.fromEntries(fields);
    }
    case 'result': {
      const value = smallest(spec.value, types, visiting);
      if (value !== undefined) {
        return { ok: true, value };
      }
      const error = smallest(spec.error, types, visiting);
      return error === undefined ? undefined : { ok: false, error };
    }
    case 'union':
      for (const [kind, variant] of Object.entries(spec.variants)) {
        const fields = smallest(variant, types, visiting);
        if (fields !== undefined) {
          return withKind(kind, fields);
        }
      }
      return undefined;
    case 'ref':
      return visiting.includes(spec.name) ? undefined : smallest(lookup(types, spec.name), types, [...visiting, spec.name]);
  }
}

/** Values of a spec, for property checks. `types` holds the declared types that `ref` specs name. */
export function arbitrary(spec: ValueSpec, types: ValueTypes): Arbitrary<JsonValue> {
  const built = new Map<string, Arbitrary<JsonValue>>();
  const build = (s: ValueSpec, depth: number): Arbitrary<JsonValue> => {
    switch (s.kind) {
      case 'money':
      case 'int':
        return fc.integer(integerRange(s.min, s.max, limitOf(s.kind)));
      case 'text':
        return fc.string({ maxLength: 40 });
      case 'bool':
        return fc.boolean();
      case 'enum':
        return fc.constantFrom(...s.values);
      case 'list':
        return fc.array(build(s.of, depth), { maxLength: depth === 0 ? LIST_LENGTH : Math.max(0, TYPE_DEPTH - depth - 1) });
      case 'object': {
        const optional = s.optional ?? [];
        return fc.record(Object.fromEntries(Object.entries(s.fields).map(([name, field]) => [name, build(field, depth)])), {
          requiredKeys: Object.keys(s.fields).filter((name) => !optional.includes(name)),
        });
      }
      case 'json':
        return JSON_VALUE;
      case 'nullable':
        return fc.option(build(s.of, depth), { nil: null });
      case 'result':
        return fc.oneof(
          build(s.value, depth).map((value): JsonValue => ({ ok: true, value })),
          build(s.error, depth).map((error): JsonValue => ({ ok: false, error })),
        );
      case 'union':
        return fc.oneof(...Object.entries(s.variants).map(([kind, variant]) => build(variant, depth).map((fields) => withKind(kind, fields))));
      case 'ref': {
        if (depth >= TYPE_DEPTH) {
          const value = smallest(s, types);
          if (value === undefined) {
            throw new Error(`The declared type "${s.name}" has no finite value.`);
          }
          return fc.constant(value);
        }
        // One arbitrary per type and depth, so a type used in many places is built once per level.
        const key = `${s.name}@${depth}`;
        const known = built.get(key);
        if (known !== undefined) {
          return known;
        }
        const made = build(lookup(types, s.name), depth + 1);
        built.set(key, made);
        return made;
      }
    }
  };
  return build(spec, 0);
}

/**
 * Why a value does not have the type a spec gives it, or undefined when it does. Ranges are not
 * checked. `types` holds the declared types that `ref` specs name.
 */
export function nonconformance(spec: ValueSpec, value: JsonValue | undefined, at: string, types: ValueTypes): string | undefined {
  switch (spec.kind) {
    case 'money': {
      const limit = spec.limit ?? MONEY_LIMIT;
      return isWithin(value, limit) ? undefined : `${at} must be a whole number of cents, at most ${limit} either way from zero, got ${JSON.stringify(value ?? null)}`;
    }
    case 'int': {
      const limit = spec.limit ?? INT_LIMIT;
      return isWithin(value, limit) ? undefined : `${at} must be a whole number, at most ${limit} either way from zero, got ${JSON.stringify(value ?? null)}`;
    }
    case 'text':
      return typeof value === 'string' ? undefined : `${at} must be text, got ${JSON.stringify(value ?? null)}`;
    case 'bool':
      return typeof value === 'boolean' ? undefined : `${at} must be true or false, got ${JSON.stringify(value ?? null)}`;
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value) ? undefined : `${at} must be one of ${spec.values.join(', ')}, got ${JSON.stringify(value ?? null)}`;
    case 'list': {
      if (!isJsonList(value)) {
        return `${at} must be a list, got ${JSON.stringify(value ?? null)}`;
      }
      for (const [i, item] of value.entries()) {
        const problem = nonconformance(spec.of, item, `${at}[${i}]`, types);
        if (problem !== undefined) {
          return problem;
        }
      }
      return undefined;
    }
    case 'object': {
      if (!isFields(value)) {
        return `${at} must be an object, got ${JSON.stringify(value ?? null)}`;
      }
      const extra = Object.keys(value).filter((k) => !Object.hasOwn(spec.fields, k));
      if (extra.length > 0) {
        return `${at} has unexpected fields: ${extra.join(', ')}`;
      }
      const optional = spec.optional ?? [];
      for (const [name, field] of Object.entries(spec.fields)) {
        if (value[name] === undefined && optional.includes(name)) {
          continue;
        }
        const problem = nonconformance(field, value[name], `${at}.${name}`, types);
        if (problem !== undefined) {
          return problem;
        }
      }
      return undefined;
    }
    case 'json': {
      // The static type says JSON, but a function may return anything: look at what it really is.
      const raw: unknown = value;
      if (isJsonValue(raw)) {
        return undefined;
      }
      return `${at} must be a JSON value, got ${raw === undefined ? 'nothing' : typeof raw === 'object' ? 'an object that is not plain JSON' : typeof raw}`;
    }
    case 'result': {
      const ok = isFields(value) ? value['ok'] : undefined;
      if (!isFields(value) || typeof ok !== 'boolean') {
        return `${at} must be a result, {"ok": true, "value": ...} or {"ok": false, "error": ...}; got ${JSON.stringify(value ?? null)}`;
      }
      const key = ok ? 'value' : 'error';
      const extra = Object.keys(value).filter((k) => k !== 'ok' && k !== key);
      if (extra.length > 0) {
        return `${at} has unexpected fields: ${extra.join(', ')}`;
      }
      return nonconformance(ok ? spec.value : spec.error, value[key], `${at}.${key}`, types);
    }
    case 'union': {
      const kinds = Object.keys(spec.variants);
      const kind = isFields(value) ? value['kind'] : undefined;
      const variant = typeof kind === 'string' && Object.hasOwn(spec.variants, kind) ? spec.variants[kind] : undefined;
      if (!isFields(value) || typeof kind !== 'string' || variant === undefined) {
        return `${at} must be an object whose "kind" is one of ${kinds.join(', ')}, got ${JSON.stringify(value ?? null)}`;
      }
      const { kind: _kind, ...rest } = value;
      return nonconformance(variant, rest, at, types);
    }
    case 'nullable':
      if (value === undefined) {
        return `${at} must be there, as null or a value`;
      }
      return value === null ? undefined : nonconformance(spec.of, value, at, types);
    case 'ref':
      return nonconformance(lookup(types, spec.name), value, at, types);
  }
}
