import { describe, expect, test } from 'bun:test';
import type { StepDefinition, World } from '@pickle/runtime';
import type { FeatureUnderTest } from '../src/scenarios.ts';
import { runScenarios } from '../src/scenarios.ts';
import { lab, lineOf, TOKEN } from './fake-service.ts';

function counterSteps(log: string[]): StepDefinition[] {
  const countIs = async (world: World, expected: number): Promise<void> => {
    const reply = await world.request('GET', '/count');
    world.expectEqual(world.number(reply.body, 'count'), expected, 'count');
  };
  return [
    {
      keyword: 'Given',
      expression: 'the counter is empty',
      run: async (world) => {
        log.push('background');
        await countIs(world, 0);
      },
    },
    {
      keyword: 'When',
      expression: 'I add {int}',
      run: async (world, args) => {
        world.expectStatus(await world.request('POST', '/add', { by: args.int(0) }), 200);
      },
    },
    {
      keyword: 'When',
      expression: 'I add {int} without signing in',
      run: async (world, args) => {
        await world.requestAnonymously('POST', '/add', { by: args.int(0) });
      },
    },
    {
      keyword: 'Then',
      expression: 'the reply status is {int}',
      run: (world, args) => {
        world.expectStatus(world.last(), args.int(0));
        return Promise.resolve();
      },
    },
    { keyword: 'Then', expression: 'the count is {int}', run: (world, args) => countIs(world, args.int(0)) },
  ];
}

const counterSource = `Feature: Counter

  Background:
    Given the counter is empty

  Scenario: adding once
    When I add 2
    Then the count is 2

  Rule: every scenario starts from an empty store

    Scenario: a fresh service has nothing
      Then the count is 0

    Scenario: a wrong expectation fails
      When I add 1
      And I add 1
      Then the count is 2
      And the count is 3

  Scenario: anonymous callers are turned away
    When I add 4 without signing in
    Then the reply status is 401
    And the count is 0

  Scenario Outline: adding <by> gives <total>
    When I add <by>
    Then the count is <total>

    Examples:
      | by | total |
      | 1  | 1     |
      | 5  | 6     |
`;

