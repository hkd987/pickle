import fc from 'fast-check';
import type { Arbitrary } from 'fast-check';
import type { JsonFields, JsonValue, PathRef, PropertySpec, RuleCheck, ValueSpec, ValueTypes } from '@pickle/runtime';
import { isFields } from '@pickle/runtime';
import { arbitrary, canonical, integerRange, limitOf, nonconformance } from './values.ts';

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
function callChecked(call: Call, outputSpec: ValueSpec, types: ValueTypes, input: JsonValue): { readonly output: JsonValue } | { readonly problem: string } {
  let output: JsonValue;
  try {
    output = call(input);
  } catch (error) {
    return { problem: `the function threw: ${describeError(error)}` };
  }
  const problem = nonconformance(outputSpec, output, 'output', types);
  return problem === undefined ? { output } : { problem };
}

function inputFields(input: JsonValue): JsonFields {
  return isFields(input) ? input : {};
}

function fieldsOf(value: JsonValue): JsonFields {
  return isFields(value) ? value : {};
}

/** Why the property fails for one generated case, or undefined when it holds. */
function violation(property: PropertySpec, outputSpec: ValueSpec, types: ValueTypes, call: Call, sample: JsonValue): string | undefined {
  const input = monotonicInput(property, sample);
  const first = callChecked(call, outputSpec, types, input);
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
      const firstOut = fieldsOf(first.output);
      const changed: JsonFields = {
        ...(isFields(before) ? before : {}),
        ...Object.fromEntries(property.changes.map((field) => [field, firstOut[field] ?? null])),
      };
      const second = callChecked(call, outputSpec, types, { ...inputFields(input), [property.entity]: changed });
      if ('problem' in second) {
        return `on the second call, ${second.problem}`;
      }
      const secondOut = fieldsOf(second.output);
      const differs = property.changes.find((f) => canonical(secondOut[f]) !== canonical(firstOut[f]));
      return differs === undefined ? undefined : `a second call changed ${differs} again: ${canonical(firstOut[differs])} then ${canonical(secondOut[differs])}`;
    }
    case 'idempotent-function': {
      const second = callChecked(call, outputSpec, types, { ...inputFields(input), [property.param]: first.output });
      if ('problem' in second) {
        return `called again with ${property.param} = ${canonical(first.output)}, ${second.problem}`;
      }
      return canonical(second.output) === canonical(first.output)
        ? undefined
        : `called again with ${property.param} = ${canonical(first.output)}, it returned ${canonical(second.output)}`;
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
      const secondCall = callChecked(call, outputSpec, types, raisedInput);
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
  const input = arbitrary(check.input, check.types ?? {});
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
  const range = spec?.kind === 'money' || spec?.kind === 'int' ? integerRange(spec.min, spec.max, limitOf(spec.kind)) : integerRange(undefined, undefined);
  return input.chain((value) => {
    const low = numberAt({ input: inputFields(value) }, property.in);
    return fc.integer({ min: low, max: Math.max(low, range.max) }).map((higher): JsonValue => ({ input: value, higher }));
  });
}

/** Runs one rule's property check with its fixed seed, replaying stored counterexamples first. */
export function runCheck(check: RuleCheck<JsonValue, JsonValue>): PropertyVerdict {
  const base = { rule: check.rule, operation: check.operation };
  const call: Call = (input) => check.call(input);
  try {
    for (const example of check.examples) {
      const problem = violation(check.property, check.output, check.types ?? {}, call, example);
      if (problem !== undefined) {
        return { ...base, status: 'failed', runs: 0, counterexample: example, message: problem };
      }
    }
    const details = fc.check(
      fc.property(sampleArbitrary(check), (sample) => violation(check.property, check.output, check.types ?? {}, call, sample) === undefined),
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
      message: violation(check.property, check.output, check.types ?? {}, call, counterexample) ?? 'the check failed',
    };
  } catch (error) {
    return { ...base, status: 'errored', runs: 0, message: describeError(error) };
  }
}
