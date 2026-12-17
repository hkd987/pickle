import type { Assumption, Bound, Callable, Field, Fn, Json, JsonObject, Operation, Param, PatternSpec, Result, RuleTree, Shape, SpecRule, ValueType } from './self/index.ts';
import { camelCase, err, isJsonArray, isObject, ok, typeText } from './self/index.ts';
import { isStringArray } from './lists.ts';
import { callables, findCallable } from './shape.ts';

export interface SignatureField {
  readonly path: string;
  readonly type: ValueType;
  readonly side: 'input' | 'output';
  /** How the field reads in a sentence: "the cart's total before", "the coupon". */
  readonly words: string;
}

function spaced(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').toLowerCase();
}

/** Every path of a callable's input and output, with its type. Paths are what rule trees name. */
export function signatureFields(shape: Shape, callable: Callable): readonly SignatureField[] {
  if (callable.kind === 'function') {
    return [
      ...callable.params.map((p): SignatureField => ({ path: `input.${p.name}`, type: p.type, side: 'input', words: `the ${spaced(p.name)}` })),
      { path: 'output', type: callable.output, side: 'output', words: 'the result' },
    ];
  }
  const operation = callable;
  const fields: SignatureField[] = [];
  const entity = operation.on === undefined ? undefined : shape.entities.find((e) => e.name === operation.on);
  if (entity !== undefined) {
    const param = camelCase(entity.name);
    for (const f of entity.fields) {
      fields.push({ path: `input.${param}.${f.name}`, type: f.type, side: 'input', words: `the ${spaced(entity.name)}'s ${spaced(f.name)} before` });
    }
  }
  for (const f of operation.input) {
    fields.push({ path: `input.${f.name}`, type: f.type, side: 'input', words: `the ${spaced(f.name)}` });
  }
  for (const name of operation.changes) {
    const type = entity?.fields.find((f) => f.name === name)?.type;
    if (type !== undefined) {
      fields.push({ path: `output.${name}`, type, side: 'output', words: `the ${spaced(name)} after` });
    }
  }
  for (const f of operation.output) {
    fields.push({ path: `output.${f.name}`, type: f.type, side: 'output', words: `the resulting ${spaced(f.name)}` });
  }
  return fields;
}

/** The operation's output fields: the entity fields it changes, then its declared outputs. */
export function outputFields(shape: Shape, operation: Operation): readonly Field[] {
  const entity = operation.on === undefined ? undefined : shape.entities.find((e) => e.name === operation.on);
  const changed = operation.changes.flatMap((name) => entity?.fields.filter((f) => f.name === name) ?? []);
  return [...changed, ...operation.output];
}

function isNumeric(type: ValueType): boolean {
  return type.kind === 'scalar' && (type.scalar === 'money' || type.scalar === 'int');
}

/** The parameter an idempotent function's result is fed back into: the one parameter of the result's type. */
export function idempotentParam(fn: Fn): Param | undefined {
  const same = fn.params.filter((p) => typeText(p.type) === typeText(fn.output));
  const [only] = same;
  return same.length === 1 ? only : undefined;
}

export interface ExtractedTree {
  readonly tree: RuleTree;
  /** Questions the extractor could not settle from the rule text: each becomes a question to the spec owner. */
  readonly ambiguities: readonly string[];
}

/**
 * Validates a rule tree the extractor returned, against the rule and the shape file. Every entity,
 * field and type it names must exist, and the pattern must match the rule's @pattern tag.
 */
