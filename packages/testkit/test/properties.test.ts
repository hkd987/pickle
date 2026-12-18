import { describe, expect, test } from 'bun:test';
import type { JsonValue, PropertySpec, ValueSpec } from '@pickle/runtime';
import { isFields, isJsonList } from '@pickle/runtime';
import { runCheck } from '../src/properties.ts';
import { fieldsOf, numberAt, ruleCheck } from './helpers.ts';

const priceAndDiscount: ValueSpec = {
  kind: 'object',
  fields: { price: { kind: 'money', min: 0, max: 10_000 }, discount: { kind: 'money', min: 0, max: 20_000 } },
};
const totalOnly: ValueSpec = { kind: 'object', fields: { total: { kind: 'money' } } };
const rawTotal = (input: JsonValue): JsonValue => ({ total: numberAt(input, 'price') - numberAt(input, 'discount') });
const clampedTotal = (input: JsonValue): JsonValue => ({ total: Math.max(0, numberAt(input, 'price') - numberAt(input, 'discount')) });

describe('bounds', () => {
  const nonNegative: PropertySpec = { kind: 'bounds', on: ['output', 'total'], min: { value: 0 } };

  test('passes when the output stays within the bound', () => {
    const verdict = runCheck(ruleCheck({ input: priceAndDiscount, output: totalOnly, property: nonNegative, call: clampedTotal }));
    expect(verdict).toEqual({ rule: 'R1', operation: 'checkout', status: 'passed', runs: 100 });
  });

  test('fails with a counterexample and names the field below the minimum', () => {
    const verdict = runCheck(ruleCheck({ input: priceAndDiscount, output: totalOnly, property: nonNegative, call: rawTotal }));
    expect(verdict.status).toBe('failed');
    expect(verdict.runs).toBeGreaterThan(0);
    const example = verdict.counterexample ?? null;
    const total = numberAt(example, 'price') - numberAt(example, 'discount');
    expect(total).toBeLessThan(0);
    expect(verdict.message).toBe(`output.total is ${total}, below the minimum 0`);
  });

  test('reads a bound from another path and reports a value above the maximum', () => {
    const atMostPrice: PropertySpec = { kind: 'bounds', on: ['output', 'total'], min: { value: 0 }, max: { ref: ['input', 'price'] } };
    const inflated = (input: JsonValue): JsonValue => ({ total: numberAt(input, 'price') + numberAt(input, 'discount') });
    expect(runCheck(ruleCheck({ input: priceAndDiscount, output: totalOnly, property: atMostPrice, call: clampedTotal })).status).toBe('passed');
    const verdict = runCheck(ruleCheck({ input: priceAndDiscount, output: totalOnly, property: atMostPrice, call: inflated }));
    const example = verdict.counterexample ?? null;
    expect(verdict.status).toBe('failed');
    expect(verdict.message).toBe(
      `output.total is ${numberAt(example, 'price') + numberAt(example, 'discount')}, above the maximum ${numberAt(example, 'price')}`,
    );
  });

  test('errors when the bounded path is not a number', () => {
    const missing: PropertySpec = { kind: 'bounds', on: ['output', 'nothing'], min: { value: 0 } };
    const verdict = runCheck(ruleCheck({ input: priceAndDiscount, output: totalOnly, property: missing, call: clampedTotal }));
    expect(verdict).toEqual({ rule: 'R1', operation: 'checkout', status: 'errored', runs: 0, message: 'output.nothing is not a number: null' });
  });
});

