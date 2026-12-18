import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { JsonValue, PropertySpec, ValueSpec, ValueTypes } from '@pickle/runtime';
import { INT_LIMIT, MONEY_LIMIT, isJsonValue } from '@pickle/runtime';
import { describeError, runCheck } from '../src/properties.ts';
import { arbitrary, nonconformance, smallest } from '../src/values.ts';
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
    const samples = fc.sample(arbitrary(everything, {}), { seed: 99, numRuns: 300 });
    expect(samples).toHaveLength(300);
    for (const sample of samples) {
      expect(nonconformance(everything, sample, 'input', {})).toBeUndefined();
      const value = fieldsOf(sample);
      expect(numberAt(value, 'price')).toBeWithin(0, 501);
      expect(numberAt(value, 'count')).toBeWithin(-3, 4);
      expect(numberAt(value, 'free')).toBeWithin(-INT_LIMIT, INT_LIMIT + 1);
      expect(numberAt(value['nested'], 'level')).toBeWithin(1, 3);
      const name = value['name'];
      expect(typeof name === 'string' && name.length <= 40).toBe(true);
    }
    expect(new Set(samples.map((s) => fieldsOf(s)['status']))).toEqual(new Set(['open', 'closed']));
    expect(new Set(samples.map((s) => fieldsOf(s)['active']))).toEqual(new Set([true, false]));
  });

  test('the same seed generates the same values', () => {
    expect(fc.sample(arbitrary(everything, {}), { seed: 5, numRuns: 20 })).toEqual(fc.sample(arbitrary(everything, {}), { seed: 5, numRuns: 20 }));
  });

  test('json values are plain JSON of every kind, unchanged by a round trip through text', () => {
    const samples = fc.sample(arbitrary({ kind: 'json' }, {}), { seed: 7, numRuns: 500 });
    for (const sample of samples) {
      expect(isJsonValue(sample)).toBe(true);
      expect(JSON.parse(JSON.stringify(sample))).toEqual(sample);
      expect(Object.is(sample, -0)).toBe(false);
    }
    const kinds = new Set(samples.map((s) => (s === null ? 'null' : Array.isArray(s) ? 'list' : typeof s)));
    expect(kinds).toEqual(new Set(['null', 'boolean', 'number', 'string', 'list', 'object']));
    expect(samples.some((s) => typeof s === 'number' && !Number.isInteger(s))).toBe(true);
  });

  test('optional fields are sometimes left out, and required fields never are', () => {
    const spec: ValueSpec = { kind: 'object', fields: { name: { kind: 'text' }, note: { kind: 'text' } }, optional: ['note'] };
    const samples = fc.sample(arbitrary(spec, {}), { seed: 3, numRuns: 200 }).map(fieldsOf);
    expect(samples.every((s) => typeof s['name'] === 'string')).toBe(true);
    expect(new Set(samples.map((s) => 'note' in s))).toEqual(new Set([true, false]));
    expect(samples.every((s) => nonconformance(spec, s, 'x', {}) === undefined)).toBe(true);
  });

  test('a nullable value is sometimes null, and otherwise a value of its type within its range', () => {
    const spec: ValueSpec = { kind: 'object', fields: { email: { kind: 'nullable', of: { kind: 'text' } }, age: { kind: 'nullable', of: { kind: 'int', min: 1, max: 9 } } } };
    const samples = fc.sample(arbitrary(spec, {}), { seed: 5, numRuns: 200 }).map(fieldsOf);
    expect(samples.every((s) => 'email' in s && 'age' in s)).toBe(true);
    expect(new Set(samples.map((s) => (s['email'] === null ? 'null' : typeof s['email'])))).toEqual(new Set(['null', 'string']));
    const ages = samples.map((s) => s['age']).filter((age) => age !== null);
    expect(ages.length).toBeGreaterThan(0);
    expect(ages.every((age) => typeof age === 'number' && age >= 1 && age <= 9)).toBe(true);
    expect(samples.every((s) => nonconformance(spec, s, 'x', {}) === undefined)).toBe(true);
  });

  test('results are values and errors, each of its own type', () => {
    const spec: ValueSpec = { kind: 'result', value: { kind: 'int', min: 0, max: 9 }, error: { kind: 'text' } };
    const samples = fc.sample(arbitrary(spec, {}), { seed: 11, numRuns: 100 }).map(fieldsOf);
    expect(new Set(samples.map((s) => s['ok']))).toEqual(new Set([true, false]));
    expect(samples.every((s) => nonconformance(spec, s, 'x', {}) === undefined)).toBe(true);
  });
});

