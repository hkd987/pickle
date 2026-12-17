import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { JsonValue, PropertySpec, ValueSpec } from '@pickle/runtime';
import { arbitrary, describeError, nonconformance, runCheck } from '../src/properties.ts';
import { fieldsOf, numberAt, ruleCheck } from './helpers.ts';

const status: ValueSpec = { kind: 'enum', values: ['open', 'closed'] };
const receipt: ValueSpec = { kind: 'object', fields: { total: { kind: 'money' }, status, note: { kind: 'text' }, paid: { kind: 'bool' } } };
const anyInput: ValueSpec = { kind: 'object', fields: { amount: { kind: 'int', min: 0, max: 10 } } };
const total: PropertySpec = { kind: 'total' };

describe('arbitrary', () => {
  const everything: ValueSpec = {
    kind: 'object',
    fields: {
      price: { kind: 'money', min: 0, max: 500 },
      count: { kind: 'int', min: -3, max: 3 },
      free: { kind: 'int' },
      name: { kind: 'text' },
      active: { kind: 'bool' },
      status,
      nested: { kind: 'object', fields: { level: { kind: 'int', min: 1, max: 2 } } },
    },
  };

  test('generates values that conform to the spec and respect ranges', () => {
    const samples = fc.sample(arbitrary(everything), { seed: 99, numRuns: 300 });
    expect(samples).toHaveLength(300);
    for (const sample of samples) {
      expect(nonconformance(everything, sample, 'input')).toBeUndefined();
      const value = fieldsOf(sample);
      expect(numberAt(value, 'price')).toBeWithin(0, 501);
      expect(numberAt(value, 'count')).toBeWithin(-3, 4);
      expect(numberAt(value, 'free')).toBeWithin(-1_000_000, 1_000_001);
      expect(numberAt(value['nested'], 'level')).toBeWithin(1, 3);
      const name = value['name'];
      expect(typeof name === 'string' && name.length <= 40).toBe(true);
    }
    expect(new Set(samples.map((s) => fieldsOf(s)['status']))).toEqual(new Set(['open', 'closed']));
    expect(new Set(samples.map((s) => fieldsOf(s)['active']))).toEqual(new Set([true, false]));
  });

  test('the same seed generates the same values', () => {
    expect(fc.sample(arbitrary(everything), { seed: 5, numRuns: 20 })).toEqual(fc.sample(arbitrary(everything), { seed: 5, numRuns: 20 }));
  });
});

describe('nonconformance', () => {
  const nested: ValueSpec = { kind: 'object', fields: { inner: { kind: 'object', fields: { flag: { kind: 'bool' } } } } };
  const cases: readonly (readonly [string, ValueSpec, JsonValue | undefined, string | undefined])[] = [
    ['whole money', { kind: 'money' }, 250, undefined],
    ['a range is not checked', { kind: 'int', min: 0, max: 5 }, 99, undefined],
    ['fractional money', { kind: 'money' }, 2.5, 'x must be a whole number, got 2.5'],
    ['an unsafe integer', { kind: 'int' }, 2 ** 53, 'x must be a whole number, got 9007199254740992'],
    ['a missing number', { kind: 'int' }, undefined, 'x must be a whole number, got null'],
    ['text', { kind: 'text' }, 'hello', undefined],
    ['a number as text', { kind: 'text' }, 3, 'x must be text, got 3'],
    ['bool', { kind: 'bool' }, false, undefined],
    ['a string as bool', { kind: 'bool' }, 'yes', 'x must be true or false, got "yes"'],
    ['a known enum value', status, 'closed', undefined],
    ['an unknown enum value', status, 'lost', 'x must be one of open, closed, got "lost"'],
    ['a list as an object', nested, [1], 'x must be an object, got [1]'],
    ['null as an object', nested, null, 'x must be an object, got null'],
    ['extra fields', nested, { inner: { flag: true }, debug: 1, trace: 2 }, 'x has unexpected fields: debug, trace'],
    ['a nested field', nested, { inner: { flag: 'yes' } }, 'x.inner.flag must be true or false, got "yes"'],
    ['a conforming object', nested, { inner: { flag: true } }, undefined],
  ];
  for (const [name, spec, value, expected] of cases) {
    test(name, () => {
      expect(nonconformance(spec, value, 'x')).toBe(expected);
    });
  }
});