describe('monotonic', () => {
  const order: ValueSpec = { kind: 'object', fields: { quantity: { kind: 'int', min: 0, max: 100 }, unitPrice: { kind: 'money', min: 1, max: 1_000 } } };
  const lineTotal = (input: JsonValue): JsonValue => ({ total: numberAt(input, 'quantity') * numberAt(input, 'unitPrice') });
  const stockLeft = (input: JsonValue): JsonValue => ({ total: 100_000 - numberAt(input, 'quantity') * numberAt(input, 'unitPrice') });
  const rising: PropertySpec = { kind: 'monotonic', in: ['input', 'quantity'], on: ['output', 'total'], direction: 'increasing' };
  const falling: PropertySpec = { kind: 'monotonic', in: ['input', 'quantity'], on: ['output', 'total'], direction: 'decreasing' };
  const movedPattern = /^raising input\.quantity to (\d+) moved output\.total from (-?\d+) to (-?\d+)$/u;

  test('increasing passes for a rising output and keeps the raised value in range', () => {
    const quantities: number[] = [];
    const verdict = runCheck(
      ruleCheck({
        input: order,
        output: totalOnly,
        property: rising,
        call: (input) => {
          quantities.push(numberAt(input, 'quantity'));
          return lineTotal(input);
        },
      }),
    );
    expect(verdict.status).toBe('passed');
    expect(quantities).toHaveLength(200);
    expect(quantities.every((q) => q >= 0 && q <= 100)).toBe(true);
  });

  test('increasing fails for a falling output', () => {
    const verdict = runCheck(ruleCheck({ input: order, output: totalOnly, property: rising, call: stockLeft }));
    expect(verdict.status).toBe('failed');
    expect(verdict.message).toMatch(movedPattern);
    const sample = fieldsOf(verdict.counterexample);
    expect(sample['higher']).toBeGreaterThan(numberAt(sample['input'], 'quantity'));
  });

  test('decreasing passes for a falling output and fails for a rising one', () => {
    expect(runCheck(ruleCheck({ input: order, output: totalOnly, property: falling, call: stockLeft })).status).toBe('passed');
    const verdict = runCheck(ruleCheck({ input: order, output: totalOnly, property: falling, call: lineTotal }));
    expect(verdict.status).toBe('failed');
    const [, higher, low, high] = movedPattern.exec(verdict.message ?? '') ?? [];
    expect(Number(high)).toBeGreaterThan(Number(low));
    expect(fieldsOf(verdict.counterexample)['higher']).toBe(Number(higher));
  });

  test('works on a field with no declared range', () => {
    const open: ValueSpec = { kind: 'object', fields: { quantity: { kind: 'int' } } };
    const thousandths = (input: JsonValue): JsonValue => ({ total: Math.floor(numberAt(input, 'quantity') / 1000) });
    expect(runCheck(ruleCheck({ input: open, output: totalOnly, property: rising, call: thousandths })).status).toBe('passed');
  });

  test('reports a problem on the raised call', () => {
    const capped = (input: JsonValue): JsonValue => {
      if (numberAt(input, 'quantity') > 50) {
        throw new Error('too many');
      }
      return lineTotal(input);
    };
    const verdict = runCheck(ruleCheck({ input: order, output: totalOnly, property: rising, call: capped }));
    expect(verdict.status).toBe('failed');
    expect(verdict.message).toBe('the function threw: too many');
  });

  test('errors when the raised path is not in the input', () => {
    const missing: PropertySpec = { kind: 'monotonic', in: ['input', 'missing'], on: ['output', 'total'], direction: 'increasing' };
    const verdict = runCheck(ruleCheck({ input: order, output: totalOnly, property: missing, call: lineTotal }));
    expect(verdict.status).toBe('errored');
    expect(verdict.message).toBe('input.missing is not a number: null');
  });

  test('a stored example without a raised value is reported as malformed', () => {
    const constant = (): JsonValue => ({ total: 0 });
    for (const example of [{ input: { quantity: 1, unitPrice: 1 } }, 7]) {
      const verdict = runCheck(ruleCheck({ input: order, output: totalOnly, property: rising, call: constant, examples: [example] }));
      expect(verdict).toMatchObject({ status: 'failed', runs: 0, counterexample: example, message: 'internal: monotonic sample is malformed' });
    }
  });
});

