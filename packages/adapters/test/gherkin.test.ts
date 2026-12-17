import { describe, expect, test } from 'bun:test';
import { cucumberGherkin } from '../src/index.ts';
import { errorOf, valueOf } from './helpers.ts';

const gherkin = cucumberGherkin();

const DISCOUNTS = [
  '@billing',
  'Feature: Discounts',
  '  Prices drop for loyal customers.',
  '',
  '  Background:',
  '    Given a cart with 2 items',
  '',
  '  Scenario: An empty cart costs nothing',
  '    When I check out',
  '    Then the total is 0 dollars',
  '',
  '  @id:fee-cap @pattern:bounds',
  '  Rule: Fee never exceeds the cap',
  '    Assumes: the cap is positive',
  '    The fee is a share of the total.',
  '',
  '    @smoke',
  '    Scenario: A small order pays the share',
  '      Given a total of 10 dollars',
  '      Then the fee is 1 dollar',
  '',
  '    Scenario: A large order pays the cap',
  '      Given a total of 1000 dollars',
  '      And another line',
  '      Then the fee is 20 dollars',
  '',
  '  Rule: Totals are whole cents',
  '    Scenario: Rounding',
  '      Given a total of 1.005 dollars',
  '',
].join('\n');

describe('cucumberGherkin.parse', () => {
  test('reads the feature, its tags, background and loose scenarios', () => {
    const feature = valueOf(gherkin.parse('features/discounts.feature', DISCOUNTS));
    expect(feature.file).toBe('features/discounts.feature');
    expect(feature.source).toBe(DISCOUNTS);
    expect(feature.name).toBe('Discounts');
    expect(feature.tags).toEqual([{ name: '@billing', line: 1 }]);
    expect(feature.background).toEqual([{ keyword: 'Given ', text: 'a cart with 2 items', line: 6 }]);
    expect(feature.scenarios).toEqual([
      {
        name: 'An empty cart costs nothing',
        line: 8,
        tags: [],
        steps: [
          { keyword: 'When ', text: 'I check out', line: 9 },
          { keyword: 'Then ', text: 'the total is 0 dollars', line: 10 },
        ],
      },
    ]);
  });

  test('reads rules with their tags, description and scenarios', () => {
    const feature = valueOf(gherkin.parse('features/discounts.feature', DISCOUNTS));
    expect(feature.rules.map((r) => r.name)).toEqual(['Fee never exceeds the cap', 'Totals are whole cents']);
    const [cap, cents] = feature.rules;
    expect(cap?.line).toBe(13);
    expect(cap?.tags).toEqual([
      { name: '@id:fee-cap', line: 12 },
      { name: '@pattern:bounds', line: 12 },
    ]);
    expect(cap?.description).toContain('Assumes: the cap is positive');
    expect(cap?.description).toContain('The fee is a share of the total.');
    expect(cap?.scenarios.map((s) => [s.name, s.line])).toEqual([
      ['A small order pays the share', 18],
      ['A large order pays the cap', 22],
    ]);
    expect(cap?.scenarios[0]?.tags).toEqual([{ name: '@smoke', line: 17 }]);
    expect(cap?.scenarios[1]?.steps.map((s) => s.keyword)).toEqual(['Given ', 'And ', 'Then ']);
    expect(cents?.tags).toEqual([]);
    expect(cents?.description).toBe('');
    expect(cents?.scenarios[0]?.steps).toEqual([{ keyword: 'Given ', text: 'a total of 1.005 dollars', line: 29 }]);
  });

  test('a feature with no background, rules or scenarios reads as empty lists', () => {
    const feature = valueOf(gherkin.parse('a.feature', 'Feature: Nothing yet\n'));
    expect(feature).toEqual({ file: 'a.feature', source: 'Feature: Nothing yet\n', name: 'Nothing yet', tags: [], background: [], rules: [], scenarios: [] });
  });

  test('reports a syntax error at its line', () => {
    const source = 'Feature: Broken\n  Scenario: one\n    Given a step\n  this line is not Gherkin\n';
    const problem = errorOf(gherkin.parse('features/broken.feature', source));
    expect(problem.severity).toBe('error');
    expect(problem.code).toBe('gherkin-syntax');
    expect(problem.location).toEqual({ file: 'features/broken.feature', line: 4 });
    expect(problem.message).toContain('this line is not Gherkin');
  });

  test('reports an unexpected end of file after a dangling tag', () => {
    const problem = errorOf(gherkin.parse('t.feature', 'Feature: Tags\n  Scenario: s\n    Given x\n  @orphan\n'));
    expect(problem.code).toBe('gherkin-syntax');
    expect(problem.location?.line).toBe(5);
  });

  test('reports a table with an inconsistent cell count at the bad row', () => {
    const source = 'Feature: Tables\n  Scenario: s\n    Given these items\n      | name | price |\n      | tea |\n';
    const problem = errorOf(gherkin.parse('t.feature', source));
    expect(problem.code).toBe('gherkin-syntax');
    expect(problem.location?.line).toBe(5);
    expect(problem.message).toContain('inconsistent cell count');
  });

  test('reports an unknown language as a syntax error on line 1', () => {
    const problem = errorOf(gherkin.parse('l.feature', '# language: xx\nFeature: a\n'));
    expect(problem.code).toBe('gherkin-syntax');
    expect(problem.location).toEqual({ file: 'l.feature', line: 1 });
    expect(problem.message).toContain('xx');
  });

  test('reports a file without a Feature line', () => {
    for (const source of ['', '# only a comment\n']) {
      expect(errorOf(gherkin.parse('empty.feature', source))).toEqual({
        severity: 'error',
        code: 'no-feature',
        message: 'The file has no Feature: line.',
        location: { file: 'empty.feature', line: 1 },
      });
    }
  });
});

