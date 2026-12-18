import type { JsonFields, JsonValue, PropertySpec, RuleCheck, ValueSpec } from '@pickle/runtime';
import { isFields } from '@pickle/runtime';

export interface CheckParts {
  readonly input: ValueSpec;
  readonly output: ValueSpec;
  readonly property: PropertySpec;
  readonly call: (input: JsonValue) => JsonValue;
  readonly examples?: readonly JsonValue[];
  readonly seed?: number;
  readonly runs?: number;
  readonly refuses?: readonly string[];
  readonly assumes?: (input: JsonValue) => boolean;
}

/** A rule check with fixed metadata around the parts a test cares about. */
export function ruleCheck(parts: CheckParts): RuleCheck<JsonValue, JsonValue> {
  return {
    rule: 'R1',
    text: 'a rule under test',
    operation: 'checkout',
    seed: parts.seed ?? 1234,
    runs: parts.runs ?? 100,
    input: parts.input,
    output: parts.output,
    property: parts.property,
    examples: parts.examples ?? [],
    ...(parts.refuses === undefined ? {} : { refuses: parts.refuses }),
    ...(parts.assumes === undefined ? {} : { assumes: parts.assumes }),
    call(input) {
      return parts.call(input);
    },
  };
}

export function fieldsOf(value: JsonValue | undefined): JsonFields {
  if (!isFields(value)) {
    throw new Error(`expected an object, got ${JSON.stringify(value ?? null)}`);
  }
  return value;
}

/** The number at `key` of an object value; throws when either is missing. */
export function numberAt(value: JsonValue | undefined, key: string): number {
  const found = fieldsOf(value)[key];
  if (typeof found !== 'number') {
    throw new Error(`expected a number at ${key}, got ${JSON.stringify(found ?? null)}`);
  }
  return found;
}

/** The error a function throws, or a failure when it returns. */
export function thrown(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

/** The reason a promise rejects, or a failure when it resolves. */
export async function rejection(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}