describe('idempotent', () => {
  const cartInput: ValueSpec = {
    kind: 'object',
    fields: { cart: { kind: 'object', fields: { total: { kind: 'money', min: 0, max: 10_000 }, discounted: { kind: 'bool' } } } },
  };
  const cartOutput: ValueSpec = { kind: 'object', fields: { total: { kind: 'money' }, discounted: { kind: 'bool' } } };
  const once: PropertySpec = { kind: 'idempotent', entity: 'cart', changes: ['total', 'discounted'] };
  const cartOf = (input: JsonValue): { total: number; discounted: boolean } => {
    const cart = fieldsOf(input)['cart'];
    return { total: numberAt(cart, 'total'), discounted: fieldsOf(cart)['discounted'] === true };
  };

  test('passes when the second call sees the changed entity and changes nothing', () => {
    const discountOnce = (input: JsonValue): JsonValue => {
      const cart = cartOf(input);
      return cart.discounted ? { total: cart.total, discounted: true } : { total: cart.total - 100, discounted: true };
    };
    expect(runCheck(ruleCheck({ input: cartInput, output: cartOutput, property: once, call: discountOnce })).status).toBe('passed');
  });

  test('fails when the changed field moves again on the second call', () => {
    const discountAlways = (input: JsonValue): JsonValue => ({ total: cartOf(input).total - 100, discounted: true });
    const verdict = runCheck(ruleCheck({ input: cartInput, output: cartOutput, property: once, call: discountAlways }));
    expect(verdict.status).toBe('failed');
    const start = cartOf(verdict.counterexample ?? null).total;
    expect(verdict.message).toBe(`a second call changed total again: ${start - 100} then ${start - 200}`);
  });

  test('reports a problem on the second call', () => {
    const refuseTwice = (input: JsonValue): JsonValue => {
      const cart = cartOf(input);
      if (cart.discounted) {
        throw new Error('already discounted');
      }
      return { total: cart.total - 100, discounted: true };
    };
    const example = { cart: { total: 500, discounted: false } };
    const verdict = runCheck(ruleCheck({ input: cartInput, output: cartOutput, property: once, call: refuseTwice, examples: [example] }));
    expect(verdict).toMatchObject({ status: 'failed', runs: 0, counterexample: example, message: 'on the second call, the function threw: already discounted' });
  });
});

describe('conservation', () => {
  const accounts: ValueSpec = {
    kind: 'object',
    fields: { source: { kind: 'money', min: 0, max: 10_000 }, target: { kind: 'money', min: 0, max: 10_000 }, amount: { kind: 'money', min: 0, max: 10_000 } },
  };
  const balances: ValueSpec = { kind: 'object', fields: { source: { kind: 'money' }, target: { kind: 'money' } } };
  const conserved: PropertySpec = {
    kind: 'conservation',
    from: [
      ['input', 'source'],
      ['input', 'target'],
    ],
    to: [
      ['output', 'source'],
      ['output', 'target'],
    ],
  };

  test('passes when money only moves', () => {
    const transfer = (input: JsonValue): JsonValue => ({
      source: numberAt(input, 'source') - numberAt(input, 'amount'),
      target: numberAt(input, 'target') + numberAt(input, 'amount'),
    });
    expect(runCheck(ruleCheck({ input: accounts, output: balances, property: conserved, call: transfer })).status).toBe('passed');
  });

  test('fails when money leaks, naming both sides', () => {
    const leaky = (input: JsonValue): JsonValue => ({
      source: numberAt(input, 'source') - numberAt(input, 'amount'),
      target: numberAt(input, 'target') + numberAt(input, 'amount') - (numberAt(input, 'amount') > 500 ? 1 : 0),
    });
    const verdict = runCheck(ruleCheck({ input: accounts, output: balances, property: conserved, call: leaky }));
    expect(verdict.status).toBe('failed');
    const example = verdict.counterexample ?? null;
    const before = numberAt(example, 'source') + numberAt(example, 'target');
    expect(numberAt(example, 'amount')).toBeGreaterThan(500);
    expect(verdict.message).toBe(`output.source + output.target is ${before - 1}, but input.source + input.target is ${before}`);
  });
});

describe('total', () => {
  const amount: ValueSpec = { kind: 'object', fields: { amount: { kind: 'int', min: -100, max: 100 } } };

  test('passes when the function always answers', () => {
    const verdict = runCheck(ruleCheck({ input: amount, output: totalOnly, property: { kind: 'total' }, call: (input) => ({ total: numberAt(input, 'amount') }) }));
    expect(verdict.status).toBe('passed');
  });

  test('fails with "threw" when the function throws', () => {
    const picky = (input: JsonValue): JsonValue => {
      if (numberAt(input, 'amount') < 0) {
        throw new Error('negative amount');
      }
      return { total: numberAt(input, 'amount') };
    };
    const verdict = runCheck(ruleCheck({ input: amount, output: totalOnly, property: { kind: 'total' }, call: picky }));
    expect(verdict.status).toBe('failed');
    expect(verdict.message).toBe('the function threw: negative amount');
    expect(numberAt(verdict.counterexample, 'amount')).toBeLessThan(0);
  });
});

