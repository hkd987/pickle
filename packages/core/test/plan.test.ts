import { describe, expect, test } from 'bun:test';
import type { ScenarioResult, Shape, SpecRule, UnitHash } from '../src/index.ts';
import {
  canonicalJson,
  decodePropertyResults,
  decodeScenarioResults,
  logicKeyInput,
  logicPrompt,
  operationReads,
  readHashes,
  ruleFingerprint,
  ruleOfScenario,
  ruleTreeKeyInput,
  ruleTreePrompt,
  shapeUnits,
  stepsKeyInput,
  stepsPrompt,
  typesText,
} from '../src/index.ts';
import { findOperation, pilot, PILOT_SHAPE, RICH_SHAPE, ruleOf, shapeOf } from './fixtures.ts';

/** A readable stand-in for the hash port: the hash of a value is its canonical text. */
const hashed = (value: Parameters<typeof canonicalJson>[0]): string => canonicalJson(value);
const fingerprint = (rule: SpecRule): string => hashed(ruleFingerprint(rule));
const shapeHashes = (s: Shape): UnitHash[] => shapeUnits(s).map(({ id, unit }) => ({ unit: id, hash: hashed(unit) }));
const { shape, rules, features, trees } = pilot();
const proved = ruleOf(rules, 'discount-never-negative');
const plain = ruleOf(rules, 'a-coupon-takes-its-percent-off-the-cart-total');

describe('cache keys', () => {
  test('a rule fingerprint changes with what the rule says, not with where it is', () => {
    expect(fingerprint(proved)).toBe(fingerprint({ ...proved, location: { file: 'x', line: 99 } }));
    expect(fingerprint(proved)).not.toBe(fingerprint({ ...proved, text: 'Something else' }));
    // A doc string joins the fingerprint of its step only when there is one, so other rules keep their hashes.
    const scenario = (docString: string | null): SpecRule => ({
      ...proved,
      scenarios: [{ name: 's', line: 4, examples: [], steps: [{ keyword: 'Given', text: 'a reply', line: 5, ...(docString === null ? {} : { docString }) }] }],
    });
    const withSteps = scenario(null);
    const withDoc = (docString: string): SpecRule => scenario(docString);
    expect(fingerprint(withDoc('one'))).not.toBe(fingerprint(withSteps));
    expect(fingerprint(withDoc('one'))).not.toBe(fingerprint(withDoc('three')));
    expect(hashed(ruleTreeKeyInput(fingerprint(proved), 'm1'))).not.toBe(hashed(ruleTreeKeyInput(fingerprint(proved), 'm2')));
  });

  test('operation reads cover the operation, its entity and its machines', () => {
    const op = findOperation(shape, 'applyCoupon');
    expect(op === undefined ? [] : operationReads(shape, op)).toEqual(['entity:Cart', 'machine:CartStatus', 'operation:applyCoupon']);
    const split = findOperation(shapeOf(RICH_SHAPE), 'splitBill');
    expect(split === undefined ? [] : operationReads(shapeOf(RICH_SHAPE), split)).toEqual(['operation:splitBill']);
  });

  test('read hashes change when a shape entry they read changes, and an entry with no hash reads as missing', () => {
    const before = shapeHashes(shape);
    const cart = before.find((h) => h.unit === 'entity:Cart')?.hash;
    expect(readHashes(['entity:Cart', 'operation:missing'], before)).toEqual({ 'entity:Cart': cart ?? '', 'operation:missing': 'missing' });
    const changed = shapeHashes(shapeOf({ ...PILOT_SHAPE, entities: { Cart: { total: 'money', status: 'CartStatus', note: 'text' } } }));
    expect(readHashes(['entity:Cart'], changed)).not.toEqual(readHashes(['entity:Cart'], before));
    expect(readHashes(['machine:CartStatus'], changed)).toEqual(readHashes(['machine:CartStatus'], before));
  });

  test('the logic key depends on the rules and trees, in any order', () => {
    const op = findOperation(shape, 'applyCoupon');
    if (op === undefined) {
      throw new Error('fixture');
    }
    const hashes = shapeHashes(shape);
    const pairs = rules.flatMap((rule) => {
      const tree = trees.get(rule.id);
      return tree === undefined ? [] : [{ id: rule.id, hash: fingerprint(rule), tree }];
    });
    const key = hashed(logicKeyInput(shape, op, pairs, hashes, 'model'));
    expect(hashed(logicKeyInput(shape, op, [...pairs].reverse(), hashes, 'model'))).toBe(key);
    expect(hashed(logicKeyInput(shape, op, pairs.slice(1), hashes, 'model'))).not.toBe(key);
    expect(hashed(logicKeyInput(shape, op, pairs, hashes, 'other'))).not.toBe(key);
  });

  test('the steps key follows the feature text and the contract', () => {
    const [feature] = features;
    if (feature === undefined) {
      throw new Error('fixture');
    }
    expect(hashed(stepsKeyInput(feature.source, 'c1', 'm'))).not.toBe(hashed(stepsKeyInput(feature.source, 'c2', 'm')));
    expect(hashed(stepsKeyInput(feature.source, 'c1', 'm'))).not.toBe(hashed(stepsKeyInput(`${feature.source}\n`, 'c1', 'm')));
  });
});