describe('nonconformance', () => {
  const result: ValueSpec = { kind: 'result', value: { kind: 'int' }, error: { kind: 'text' } };
  const nested: ValueSpec = { kind: 'object', fields: { inner: { kind: 'object', fields: { flag: { kind: 'bool' } } } } };
  const cases: readonly (readonly [string, ValueSpec, JsonValue | undefined, string | undefined])[] = [
    ['whole money', { kind: 'money' }, 250, undefined],
    ['a range is not checked', { kind: 'int', min: 0, max: 5 }, 99, undefined],
    ['fractional money', { kind: 'money' }, 2.5, `x must be a whole number of cents, at most ${MONEY_LIMIT} either way from zero, got 2.5`],
    ['money at its limit', { kind: 'money' }, -MONEY_LIMIT, undefined],
    ['money beyond its limit', { kind: 'money' }, MONEY_LIMIT + 1, `x must be a whole number of cents, at most ${MONEY_LIMIT} either way from zero, got ${MONEY_LIMIT + 1}`],
    ['an int at its limit', { kind: 'int' }, INT_LIMIT, undefined],
    ['an int beyond its limit', { kind: 'int' }, -INT_LIMIT - 1, `x must be a whole number, at most ${INT_LIMIT} either way from zero, got ${-INT_LIMIT - 1}`],
    ['an unsafe integer', { kind: 'int' }, 2 ** 53, `x must be a whole number, at most ${INT_LIMIT} either way from zero, got 9007199254740992`],
    ['a missing number', { kind: 'int' }, undefined, `x must be a whole number, at most ${INT_LIMIT} either way from zero, got null`],
    ['an int past its type\'s limit, within its own', { kind: 'int', limit: Number.MAX_SAFE_INTEGER }, -Number.MAX_SAFE_INTEGER, undefined],
    ['an int past its own limit', { kind: 'int', limit: 2 * INT_LIMIT }, 2 * INT_LIMIT + 1, `x must be a whole number, at most ${2 * INT_LIMIT} either way from zero, got ${2 * INT_LIMIT + 1}`],
    ['an unsafe integer, past any limit of its own', { kind: 'int', limit: Number.MAX_SAFE_INTEGER }, 2 ** 53, `x must be a whole number, at most ${Number.MAX_SAFE_INTEGER} either way from zero, got 9007199254740992`],
    ['money past its type\'s limit, within its own', { kind: 'money', limit: Number.MAX_SAFE_INTEGER }, MONEY_LIMIT + 1, undefined],
    ['money past its own limit', { kind: 'money', limit: INT_LIMIT }, INT_LIMIT + 1, `x must be a whole number of cents, at most ${INT_LIMIT} either way from zero, got ${INT_LIMIT + 1}`],
    ['fractional money within its own limit', { kind: 'money', limit: INT_LIMIT }, 0.5, `x must be a whole number of cents, at most ${INT_LIMIT} either way from zero, got 0.5`],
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
    ['a field named like a prototype property is still unexpected', nested, { inner: { flag: true }, constructor: 1 }, 'x has unexpected fields: constructor'],
    ['a missing optional field', { kind: 'object', fields: { note: { kind: 'text' } }, optional: ['note'] }, {}, undefined],
    ['a present optional field of the wrong type', { kind: 'object', fields: { note: { kind: 'text' } }, optional: ['note'] }, { note: 1 }, 'x.note must be text, got 1'],
    ['a missing required field', { kind: 'object', fields: { note: { kind: 'text' } } }, {}, 'x.note must be text, got null'],
    ['null where null may be', { kind: 'nullable', of: { kind: 'text' } }, null, undefined],
    ['a value where null may be', { kind: 'nullable', of: { kind: 'text' } }, 'ivy', undefined],
    ['a value of the wrong type where null may be', { kind: 'nullable', of: { kind: 'text' } }, 3, 'x must be text, got 3'],
    ['nothing where null may be', { kind: 'nullable', of: { kind: 'text' } }, undefined, 'x must be there, as null or a value'],
    ['any json', { kind: 'json' }, { a: [1, null] }, undefined],
    ['nothing as json', { kind: 'json' }, undefined, 'x must be a JSON value, got nothing'],
    ['a value', result, { ok: true, value: 3 }, undefined],
    ['an error', result, { ok: false, error: 'no' }, undefined],
    ['a value of the wrong type', result, { ok: true, value: 'three' }, `x.value must be a whole number, at most ${INT_LIMIT} either way from zero, got "three"`],
    ['an error of the wrong type', result, { ok: false, error: 3 }, 'x.error must be text, got 3'],
    ['a result with both', result, { ok: true, value: 3, error: 'no' }, 'x has unexpected fields: error'],
    ['a result without ok', result, { value: 3 }, 'x must be a result, {"ok": true, "value": ...} or {"ok": false, "error": ...}; got {"value":3}'],
    ['a bare value as a result', result, 3, 'x must be a result, {"ok": true, "value": ...} or {"ok": false, "error": ...}; got 3'],
  ];
  for (const [name, spec, value, expected] of cases) {
    test(name, () => {
      expect(nonconformance(spec, value, 'x', {})).toBe(expected);
    });
  }
});

