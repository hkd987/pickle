import { describe, expect, test } from 'bun:test';
import type { Hasher, ScenarioResult, SpecRule } from '../src/index.ts';
import {
  decodePropertyResults,
  decodeScenarioResults,
  findOperation,
  hashRecord,
  logicKey,
  logicPrompt,
  operationReads,
  readHashes,
  readsUnchanged,
  ruleHash,
  ruleOfScenario,
  ruleTreeKey,
  ruleTreePrompt,
  shapeHashes,
  stepsKey,
  stepsPrompt,
  templateShare,
  typesFile,
} from '../src/index.ts';
import { pilot, PILOT_SHAPE, RICH_SHAPE, ruleOf, shapeOf } from './fixtures.ts';

/** A readable stand-in for SHA-256: the hash is the text itself, shortened. */
const hash: Hasher = (text) => `h(${text.length}:${text.slice(0, 40)})`;
const { shape, rules, features, trees } = pilot();
const proved = ruleOf(rules, 'discount-never-negative');
const plain = ruleOf(rules, 'a-coupon-takes-its-percent-off-the-cart-total');

describe('cache keys', () => {
  test('a rule hash changes with what the rule says, not with where it is', () => {
    expect(ruleHash(proved, hash)).toBe(ruleHash({ ...proved, location: { file: 'x', line: 99 } }, hash));
    expect(ruleHash(proved, hash)).not.toBe(ruleHash({ ...proved, text: 'Something else' }, hash));
    // A doc string joins the hash of its step only when there is one, so other rules keep their hashes.
    const scenario = (docString: string | null): SpecRule => ({
      ...proved,
      scenarios: [{ name: 's', line: 4, examples: [], steps: [{ keyword: 'Given', text: 'a reply', line: 5, ...(docString === null ? {} : { docString }) }] }],
    });
    const withSteps = scenario(null);
    const withDoc = (docString: string): SpecRule => scenario(docString);
    expect(ruleHash(withDoc('one'), hash)).not.toBe(ruleHash(withSteps, hash));
    expect(ruleHash(withDoc('one'), hash)).not.toBe(ruleHash(withDoc('three'), hash));
    expect(ruleTreeKey(proved, 'm1', hash)).not.toBe(ruleTreeKey(proved, 'm2', hash));
  });

  test('operation reads cover the operation, its entity and its machines', () => {
    const op = findOperation(shape, 'applyCoupon');
    expect(op === undefined ? [] : operationReads(shape, op)).toEqual(['entity:Cart', 'machine:CartStatus', 'operation:applyCoupon']);
    const split = findOperation(shapeOf(RICH_SHAPE), 'splitBill');
    expect(split === undefined ? [] : operationReads(shapeOf(RICH_SHAPE), split)).toEqual(['operation:splitBill']);
  });

  test('reads are unchanged until a shape entry they read changes', () => {
    const before = shapeHashes(shape, hash);
    const reads = readHashes(['entity:Cart', 'operation:missing'], before);
    expect(reads['operation:missing']).toBe('missing');
    const cartOnly = readHashes(['entity:Cart'], before);
    expect(readsUnchanged(cartOnly, before)).toBe(true);
    const changed = shapeHashes(shapeOf({ ...PILOT_SHAPE, entities: { Cart: { total: 'money', status: 'CartStatus', note: 'text' } } }), hash);
    expect(readsUnchanged(cartOnly, changed)).toBe(false);
  });

  test('the logic key depends on the rules and trees, in any order', () => {
    const op = findOperation(shape, 'applyCoupon');
    if (op === undefined) {
      throw new Error('fixture');
    }
    const hashes = shapeHashes(shape, hash);
    const pairs = rules.flatMap((rule) => {
      const tree = trees.get(rule.id);
      return tree === undefined ? [] : [{ rule, tree }];
    });
    const key = logicKey(shape, op, pairs, hashes, 'model', hash);
    expect(logicKey(shape, op, [...pairs].reverse(), hashes, 'model', hash)).toBe(key);
    expect(logicKey(shape, op, pairs.slice(1), hashes, 'model', hash)).not.toBe(key);
    expect(logicKey(shape, op, pairs, hashes, 'other', hash)).not.toBe(key);
  });

  test('the steps key follows the feature text and the contract', () => {
    const [feature] = features;
    if (feature === undefined) {
      throw new Error('fixture');
    }
    expect(stepsKey(feature, 'c1', 'm', hash)).not.toBe(stepsKey(feature, 'c2', 'm', hash));
    expect(stepsKey(feature, 'c1', 'm', hash)).not.toBe(stepsKey({ ...feature, source: `${feature.source}\n` }, 'c1', 'm', hash));
  });

  test('template share and hash records', () => {
    const stats = { rulesTotal: 0, rulesRegenerated: 0, operationsTotal: 0, operationsRegenerated: 0, featuresTotal: 0, featuresRegenerated: 0, modelCalls: 0 };
    expect(templateShare({ ...stats, templateLines: 0, modelLines: 0 })).toBe(1);
    expect(templateShare({ ...stats, templateLines: 90, modelLines: 10 })).toBe(0.9);
    expect(Object.keys(hashRecord([['b', '2'], ['a', '1']]))).toEqual(['a', 'b']);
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
      expect(first === undefined ? undefined : ruleOfScenario(features, first)).toBe(plain);
      expect(second === undefined ? undefined : ruleOfScenario(features, second)).toBeUndefined();
    }
    const unknownFeature: ScenarioResult = { feature: 'nope', scenario: 's', line: 16, status: 'passed' };
    expect(ruleOfScenario(features, unknownFeature)).toBeUndefined();
    expect(decodeScenarioResults('x').ok).toBe(false);
    expect(decodeScenarioResults([null]).ok).toBe(false);
    expect(decodeScenarioResults([{ feature: 'f', scenario: 's', line: 1, status: 'maybe' }]).ok).toBe(false);
  });
});

