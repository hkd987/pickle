import { describe, expect, test } from 'bun:test';
import { isFields, isJsonList } from '../src/json.ts';
import {
  MAX_TEXT,
  canTransition,
  flag,
  isWhole,
  isWithin,
  onlyKeys,
  readBool,
  readEnum,
  readFlag,
  readId,
  INT_LIMIT,
  MONEY_LIMIT,
  isInt,
  isMoney,
  readInt,
  readMoney,
  readObject,
  readText,
  rowId,
  PAGE_LIMIT,
  nextAfter,
  readList,
} from '../src/read.ts';

describe('json guards', () => {
  test('isFields accepts plain objects only', () => {
    expect(isFields({ a: 1 })).toBe(true);
    expect(isFields({})).toBe(true);
    expect(isFields([1, 2])).toBe(false);
    expect(isFields(null)).toBe(false);
    expect(isFields(undefined)).toBe(false);
    expect(isFields('text')).toBe(false);
    expect(isFields(3)).toBe(false);
  });

  test('isJsonList accepts arrays only', () => {
    expect(isJsonList([])).toBe(true);
    expect(isJsonList([1, 'a'])).toBe(true);
    expect(isJsonList({ 0: 1 })).toBe(false);
    expect(isJsonList(undefined)).toBe(false);
  });
});

describe('readObject', () => {
  test('returns an object unchanged', () => {
    const problems: string[] = [];
    const value = { name: 'x' };
    expect(readObject(value, problems)).toBe(value);
    expect(problems).toEqual([]);
  });

  test.each([[undefined], [null], [[1]], ['text'], [7], [true]])('reports a non-object %p', (value) => {
    const problems: string[] = [];
    expect(readObject(value, problems)).toEqual({});
    expect(problems).toEqual(['The request must be an object of named values.']);
  });
});

describe('onlyKeys', () => {
  test('accepts known keys and missing ones', () => {
    const problems: string[] = [];
    onlyKeys({ a: 1 }, ['a', 'b'], problems);
    expect(problems).toEqual([]);
  });

  test('reports every unknown key with the allowed list', () => {
    const problems: string[] = [];
    onlyKeys({ a: 1, nmae: 'x', extra: true }, ['a', 'name'], problems);
    expect(problems).toEqual(['"nmae" is not a field here; expected only: a, name.', '"extra" is not a field here; expected only: a, name.']);
  });

  test('says none when no key is allowed', () => {
    const problems: string[] = [];
    onlyKeys({ x: 1 }, [], problems);
    expect(problems).toEqual(['"x" is not a field here; expected only: none.']);
  });
});

