import { describe, expect, test } from 'bun:test';
import type { GeneratedFile, RuleTree } from '../src/index.ts';
import {
  appHashInput,
  architectureFile,
  BODY_END,
  BODY_START,
  bodyOf,
  contractJson,
  contractMarkdown,
  featureSlug,
  generateApp,
  leadlineFeature,
  logicFile,
  MISSING_BODY,
  PATHS,
  rulesOf,
  schemaFile,
  seedOf,
  tsconfigFile,
} from '../src/index.ts';
import { findOperation, pilot, RICH_SHAPE, shapeOf } from './fixtures.ts';

const { shape, features, trees, rules } = pilot();

const pilotApp = (bodies: ReadonlyMap<string, string> = new Map([['applyCoupon', 'return { total: input.cart.total };']])): readonly GeneratedFile[] =>
  generateApp({
    name: 'cart-discounts',
    kind: 'service',
    version: '0.0.0+test',
    shape,
    features,
    trees,
    bodies,
    steps: new Map([['features/discounts.feature', 'export const steps = [];\n']]),
    examples: new Map([['discount-never-negative', [{ cart: { total: 5, status: 'open' }, percent: 1 }]]]),
    propertyRuns: 50,
  });

const fileOf = (files: readonly GeneratedFile[], path: string): string => {
  const file = files.find((f) => f.path === path);
  if (file === undefined) {
    throw new Error(`no file ${path}`);
  }
  return file.content;
};

describe('generateApp', () => {
  test('produces every file once, sorted, with its origin', () => {
    const files = pilotApp();
    expect(files.map((f) => f.path)).toEqual([
      'architecture.json',
      'contract.json',
      'contract.md',
      'features/discounts.feature',
      'src/http/cart.ts',
      'src/http/codec.ts',
      'src/http/operations.ts',
      'src/http/routes.ts',
      'src/logic/apply-coupon.ts',
      'src/main.ts',
      'src/schema.ts',
      'src/types/index.ts',
      'test/checks/a-coupon-takes-its-percent-off-the-cart-total.check.ts',
      'test/checks/discount-never-negative.check.ts',
      'test/steps/discounts.steps.ts',
      'tsconfig.json',
    ]);
    expect(files.filter((f) => f.origin === 'model').map((f) => f.path)).toEqual(['src/logic/apply-coupon.ts', 'test/steps/discounts.steps.ts']);
    expect(appHashInput(files)).toBe(appHashInput(pilotApp()));
  });

  test('a missing body is a placeholder from the template', () => {
    const files = pilotApp(new Map());
    const logic = files.find((f) => f.path === PATHS.logic('applyCoupon'));
    expect(logic?.origin).toBe('template');
    expect(logic?.content).toContain(MISSING_BODY);
  });

  test('the logic file wraps the body in fixed markers that read back', () => {
    const op = findOperation(shape, 'applyCoupon');
    if (op === undefined) {
      throw new Error('fixture');
    }
    const file = logicFile(op, rulesOf(op, features, trees), 'const x = 1;\nreturn { total: x };');
    expect(file).toContain('export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {');
    expect(file).toContain(BODY_START);
    expect(file).toContain(BODY_END);
    expect(file).toContain('//   discount-never-negative: A discount never makes');
    expect(bodyOf(file)).toBe('const x = 1;\nreturn { total: x };');
    expect(bodyOf('no markers')).toBeUndefined();
  });

  test('the property check carries the tree, the seed, the assumption ranges and the examples', () => {
    const check = fileOf(pilotApp(), 'test/checks/discount-never-negative.check.ts');
    expect(check).toContain(`seed: ${seedOf('discount-never-negative')},`);
    expect(check).toContain('runs: 50,');
    expect(check).toContain("total: { kind: 'money', min: 0, max: 1000000000 },");
    expect(check).toContain("percent: { kind: 'int', min: 0, max: 100 },");
    expect(check).toContain("status: { kind: 'enum', values: ['open', 'paid', 'cancelled'] },");
    expect(check).toContain("property: { kind: 'bounds', on: ['output', 'total'], min: { value: 0 }, max: { ref: ['input', 'cart', 'total'] } },");
    expect(check).toContain('{"cart":{"status":"open","total":5},"percent":1},');
    expect(fileOf(pilotApp(), 'test/checks/a-coupon-takes-its-percent-off-the-cart-total.check.ts')).toContain("property: { kind: 'total' },");
  });

  test('the codec checks preconditions and invariants in words', () => {
    const codec = fileOf(pilotApp(), PATHS.codec);
    expect(codec).toContain("unmet.push('the cart\\'s total before is at least 0.00');");
    expect(codec).toContain("unmet.push('the percent is at least 0 and at most 100');");
    expect(codec).toContain('if (!(output.total >= 0 && output.total <= input.cart.total)) {');
    expect(codec).toContain('export function decodeCartCreate(');
  });

  test('seeds are fixed per rule', () => {
    expect(seedOf('a')).toBe(seedOf('a'));
    expect(seedOf('a')).not.toBe(seedOf('b'));
    expect(Number.isInteger(seedOf('discount-never-negative'))).toBe(true);
  });
});