describe('lists', () => {
  test('generated lists have items of the item spec, at most eight', () => {
    const seen: number[] = [];
    const verdict = runCheck(
      ruleCheck({
        input: { kind: 'object', fields: { names: { kind: 'list', of: { kind: 'int', min: 0, max: 9 } } } },
        output: { kind: 'int' },
        property: { kind: 'total' },
        call: (input) => {
          const names = isFields(input) ? input['names'] : undefined;
          const list = isJsonList(names) ? names : [];
          seen.push(list.length);
          return list.reduce<number>((sum, n) => sum + (typeof n === 'number' ? n : 100), 0);
        },
      }),
    );
    expect(verdict.status).toBe('passed');
    expect(Math.max(...seen)).toBeLessThanOrEqual(8);
    expect(seen.some((n) => n === 0)).toBe(true);
    expect(seen.some((n) => n > 1)).toBe(true);
  });
});

describe('idempotent functions', () => {
  const name: ValueSpec = { kind: 'object', fields: { name: { kind: 'text' } } };
  const again: PropertySpec = { kind: 'idempotent-function', param: 'name' };
  const textOf = (input: JsonValue): string => {
    const value = isFields(input) ? input['name'] : undefined;
    return typeof value === 'string' ? value : '';
  };

  test('passes when feeding the result back in gives the same result', () => {
    const lower = (input: JsonValue): JsonValue => textOf(input).toLowerCase();
    expect(runCheck(ruleCheck({ input: name, output: { kind: 'text' }, property: again, call: lower })).status).toBe('passed');
  });

  test('fails with the second result when it differs', () => {
    const doubled = (input: JsonValue): JsonValue => `${textOf(input)}x`;
    const verdict = runCheck(ruleCheck({ input: name, output: { kind: 'text' }, property: again, call: doubled }));
    expect(verdict.status).toBe('failed');
    expect(verdict.counterexample).toEqual({ name: '' });
    expect(verdict.message).toBe('called again with name = "x", it returned "xx"');
  });

  test('a second call that breaks the output type is reported as such', () => {
    const breaksOnItsOwnOutput = (input: JsonValue): JsonValue => (textOf(input) === 'done' ? 7 : 'done');
    const verdict = runCheck(ruleCheck({ input: name, output: { kind: 'text' }, property: again, call: breaksOnItsOwnOutput }));
    expect(verdict.message).toBe('called again with name = "done", output must be text, got 7');
  });
});

describe('operations that refuse', () => {
  const balanceAndCost: ValueSpec = {
    kind: 'object',
    fields: { balance: { kind: 'int', min: 0, max: 1000 }, cost: { kind: 'int', min: 1, max: 1000 } },
  };
  const balanceOnly: ValueSpec = { kind: 'object', fields: { balance: { kind: 'int' } } };
  const neverNegative: PropertySpec = { kind: 'bounds', on: ['output', 'balance'], min: { value: 0 } };
  const redeem = (input: JsonValue): JsonValue => {
    const balance = numberAt(input, 'balance');
    const cost = numberAt(input, 'cost');
    return cost > balance ? { refused: 'notEnoughPoints' } : { balance: balance - cost };
  };

  test('checks the property only on calls that are not refused', () => {
    const verdict = runCheck(ruleCheck({ input: balanceAndCost, output: balanceOnly, property: neverNegative, call: redeem, refuses: ['notEnoughPoints'] }));
    expect(verdict).toEqual({ rule: 'R1', operation: 'checkout', status: 'passed', runs: 100 });
  });

  test('a refusal is a wrong output when the operation lists no reasons', () => {
    const verdict = runCheck(ruleCheck({ input: balanceAndCost, output: balanceOnly, property: neverNegative, call: redeem }));
    expect(verdict.status).toBe('failed');
    expect(numberAt(verdict.counterexample ?? null, 'cost')).toBeGreaterThan(numberAt(verdict.counterexample ?? null, 'balance'));
  });

  test('a reason the operation does not list fails, naming the reasons it lists', () => {
    const madeUp = (input: JsonValue): JsonValue => (numberAt(input, 'cost') > numberAt(input, 'balance') ? { refused: 'tooPoor' } : redeem(input));
    const example = { balance: 1, cost: 2 };
    const verdict = runCheck(
      ruleCheck({ input: balanceAndCost, output: balanceOnly, property: neverNegative, call: madeUp, refuses: ['notEnoughPoints', 'closed'], examples: [example] }),
    );
    expect(verdict).toMatchObject({ status: 'failed', counterexample: example, message: 'output.refused must be one of notEnoughPoints, closed, got "tooPoor"' });
  });

  test('a refusal carries nothing but its reason', () => {
    const chatty = (input: JsonValue): JsonValue => ({ refused: 'notEnoughPoints', balance: numberAt(input, 'balance') });
    const verdict = runCheck(ruleCheck({ input: balanceAndCost, output: balanceOnly, property: neverNegative, call: chatty, refuses: ['notEnoughPoints'] }));
    expect(verdict).toMatchObject({ status: 'failed', message: 'a refusal has unexpected fields: balance' });
  });

  test('a monotonic check skips a pair where the raised call refuses', () => {
    const rising: PropertySpec = { kind: 'monotonic', in: ['input', 'cost'], on: ['output', 'balance'], direction: 'decreasing' };
    const verdict = runCheck(ruleCheck({ input: balanceAndCost, output: balanceOnly, property: rising, call: redeem, refuses: ['notEnoughPoints'] }));
    expect(verdict.status).toBe('passed');
  });

  test('an idempotent check holds when the second call refuses', () => {
    const accountInput: ValueSpec = { kind: 'object', fields: { account: { kind: 'object', fields: { open: { kind: 'bool' } } } } };
    const closeOnce = (input: JsonValue): JsonValue => (fieldsOf(fieldsOf(input)['account'])['open'] === true ? { open: false } : { refused: 'alreadyClosed' });
    const once: PropertySpec = { kind: 'idempotent', entity: 'account', changes: ['open'] };
    const output: ValueSpec = { kind: 'object', fields: { open: { kind: 'bool' } } };
    const verdict = runCheck(ruleCheck({ input: accountInput, output, property: once, call: closeOnce, refuses: ['alreadyClosed'] }));
    expect(verdict.status).toBe('passed');
  });
});

