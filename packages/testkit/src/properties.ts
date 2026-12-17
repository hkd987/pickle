import fc from 'fast-check';
import type { Arbitrary } from 'fast-check';
import type { JsonFields, JsonValue, PathRef, PropertySpec, RuleCheck, ValueSpec } from '@pickle/runtime';
import { isFields } from '@pickle/runtime';

/** One property check's verdict, in the shape the compiler decodes. */
export interface PropertyVerdict {
  readonly rule: string;
  readonly operation: string;
  readonly status: 'passed' | 'failed' | 'errored';
  readonly runs: number;
  readonly counterexample?: JsonValue;
  readonly message?: string;
}

/** The text of any thrown value, for reports. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Half the width of the range drawn from when a bound is missing. */
const DEFAULT_SPAN = 1_000_000;

/**
 * The range to draw whole numbers from. A missing bound is ±DEFAULT_SPAN, unless the given bound lies
 * beyond it: then the range extends 2 × DEFAULT_SPAN past the given bound, so it is never empty.
 */
export function integerRange(min: number | undefined, max: number | undefined): { readonly min: number; readonly max: number } {
  const lo = min ?? (max !== undefined && max < -DEFAULT_SPAN ? max - 2 * DEFAULT_SPAN : -DEFAULT_SPAN);
  const hi = max ?? (lo > DEFAULT_SPAN ? lo + 2 * DEFAULT_SPAN : DEFAULT_SPAN);
  return { min: lo, max: hi };
}

export function arbitrary(spec: ValueSpec): Arbitrary<JsonValue> {
  switch (spec.kind) {
    case 'money':
    case 'int':
      return fc.integer(integerRange(spec.min, spec.max));
    case 'text':
      return fc.string({ maxLength: 40 });
    case 'bool':
      return fc.boolean();
    case 'enum':
      return fc.constantFrom(...spec.values);
    case 'object':
      return fc.record(Object.fromEntries(Object.entries(spec.fields).map(([name, field]) => [name, arbitrary(field)])));
  }
}

/** Why a value does not have the type a spec gives it, or undefined when it does. Ranges are not checked. */
export function nonconformance(spec: ValueSpec, value: JsonValue | undefined, at: string): string | undefined {
  switch (spec.kind) {
    case 'money':
    case 'int':
      return typeof value === 'number' && Number.isSafeInteger(value) ? undefined : `${at} must be a whole number, got ${JSON.stringify(value ?? null)}`;
    case 'text':
      return typeof value === 'string' ? undefined : `${at} must be text, got ${JSON.stringify(value ?? null)}`;
    case 'bool':
      return typeof value === 'boolean' ? undefined : `${at} must be true or false, got ${JSON.stringify(value ?? null)}`;
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value) ? undefined : `${at} must be one of ${spec.values.join(', ')}, got ${JSON.stringify(value ?? null)}`;
    case 'object': {
      if (!isFields(value)) {
        return `${at} must be an object, got ${JSON.stringify(value ?? null)}`;
      }
      const extra = Object.keys(value).filter((k) => !(k in spec.fields));
      if (extra.length > 0) {
        return `${at} has unexpected fields: ${extra.join(', ')}`;
      }
      for (const [name, field] of Object.entries(spec.fields)) {
        const problem = nonconformance(field, value[name], `${at}.${name}`);
        if (problem !== undefined) {
          return problem;
        }
      }
      return undefined;
    }
  }
}

function at(root: JsonFields, path: PathRef): JsonValue | undefined {
  let value: JsonValue | undefined = root;
  for (const key of path) {
    value = isFields(value) ? value[key] : undefined;
  }
  return value;
}

function numberAt(root: JsonFields, path: PathRef): number {
  const value = at(root, path);
  if (typeof value !== 'number') {
    throw new Error(`${path.join('.')} is not a number: ${JSON.stringify(value ?? null)}`);
  }
  return value;
}

function withValue(root: JsonFields, path: PathRef, value: JsonValue): JsonFields {
  const [head, ...rest] = path;
  if (head === undefined) {
    return root;
  }
  const inner = root[head];
  return { ...root, [head]: rest.length === 0 ? value : withValue(isFields(inner) ? inner : {}, rest, value) };
}

type Call = (input: JsonValue) => JsonValue;

/** Calls the logic and checks the declared output type. Returns the output, or why it is wrong. */
function callChecked(call: Call, outputSpec: ValueSpec, input: JsonValue): { readonly output: JsonFields } | { readonly problem: string } {
  let output: JsonValue;
  try {
    output = call(input);
  } catch (error) {
    return { problem: `the function threw: ${describeError(error)}` };
  }
  const problem = nonconformance(outputSpec, output, 'output');
  if (problem !== undefined || !isFields(output)) {
    return { problem: problem ?? 'output must be an object' };
  }
  return { output };
}

function inputFields(input: JsonValue): JsonFields {
  return isFields(input) ? input : {};
}

