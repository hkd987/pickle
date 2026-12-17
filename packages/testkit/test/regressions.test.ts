// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { JsonValue, PropertySpec, StepDefinition, ValueSpec } from '@pickle/runtime';
import { INT_LIMIT, MONEY_LIMIT } from '@pickle/runtime';
import { runCheck } from '../src/properties.ts';
import { arbitrary, integerRange } from '../src/values.ts';
import { numberAt, ruleCheck } from './helpers.ts';
import { runScenarios } from '../src/scenarios.ts';
import { TOKEN, lab } from './fake-service.ts';

describe('integerRange', () => {
  // A minimum above 1,000,000 with no maximum gave fast-check an empty range, so the check errored.
  test('a lone bound beyond the limit still gives a range', () => {
    expect(integerRange(INT_LIMIT + 5, undefined)).toEqual({ min: INT_LIMIT + 5, max: INT_LIMIT + 5 });
    expect(integerRange(undefined, -INT_LIMIT - 5)).toEqual({ min: -INT_LIMIT - 5, max: -INT_LIMIT - 5 });
    const drawn = fc.sample(arbitrary({ kind: 'money', min: 2_000_000 }, {}), { numRuns: 50, seed: 1 });
    expect(drawn.every((v) => typeof v === 'number' && v >= 2_000_000)).toBe(true);
  });

  test('a missing bound is the limit of what the codec accepts', () => {
    expect(integerRange(undefined, undefined)).toEqual({ min: -INT_LIMIT, max: INT_LIMIT });
    expect(integerRange(0, undefined, MONEY_LIMIT)).toEqual({ min: 0, max: MONEY_LIMIT });
    expect(integerRange(undefined, 10)).toEqual({ min: -INT_LIMIT, max: 10 });
    expect(integerRange(-5, 5)).toEqual({ min: -5, max: 5 });
  });

  // Draws stopped at ±1,000,000 while the service accepted any safe integer, so a coupon that rounded
  // up by a cent on totals above about $1 trillion passed every gate. Draws now reach the ends of the
  // range the codec accepts, and still favour small values.
  test('draws reach the ends of the range and still favour small values', () => {
    const money = fc.sample(arbitrary({ kind: 'money', min: 0 }, {}), { numRuns: 200, seed: 1 }).map(Number);
    expect(money.some((v) => v > MONEY_LIMIT / 10)).toBe(true);
    expect(money.filter((v) => v < 1_000_000).length).toBeGreaterThan(20);
    const ints = fc.sample(arbitrary({ kind: 'int' }, {}), { numRuns: 200, seed: 1 }).map(Number);
    expect(Math.max(...ints)).toBeGreaterThan(INT_LIMIT / 10);
    expect(Math.min(...ints)).toBeLessThan(-INT_LIMIT / 10);
  });

  test('an output beyond the limit of its kind fails the check', () => {
    const open: ValueSpec = { kind: 'object', fields: { quantity: { kind: 'int' } } };
    const totalOnly: ValueSpec = { kind: 'object', fields: { total: { kind: 'money' } } };
    const rising: PropertySpec = { kind: 'monotonic', in: ['input', 'quantity'], on: ['output', 'total'], direction: 'increasing' };
    const doubled = (input: JsonValue): JsonValue => ({ total: numberAt(input, 'quantity') * 2 });
    const verdict = runCheck(ruleCheck({ input: open, output: totalOnly, property: rising, call: doubled }));
    expect(verdict.status).toBe('failed');
    expect(verdict.message).toContain('output.total must be a whole number of cents');
  });
});

describe('step arguments', () => {
  const source = 'Feature: Blank\n\n  Scenario: a blank number\n    When I add " "\n';
  const steps = (kind: 'int' | 'number'): readonly StepDefinition[] => [
    {
      keyword: 'When',
      expression: 'I add {string}',
      run: (_world, args) => {
        args[kind](0);
        return Promise.resolve();
      },
    },
  ];

  // Number(' ') is 0, so a blank argument passed as zero.
  test.each([['int' as const], ['number' as const]])('a blank text is not a valid %s', async (kind) => {
    const [verdict] = await runScenarios({ features: [{ file: 'f.feature', source, steps: steps(kind) }], newService: lab().newService, token: TOKEN });
    expect(verdict?.status).toBe('errored');
    expect(verdict?.message).toMatch(/^Argument 0 is not a (whole )?number/u);
  });
});

// newService ran outside the try, so a service that could not start rejected the whole run.
test('a service that cannot start errors its scenario and the run goes on', async () => {
  const source = 'Feature: Start\n\n  Scenario: one\n    When nothing\n\n  Scenario: two\n    When nothing\n';
  const steps: readonly StepDefinition[] = [{ keyword: 'When', expression: 'nothing', run: () => Promise.resolve() }];
  let starts = 0;
  const { newService } = lab();
  const verdicts = await runScenarios({
    features: [{ file: 'f.feature', source, steps }],
    newService: () => {
      starts += 1;
      return starts === 1 ? Promise.reject(new Error('port in use')) : newService();
    },
    token: TOKEN,
  });
  expect(verdicts.map((v) => [v.scenario, v.status, v.message])).toEqual([
    ['one', 'errored', 'The service could not start: port in use'],
    ['two', 'passed', undefined],
  ]);
});
