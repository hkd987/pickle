import { describe, expect, test } from 'bun:test';
import type { UiCall, UiField } from '../src/contract.ts';
import { callFn, failureLines, problemsByField } from '../src/reply.ts';
import { subjectOf, tabSession } from '../src/session.ts';
import { cents, fieldOf, isNumeric, isProse, labelOf, limitOf, listOf, money, plainWords, textOf, whole } from '../src/words.ts';

const call = (roles?: readonly string[]): UiCall => ({
  group: 'tasks',
  name: 'assign',
  method: 'POST',
  path: '/tasks/:id/assign',
  access: 'authenticated',
  summary: 'Operation assign on one Task.',
  ...(roles === undefined ? {} : { roles }),
  query: [],
  input: [{ name: 'member', type: { kind: 'link', entity: 'Member' } }],
  status: 200,
  reply: { kind: 'fields', fields: [] },
  reasons: ['projectArchived'],
});

describe('words', () => {
  test('labels and plain words come from camel case', () => {
    expect(labelOf('lateFee')).toBe('Late fee');
    expect(labelOf('id')).toBe('Id');
    expect(labelOf('')).toBe('');
    expect(plainWords('projectArchived')).toBe('project archived');
    expect(plainWords('LineItem')).toBe('line item');
  });

  test('money is written in whole units with two decimals', () => {
    expect(money(0)).toBe('0.00');
    expect(money(5)).toBe('0.05');
    expect(money(123_456)).toBe('1,234.56');
    expect(money(-1050)).toBe('-10.50');
  });

  test('cents are read from what a person types, and anything else is refused', () => {
    expect(cents('12.5')).toBe(1250);
    expect(cents(' 12.05 ')).toBe(1205);
    expect(cents('1,000')).toBe(100_000);
    expect(cents('-3')).toBe(-300);
    expect(cents('-0')).toBe(0);
    expect(cents('1.234')).toBeUndefined();
    expect(cents('abc')).toBeUndefined();
    expect(cents('')).toBeUndefined();
    expect(cents('99999999999999999999')).toBeUndefined();
  });

  test('whole numbers are read, and anything else is refused', () => {
    expect(whole('42')).toBe(42);
    expect(whole('-7')).toBe(-7);
    expect(whole('-0')).toBe(0);
    expect(whole('1,000')).toBe(1000);
    expect(whole('4.2')).toBeUndefined();
    expect(whole('')).toBeUndefined();
    expect(whole('12345678901234567890')).toBeUndefined();
  });

  test("a field's limit is its own, else its type's, as the runtime has them", () => {
    const field = (scalar: 'int' | 'money' | 'text', limit?: number): UiField => ({ name: 'x', type: { kind: 'scalar', scalar }, ...(limit === undefined ? {} : { limit }) });
    expect(limitOf(field('text'))).toBe(10_000);
    expect(limitOf(field('int'))).toBe(999_999_999_999_999);
    expect(limitOf(field('money'))).toBe(9_999_999_999_999);
    expect(limitOf(field('text', 20_000))).toBe(20_000);
    expect(isNumeric({ kind: 'scalar', scalar: 'money' })).toBe(true);
    expect(isNumeric({ kind: 'link', entity: 'Task' })).toBe(false);
  });

  test('JSON is read without reaching a prototype', () => {
    expect(listOf([1, 'a'])).toEqual([1, 'a']);
    expect(listOf({ length: 1 })).toEqual([]);
    expect(fieldOf({ a: 1 }, 'a')).toBe(1);
    expect(fieldOf({}, 'constructor')).toBeUndefined();
    expect(fieldOf(null, 'a')).toBeUndefined();
  });
});