describe('output type checks in runCheck', () => {
  const outputs: readonly (readonly [string, ValueSpec, JsonValue, string])[] = [
    ['non-integer money', receipt, { total: 12.5, status: 'open', note: '', paid: true }, 'output.total must be a whole number, got 12.5'],
    ['an unknown enum value', receipt, { total: 1, status: 'lost', note: '', paid: true }, 'output.status must be one of open, closed, got "lost"'],
    ['an extra field', receipt, { total: 1, status: 'open', note: '', paid: true, debug: 'x' }, 'output has unexpected fields: debug'],
    ['a missing field', receipt, { total: 1, status: 'open', note: '' }, 'output.paid must be true or false, got null'],
    ['a scalar where an object belongs', receipt, 5, 'output must be an object, got 5'],
    ['a list item of the wrong type', { kind: 'list', of: { kind: 'text' } }, ['a', 1], 'output[1] must be text, got 1'],
    ['an object where a list belongs', { kind: 'list', of: { kind: 'text' } }, { a: 1 }, 'output must be a list, got {"a":1}'],
  ];
  for (const [name, output, returned, message] of outputs) {
    test(`fails for ${name}`, () => {
      const verdict = runCheck(ruleCheck({ input: anyInput, output, property: total, call: () => returned, runs: 10 }));
      expect(verdict.status).toBe('failed');
      expect(verdict.message).toBe(message);
      expect(verdict.counterexample).toBeDefined();
    });
  }

  test('passes for a conforming scalar or list: a function returns plain values', () => {
    expect(runCheck(ruleCheck({ input: anyInput, output: { kind: 'int' }, property: total, call: () => 5, runs: 10 })).status).toBe('passed');
    const words: ValueSpec = { kind: 'list', of: { kind: 'text' } };
    expect(runCheck(ruleCheck({ input: anyInput, output: words, property: total, call: () => ['apply', 'coupon'], runs: 10 })).status).toBe('passed');
  });

  test('passes for a conforming output', () => {
    const verdict = runCheck(ruleCheck({ input: anyInput, output: receipt, property: total, call: () => ({ total: 1, status: 'open', note: 'ok', paid: false }), runs: 10 }));
    expect(verdict).toEqual({ rule: 'R1', operation: 'checkout', status: 'passed', runs: 10 });
  });
});

describe('stored examples', () => {
  const amounts: ValueSpec = { kind: 'object', fields: { amount: { kind: 'int', min: 0, max: 1_000 } } };
  const capped: PropertySpec = { kind: 'bounds', on: ['output', 'total'], max: { value: 1_000 } };

  test('a failing example is reported before any random run', () => {
    let calls = 0;
    const doubled = (input: JsonValue): JsonValue => {
      calls += 1;
      return { total: numberAt(input, 'amount') * 2 };
    };
    const example = { amount: 900 };
    const verdict = runCheck(ruleCheck({ input: amounts, output: { kind: 'object', fields: { total: { kind: 'int' } } }, property: capped, call: doubled, examples: [{ amount: 1 }, example] }));
    expect(verdict).toEqual({ rule: 'R1', operation: 'checkout', status: 'failed', runs: 0, counterexample: example, message: 'output.total is 1800, above the maximum 1000' });
    expect(calls).toBe(2);
  });

  test('passing examples run first, then the random runs', () => {
    const seen: JsonValue[] = [];
    const same = (input: JsonValue): JsonValue => {
      seen.push(input);
      return { total: numberAt(input, 'amount') };
    };
    const examples = [{ amount: 1_000 }, { amount: 0 }];
    const verdict = runCheck(ruleCheck({ input: amounts, output: { kind: 'object', fields: { total: { kind: 'int' } } }, property: capped, call: same, examples, runs: 25 }));
    expect(verdict.status).toBe('passed');
    expect(verdict.runs).toBe(25);
    expect(seen.slice(0, 2)).toEqual(examples);
    expect(seen).toHaveLength(27);
  });
});

describe('determinism', () => {
  const amounts: ValueSpec = { kind: 'object', fields: { amount: { kind: 'int', min: -1_000, max: 1_000 } } };
  const nonNegative: PropertySpec = { kind: 'bounds', on: ['output', 'total'], min: { value: 0 } };
  const run = (seed: number): { verdict: ReturnType<typeof runCheck>; inputs: JsonValue[] } => {
    const inputs: JsonValue[] = [];
    const verdict = runCheck(
      ruleCheck({
        input: amounts,
        output: { kind: 'object', fields: { total: { kind: 'int' } } },
        property: nonNegative,
        seed,
        call: (input) => {
          inputs.push(input);
          return { total: numberAt(input, 'amount') + 500 };
        },
      }),
    );
    return { verdict, inputs };
  };

  test('the same seed gives the same verdict and the same inputs', () => {
    const first = run(7);
    const second = run(7);
    expect(first.verdict.status).toBe('failed');
    expect(second).toEqual(first);
  });

  test('a different seed tries different inputs', () => {
    expect(run(8).inputs.slice(0, 5)).not.toEqual(run(7).inputs.slice(0, 5));
  });
});

describe('describeError', () => {
  test('uses the message of an Error and the text of anything else', () => {
    expect(describeError(new Error('broken'))).toBe('broken');
    expect(describeError('plain')).toBe('plain');
    expect(describeError(42)).toBe('42');
  });
});
