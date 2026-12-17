// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { afterAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { bunTestRunner, typescriptChecker } from '../src/index.ts';
import { plain } from '../src/basics.ts';
import { TESTKIT, errorOf, tempDirs } from './helpers.ts';

const checker = typescriptChecker({ typeRoots: [] });
const messages = (...lines: string[]): readonly string[] => checker.lintLogic('src/logic/x.ts', lines.join('\n')).map((d) => d.message);

describe('lintLogic closes the ways around it', () => {
  // Only import declarations were checked, so a re-export brought in any module.
  test.each([["export * from 'node:child_process';"], ["export { readFileSync } from 'node:fs';"]])('%s', (line) => {
    expect(messages(line)).toEqual([expect.stringContaining("found an export from 'node:")]);
  });

  test('a local export list is still allowed', () => {
    expect(messages('const a = 1;', 'export { a };')).toEqual([]);
  });

  // Only `Math.random` written with a dot was caught.
  test.each([["Math['random']();"], ['const { random } = Math; random();'], ['const m = Math; m.random();']])('%s', (line) => {
    expect(messages(line).some((m) => m.startsWith('Uses Math'))).toBe(true);
  });

  test('ordinary Math functions are fine', () => {
    expect(messages('const x = Math.floor(Math.max(1, 2) / 3);')).toEqual([]);
  });

  // The Function constructor was reachable from any function without naming a forbidden global.
  test.each([["(() => 0).constructor('return process')();"], ["(() => 0)['constructor']('return 1')();"], ['const p = ({}).__proto__;'], ['Reflect.ownKeys({});']])('%s', (line) => {
    expect(messages(line).length).toBeGreaterThan(0);
  });

  // A getter named like a global was reported as a use of that global.
  test('accessor and method names are not references', () => {
    expect(messages('const o = { get Date(): number { return 1; }, set Date(v: number) {} };', 'interface I { Date(): void }', 'enum E { Date }')).toEqual([]);
  });
});

describe('bunTestRunner', () => {
  const dirs = tempDirs();
  afterAll(() => dirs.cleanup());

  // Bun.spawn was outside any catch, so a missing bun rejected instead of returning an error.
  test('a bun that cannot start is an error result', async () => {
    const appDir = join(await dirs.make(), 'app');
    const error = errorOf(await bunTestRunner({ testkit: TESTKIT, bun: '/no/such/bun' }).properties(appDir, []));
    expect(error).toStartWith('The properties run could not start: ');
  });
});

describe('plain', () => {
  // Under Nx, FORCE_COLOR made the child colour its stderr, and the codes stopped trim() at the edges.
  test('drops terminal escape codes and surrounding space', () => {
    const esc = String.fromCharCode(27);
    expect(plain(`${esc}[31m  boom: not logged in  ${esc}[39m\n`)).toBe('boom: not logged in');
    expect(plain(`${esc}[?25l${esc}[2Kdone${esc}[0m`)).toBe('done');
    expect(plain('  as is  ')).toBe('as is');
  });
});