describe('the Leadline copy of a feature', () => {
  test('tags each proved rule with its operation and keeps every line number', () => {
    const [feature] = features;
    if (feature === undefined) {
      throw new Error('fixture');
    }
    const proved = rules.filter((r) => r.level === 'proved').map((r) => ({ line: r.location.line, operation: 'applyCoupon' }));
    const copy = leadlineFeature(feature.source, proved);
    expect(copy.split('\n')).toHaveLength(feature.source.split('\n').length);
    expect(copy).toContain('@id:discount-never-negative @prove @pattern:bounds @proves:applyCoupon\n  Rule: A discount never');
    expect(copy.match(/@proves:/gu)).toHaveLength(1);
    expect(leadlineFeature(feature.source, [])).toBe(feature.source);
  });
});

describe('the rich shape', () => {
  const rich = shapeOf(RICH_SHAPE);
  const richTrees = new Map<string, RuleTree>(rich.operations.map((o) => [`rule-${o.name}`, { rule: `rule-${o.name}`, operation: o.name, assumes: [] }]));
  const files = generateApp({ name: 'bank', kind: 'service', version: '1', shape: rich, features: [], trees: richTrees, bodies: new Map(), steps: new Map(), examples: new Map(), propertyRuns: 10 });

  test('routes follow the shape: entity routes, machine moves, operations and public access', () => {
    const account = fileOf(files, 'src/http/account.ts');
    expect(account).toContain("path: '/accounts',");
    expect(account).toContain("path: '/accounts/:id/state',");
    expect(account).toContain("path: '/accounts/:id/deposit',");
    expect(account).toContain("path: '/accounts/:id/count-visit',");
    const operations = fileOf(files, 'src/http/operations.ts');
    expect(operations).toContain("path: '/operations/split-bill', policy: { access: 'public', reason: 'declared public in the shape file' }");
    expect(operations).toContain("name: 'split-bill'");
    expect(fileOf(files, 'src/types/index.ts')).toContain("export const ACCOUNT_STATE_VALUES = ['active', 'suspended', 'closed'] as const;");
  });

  test('schema, contract, tsconfig and architecture', () => {
    expect(schemaFile(rich)).toContain("{ name: 'frozen', kind: 'integer', initial: 0 },");
    expect(schemaFile(rich)).toContain("{ name: 'state', kind: 'text', initial: 'active' },");
    const md = contractMarkdown('bank', rich);
    expect(md).toContain('`POST /operations/split-bill` (public)');
    expect(md).toContain('`POST /accounts/:id/state`: Move state to another state. Allowed: active -> suspended, suspended -> active, active -> closed.');
    expect(md).toContain('"account": the updated Account, "message": text, "state": one of active | suspended | closed');
    expect(JSON.stringify(contractJson('bank', rich))).toContain('"money":"whole cents"');
    expect(JSON.parse(tsconfigFile())).toHaveProperty('compilerOptions.paths');
    expect(architectureFile()).toContain('"importableBy": [\n        "main"\n      ]');
  });

  test('property checks for every pattern kind and field type', () => {
    const patterned = new Map<string, RuleTree>([
      ['mono', { rule: 'mono', operation: 'splitBill', pattern: { kind: 'monotonic', in: 'input.total', on: 'output.share', direction: 'increasing' }, assumes: [{ on: 'input.people', min: 1, max: 50 }] }],
      ['cons', { rule: 'cons', operation: 'splitBill', pattern: { kind: 'conservation', from: ['input.total'], to: ['output.share', 'output.remainder'] }, assumes: [] }],
      ['idem', { rule: 'idem', operation: 'suspend', pattern: { kind: 'idempotent' }, assumes: [] }],
      ['visit', { rule: 'visit', operation: 'countVisit', pattern: { kind: 'total' }, assumes: [] }],
    ]);
    const featureRules = [...patterned.keys()].map((id, i) => ({ id, text: `Rule ${id}`, assumes: [], level: 'standard' as const, scenarios: [], feature: 'features/b.feature', location: { file: 'features/b.feature', line: i + 2 } }));
    const app = generateApp({
      name: 'bank',
      kind: 'service',
      version: '1',
      shape: rich,
      features: [{ file: 'features/b.feature', name: 'B', source: '', rules: featureRules, scenarios: [], background: [] }],
      trees: patterned,
      bodies: new Map(),
      steps: new Map(),
      examples: new Map(),
      propertyRuns: 10,
    });
    expect(fileOf(app, 'test/checks/mono.check.ts')).toContain("property: { kind: 'monotonic', in: ['input', 'total'], on: ['output', 'share'], direction: 'increasing' },");
    expect(fileOf(app, 'test/checks/mono.check.ts')).toContain("people: { kind: 'int', min: 1, max: 50 },");
    expect(fileOf(app, 'test/checks/cons.check.ts')).toContain("property: { kind: 'conservation', from: [['input', 'total']], to: [['output', 'share'], ['output', 'remainder']] },");
    expect(fileOf(app, 'test/checks/idem.check.ts')).toContain("property: { kind: 'idempotent', entity: 'account', changes: ['state'] },");
    const visit = fileOf(app, 'test/checks/visit.check.ts');
    expect(visit).toContain("note: { kind: 'text' },");
    expect(visit).toContain("loud: { kind: 'bool' },");
    expect(visit).toContain("frozen: { kind: 'bool' },");
  });

  test('feature slugs', () => {
    expect(featureSlug('features/cart/discounts.feature')).toBe('cart-discounts');
    expect(PATHS.feature('features/cart/discounts.feature')).toBe('features/cart/discounts.feature');
    expect(PATHS.steps('features/cart/discounts.feature')).toBe('test/steps/cart-discounts.steps.ts');
  });
});
