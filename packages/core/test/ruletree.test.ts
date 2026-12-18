import { describe, expect, test } from 'bun:test';
import type { Json, RuleTree, SpecRule } from '../src/index.ts';
import { decodeRuleTree, describeAssumption, encodeRuleTree, isObject, outputFields, restate, signatureFields } from '../src/index.ts';
import { findOperation, pilot, RICH_SHAPE, ruleOf, shapeOf } from './fixtures.ts';

const { shape, rules } = pilot();
const proved = ruleOf(rules, 'discount-never-negative');
const plain = ruleOf(rules, 'a-coupon-takes-its-percent-off-the-cart-total');
const rich = shapeOf(RICH_SHAPE);

const errorsOf = (value: Json, rule: SpecRule, on = shape): string => {
  const result = decodeRuleTree(value, rule, on);
  return result.ok ? '' : result.error.join('\n');
};

describe('signature fields', () => {
  test('entity fields before, inputs, changes after and outputs', () => {
    const op = findOperation(rich, 'countVisit');
    expect(op).toBeDefined();
    if (op !== undefined) {
      expect(signatureFields(rich, op).map((f) => `${f.side} ${f.path}: ${f.words}`)).toEqual([
        "input input.account.balance: the account's balance before",
        "input input.account.owner: the account's owner before",
        "input input.account.frozen: the account's frozen before",
        "input input.account.state: the account's state before",
        "input input.account.visits: the account's visits before",
        'input input.note: the note',
        'input input.loud: the loud',
        'output output.visits: the visits after',
        'output output.message: the resulting message',
        'output output.state: the resulting state',
      ]);
      expect(outputFields(rich, op).map((f) => f.name)).toEqual(['visits', 'message', 'state']);
    }
  });
});

describe('decodeRuleTree', () => {
  test('accepts a bounds tree and drops empty ambiguities', () => {
    const result = decodeRuleTree(
      {
        operation: 'applyCoupon',
        pattern: { kind: 'bounds', on: 'output.total', min: { value: 0 }, max: { ref: 'input.cart.total' } },
        assumes: [{ on: 'input.cart.total', min: 0 }, { on: 'input.percent', min: 0, max: 100 }],
        ambiguities: ['  '],
      },
      proved,
      shape,
    );
    expect(result).toEqual({
      ok: true,
      value: {
        tree: {
          rule: 'discount-never-negative',
          operation: 'applyCoupon',
          pattern: { kind: 'bounds', on: 'output.total', min: { kind: 'value', value: 0 }, max: { kind: 'ref', ref: 'input.cart.total' } },
          assumes: [{ on: 'input.cart.total', min: 0 }, { on: 'input.percent', min: 0, max: 100 }],
        },
        ambiguities: [],
      },
    });
  });

  test('keeps real ambiguities as questions', () => {
    const result = decodeRuleTree({ operation: 'applyCoupon', assumes: [], ambiguities: ['Is the discount rounded up or down?'] }, plain, shape);
    expect(result.ok && result.value.ambiguities).toEqual(['Is the discount rounded up or down?']);
  });

  test('explains every mistake', () => {
    expect(errorsOf([], plain)).toContain('JSON object');
    expect(errorsOf({ operation: 'nope' }, plain)).toContain('must name one of');
    expect(errorsOf({ operation: 'applyCoupon', ambiguities: 'x' }, plain)).toContain('"ambiguities"');
    expect(errorsOf({ operation: 'applyCoupon', pattern: { kind: 'total' } }, proved)).toContain('must be "bounds"');
    expect(errorsOf({ operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'output.total' } }, proved)).toContain('needs "min", "max"');
    expect(errorsOf({ operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'input.percent', min: { value: 0 } } }, proved)).toContain('pattern.on must be one of output.total');
    expect(errorsOf({ operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'output.total', min: { value: 1.5 } } }, proved)).toContain('pattern.min must be');
    expect(errorsOf({ operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'output.total', max: { ref: 'input.cart.status' } } }, proved)).toContain('pattern.max.ref');
    expect(errorsOf({ operation: 'applyCoupon', assumes: 'x' }, proved)).toContain('"assumes" must be a list');
    expect(errorsOf({ operation: 'applyCoupon', assumes: [1] }, proved)).toContain('assumes[0] must be an object');
    expect(errorsOf({ operation: 'applyCoupon', assumes: [{ on: 'input.percent' }] }, proved)).toContain('needs an integer');
    expect(errorsOf({ operation: 'applyCoupon', assumes: [{ on: 'input.percent', min: 5, max: 1 }] }, proved)).toContain('above max');
    expect(errorsOf({ operation: 'applyCoupon', assumes: [{ on: 'output.total', min: 0 }] }, proved)).toContain('assumes[0].on');
    // A rule with no Assumes: lines assumes nothing, so its tree's assumes are not read at all.
    expect(decodeRuleTree({ operation: 'applyCoupon', assumes: 'x' }, plain, shape)).toMatchObject({ ok: true, value: { tree: { assumes: [] } } });
  });

  test('every pattern kind', () => {
    const tagged = (pattern: SpecRule['pattern']): SpecRule => ({ ...plain, ...(pattern === undefined ? {} : { pattern }) });
    const split = { operation: 'splitBill', assumes: [] };
    expect(decodeRuleTree({ ...split, pattern: { kind: 'monotonic', in: 'input.total', on: 'output.share', direction: 'increasing' } }, tagged('monotonic'), rich).ok).toBe(true);
    expect(errorsOf({ ...split, pattern: { kind: 'monotonic', in: 'input.total', on: 'output.share', direction: 'up' } }, tagged('monotonic'), rich)).toContain('direction');
    expect(decodeRuleTree({ ...split, pattern: { kind: 'conservation', from: ['input.total'], to: ['output.share', 'output.remainder'] } }, tagged('conservation'), rich).ok).toBe(true);
    expect(errorsOf({ ...split, pattern: { kind: 'conservation', from: [], to: ['output.share'] } }, tagged('conservation'), rich)).toContain('needs "from"');
    expect(errorsOf({ ...split, pattern: { kind: 'conservation', from: ['input.nope'], to: ['output.share'] } }, tagged('conservation'), rich)).toContain('pattern.from[0]');
    expect(decodeRuleTree({ operation: 'suspend', assumes: [], pattern: { kind: 'idempotent' } }, tagged('idempotent'), rich).ok).toBe(true);
    expect(errorsOf({ ...split, pattern: { kind: 'idempotent' } }, tagged('idempotent'), rich)).toContain('only changes fields');
    expect(decodeRuleTree({ ...split, pattern: { kind: 'total' } }, tagged('total'), rich).ok).toBe(true);
    expect(errorsOf({ ...split, pattern: { kind: 'round-trip' } }, tagged('round-trip'), rich)).toContain('version 2');
  });

  test('encodes to plain JSON that decodes back to the same tree', () => {
    const tree: RuleTree = { rule: proved.id, operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'output.total', min: { kind: 'value', value: 0 } }, assumes: [{ on: 'input.percent', max: 100 }] };
    const decoded = decodeRuleTree(encodeRuleTree(tree), proved, shape);
    expect(decoded.ok && decoded.value.tree).toEqual(tree);
  });

  test('bounds keep the form the model writes, so cached trees and their hashes do not change', () => {
    const tree: RuleTree = {
      rule: proved.id,
      operation: 'applyCoupon',
      pattern: { kind: 'bounds', on: 'output.total', min: { kind: 'value', value: 0 }, max: { kind: 'ref', ref: 'input.cart.total' } },
      assumes: [],
    };
    const encoded = encodeRuleTree(tree);
    expect(isObject(encoded) ? encoded['pattern'] : undefined).toEqual({ kind: 'bounds', on: 'output.total', min: { value: 0 }, max: { ref: 'input.cart.total' } });
    const decoded = decodeRuleTree(encoded, proved, shape);
    expect(decoded.ok && decoded.value.tree).toEqual(tree);
    expect(encodeRuleTree({ rule: 'r', operation: 'applyCoupon', assumes: [] })).toEqual({ rule: 'r', operation: 'applyCoupon', assumes: [] });
  });
});

