// The committed cache, over a file system held in memory: what setting an entry aside hides, and
// what putting it back restores.
import { beforeEach, describe, expect, test } from 'bun:test';
import type { CacheStore } from '../src/cache.ts';
import { cacheStore } from '../src/cache.ts';
import { fakes } from './fakes.ts';

const DIR = '/work/.pickle/cache';
const GREET = 'logic/greet.json';
const PART = 'logic/part.json';
/** Written with spacing pickle would not use, so a restored file can be told from a rewritten one. */
const OLD = '{"body":  "old"}';

let files: Map<string, string>;
let cache: CacheStore;

beforeEach(() => {
  const f = fakes(new Map([[`${DIR}/${GREET}`, OLD], [`${DIR}/${PART}`, '{"body": "part"}']]));
  files = f.files;
  cache = cacheStore(DIR, f.ports);
});

describe('an entry set aside', () => {
  test('is neither read nor listed, and its file is not touched', async () => {
    await cache.setAside(GREET);
    expect(await cache.read(GREET)).toBeUndefined();
    expect(await cache.files()).toEqual([PART]);
    expect(await cache.read(PART)).toEqual({ body: 'part' });
    expect(files.get(`${DIR}/${GREET}`)).toBe(OLD);
  });

  test('is read again once it is written', async () => {
    await cache.setAside(GREET);
    await cache.write(GREET, { body: 'new' });
    expect(await cache.read(GREET)).toEqual({ body: 'new' });
    expect(await cache.files()).toEqual([GREET, PART]);
  });

  test('gets back exactly what it held, even after it was written and set aside again', async () => {
    await cache.setAside(GREET);
    await cache.write(GREET, { body: 'new' });
    await cache.setAside(GREET);
    await cache.putBack();
    expect(files.get(`${DIR}/${GREET}`)).toBe(OLD);
    expect(await cache.read(GREET)).toEqual({ body: 'old' });
  });

  test('that no file holds is not made by putting it back', async () => {
    await cache.setAside('logic/none.json');
    await cache.putBack();
    expect(await cache.files()).toEqual([GREET, PART]);
  });
});

test('putting back changes nothing that was not set aside', async () => {
  await cache.write(PART, { body: 'newer' });
  await cache.putBack();
  expect(await cache.read(PART)).toEqual({ body: 'newer' });
});