describe('a feature with a Background, a Rule and a Scenario Outline', () => {
  test('reports each scenario in order against a fresh service', async () => {
    const { services, newService } = lab();
    const log: string[] = [];
    const feature: FeatureUnderTest = { file: 'features/counter.feature', source: counterSource, steps: counterSteps(log) };
    const verdicts = await runScenarios({ features: [feature], newService, token: TOKEN });
    const at = (text: string): number => lineOf(counterSource, text);
    const [once, fresh, wrong, anonymous, ...outline] = verdicts;
    expect([once, fresh, wrong, anonymous]).toEqual([
      { feature: 'features/counter.feature', scenario: 'adding once', line: at('Scenario: adding once'), status: 'passed' },
      { feature: 'features/counter.feature', scenario: 'a fresh service has nothing', line: at('Scenario: a fresh service has nothing'), status: 'passed' },
      {
        feature: 'features/counter.feature',
        scenario: 'a wrong expectation fails',
        line: at('Scenario: a wrong expectation fails'),
        status: 'failed',
        step: { keyword: 'And', text: 'the count is 3', line: at('And the count is 3') },
        message: 'count: expected 3, got 2',
      },
      { feature: 'features/counter.feature', scenario: 'anonymous callers are turned away', line: at('Scenario: anonymous callers are turned away'), status: 'passed' },
    ]);
    // Outline rows carry the outline's line (rules are found by it) and their own Examples row.
    const outlineLine = at('Scenario Outline: adding <by> gives <total>');
    expect(outline).toEqual([
      { feature: 'features/counter.feature', scenario: 'adding 1 gives 1', line: outlineLine, example: at('| 1  | 1     |'), status: 'passed' },
      {
        feature: 'features/counter.feature',
        scenario: 'adding 5 gives 6',
        line: outlineLine,
        example: at('| 5  | 6     |'),
        status: 'failed',
        step: { keyword: 'Then', text: 'the count is 6', line: at('Then the count is <total>') },
        message: 'count: expected 6, got 5',
      },
    ]);
    expect(log).toHaveLength(6);
    expect(services.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(services.every((s) => s.closed)).toBe(true);
  });
});

const oddsSource = `Feature: Odds and ends

  Scenario: an unknown step
    Given a step nobody wrote
    Then the count is 0

  Scenario: a crashing step
    Given the service crashes

  Scenario: two definitions match
    Given a thing called widget

  Scenario: reading the last reply before any request
    Then the reply status is 200
`;

describe('statuses other than passed and failed', () => {
  test('undefined, errored and ambiguous steps stop their scenario and close its service', async () => {
    const { services, newService } = lab();
    const log: string[] = [];
    const steps: StepDefinition[] = [
      ...counterSteps(log),
      {
        keyword: 'Given',
        expression: 'the service crashes',
        run: () => {
          throw new Error('database unavailable');
        },
      },
      { keyword: 'Given', expression: 'a thing called {word}', run: () => Promise.resolve() },
      { keyword: 'Given', expression: 'a {word} called widget', run: () => Promise.resolve() },
    ];
    const verdicts = await runScenarios({ features: [{ file: 'odds.feature', source: oddsSource, steps }], newService, token: TOKEN });
    const step = (keyword: string, text: string): { keyword: string; text: string; line: number } => ({ keyword, text, line: lineOf(oddsSource, `${keyword} ${text}`) });
    expect(verdicts).toMatchObject([
      { scenario: 'an unknown step', status: 'undefined', step: step('Given', 'a step nobody wrote'), message: 'No step definition matches "a step nobody wrote".' },
      { scenario: 'a crashing step', status: 'errored', step: step('Given', 'the service crashes'), message: 'database unavailable' },
      {
        scenario: 'two definitions match',
        status: 'ambiguous',
        step: step('Given', 'a thing called widget'),
        message: 'Several step definitions match "a thing called widget": a thing called {word} | a {word} called widget',
      },
      { scenario: 'reading the last reply before any request', status: 'errored', message: 'No request has been made yet in this scenario.' },
    ]);
    expect(log).toHaveLength(0);
    expect(services).toHaveLength(4);
    expect(services.every((s) => s.closed)).toBe(true);
  });

  test('a step that outlasts the step timeout is errored', async () => {
    const { services, newService } = lab();
    const source = 'Feature: Slow\n\n  Scenario: a step that hangs\n    Given a slow step\n';
    const slow: StepDefinition = {
      keyword: 'Given',
      expression: 'a slow step',
      run: async () => {
        await Bun.sleep(300);
      },
    };
    const started = performance.now();
    const verdicts = await runScenarios({ features: [{ file: 'slow.feature', source, steps: [slow] }], newService, token: TOKEN, stepTimeoutMs: 50 });
    expect(performance.now() - started).toBeLessThan(250);
    expect(verdicts).toEqual([
      {
        feature: 'slow.feature',
        scenario: 'a step that hangs',
        line: 3,
        status: 'errored',
        step: { keyword: 'Given', text: 'a slow step', line: 4 },
        message: 'The step "a slow step" took longer than 50 ms',
      },
    ]);
    expect(services.map((s) => s.closed)).toEqual([true]);
  });
});

// The build's misbound-rules gate reads what each scenario reached (spec/pickle/features/rule-reports.feature).
describe('what each scenario reached', () => {
  test('a verdict lists the routes its scenario reached, in the order first reached, and only when there are some', async () => {
    const { newService } = lab();
    const routes = [
      { name: 'add', method: 'POST', path: '/add' },
      { name: 'count', method: 'GET', path: '/count' },
    ];
    const source = `Feature: Counter

  Scenario: adding then counting
    When I add 2
    Then the count is 2

  Scenario: counting alone
    Then the count is 0

  Scenario: stopped before a request
    Given a step nobody wrote
`;
    const feature: FeatureUnderTest = { file: 'features/counter.feature', source, steps: counterSteps([]) };
    const verdicts = await runScenarios({ features: [feature], newService: async () => ({ ...(await newService()), routes }), token: TOKEN });
    expect(verdicts.map((v) => [v.scenario, v.status, v.reached, v.commanded])).toEqual([
      ['adding then counting', 'passed', ['add', 'count'], undefined],
      ['counting alone', 'passed', ['count'], undefined],
      ['stopped before a request', 'undefined', undefined, undefined],
    ]);
  });
});
