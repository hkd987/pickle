import type { Assumption, Bound, Callable, Json, JsonObject, PatternSpec, Result, RuleTree, Shape, SpecRule, ValueType } from './self/index.ts';
import { err, idempotentParam, isJsonArray, isObject, ok, signatureFields, typeText } from './self/index.ts';
import { isStringArray } from './lists.ts';
import { callables, findCallable } from './shape.ts';

function isNumeric(type: ValueType): boolean {
  return type.kind === 'scalar' && (type.scalar === 'money' || type.scalar === 'int');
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
        if (idempotentParam(operation) === '') {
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
export function encodeRuleTree(tree: RuleTree): Json {
  const p = tree.pattern;
  const pattern: JsonObject | undefined =
    p?.kind === 'bounds' ? { kind: p.kind, on: p.on, ...(p.min === undefined ? {} : { min: encodeBound(p.min) }), ...(p.max === undefined ? {} : { max: encodeBound(p.max) }) } : p;
  return JSON.parse(JSON.stringify({ ...tree, ...(pattern === undefined ? {} : { pattern }) })) as Json;
}
