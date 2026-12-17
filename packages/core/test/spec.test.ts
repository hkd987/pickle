import { describe, expect, test } from 'bun:test';
import type { ParsedFeature, ParsedRule } from '../src/index.ts';
import { readSpec, technologyWord } from '../src/index.ts';
import { identity, PILOT_PARSED } from './fixtures.ts';

const baseRule: ParsedRule = {
  name: 'Totals never go below zero',
  line: 3,
  tags: [],
  description: '',
  scenarios: [{ name: 'empty', line: 4, tags: [], steps: [{ keyword: 'Then ', text: 'the total is 0', line: 5 }] }],
};

const featureWith = (rules: readonly ParsedRule[], extra: Partial<ParsedFeature> = {}): ParsedFeature => ({
  file: 'features/a.feature',
  source: '',
  name: 'A',
  tags: [],
  background: [],
  rules,
  scenarios: [],
  ...extra,
});

const codes = (features: readonly ParsedFeature[]): readonly string[] => readSpec(features, identity, []).problems.map((p) => p.code);

describe('readSpec', () => {
  test('reads the pilot rules, ids, levels and assumptions', () => {
    const spec = readSpec([PILOT_PARSED], identity, []);
    expect(spec.problems).toEqual([]);
    expect(spec.rules.map((r) => r.id)).toEqual(['discount-never-negative', 'a-coupon-takes-its-percent-off-the-cart-total']);
    const [proved, standard] = spec.rules;
    expect(proved?.level).toBe('proved');
    expect(proved?.pattern).toBe('bounds');
    expect(proved?.assumes).toEqual(['the cart total is zero or greater', 'the percent is from 0 to 100']);
    expect(proved?.location).toEqual({ file: 'features/discounts.feature', line: 5 });
    expect(proved?.scenarios[0]?.steps[0]).toEqual({ keyword: 'Given', text: 'a cart with a total of 50.00', line: 10 });
    expect(standard?.level).toBe('standard');
    expect(standard?.pattern).toBeUndefined();
    expect(spec.features[0]?.rules).toHaveLength(2);
  });

  test('sorts features by file', () => {
    const spec = readSpec([featureWith([baseRule], { file: 'features/z.feature' }), featureWith([{ ...baseRule, name: 'Other rule' }], { file: 'features/b.feature' })], identity, []);
    expect(spec.features.map((f) => f.file)).toEqual(['features/b.feature', 'features/z.feature']);
  });

  test('tag problems', () => {
    const tagged = (names: readonly string[]): ParsedRule => ({ ...baseRule, tags: names.map((name) => ({ name, line: 2 })) });
    expect(codes([featureWith([tagged(['@proves:fn'])])])).toContain('proves-tag');
    expect(codes([featureWith([baseRule], { tags: [{ name: '@proves:fn', line: 1 }] })])).toContain('proves-tag');
    expect(codes([featureWith([tagged(['@pattern:bounds', '@pattern:total'])])])).toContain('several-patterns');
    expect(codes([featureWith([tagged(['@pattern:shiny'])])])).toContain('unknown-pattern');
    expect(codes([featureWith([tagged(['@prove'])])])).toContain('prove-needs-pattern');
    expect(codes([featureWith([tagged(['@id:a', '@id:b'])])])).toContain('several-ids');
    expect(codes([featureWith([tagged(['@id:Not_An_Id'])])])).toContain('bad-id');
    expect(codes([featureWith([tagged(['@id:fine-id', '@prove', '@pattern:total'])])])).toEqual([]);
  });

  test('rule problems and warnings', () => {
    expect(codes([featureWith([{ ...baseRule, name: '   ' }])])).toContain('empty-rule');
    expect(codes([featureWith([{ ...baseRule, scenarios: [] }])])).toContain('no-scenario');
    expect(codes([featureWith([baseRule, baseRule])])).toContain('duplicate-rule');
    expect(codes([featureWith([], { scenarios: [{ name: 'loose', line: 2, tags: [], steps: [] }] })])).toContain('scenario-outside-rule');
  });

  test('technology words are refused everywhere a spec owner writes', () => {
    expect(technologyWord('Stored in Postgres forever')).toBe('Postgres');
    expect(technologyWord('The cart total is kept')).toBeUndefined();
    expect(codes([featureWith([{ ...baseRule, name: 'Carts are saved in SQLite' }])])).toContain('names-technology');
    expect(codes([featureWith([baseRule], { background: [{ keyword: 'Given ', text: 'a JSON body', line: 2 }] })])).toContain('names-technology');
  });

  test('a project may use the technology words it is about, and no others', () => {
    expect(technologyWord('Write the JSON as TypeScript would', ['json'])).toBe('TypeScript');
    expect(technologyWord('Write the JSON as TypeScript would', ['json', 'typescript'])).toBeUndefined();
    expect(technologyWord('The Status  Code is kept', ['status code'])).toBeUndefined();
    const json = featureWith([{ ...baseRule, name: 'Canonical JSON sorts keys' }]);
    expect(readSpec([json], identity, ['json']).problems.map((p) => p.code)).not.toContain('names-technology');
    expect(readSpec([json], identity, ['typescript']).problems.map((p) => p.code)).toContain('names-technology');
  });
});
