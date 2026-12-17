import { describe, expect, test } from 'bun:test';
import type { StepArgs, StepDefinition, World } from '@pickle/runtime';
import { runScenarios } from '../src/scenarios.ts';
import { lab, lineOf, TOKEN } from './fake-service.ts';

/** A step definition whose body is synchronous. */
function step(expression: string, body: (world: World, args: StepArgs) => void): StepDefinition {
  return {
    keyword: 'Given',
    expression,
    run: (world, args) => {
      body(world, args);
      return Promise.resolve();
    },
  };
}

const argsSource = `Feature: Arguments

  Scenario: every kind of argument
    Given a price of 12.5 dollars
    And 3 items named "green tea"
    And a word count of 7
    When I post the note:
      """
      first line
      second line
      """
    And I stock these items:
      | name | qty |
      | tea  | 2   |
      | cake | 1   |

  Scenario: a fraction where a whole number belongs
    Given a whole 2.5

  Scenario: a word where a number belongs
    Given a number abc

  Scenario: an argument that is not there
    Given nothing at 4
`;

describe('step arguments', () => {
  test('int, number, text, docString and table reach the step', async () => {
    const captured = new Map<string, unknown>();
    const steps: StepDefinition[] = [
      step('a price of {float} dollars', (world, args) => {
        captured.set('price', args.number(0));
        captured.set('cents', world.cents(args.number(0)));
        captured.set('plain', args.docString === undefined && args.table === undefined);
      }),
      step('{int} items named {string}', (_world, args) => {
        captured.set('count', args.int(0));
        captured.set('countAsNumber', args.number(0));
        captured.set('name', args.text(1));
      }),
      step('a word count of {word}', (_world, args) => {
        captured.set('wordCount', args.int(0));
      }),
      step('I post the note:', (_world, args) => {
        captured.set('note', args.docString);
      }),
      step('I stock these items:', (_world, args) => {
        captured.set('table', args.table);
      }),
      step('a whole {float}', (_world, args) => {
        args.int(0);
      }),
      step('a number {word}', (_world, args) => {
        args.number(0);
      }),
      step('nothing at {int}', (_world, args) => {
        args.text(args.int(0));
      }),
    ];
    const { newService } = lab();
    const verdicts = await runScenarios({ features: [{ file: 'args.feature', source: argsSource, steps }], newService, token: TOKEN });
    expect(Object.fromEntries(captured)).toEqual({
      price: 12.5,
      cents: 1250,
      plain: true,
      count: 3,
      countAsNumber: 3,
      name: 'green tea',
      wordCount: 7,
      note: 'first line\nsecond line',
      table: [
        ['name', 'qty'],
        ['tea', '2'],
        ['cake', '1'],
      ],
    });
    expect(verdicts).toMatchObject([
      { scenario: 'every kind of argument', status: 'passed' },
      { scenario: 'a fraction where a whole number belongs', status: 'errored', message: 'Argument 0 is not a whole number: 2.5' },
      { scenario: 'a word where a number belongs', status: 'errored', message: 'Argument 0 is not a number: abc' },
      {
        scenario: 'an argument that is not there',
        status: 'errored',
        step: { keyword: 'Given', text: 'nothing at 4', line: lineOf(argsSource, 'Given nothing at 4') },
        message: 'The step has 1 arguments; there is none at 4.',
      },
    ]);
  });
});

describe('broken inputs', () => {
  const passing = step('a step', () => undefined);
  const brokenSource = 'Feature: Broken\n\n  Scenario: one\n    Given a step\n  this line is not Gherkin\n';

  test('a Gherkin syntax error or a bad Cucumber expression errors its feature, and later features still run', async () => {
    const { services, newService } = lab();
    const verdicts = await runScenarios({
      features: [
        { file: 'features/broken.feature', source: brokenSource, steps: [passing] },
        { file: 'features/bad-steps.feature', source: 'Feature: Bad\n\n  Scenario: two\n    Given a step\n', steps: [passing, step('a {colour} step', () => undefined)] },
        { file: 'features/unbalanced.feature', source: 'Feature: Unbalanced\n\n  Scenario: three\n    Given a step\n', steps: [passing, step('a (step', () => undefined)] },
        { file: 'features/fine.feature', source: 'Feature: Fine\n\n  Scenario: four\n    Given a step\n', steps: [passing] },
      ],
      newService,
      token: TOKEN,
    });
    expect(verdicts).toMatchObject([
      { feature: 'features/broken.feature', scenario: '(feature file)', line: 0, status: 'errored' },
      { feature: 'features/bad-steps.feature', scenario: '(step definitions)', line: 0, status: 'errored' },
      { feature: 'features/unbalanced.feature', scenario: '(step definitions)', line: 0, status: 'errored' },
      { feature: 'features/fine.feature', scenario: 'four', line: 3, status: 'passed' },
    ]);
    expect(verdicts[0]?.message).toContain('(5:');
    expect(verdicts[0]?.message).toContain('this line is not Gherkin');
    expect(verdicts[1]?.message).toContain('colour');
    expect(verdicts[2]?.message).toContain('a (step');
    expect(verdicts.every((v) => v.step === undefined)).toBe(true);
    expect(services).toHaveLength(1);
  });

  test('a feature with no scenarios, or no feature at all, reports nothing and starts no service', async () => {
    const { services, newService } = lab();
    const verdicts = await runScenarios({
      features: [
        { file: 'empty.feature', source: 'Feature: Nothing yet\n', steps: [passing] },
        { file: 'blank.feature', source: '', steps: [] },
      ],
      newService,
      token: TOKEN,
    });
    expect(verdicts).toEqual([]);
    expect(services).toHaveLength(0);
  });

  test('the step keyword does not restrict matching', async () => {
    const { newService } = lab();
    const source = 'Feature: Keywords\n\n  Scenario: any keyword\n    When a step\n    Then a step\n    But a step\n';
    const verdicts = await runScenarios({ features: [{ file: 'k.feature', source, steps: [passing] }], newService, token: TOKEN });
    expect(verdicts).toEqual([{ feature: 'k.feature', scenario: 'any keyword', line: 3, status: 'passed' }]);
  });
});