describe('readMoney and readInt', () => {
  const moneyProblem = `"amount" must be a whole number of cents, at most ${MONEY_LIMIT} either way from zero.`;
  const intProblem = `"n" must be a whole number, at most ${INT_LIMIT} either way from zero.`;

  test('accept whole numbers up to their limit, including zero and negatives', () => {
    const problems: string[] = [];
    const source = { a: 0, b: -250, c: MONEY_LIMIT, d: -INT_LIMIT };
    expect(readMoney(source, 'a', problems)).toBe(0);
    expect(readMoney(source, 'b', problems)).toBe(-250);
    expect(readMoney(source, 'c', problems)).toBe(MONEY_LIMIT);
    expect(readInt(source, 'd', problems)).toBe(-INT_LIMIT);
    expect(problems).toEqual([]);
  });

  test.each([[12.5], [MONEY_LIMIT + 1], [-MONEY_LIMIT - 1], [Number.MAX_SAFE_INTEGER + 1], ['100'], [null], [true], [undefined], [[1]]])('readMoney rejects %p', (value) => {
    const problems: string[] = [];
    expect(readMoney({ amount: value }, 'amount', problems)).toBeUndefined();
    expect(problems).toEqual([moneyProblem]);
  });

  test('readInt rejects fractions, text and numbers beyond its limit, with its own message', () => {
    const problems: string[] = [];
    expect(readInt({ n: 1.5 }, 'n', problems)).toBeUndefined();
    expect(readInt({ n: '2' }, 'n', problems)).toBeUndefined();
    expect(readInt({ n: INT_LIMIT + 1 }, 'n', problems)).toBeUndefined();
    expect(problems).toEqual([intProblem, intProblem, intProblem]);
  });

  test('a field with a limit of its own reads past its type\'s limit, up to its own', () => {
    const problems: string[] = [];
    const wide = Number.MAX_SAFE_INTEGER;
    expect(readMoney({ a: wide }, 'a', problems, wide)).toBe(wide);
    expect(readMoney({ a: -MONEY_LIMIT - 1 }, 'a', problems, wide)).toBe(-MONEY_LIMIT - 1);
    expect(readInt({ n: INT_LIMIT + 1 }, 'n', problems, wide)).toBe(INT_LIMIT + 1);
    expect(problems).toEqual([]);
    expect(readMoney({ a: 2 ** 53 }, 'a', problems, wide)).toBeUndefined();
    expect(readInt({ n: 2 * INT_LIMIT + 1 }, 'n', problems, 2 * INT_LIMIT)).toBeUndefined();
    expect(readMoney({ a: 0.5 }, 'a', problems, wide)).toBeUndefined();
    expect(problems).toEqual([
      `"a" must be a whole number of cents, at most ${wide} either way from zero.`,
      `"n" must be a whole number, at most ${2 * INT_LIMIT} either way from zero.`,
      `"a" must be a whole number of cents, at most ${wide} either way from zero.`,
    ]);
  });

  test('a field with a limit below its type\'s refuses what its type would take, past its own', () => {
    const problems: string[] = [];
    expect(readInt({ n: -32767 }, 'n', problems, 32767)).toBe(-32767);
    expect(readText({ t: 'x'.repeat(80) }, 't', problems, 80)).toBe('x'.repeat(80));
    expect(problems).toEqual([]);
    expect(readInt({ n: 32768 }, 'n', problems, 32767)).toBeUndefined();
    expect(readMoney({ a: -2147483648 }, 'a', problems, 2147483647)).toBeUndefined();
    expect(readText({ t: 'x'.repeat(81) }, 't', problems, 80)).toBeUndefined();
    expect(problems).toEqual([
      '"n" must be a whole number, at most 32767 either way from zero.',
      '"a" must be a whole number of cents, at most 2147483647 either way from zero.',
      '"t" must be text of at most 80 characters.',
    ]);
  });

  test('isWithin holds for whole numbers JavaScript holds exactly, no further from zero than the limit', () => {
    expect([0, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER].every((v) => isWithin(v, Number.MAX_SAFE_INTEGER))).toBe(true);
    expect([2 ** 53, 0.5, Number.NaN, '1', null, 11].some((v) => isWithin(v, 10))).toBe(false);
  });

  test('isMoney and isInt hold for exactly the values the readers accept', () => {
    expect([MONEY_LIMIT, -MONEY_LIMIT, 0].every(isMoney)).toBe(true);
    expect([MONEY_LIMIT + 1, 0.5, Number.NaN, '1'].some(isMoney)).toBe(false);
    expect([INT_LIMIT, -INT_LIMIT, MONEY_LIMIT + 1].every(isInt)).toBe(true);
    expect([INT_LIMIT + 1, Number.POSITIVE_INFINITY, null].some(isInt)).toBe(false);
  });

  test('a missing key is a problem', () => {
    const problems: string[] = [];
    expect(readInt({}, 'n', problems)).toBeUndefined();
    expect(problems).toHaveLength(1);
  });
});

describe('readText', () => {
  test('accepts empty text and text of exactly the limit', () => {
    const problems: string[] = [];
    const longest = 'x'.repeat(MAX_TEXT);
    expect(readText({ t: '' }, 't', problems)).toBe('');
    expect(readText({ t: longest }, 't', problems)).toBe(longest);
    expect(problems).toEqual([]);
  });

  test('rejects text one character over the limit', () => {
    const problems: string[] = [];
    expect(readText({ t: 'x'.repeat(MAX_TEXT + 1) }, 't', problems)).toBeUndefined();
    expect(problems).toEqual([`"t" must be text of at most ${MAX_TEXT} characters.`]);
  });

  test('a field with a limit of its own takes text up to that limit, and nothing longer', () => {
    const problems: string[] = [];
    const long = 'x'.repeat(MAX_TEXT + 1);
    expect(readText({ t: long }, 't', problems, 20_000)).toBe(long);
    expect(readText({ t: 'x'.repeat(20_001) }, 't', problems, 20_000)).toBeUndefined();
    expect(problems).toEqual(['"t" must be text of at most 20000 characters.']);
  });

  test.each([[1], [null], [undefined], [{ a: 'b' }], [['a']]])('rejects non-text %p', (value) => {
    const problems: string[] = [];
    expect(readText({ t: value }, 't', problems)).toBeUndefined();
    expect(problems).toHaveLength(1);
  });
});