describe('prompts', () => {
  test('the rule-tree prompt lists only real field paths and the tagged pattern', () => {
    const prompt = ruleTreePrompt(proved, shape);
    expect(prompt.user).toContain('Pattern tag: bounds');
    expect(prompt.user).toContain("input.cart.total (money): the cart's total before");
    expect(prompt.user).toContain("input.cart.status (CartStatus: one of 'open' | 'paid' | 'cancelled')");
    expect(prompt.user).toContain('"pattern": {"kind": "bounds"');
    expect(prompt.user).not.toContain('Your previous answer');
    expect(ruleTreePrompt(plain, shape).user).toContain('"pattern": null');
    const repaired = ruleTreePrompt(proved, shape, { previous: '{"bad": true}', failures: ['pattern.on is wrong'] });
    expect(repaired.user).toContain('Your previous answer failed the checks');
    expect(repaired.user).toContain('- pattern.on is wrong');
  });

  test('the logic prompt fixes the signature and lists every rule with its restatement', () => {
    const op = findOperation(shape, 'applyCoupon');
    const tree = trees.get(proved.id);
    if (op === undefined || tree === undefined) {
      throw new Error('fixture');
    }
    const prompt = logicPrompt({ operation: op, shape, types: typesFile(shape), rules: [{ rule: proved, tree }] });
    expect(prompt.user).toContain('export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {');
    expect(prompt.user).toContain('1. discount-never-negative: A discount never makes the cart total negative and never raises it');
    expect(prompt.user).toContain("Checked as: For any call to apply coupon where the cart's total before is at least 0.00");
    expect(prompt.user).toContain('exactly these fields: total');
    expect(prompt.user).toContain('export type ApplyCouponInput');
    expect(logicPrompt({ operation: op, shape, types: '', rules: [] }, { previous: 'return 1;', failures: ['line 1: bad'] }).user).toContain('Your previous body failed');
  });

  test('the steps prompt shows the feature and the surface, never the logic', () => {
    const [feature] = features;
    if (feature === undefined) {
      throw new Error('fixture');
    }
    const prompt = stepsPrompt({ feature, contract: '# surface', api: 'export interface World {}' });
    expect(prompt.user).toContain('Feature: Cart discounts');
    expect(prompt.user).toContain('# surface');
    expect(prompt.user).toContain('export interface World {}');
    expect(prompt.user).not.toContain('applyCoupon(input');
    expect(stepsPrompt({ feature, contract: '', api: '' }, { previous: 'x', failures: ['undefined step'] }).user).toContain('Your previous module failed');
  });
});