describe('restate', () => {
  const op = findOperation(shape, 'applyCoupon');
  test('reads a tree back in plain words, with money in dollars', () => {
    const tree: RuleTree = { rule: 'r', operation: 'applyCoupon', pattern: { kind: 'bounds', on: 'output.total', min: { kind: 'value', value: -150 }, max: { kind: 'ref', ref: 'input.cart.total' } }, assumes: [{ on: 'input.cart.total', min: 5 }] };
    expect(restate(tree, shape)).toBe("For any call to apply coupon where the cart's total before is at least 0.05, the total after is at least -1.50 and at most the cart's total before.");
    expect(restate({ rule: 'r', operation: 'applyCoupon', assumes: [] }, shape)).toBe("For any call to apply coupon, the rule's scenarios must pass.");
    expect(restate({ rule: 'r', operation: 'nope', assumes: [] }, shape)).toContain('unknown operation');
    if (op !== undefined) {
      expect(describeAssumption({ on: 'input.percent', min: 0, max: 100 }, shape, op)).toBe('the percent is at least 0 and at most 100');
      expect(describeAssumption({ on: 'input.unknown', max: 3 }, shape, op)).toBe('input.unknown is at most 3');
    }
  });
  test('every pattern reads as a sentence', () => {
    const base = { rule: 'r', operation: 'splitBill', assumes: [] };
    expect(restate({ ...base, pattern: { kind: 'monotonic', in: 'input.total', on: 'output.share', direction: 'increasing' } }, rich)).toBe('For any call to split bill, a larger total never gives a smaller resulting share.');
    expect(restate({ ...base, pattern: { kind: 'monotonic', in: 'input.total', on: 'output.share', direction: 'decreasing' } }, rich)).toContain('never gives a larger');
    expect(restate({ ...base, pattern: { kind: 'conservation', from: ['input.total'], to: ['output.share', 'output.remainder'] } }, rich)).toBe(
      'For any call to split bill, the resulting share plus the resulting remainder equals the total.',
    );
    expect(restate({ ...base, operation: 'suspend', pattern: { kind: 'idempotent' } }, rich)).toContain('a second time changes nothing more');
    expect(restate({ ...base, pattern: { kind: 'total' } }, rich)).toContain('never fails');
  });
});