describe('replies', () => {
  test("a client's function is found by group and name, and only a function counts", async () => {
    const client = { tasks: { list: () => Promise.resolve({ ok: true, status: 200, value: 1 }) }, notes: 3 };
    expect(await callFn(client, 'tasks', 'list')?.()).toEqual({ ok: true, status: 200, value: 1 });
    expect(callFn(client, 'tasks', 'toString')).toBeUndefined();
    expect(callFn(client, 'notes', 'list')).toBeUndefined();
    expect(callFn(client, 'gone', 'list')).toBeUndefined();
  });

  test('each refusal is put in words', () => {
    const no = (error: string, body: unknown, reason?: string): ReturnType<typeof failureLines> => failureLines({ ok: false, status: 422, error, body, ...(reason === undefined ? {} : { reason }) }, call(['lead']));
    expect(failureLines({ ok: true, status: 200, value: null }, call())).toEqual({ title: 'Done.', lines: [] });
    expect(no('unreachable', 'down')).toEqual({ title: 'The service could not be reached.', lines: ['down'] });
    expect(no('unauthenticated', {}).title).toBe('Sign in to do this.');
    expect(no('forbidden', {}).title).toBe('Only a lead may do this.');
    expect(failureLines({ ok: false, status: 403, error: 'forbidden', body: {} }, call()).title).toBe('You may not do this.');
    expect(no('not-found', {}).title).toBe('There is no such record.');
    expect(no('invalid-request', { problems: ['"title" must be text'] })).toEqual({ title: 'The service did not take what was sent.', lines: ['"title" must be text'] });
    expect(no('refused', {}, 'projectArchived').title).toBe('Refused: project archived.');
    expect(no('refused', {}).title).toBe('Refused: no reason given.');
    expect(no('transition-not-allowed', { from: 'done' }).title).toBe('That move is not allowed from done.');
    expect(no('precondition-failed', { unmet: ['a rule'] })).toEqual({ title: 'A rule does not allow this.', lines: ['a rule'] });
    expect(no('limit-reached', { message: 'At most 3.' })).toEqual({ title: 'Refused.', lines: ['At most 3.'] });
    expect(no('internal', {})).toEqual({ title: 'The service answered 422 internal.', lines: [] });
  });

  test("a refusal's problems are put beside the fields they name", () => {
    const byField = problemsByField({ ok: false, status: 400, error: 'invalid-request', body: { problems: ['"title" must be text', '"title" is too long', 'the body must be an object'] } }, ['title']);
    expect([...byField.fields]).toEqual([['title', '"title" must be text']]);
    expect(byField.rest).toEqual(['"title" is too long', 'the body must be an object']);
    const link = problemsByField({ ok: false, status: 422, error: 'link-not-found', body: { field: 'member', message: 'There is no Member 9.' } }, ['member']);
    expect([...link.fields]).toEqual([['member', 'There is no Member 9.']]);
    expect(problemsByField({ ok: true, status: 200, value: 1 }, ['x']).rest).toEqual([]);
  });
});

describe('sessions', () => {
  test('a token is kept for the tab under the service, and its subject is shown', () => {
    const kept = new Map<string, string>();
    const session = tabSession('shop', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) });
    expect(session.who()).toBeUndefined();
    const claims = btoa(JSON.stringify({ sub: 'ada' })).replaceAll('=', '');
    session.set(`h.${claims}.s`);
    expect(kept.get('pickle:shop:token')).toBe(`h.${claims}.s`);
    expect(session.token()).toBe(`h.${claims}.s`);
    expect(session.who()).toBe('ada');
    session.set('tok-bo');
    expect(session.who()).toBe('');
    session.set(undefined);
    expect(session.token()).toBeNull();
  });

  test('a token that names no subject shows none', () => {
    expect(subjectOf('a.!!!.c')).toBe('');
    expect(subjectOf(`a.${btoa(JSON.stringify({ sub: 7 }))}.c`)).toBe('');
    expect(subjectOf(`a.${btoa('null')}.c`)).toBe('');
  });
});

describe('isProse', () => {
  test('a field named for prose is drawn as several lines; any other is one, however long it may be', () => {
    expect(isProse('note')).toBe(true);
    expect(isProse('description')).toBe(true);
    expect(isProse('commentBody')).toBe(true);
    expect(isProse('name')).toBe(false);
    expect(isProse('email')).toBe(false);
    expect(isProse('title')).toBe(false);
  });
});

describe('textOf', () => {
  test('a text is shown as it is, a number or a truth in words, nothing as nothing, and anything else as JSON', () => {
    expect(textOf('Buy milk')).toBe('Buy milk');
    expect(textOf(42)).toBe('42');
    expect(textOf(false)).toBe('false');
    expect(textOf(undefined)).toBe('');
    expect(textOf(null)).toBe('null');
    expect(textOf({ a: [1] })).toBe('{"a":[1]}');
  });
});
