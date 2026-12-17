import { describe, expect, test } from 'bun:test';
import { tokenAuth } from '../src/auth.ts';

describe('tokenAuth', () => {
  const auth = tokenAuth('alice=tok-a, bob=tok-b ,ci=c=i');

  test('a matching bearer token names its subject', () => {
    expect(auth.authenticate('Bearer tok-a')).toEqual({ subject: 'alice' });
    expect(auth.authenticate('Bearer tok-b')).toEqual({ subject: 'bob' });
  });

  test('a token may contain "=" after the first one', () => {
    expect(auth.authenticate('Bearer c=i')).toEqual({ subject: 'ci' });
  });

  test('a token that matches nobody names nobody', () => {
    expect(auth.authenticate('Bearer tok-c')).toBeUndefined();
    expect(auth.authenticate('Bearer tok-a2')).toBeUndefined();
    expect(auth.authenticate('Bearer TOK-A')).toBeUndefined();
  });

  test('tokens of any length are compared without failing', () => {
    expect(auth.authenticate('Bearer x')).toBeUndefined();
    expect(auth.authenticate(`Bearer ${'y'.repeat(5_000)}`)).toBeUndefined();
  });

  test('a subject name is never accepted as a token', () => {
    expect(auth.authenticate('Bearer alice')).toBeUndefined();
  });

  test('no header names nobody', () => {
    expect(auth.authenticate(undefined)).toBeUndefined();
    expect(auth.authenticate('')).toBeUndefined();
  });

  test.each([['tok-a'], ['Basic tok-a'], ['Bearer'], ['Bearer '], ['Bearer  tok-a'], ['Bearer tok-a extra'], [' Bearer tok-a'], ['Bearer tok-a\n'], ['Token tok-a']])(
    'a malformed header %p names nobody',
    (header) => {
      expect(auth.authenticate(header)).toBeUndefined();
    },
  );
});

describe('tokenAuth settings', () => {
  test('with no setting, nobody is signed in', () => {
    expect(tokenAuth(undefined).authenticate('Bearer anything')).toBeUndefined();
    expect(tokenAuth('').authenticate('Bearer anything')).toBeUndefined();
  });

  test('pairs without a name or a token are ignored, the rest still work', () => {
    const auth = tokenAuth('=orphan,empty=,noequals,,  ,dave=tok-d');
    expect(auth.authenticate('Bearer orphan')).toBeUndefined();
    expect(auth.authenticate('Bearer noequals')).toBeUndefined();
    expect(auth.authenticate('Bearer ')).toBeUndefined();
    expect(auth.authenticate('Bearer tok-d')).toEqual({ subject: 'dave' });
  });

  test('a subject may hold several tokens', () => {
    const auth = tokenAuth('eve=one,eve=two');
    expect(auth.authenticate('Bearer one')).toEqual({ subject: 'eve' });
    expect(auth.authenticate('Bearer two')).toEqual({ subject: 'eve' });
  });
});
