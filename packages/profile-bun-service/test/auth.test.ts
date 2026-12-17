import { describe, expect, test } from 'bun:test';
import { tokenAuth } from '../src/auth.ts';

describe('tokenAuth', () => {
  const auth = tokenAuth('alice=tok-a, bob=tok-b ,ci=c=i');

  test('a matching bearer token names its subject', async () => {
    expect(await auth.authenticate('Bearer tok-a')).toEqual({ subject: 'alice' });
    expect(await auth.authenticate('Bearer tok-b')).toEqual({ subject: 'bob' });
  });

  test('a token may contain "=" after the first one', async () => {
    expect(await auth.authenticate('Bearer c=i')).toEqual({ subject: 'ci' });
  });

  test('a token that matches nobody names nobody', async () => {
    expect(await auth.authenticate('Bearer tok-c')).toBeUndefined();
    expect(await auth.authenticate('Bearer tok-a2')).toBeUndefined();
    expect(await auth.authenticate('Bearer TOK-A')).toBeUndefined();
  });

  test('tokens of any length are compared without failing', async () => {
    expect(await auth.authenticate('Bearer x')).toBeUndefined();
    expect(await auth.authenticate(`Bearer ${'y'.repeat(5_000)}`)).toBeUndefined();
  });

  test('a subject name is never accepted as a token', async () => {
    expect(await auth.authenticate('Bearer alice')).toBeUndefined();
  });

  test('no header names nobody', async () => {
    expect(await auth.authenticate(undefined)).toBeUndefined();
    expect(await auth.authenticate('')).toBeUndefined();
  });

  test.each([['tok-a'], ['Basic tok-a'], ['Bearer'], ['Bearer '], ['Bearer  tok-a'], ['Bearer tok-a extra'], [' Bearer tok-a'], ['Bearer tok-a\n'], ['Token tok-a']])(
    'a malformed header %p names nobody',
    async (header) => {
      expect(await auth.authenticate(header)).toBeUndefined();
    },
  );
});

describe('tokenAuth settings', () => {
  test('with no setting, nobody is signed in', async () => {
    expect(await tokenAuth(undefined).authenticate('Bearer anything')).toBeUndefined();
    expect(await tokenAuth('').authenticate('Bearer anything')).toBeUndefined();
  });

  test('pairs without a name or a token are ignored, the rest still work', async () => {
    const auth = tokenAuth('=orphan,empty=,noequals,,  ,dave=tok-d');
    expect(await auth.authenticate('Bearer orphan')).toBeUndefined();
    expect(await auth.authenticate('Bearer noequals')).toBeUndefined();
    expect(await auth.authenticate('Bearer ')).toBeUndefined();
    expect(await auth.authenticate('Bearer tok-d')).toEqual({ subject: 'dave' });
  });

  test('a subject may hold several tokens', async () => {
    const auth = tokenAuth('eve=one,eve=two');
    expect(await auth.authenticate('Bearer one')).toEqual({ subject: 'eve' });
    expect(await auth.authenticate('Bearer two')).toEqual({ subject: 'eve' });
  });
});