describe('gate reports', () => {
  test('property results decode, and malformed ones are refused', () => {
    expect(decodePropertyResults([{ rule: 'r', operation: 'o', status: 'failed', runs: 3, counterexample: { a: 1 }, message: 'm' }])).toEqual({
      ok: true,
      value: [{ rule: 'r', operation: 'o', status: 'failed', runs: 3, counterexample: { a: 1 }, message: 'm' }],
    });
    expect(decodePropertyResults({}).ok).toBe(false);
    expect(decodePropertyResults([1]).ok).toBe(false);
    expect(decodePropertyResults([{ rule: 'r', operation: 'o', status: 'weird', runs: 1 }]).ok).toBe(false);
  });

  test('scenario results decode and find their rule by line', () => {
    const decoded = decodeScenarioResults([
      { feature: 'features/discounts.feature', scenario: 'ten percent off', line: 16, status: 'failed', step: { keyword: 'Then', text: 't', line: 19 }, message: 'no' },
      { feature: 'features/discounts.feature', scenario: 'x', line: 1, status: 'passed', step: { broken: true } },
    ]);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      const [first, second] = decoded.value;
      expect(first?.step).toEqual({ keyword: 'Then', text: 't', line: 19 });
      expect(second?.step).toBeUndefined();
      expect(first === undefined ? [] : ruleOfScenario(features, first)).toEqual([plain]);
      expect(second === undefined ? [] : ruleOfScenario(features, second)).toEqual([]);
    }
    const unknownFeature: ScenarioResult = { feature: 'nope', scenario: 's', line: 16, status: 'passed' };
    expect(ruleOfScenario(features, unknownFeature)).toEqual([]);
    expect(decodeScenarioResults('x').ok).toBe(false);
    expect(decodeScenarioResults([null]).ok).toBe(false);
    expect(decodeScenarioResults([{ feature: 'f', scenario: 's', line: 1, status: 'maybe' }]).ok).toBe(false);
  });
});

describe('prompts', () => {
  test('the rule-tree prompt lists only real field paths and the tagged pattern', () => {
    const prompt = ruleTreePrompt({ rule: proved, shape });
    expect(prompt.user).toContain('Pattern tag: bounds');
    expect(prompt.user).toContain("input.cart.total (money): the cart's total before");
    expect(prompt.user).toContain("input.cart.status (CartStatus: one of 'open' | 'paid' | 'cancelled')");
    expect(prompt.user).toContain('"pattern": {"kind": "bounds"');
    expect(prompt.user).not.toContain('Your previous answer');
    expect(ruleTreePrompt({ rule: plain, shape }).user).toContain('"pattern": null');
    const repaired = ruleTreePrompt({ rule: proved, shape, repair: { previous: '{"bad": true}', failures: ['pattern.on is wrong'] } });
    expect(repaired.user).toContain('Your previous answer failed the checks');
    expect(repaired.user).toContain('- pattern.on is wrong');
  });

  test('the logic prompt fixes the signature and lists every rule with its restatement', () => {
    const op = findOperation(shape, 'applyCoupon');
    const tree = trees.get(proved.id);
    if (op === undefined || tree === undefined) {
      throw new Error('fixture');
    }
    const prompt = logicPrompt({ operation: op, shape, types: typesText(shape), rules: [{ rule: proved, tree }], helpers: [] });
    expect(prompt.user).toContain('export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {');
    expect(prompt.user).toContain('1. discount-never-negative: A discount never makes the cart total negative and never raises it');
    expect(prompt.user).toContain("Checked as: For any call to apply coupon where the cart's total before is at least 0.00");
    expect(prompt.user).toContain('exactly these fields: total');
    expect(prompt.user).toContain('export type ApplyCouponInput');
    expect(logicPrompt({ operation: op, shape, types: '', rules: [], helpers: [], repair: { previous: 'return 1;', failures: ['line 1: bad'] } }).user).toContain('Your previous body failed');
  });

  test('the steps prompt shows the feature and the surface, never the logic', () => {
    const [feature] = features;
    if (feature === undefined) {
      throw new Error('fixture');
    }
    const prompt = stepsPrompt({ kind: 'service', feature, contract: '# surface', api: 'export interface World {}' });
    expect(prompt.user).toContain('Feature: Cart discounts');
    expect(prompt.user).toContain('# surface');
    expect(prompt.user).toContain('export interface World {}');
    expect(prompt.user).not.toContain('applyCoupon(input');
    expect(stepsPrompt({ kind: 'service', feature, contract: '', api: '', repair: { previous: 'x', failures: ['undefined step'] } }).user).toContain('Your previous module failed');
  });
});