describe('assumptions that bound one input by another', () => {
  // A late fee of 50 cents a day past the loan's days, which must stay within 1,000 cents: true only
  // while the days kept are at most the loan's days plus 20.
  const loan: ValueSpec = { kind: 'object', fields: { days: { kind: 'int', min: 1, max: 28 }, kept: { kind: 'int', min: 0, max: 100 } } };
  const fee = (input: JsonValue): JsonValue => ({ total: Math.max(0, numberAt(input, 'kept') - numberAt(input, 'days')) * 50 });
  const capped: PropertySpec = { kind: 'bounds', on: ['output', 'total'], max: { value: 1000 } };
  const within = (input: JsonValue): boolean => numberAt(input, 'kept') <= numberAt(input, 'days') + 20;

  test('a check fails on an input past the bound when the rule assumes nothing', () => {
    const verdict = runCheck(ruleCheck({ input: loan, output: totalOnly, property: capped, call: fee }));
    expect(verdict.status).toBe('failed');
    expect(within(verdict.counterexample ?? null)).toBe(false);
  });

  test('an input that does not meet the assumption is not tried, and a stored one is skipped', () => {
    const tried: JsonValue[] = [];
    const verdict = runCheck(
      ruleCheck({
        input: loan,
        output: totalOnly,
        property: capped,
        assumes: within,
        examples: [{ days: 1, kept: 90 }],
        call: (input) => {
          tried.push(input);
          return fee(input);
        },
      }),
    );
    expect(verdict.status).toBe('passed');
    expect(tried.length).toBeGreaterThan(0);
    expect(tried.every(within)).toBe(true);
  });

  test('a monotonic check raises an input only as far as the assumption allows', () => {
    const rising: PropertySpec = { kind: 'monotonic', in: ['input', 'kept'], on: ['output', 'total'], direction: 'increasing' };
    const tried: JsonValue[] = [];
    const wrapping = (input: JsonValue): JsonValue => {
      tried.push(input);
      return within(input) ? fee(input) : { total: 0 };
    };
    expect(runCheck(ruleCheck({ input: loan, output: totalOnly, property: rising, call: wrapping })).status).toBe('failed');
    tried.length = 0;
    expect(runCheck(ruleCheck({ input: loan, output: totalOnly, property: rising, call: wrapping, assumes: within })).status).toBe('passed');
    expect(tried.every(within)).toBe(true);
  });
});