describe('Scenario Outlines', () => {
  test('carry their Examples tables, with escaped pipes read back', () => {
    const feature = valueOf(
      gherkin.parse(
        'features/names.feature',
        [
          'Feature: Names',
          '  Rule: Words split',
          '    Scenario Outline: splitting',
          '      When "<name>" is split',
          '      Then the words are "<words>"',
          '',
          '      Examples: simple',
          '        | name        | words        |',
          '        | applyCoupon | apply coupon |',
          '        |             |              |',
          '',
          '      Examples:',
          '        | name | words |',
          '        | a\\|b | a b   |',
          '',
          '    Scenario: plain',
          '      When nothing happens',
          '',
        ].join('\n'),
      ),
    );
    const [outline, plain] = feature.rules[0]?.scenarios ?? [];
    expect(outline?.examples).toEqual([
      { header: ['name', 'words'], rows: [['applyCoupon', 'apply coupon'], ['', '']] },
      { header: ['name', 'words'], rows: [['a|b', 'a b']] },
    ]);
    expect(plain?.examples).toBeUndefined();
  });
});

describe('doc strings', () => {
  test("carry their text exactly, without the delimiters or the step's indentation", () => {
    const fence = '"'.repeat(3);
    const feature = valueOf(
      gherkin.parse(
        'features/replies.feature',
        [
          'Feature: Replies',
          '  Rule: The block is read',
          '    Scenario: a fenced block',
          '      Given the reply',
          `        ${fence}`,
          '        Here it is:',
          '        ```ts',
          '          return 1;',
          '        ```',
          '',
          `        ${fence}`,
          '      Then the body is "return 1;"',
          '',
        ].join('\n'),
      ),
    );
    const [given, then] = feature.rules[0]?.scenarios[0]?.steps ?? [];
    expect(given?.docString).toBe('Here it is:\n```ts\n  return 1;\n```\n');
    expect(then?.docString).toBeUndefined();
    expect(then !== undefined && 'docString' in then).toBe(false);
  });
});