export function decodeRuleTree(value: unknown, rule: SpecRule, shape: Shape): Result<ExtractedTree, readonly string[]> {
  const errors: string[] = [];
  if (!isObject(value)) {
    return err(['The record must be a JSON object.']);
  }
  const ambiguitiesValue = value['ambiguities'] ?? [];
  const ambiguities = isStringArray(ambiguitiesValue) ? ambiguitiesValue.filter((a) => a.trim().length > 0) : [];
  if (!isStringArray(ambiguitiesValue)) {
    errors.push('"ambiguities" must be a list of questions.');
  }
  const opName = value['operation'];
  const operation = typeof opName === 'string' ? findCallable(shape, opName) : undefined;
  if (operation === undefined) {
    const names = callables(shape).map((o) => o.name).join(', ');
    const what = shape.functions.length === 0 ? 'operations' : shape.operations.length === 0 ? 'functions' : 'operations and functions';
    return err([...errors, `"operation" must name one of the shape file's ${what}: ${names}; got ${JSON.stringify(opName ?? null)}.`]);
  }
  const fields = new Map(signatureFields(shape, operation).map((f) => [f.path, f]));
  const numeric = (path: Json | undefined, side: 'input' | 'output' | 'any', what: string): string | undefined => {
    const field = typeof path === 'string' ? fields.get(path) : undefined;
    if (field === undefined || !isNumeric(field.type) || (side !== 'any' && field.side !== side)) {
      const choices = [...fields.values()].filter((f) => isNumeric(f.type) && (side === 'any' || f.side === side)).map((f) => f.path);
      errors.push(`${what} must be one of ${choices.join(', ') || '(no numeric field)'}; got ${JSON.stringify(path ?? null)}.`);
      return undefined;
    }
    return field.path;
  };
  const bound = (b: Json | undefined, what: string): Bound | undefined => {
    if (b === undefined || b === null) {
      return undefined;
    }
    if (isObject(b) && typeof b['value'] === 'number' && Number.isSafeInteger(b['value'])) {
      return { kind: 'value', value: b['value'] };
    }
    if (isObject(b) && typeof b['ref'] === 'string') {
      const ref = numeric(b['ref'], 'any', `${what}.ref`);
      return ref === undefined ? undefined : { kind: 'ref', ref };
    }
    errors.push(`${what} must be {"value": <integer>} or {"ref": <field path>}.`);
    return undefined;
  };
  let pattern: PatternSpec | undefined;
  const p = value['pattern'];
  if (rule.pattern !== undefined) {
    if (!isObject(p) || p['kind'] !== rule.pattern) {
      errors.push(`"pattern.kind" must be "${rule.pattern}", the rule's @pattern tag.`);
    } else {
      pattern = readPattern(rule.pattern, p, operation, numeric, bound, errors);
    }
  }
  const assumes: Assumption[] = [];
  const assumesValue = value['assumes'] ?? [];
  if (!isJsonArray(assumesValue)) {
    errors.push('"assumes" must be a list.');
  } else {
    for (const [i, a] of assumesValue.entries()) {
      if (!isObject(a)) {
        errors.push(`assumes[${i}] must be an object.`);
        continue;
      }
      const on = numeric(a['on'], 'input', `assumes[${i}].on`);
      const min = a['min'];
      const max = a['max'];
      const okMin = min === undefined || min === null || (typeof min === 'number' && Number.isSafeInteger(min));
      const okMax = max === undefined || max === null || (typeof max === 'number' && Number.isSafeInteger(max));
      if (!okMin || !okMax || (typeof min !== 'number' && typeof max !== 'number')) {
        errors.push(`assumes[${i}] needs an integer "min", "max" or both.`);
        continue;
      }
      if (typeof min === 'number' && typeof max === 'number' && min > max) {
        errors.push(`assumes[${i}] has min ${min} above max ${max}.`);
        continue;
      }
      if (on !== undefined) {
        assumes.push({ on, ...(typeof min === 'number' ? { min } : {}), ...(typeof max === 'number' ? { max } : {}) });
      }
    }
  }
  if (errors.length > 0) {
    return err(errors);
  }
  return ok({ tree: { rule: rule.id, operation: operation.name, ...(pattern === undefined ? {} : { pattern }), assumes }, ambiguities });
}