describe('output type checks in runCheck', () => {
  const outputs: readonly (readonly [string, ValueSpec, JsonValue, string])[] = [
    ['non-integer money', receipt, { total: 12.5, status: 'open', note: '', paid: true }, `output.total must be a whole number of cents, at most ${MONEY_LIMIT} either way from zero, got 12.5`],
    ['an unknown enum value', receipt, { total: 1, status: 'lost', note: '', paid: true }, 'output.status must be one of open, closed, got "lost"'],
    ['an extra field', receipt, { total: 1, status: 'open', note: '', paid: true, debug: 'x' }, 'output has unexpected fields: debug'],
    ['a missing field', receipt, { total: 1, status: 'open', note: '' }, 'output.paid must be true or false, got null'],
    ['a scalar where an object belongs', receipt, 5, 'output must be an object, got 5'],
    ['a list item of the wrong type', { kind: 'list', of: { kind: 'text' } }, ['a', 1], 'output[1] must be text, got 1'],
    ['an object where a list belongs', { kind: 'list', of: { kind: 'text' } }, { a: 1 }, 'output must be a list, got {"a":1}'],
  ];
  test('fails for a function that returns something that is not JSON where json belongs', () => {
    // A function may return anything at run time, whatever its declared type.
    const returns = (value: unknown) => (): JsonValue => value as JsonValue;
    const cases: readonly (readonly [unknown, string])[] = [
      [{ at: new Date(0) }, 'output must be a JSON value, got an object that is not plain JSON'],
      [Number.NaN, 'output must be a JSON value, got number'],
      [undefined, 'output must be a JSON value, got nothing'],
    ];
    for (const [value, message] of cases) {
      const verdict = runCheck(ruleCheck({ input: anyInput, output: { kind: 'json' }, property: total, call: returns(value), runs: 5 }));
      expect([verdict.status, verdict.message]).toEqual(['failed', message]);
    }
  });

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

describe('declared types: unions and types that contain themselves', () => {
  // A tree of numbers, a forest of trees, and a type like pickle's own ValueType.
  const types: ValueTypes = {
    Tree: {
      kind: 'union',
      variants: {
        leaf: { kind: 'object', fields: { value: { kind: 'int', min: 1, max: 9 } } },
        node: { kind: 'object', fields: { left: { kind: 'ref', name: 'Tree' }, right: { kind: 'ref', name: 'Tree' } } },
      },
    },
    Forest: { kind: 'object', fields: { trees: { kind: 'list', of: { kind: 'ref', name: 'Tree' } }, name: { kind: 'text' } }, optional: ['name'] },
    Type: {
      kind: 'union',
      variants: {
        list: { kind: 'object', fields: { of: { kind: 'ref', name: 'Type' } } },
        result: { kind: 'object', fields: { value: { kind: 'ref', name: 'Type' }, error: { kind: 'ref', name: 'Type' } } },
        json: { kind: 'object', fields: {} },
      },
    },
  };
  const tree: ValueSpec = { kind: 'ref', name: 'Tree' };
  const depth = (value: JsonValue): number => {
    const fields = fieldsOf(value);
    return fields['kind'] === 'node' ? 1 + Math.max(depth(fields['left'] ?? null), depth(fields['right'] ?? null)) : 0;
  };

  test('generated values conform, use every variant, and stay a few levels deep', () => {
    for (const name of ['Tree', 'Forest', 'Type']) {
      const spec: ValueSpec = { kind: 'ref', name };
      const samples = fc.sample(arbitrary(spec, types), { seed: 21, numRuns: 300 });
      expect(samples.filter((s) => nonconformance(spec, s, 'x', types) !== undefined)).toEqual([]);
    }
    const trees = fc.sample(arbitrary(tree, types), { seed: 4, numRuns: 300 });
    expect(new Set(trees.map((t) => fieldsOf(t)['kind']))).toEqual(new Set(['leaf', 'node']));
    expect(Math.max(...trees.map(depth))).toBeGreaterThan(1);
    expect(Math.max(...trees.map(depth))).toBeLessThanOrEqual(5);
    // Lists inside declared types get shorter with depth, so a forest stays small.
    const forests = fc.sample(arbitrary({ kind: 'list', of: { kind: 'ref', name: 'Forest' } }, types), { seed: 8, numRuns: 100 });
    expect(Math.max(...forests.map((f) => JSON.stringify(f).length))).toBeLessThan(20_000);
  });

  test('the same seed gives the same values', () => {
    expect(fc.sample(arbitrary(tree, types), { seed: 2, numRuns: 30 })).toEqual(fc.sample(arbitrary(tree, types), { seed: 2, numRuns: 30 }));
  });

  test('the smallest value of each type', () => {
    expect(smallest(tree, types)).toEqual({ kind: 'leaf', value: 1 });
    expect(smallest({ kind: 'ref', name: 'Forest' }, types)).toEqual({ trees: [] });
    expect(smallest({ kind: 'ref', name: 'Type' }, types)).toEqual({ kind: 'json' });
    expect(smallest({ kind: 'result', value: { kind: 'ref', name: 'Loop' }, error: { kind: 'text' } }, { Loop: { kind: 'object', fields: { next: { kind: 'ref', name: 'Loop' } } } })).toEqual({ ok: false, error: '' });
    expect(smallest({ kind: 'int', min: -9, max: -2 }, {})).toBe(-2);
    expect(smallest({ kind: 'nullable', of: { kind: 'ref', name: 'Loop' } }, { Loop: { kind: 'ref', name: 'Loop' } })).toBeNull();
    const scalars: ValueSpec = {
      kind: 'object',
      fields: { t: { kind: 'text' }, b: { kind: 'bool' }, e: status, l: { kind: 'list', of: tree }, j: { kind: 'json' }, r: { kind: 'result', value: { kind: 'money' }, error: { kind: 'text' } }, o: { kind: 'text' } },
      optional: ['o'],
    };
    expect(smallest(scalars, types)).toEqual({ t: '', b: false, e: 'open', l: [], j: null, r: { ok: true, value: 0 } });
    expect(smallest({ kind: 'union', variants: { only: { kind: 'object', fields: { next: { kind: 'ref', name: 'Loop' } } } } }, { Loop: { kind: 'ref', name: 'Loop' } })).toBeUndefined();
  });

  test('a type with no finite value, or an unknown one, is reported instead of looping', () => {
    const loop: ValueTypes = { Loop: { kind: 'object', fields: { next: { kind: 'ref', name: 'Loop' } } } };
    expect(smallest({ kind: 'ref', name: 'Loop' }, loop)).toBeUndefined();
    expect(() => fc.sample(arbitrary({ kind: 'ref', name: 'Loop' }, loop), { seed: 1, numRuns: 5 })).toThrow('The declared type "Loop" has no finite value.');
    expect(() => arbitrary({ kind: 'ref', name: 'Missing' }, types)).toThrow('There is no declared type named "Missing".');
    expect(() => nonconformance({ kind: 'ref', name: 'Missing' }, 1, 'x', types)).toThrow('There is no declared type named "Missing".');
  });

  const cases: readonly (readonly [string, JsonValue, string | undefined])[] = [
    ['a leaf', { kind: 'leaf', value: 3 }, undefined],
    ['a node of leaves', { kind: 'node', left: { kind: 'leaf', value: 1 }, right: { kind: 'leaf', value: 2 } }, undefined],
    ['a wrong value deep inside', { kind: 'node', left: { kind: 'leaf', value: 1 }, right: { kind: 'leaf', value: 'two' } }, `x.right.value must be a whole number, at most ${INT_LIMIT} either way from zero, got "two"`],
    ['an unknown kind', { kind: 'branch' }, 'x must be an object whose "kind" is one of leaf, node, got {"kind":"branch"}'],
    ['no kind', { value: 1 }, 'x must be an object whose "kind" is one of leaf, node, got {"value":1}'],
    ['an inherited kind', { kind: 'toString' }, 'x must be an object whose "kind" is one of leaf, node, got {"kind":"toString"}'],
    ['a field of another variant', { kind: 'leaf', value: 1, left: { kind: 'leaf', value: 1 } }, 'x has unexpected fields: left'],
    ['a bare value', 4, 'x must be an object whose "kind" is one of leaf, node, got 4'],
  ];
  for (const [name, value, expected] of cases) {
    test(`conformance: ${name}`, () => {
      expect(nonconformance(tree, value, 'x', types)).toBe(expected);
    });
  }
});
