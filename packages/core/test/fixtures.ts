import type { Entity, Feature, Json, JsonObject, Machine, Operation, ParsedFeature, RuleTree, Shape, SpecReading, SpecRule, Wording } from '../src/index.ts';
import { isJsonArray, libraryContractJson, readShape, readSpec, technologyWords, wordingTexts } from '../src/index.ts';

/** The declared types a library's contract lists, if it lists any. */
export function contractTypes(name: string, shape: Shape): Json | undefined {
  const contract = libraryContractJson(name, shape);
  return typeof contract === 'object' && contract !== null && !isJsonArray(contract) ? contract['types'] : undefined;
}

/** Leadline's wording of a text, for tests (core tests may not import Leadline). */
export function wording(text: string): Wording {
  const normalized = text.replace(/\s+/gu, ' ').trim();
  return {
    text,
    normalized,
    slug: normalized
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, ''),
    isRuleId: /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(text),
    assumes: text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('Assumes:'))
      .map((l) => l.slice('Assumes:'.length).trim()),
  };
}

/** Reads parsed features as the compiler does, with the test wording and pickle's technology words. */
export function specOf(features: readonly ParsedFeature[], subjectWords: readonly string[] = []): SpecReading {
  return readSpec(features, wordingTexts(features).map(wording), technologyWords(), subjectWords);
}

export const PILOT_SHAPE: JsonObject = {
  entities: { Cart: { total: 'money', status: 'CartStatus' } },
  machines: { CartStatus: { states: ['open', 'paid', 'cancelled'], transitions: ['open -> paid', 'open -> cancelled'] } },
  operations: { applyCoupon: { on: 'Cart', input: { percent: 'int' }, changes: ['total'] } },
};

/** A shape that uses every field type, a standalone public operation and machine requirements. */
export const RICH_SHAPE: JsonObject = {
  entities: { Account: { balance: 'money', owner: 'text', frozen: 'bool', state: 'AccountState', visits: 'int' } },
  machines: {
    AccountState: { states: ['active', 'suspended', 'closed'], transitions: ['active -> suspended', 'suspended -> active', 'active -> closed'], requires: { closed: ['active'] } },
  },
  operations: {
    deposit: { on: 'Account', input: { amount: 'money' }, changes: ['balance'] },
    suspend: { on: 'Account', changes: ['state'] },
    splitBill: { input: { total: 'money', people: 'int' }, output: { share: 'money', remainder: 'money' } },
    countVisit: { on: 'Account', input: { note: 'text', loud: 'bool' }, changes: ['visits'], output: { message: 'text', state: 'AccountState' } },
  },
  public: ['splitBill'],
};

export function shapeOf(value: JsonObject): Shape {
  const reading = readShape(value);
  if (reading.shape === undefined) {
    throw new Error(`fixture shape is invalid: ${reading.problems.map((p) => p.message).join('; ')}`);
  }
  return reading.shape;
}

export const PILOT_SOURCE = `Feature: Cart discounts
  A shopper applies a percentage coupon to an open cart.

  @id:discount-never-negative @prove @pattern:bounds
  Rule: A discount never makes the cart total negative and never raises it
    Assumes: the cart total is zero or greater
    Assumes: the percent is from 0 to 100

    Scenario: a full discount
      Given a cart with a total of 50.00
      When the shopper applies a 100 percent coupon
      Then the cart total is 0.00

  Rule: A coupon takes its percent off the cart total

    Scenario: ten percent off
      Given a cart with a total of 80.00
      When the shopper applies a 10 percent coupon
      Then the cart total is 72.00
`;

/** The pilot feature as the Gherkin port would deliver it. */
export const PILOT_PARSED: ParsedFeature = {
  file: 'features/discounts.feature',
  source: PILOT_SOURCE,
  name: 'Cart discounts',
  tags: [],
  background: [],
  rules: [
    {
      name: 'A discount never makes the cart total negative and never raises it',
      line: 5,
      tags: [
        { name: '@id:discount-never-negative', line: 4 },
        { name: '@prove', line: 4 },
        { name: '@pattern:bounds', line: 4 },
      ],
      description: '    Assumes: the cart total is zero or greater\n    Assumes: the percent is from 0 to 100',
      scenarios: [
        {
          name: 'a full discount',
          line: 9,
          tags: [],
          steps: [
            { keyword: 'Given ', text: 'a cart with a total of 50.00', line: 10 },
            { keyword: 'When ', text: 'the shopper applies a 100 percent coupon', line: 11 },
            { keyword: 'Then ', text: 'the cart total is 0.00', line: 12 },
          ],
        },
      ],
    },
    {
      name: 'A coupon takes its percent off the cart total',
      line: 14,
      tags: [],
      description: '',
      scenarios: [
        {
          name: 'ten percent off',
          line: 16,
          tags: [],
          steps: [
            { keyword: 'Given ', text: 'a cart with a total of 80.00', line: 17 },
            { keyword: 'When ', text: 'the shopper applies a 10 percent coupon', line: 18 },
            { keyword: 'Then ', text: 'the cart total is 72.00', line: 19 },
          ],
        },
      ],
    },
  ],
  scenarios: [],
};

export interface Pilot {
  readonly shape: Shape;
  readonly features: readonly Feature[];
  readonly rules: readonly SpecRule[];
  readonly trees: ReadonlyMap<string, RuleTree>;
}

export function pilot(): Pilot {
  const shape = shapeOf(PILOT_SHAPE);
  const spec = specOf([PILOT_PARSED]);
  const trees = new Map<string, RuleTree>([
    [
      'discount-never-negative',
      {
        rule: 'discount-never-negative',
        operation: 'applyCoupon',
        pattern: { kind: 'bounds', on: 'output.total', min: { kind: 'value', value: 0 }, max: { kind: 'ref', ref: 'input.cart.total' } },
        assumes: [
          { on: 'input.cart.total', min: 0 },
          { on: 'input.percent', min: 0, max: 100 },
        ],
      },
    ],
    ['a-coupon-takes-its-percent-off-the-cart-total', { rule: 'a-coupon-takes-its-percent-off-the-cart-total', operation: 'applyCoupon', assumes: [] }],
  ]);
  return { shape, features: spec.features, rules: spec.rules, trees };
}

export function ruleOf(rules: readonly SpecRule[], id: string): SpecRule {
  const rule = rules.find((r) => r.id === id);
  if (rule === undefined) {
    throw new Error(`no rule ${id}`);
  }
  return rule;
}

/** The first operation with this name. */
export function findOperation(shape: Shape, name: string): Operation | undefined {
  return shape.operations.find((o) => o.name === name);
}

/** The first machine with this name. */
export function findMachine(shape: Shape, name: string): Machine | undefined {
  return shape.machines.find((m) => m.name === name);
}

/** The first entity with this name. */
export function findEntity(shape: Shape, name: string): Entity | undefined {
  return shape.entities.find((e) => e.name === name);
}