function readPattern(
  kind: SpecRule['pattern'] & string,
  p: JsonObject,
  operation: Callable,
  numeric: (path: Json | undefined, side: 'input' | 'output' | 'any', what: string) => string | undefined,
  bound: (b: Json | undefined, what: string) => Bound | undefined,
  errors: string[],
): PatternSpec | undefined {
  switch (kind) {
    case 'bounds': {
      const on = numeric(p['on'], 'output', 'pattern.on');
      const min = bound(p['min'], 'pattern.min');
      const max = bound(p['max'], 'pattern.max');
      if (min === undefined && max === undefined) {
        errors.push('A bounds pattern needs "min", "max" or both.');
        return undefined;
      }
      return on === undefined ? undefined : { kind, on, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
    }
    case 'monotonic': {
      const input = numeric(p['in'], 'input', 'pattern.in');
      const on = numeric(p['on'], 'output', 'pattern.on');
      const direction = p['direction'];
      if (direction !== 'increasing' && direction !== 'decreasing') {
        errors.push('pattern.direction must be "increasing" or "decreasing".');
        return undefined;
      }
      return input === undefined || on === undefined ? undefined : { kind, in: input, on, direction };
    }
    case 'conservation': {
      const from = isJsonArray(p['from']) ? p['from'].map((f, i) => numeric(f, 'input', `pattern.from[${i}]`)) : [];
      const to = isJsonArray(p['to']) ? p['to'].map((f, i) => numeric(f, 'output', `pattern.to[${i}]`)) : [];
      if (from.length === 0 || to.length === 0) {
        errors.push('A conservation pattern needs "from" (input fields) and "to" (output fields).');
        return undefined;
      }
      const fromPaths = from.filter((f): f is string => f !== undefined);
      const toPaths = to.filter((f): f is string => f !== undefined);
      return fromPaths.length === from.length && toPaths.length === to.length ? { kind, from: fromPaths, to: toPaths } : undefined;
    }
    case 'idempotent':
      if (operation.kind === 'function') {
        if (idempotentParam(operation) === undefined) {
          errors.push(`An idempotent rule needs a function with exactly one parameter of its result's type (${typeText(operation.output)}), to feed the result back into.`);
          return undefined;
        }
        return { kind };
      }
      if (operation.on === undefined || operation.output.length > 0 || operation.changes.length === 0) {
        errors.push('An idempotent rule needs an operation that only changes fields of its entity.');
        return undefined;
      }
      return { kind };
    case 'total':
      return { kind };
    case 'round-trip':
      errors.push('Round-trip rules span two operations and arrive in version 2; use another pattern or remove the tag.');
      return undefined;
  }
}

/** A bound as the model writes it and the cache keeps it: `{"value": 3}` or `{"ref": "input.x"}`. */
function encodeBound(b: Bound): JsonObject {
  return b.kind === 'value' ? { value: b.value } : { ref: b.ref };
}

/** The rule tree as JSON, for the cache and for prompts: the form `decodeRuleTree` reads back. */
export function encodeRuleTree(tree: RuleTree): JsonObject {
  const p = tree.pattern;
  const pattern: JsonObject | undefined =
    p?.kind === 'bounds' ? { kind: p.kind, on: p.on, ...(p.min === undefined ? {} : { min: encodeBound(p.min) }), ...(p.max === undefined ? {} : { max: encodeBound(p.max) }) } : p;
  return JSON.parse(JSON.stringify({ ...tree, ...(pattern === undefined ? {} : { pattern }) })) as JsonObject;
}

function money(type: ValueType, value: number): string {
  if (type.kind === 'scalar' && type.scalar === 'money') {
    const sign = value < 0 ? '-' : '';
    const abs = Math.abs(value);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  }
  return String(value);
}

/** One precondition in plain words: "the cart's total before is at least 0.00". */
export function describeAssumption(a: Assumption, shape: Shape, operation: Callable): string {
  const field = signatureFields(shape, operation).find((f) => f.path === a.on);
  const type: ValueType = field?.type ?? { kind: 'scalar', scalar: 'int' };
  const parts = [...(a.min === undefined ? [] : [`at least ${money(type, a.min)}`]), ...(a.max === undefined ? [] : [`at most ${money(type, a.max)}`])];
  return `${field?.words ?? a.on} is ${parts.join(' and ')}`;
}

/**
 * The rule tree read back in plain words, for the reviewer to confirm that the compiler understood the
 * rule: "For any call to apply coupon where the cart's total before is at least 0.00, the total after
 * is at least 0.00."
 */
export function restate(tree: RuleTree, shape: Shape): string {
  const operation = findCallable(shape, tree.operation);
  if (operation === undefined) {
    return `The rule names an unknown operation "${tree.operation}".`;
  }
  const fields = new Map(signatureFields(shape, operation).map((f) => [f.path, f]));
  const words = (path: string): string => fields.get(path)?.words ?? path;
  const typeOf = (path: string): ValueType => fields.get(path)?.type ?? { kind: 'scalar', scalar: 'int' };
  const boundWords = (b: Bound, on: string): string => (b.kind === 'value' ? money(typeOf(on), b.value) : words(b.ref));
  const where = tree.assumes.map((a) => describeAssumption(a, shape, operation));
  const call = `For any call to ${spaced(operation.name)}${where.length > 0 ? ` where ${where.join(', and ')}` : ''}`;
  const p = tree.pattern;
  if (p === undefined) {
    return `${call}, the rule's scenarios must pass.`;
  }
  switch (p.kind) {
    case 'bounds': {
      const parts = [
        ...(p.min === undefined ? [] : [`at least ${boundWords(p.min, p.on)}`]),
        ...(p.max === undefined ? [] : [`at most ${boundWords(p.max, p.on)}`]),
      ];
      return `${call}, ${words(p.on)} is ${parts.join(' and ')}.`;
    }
    case 'monotonic':
      return `${call}, a larger ${words(p.in).replace(/^the /u, '')} never gives a ${p.direction === 'increasing' ? 'smaller' : 'larger'} ${words(p.on).replace(/^the /u, '')}.`;
    case 'idempotent':
      return operation.kind === 'function'
        ? `${call}, calling it again on its result gives the same result.`
        : `${call}, doing it a second time changes nothing more.`;
    case 'conservation':
      return `${call}, ${p.to.map(words).join(' plus ')} equals ${p.from.map(words).join(' plus ')}.`;
    case 'total':
      return `${call}, it returns a valid result and never fails.`;
  }
}
