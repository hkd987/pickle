// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { StepDefinition } from '@pickle/runtime';
import { arbitrary, integerRange } from '../src/properties.ts';
import { runScenarios } from '../src/scenarios.ts';
import { TOKEN, lab } from './fake-service.ts';

describe('integerRange', () => {
  // A minimum above 1,000,000 with no maximum gave fast-check an empty range, so the check errored.
  test('a lone bound beyond the default span still gives a range', () => {
    expect(integerRange(2_000_000, undefined)).toEqual({ min: 2_000_000, max: 4_000_000 });
    expect(integerRange(undefined, -2_000_000)).toEqual({ min: -4_000_000, max: -2_000_000 });
    const drawn = fc.sample(arbitrary({ kind: 'money', min: 2_000_000 }), { numRuns: 50, seed: 1 });
    expect(drawn.every((v) => typeof v === 'number' && v >= 2_000_000)).toBe(true);
  });

  test('bounds inside the default span keep the default on the other side', () => {
    expect(integerRange(undefined, undefined)).toEqual({ min: -1_000_000, max: 1_000_000 });
    expect(integerRange(0, undefined)).toEqual({ min: 0, max: 1_000_000 });
    expect(integerRange(undefined, 10)).toEqual({ min: -1_000_000, max: 10 });
    expect(integerRange(-5, 5)).toEqual({ min: -5, max: 5 });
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