/** Why the property fails for one generated case, or undefined when it holds. */
function violation(property: PropertySpec, outputSpec: ValueSpec, call: Call, sample: JsonValue): string | undefined {
  const input = monotonicInput(property, sample);
  const first = callChecked(call, outputSpec, input);
  if ('problem' in first) {
    return first.problem;
  }
  const scope: JsonFields = { input: inputFields(input), output: first.output };
  switch (property.kind) {
    case 'total':
      return undefined;
    case 'bounds': {
      const value = numberAt(scope, property.on);
      const bound = (b: NonNullable<typeof property.min>): number => ('value' in b ? b.value : numberAt(scope, b.ref));
      const name = property.on.join('.');
      if (property.min !== undefined && value < bound(property.min)) {
        return `${name} is ${value}, below the minimum ${bound(property.min)}`;
      }
      if (property.max !== undefined && value > bound(property.max)) {
        return `${name} is ${value}, above the maximum ${bound(property.max)}`;
      }
      return undefined;
    }
    case 'conservation': {
      const from = property.from.reduce((sum, p) => sum + numberAt(scope, p), 0);
      const to = property.to.reduce((sum, p) => sum + numberAt(scope, p), 0);
      return from === to ? undefined : `${property.to.map((p) => p.join('.')).join(' + ')} is ${to}, but ${property.from.map((p) => p.join('.')).join(' + ')} is ${from}`;
    }
    case 'idempotent': {
      const entity = scope['input'];
      const before = isFields(entity) ? entity[property.entity] : undefined;
      const changed: JsonFields = {
        ...(isFields(before) ? before : {}),
        ...Object.fromEntries(property.changes.map((field) => [field, first.output[field] ?? null])),
      };
      const second = callChecked(call, outputSpec, { ...inputFields(input), [property.entity]: changed });
      if ('problem' in second) {
        return `on the second call, ${second.problem}`;
      }
      const differs = property.changes.find((f) => JSON.stringify(second.output[f]) !== JSON.stringify(first.output[f]));
      return differs === undefined ? undefined : `a second call changed ${differs} again: ${JSON.stringify(first.output[differs])} then ${JSON.stringify(second.output[differs])}`;
    }
    case 'monotonic': {
      if (!isFields(sample)) {
        return 'internal: monotonic sample is malformed';
      }
      const higher = sample['higher'];
      if (typeof higher !== 'number') {
        return 'internal: monotonic sample is malformed';
      }
      const raised = withValue(scope, property.in, higher);
      const raisedInput = raised['input'] ?? null;
      const secondCall = callChecked(call, outputSpec, raisedInput);
      if ('problem' in secondCall) {
        return secondCall.problem;
      }
      const lowOut = numberAt(scope, property.on);
      const highOut = numberAt({ input: inputFields(raisedInput), output: secondCall.output }, property.on);
      const name = property.on.join('.');
      const bad = property.direction === 'increasing' ? highOut < lowOut : highOut > lowOut;
      return bad ? `raising ${property.in.join('.')} to ${higher} moved ${name} from ${lowOut} to ${highOut}` : undefined;
    }
  }
}

/** For monotonic checks a sample is `{ input, higher }`; otherwise it is the input itself. */
function monotonicInput(property: PropertySpec, sample: JsonValue): JsonValue {
  if (property.kind !== 'monotonic' || !isFields(sample)) {
    return sample;
  }
  return sample['input'] ?? null;
}

function sampleArbitrary(check: RuleCheck<JsonValue, JsonValue>): Arbitrary<JsonValue> {
  const input = arbitrary(check.input);
  const property = check.property;
  if (property.kind !== 'monotonic') {
    return input;
  }
  const [, ...path] = property.in;
  let spec: ValueSpec | undefined = check.input;
  for (const key of path) {
    spec = spec.kind === 'object' ? spec.fields[key] : undefined;
    if (spec === undefined) {
      break;
    }
  }
  const range = spec?.kind === 'money' || spec?.kind === 'int' ? spec : { min: -1_000_000, max: 1_000_000 };
  return input.chain((value) => {
    const low = numberAt({ input: inputFields(value) }, property.in);
    return fc.integer({ min: low, max: Math.max(low, range.max ?? 1_000_000) }).map((higher): JsonValue => ({ input: value, higher }));
  });
}

/** Runs one rule's property check with its fixed seed, replaying stored counterexamples first. */
export function runCheck(check: RuleCheck<JsonValue, JsonValue>): PropertyVerdict {
  const base = { rule: check.rule, operation: check.operation };
  const call: Call = (input) => check.call(input);
  try {
    for (const example of check.examples) {
      const problem = violation(check.property, check.output, call, example);
      if (problem !== undefined) {
        return { ...base, status: 'failed', runs: 0, counterexample: example, message: problem };
      }
    }
    const details = fc.check(
      fc.property(sampleArbitrary(check), (sample) => violation(check.property, check.output, call, sample) === undefined),
      { seed: check.seed, numRuns: check.runs },
    );
    if (!details.failed) {
      return { ...base, status: 'passed', runs: details.numRuns };
    }
    const [counterexample] = details.counterexample ?? [];
    if (counterexample === undefined) {
      return { ...base, status: 'errored', runs: details.numRuns, message: details.errorInstance === null ? 'no counterexample' : describeError(details.errorInstance) };
    }
    return {
      ...base,
      status: 'failed',
      runs: details.numRuns,
      counterexample,
      message: violation(check.property, check.output, call, counterexample) ?? 'the check failed',
    };
  } catch (error) {
    return { ...base, status: 'errored', runs: 0, message: describeError(error) };
  }
}
