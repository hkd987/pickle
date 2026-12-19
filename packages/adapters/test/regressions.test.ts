// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { afterAll, describe, expect, test } from 'bun:test';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Feature } from '@pickle/core';
import { generateApp, readShape } from '@pickle/core';
import { bunTestRunner, typescriptChecker } from '../src/index.ts';
import { plain } from '../src/basics.ts';
import { REPO, TESTKIT, errorOf, tempDirs } from './helpers.ts';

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
    // One check, so that a bun must start: with none, nothing runs and there is nothing to fail.
    const error = errorOf(await bunTestRunner({ testkit: TESTKIT, bun: '/no/such/bun' }).properties(appDir, ['test/checks/any.check.ts']));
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

describe('generated checks', () => {
  const dirs = tempDirs();
  afterAll(() => dirs.cleanup());

  // A function with no parameters was called through `(input) => f()`, so its check and
  // test/calls.ts declared a parameter they never read, and the type gate refused the template output.
  test('a library function with no parameters type-checks', async () => {
    const shape = readShape({ functions: { colours: { output: 'text[]' } } }).shape;
    if (shape === undefined) {
      throw new Error('the shape did not read');
    }
    const feature: Feature = {
      file: 'features/colours.feature',
      name: 'Colours',
      source: '',
      rules: [{ id: 'lists-colours', text: 'The colours are listed', assumes: [], level: 'standard', scenarios: [], feature: 'features/colours.feature', location: { file: 'features/colours.feature', line: 2 } }],
      scenarios: [],
      background: [],
    };
    const generated = generateApp({
      name: 'colours',
      kind: 'library',
      version: '0.0.0',
      shape,
      features: [feature],
      trees: [{ rule: 'lists-colours', operation: 'colours', assumes: [] }],
      bodies: [{ name: 'colours', body: "return ['red'];" }],
      steps: [{ feature: 'features/colours.feature', source: "import type { StepDefinition } from '@pickle/runtime';\n\nexport const steps: readonly StepDefinition[] = [];\n" }],
      examples: [],
      propertyRuns: 5,
      adapters: [],
      settings: [],
    });
    const appDir = join(await dirs.make(), 'app');
    for (const file of generated) {
      await mkdir(dirname(join(appDir, file.path)), { recursive: true });
      await writeFile(join(appDir, file.path), file.content, 'utf8');
    }
    await cp(join(REPO, 'packages', 'runtime', 'src'), join(appDir, 'lib', 'runtime'), { recursive: true });
    expect(generated.find((f) => f.path === 'test/calls.ts')?.content).toContain('call: () => colours(),');
    expect(await typescriptChecker({ typeRoots: [join(REPO, 'node_modules', '@types')] }).typeCheck(appDir)).toEqual([]);
  }, 30_000);
});