describe('readBool and readFlag', () => {
  test('readBool reads true and false only', () => {
    const problems: string[] = [];
    expect(readBool({ b: true }, 'b', problems)).toBe(true);
    expect(readBool({ b: false }, 'b', problems)).toBe(false);
    expect(readBool({ b: 1 }, 'b', problems)).toBeUndefined();
    expect(readBool({ b: 'true' }, 'b', problems)).toBeUndefined();
    expect(problems).toEqual(['"b" must be true or false.', '"b" must be true or false.']);
  });

  test('readFlag reads stored 0 and 1 only', () => {
    const problems: string[] = [];
    expect(readFlag({ f: 1 }, 'f', problems)).toBe(true);
    expect(readFlag({ f: 0 }, 'f', problems)).toBe(false);
    expect(readFlag({ f: 2 }, 'f', problems)).toBeUndefined();
    expect(readFlag({ f: true }, 'f', problems)).toBeUndefined();
    expect(readFlag({ f: null }, 'f', problems)).toBeUndefined();
    expect(problems).toEqual(['"f" must be stored as 0 or 1.', '"f" must be stored as 0 or 1.', '"f" must be stored as 0 or 1.']);
  });

  test('flag stores booleans as 0 and 1, the inverse of readFlag', () => {
    expect(flag(true)).toBe(1);
    expect(flag(false)).toBe(0);
    expect(readFlag({ f: flag(true) }, 'f', [])).toBe(true);
  });
});

describe('readEnum', () => {
  const states = ['open', 'paid'] as const;

  test('returns a declared value', () => {
    const problems: string[] = [];
    expect(readEnum({ s: 'paid' }, 's', states, problems)).toBe('paid');
    expect(problems).toEqual([]);
  });

  test.each([['Paid'], ['closed'], [1], [undefined]])('rejects %p and lists the values', (value) => {
    const problems: string[] = [];
    expect(readEnum({ s: value }, 's', states, problems)).toBeUndefined();
    expect(problems).toEqual(['"s" must be one of: open, paid.']);
  });
});

describe('readId', () => {
  test.each([
    ['1', 1],
    ['42', 42],
    ['999999999999999', 999_999_999_999_999],
  ])('accepts %p', (text, id) => {
    const problems: string[] = [];
    expect(readId({ id: text }, problems)).toBe(id);
    expect(problems).toEqual([]);
  });

  test.each([['0'], ['01'], ['-1'], ['1.5'], ['1e3'], [' 1'], ['1 '], ['abc'], [''], ['1000000000000000'], ['0x10']])('rejects %p', (text) => {
    const problems: string[] = [];
    expect(readId({ id: text }, problems)).toBeUndefined();
    expect(problems).toEqual(['The record id must be a positive whole number.']);
  });

  test('rejects a missing id parameter', () => {
    const problems: string[] = [];
    expect(readId({ other: '5' }, problems)).toBeUndefined();
    expect(problems).toHaveLength(1);
  });

  test('every accepted id is a safe integer', () => {
    expect(Number.isSafeInteger(readId({ id: '9'.repeat(15) }, []))).toBe(true);
  });
});

describe('rowId', () => {
  test('reads a positive whole id', () => {
    expect(rowId({ id: 7, name: 'x' })).toBe(7);
  });

  test.each([[{ id: 0 }], [{ id: -1 }], [{ id: 1.5 }], [{ id: '7' }], [{ id: null }], [{}]])('is undefined for %p', (row) => {
    expect(rowId(row)).toBeUndefined();
  });
});

describe('readList', () => {
  test('with no parameters asks for the first page of every record', () => {
    const problems: string[] = [];
    expect(readList({}, ['project'], problems)).toEqual({ limit: PAGE_LIMIT, after: 0, where: {} });
    expect(problems).toEqual([]);
  });

  test('reads limit, after and each filter given', () => {
    const problems: string[] = [];
    expect(readList({ limit: '2', after: '40', project: '3' }, ['project', 'owner'], problems)).toEqual({ limit: 2, after: 40, where: { project: 3 } });
    expect(readList({ limit: '100', after: '0', owner: '999999999999999' }, ['project', 'owner'], problems)).toEqual({ limit: 100, after: 0, where: { owner: 999_999_999_999_999 } });
    expect(problems).toEqual([]);
  });

  test.each([['0'], ['101'], ['-1'], ['1.5'], ['1e1'], ['01'], [' 5'], [''], ['ten']])('refuses the limit %p', (limit) => {
    const problems: string[] = [];
    expect(readList({ limit }, [], problems)).toBeUndefined();
    expect(problems).toEqual(['"limit" must be a whole number from 1 to 100.']);
  });

  test.each([['-1'], ['00'], ['1000000000000000'], ['2.0'], ['']])('refuses the after %p', (after) => {
    const problems: string[] = [];
    expect(readList({ after }, [], problems)).toBeUndefined();
    expect(problems).toEqual(['"after" must be a whole number from 0 to 999999999999999.']);
  });

  test('refuses a filter that is not an id', () => {
    const problems: string[] = [];
    expect(readList({ project: '0' }, ['project'], problems)).toBeUndefined();
    expect(problems).toEqual(['"project" must be a whole number from 1 to 999999999999999.']);
  });

  test('refuses a name that is neither paging nor a filter, so a misspelt filter never lists everything', () => {
    const problems: string[] = [];
    expect(readList({ projet: '3', limit: '2' }, ['project'], problems)).toBeUndefined();
    expect(problems).toEqual(['"projet" is not a query parameter here; expected only: limit, after, project.']);
  });

  test('reports every problem at once, after any already found', () => {
    const problems = ['earlier'];
    expect(readList({ limit: '0', after: 'x', nope: '1' }, [], problems)).toBeUndefined();
    expect(problems).toEqual([
      'earlier',
      '"nope" is not a query parameter here; expected only: limit, after.',
      '"limit" must be a whole number from 1 to 100.',
      '"after" must be a whole number from 0 to 999999999999999.',
    ]);
  });

  test("reads only the query's own names: a filter named like a built-in property is absent until given", () => {
    const problems: string[] = [];
    expect(readList({}, ['constructor', 'toString'], problems)).toEqual({ limit: PAGE_LIMIT, after: 0, where: {} });
    expect(readList(Object.fromEntries([['constructor', '4']]), ['constructor'], problems)).toEqual({ limit: PAGE_LIMIT, after: 0, where: { constructor: 4 } });
    expect(problems).toEqual([]);
  });
});

describe('nextAfter', () => {
  const rows = [{ id: 4 }, { id: 9 }, { id: 12 }];

  test('is the id of the last row on the page when more rows were read than the limit', () => {
    expect(nextAfter(rows, 2)).toBe(9);
    expect(nextAfter(rows, 1)).toBe(4);
  });

  test('is null when the page is the last', () => {
    expect(nextAfter(rows, 3)).toBeNull();
    expect(nextAfter(rows, 100)).toBeNull();
    expect(nextAfter([], 1)).toBeNull();
  });
});

describe('canTransition', () => {
  const transitions = [
    ['open', 'paid'],
    ['paid', 'refunded'],
  ] as const;

  test('allows a declared transition', () => {
    expect(canTransition(transitions, 'open', 'paid')).toBe(true);
    expect(canTransition(transitions, 'paid', 'refunded')).toBe(true);
  });

  test('refuses reversed, skipped, self and unknown transitions', () => {
    expect(canTransition(transitions, 'paid', 'open')).toBe(false);
    expect(canTransition(transitions, 'open', 'refunded')).toBe(false);
    expect(canTransition(transitions, 'open', 'open')).toBe(false);
    expect(canTransition(transitions, 'void', 'paid')).toBe(false);
  });

  test('refuses everything when there are no transitions', () => {
    expect(canTransition([], 'open', 'paid')).toBe(false);
  });
});

describe('isWhole', () => {
  test('is true for safe integers only', () => {
    expect(isWhole(0)).toBe(true);
    expect(isWhole(-3)).toBe(true);
    expect(isWhole(0.5)).toBe(false);
    expect(isWhole(Number.NaN)).toBe(false);
    expect(isWhole(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isWhole(2 ** 53)).toBe(false);
  });
});
