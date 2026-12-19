import { afterAll, describe, expect, test } from 'bun:test';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bunTestRunner, typescriptChecker } from '../src/index.ts';
import { TESTKIT, tempDirs, valueOf } from './helpers.ts';

const temp = tempDirs();
afterAll(() => temp.cleanup());

/** A fresh app folder, alone in its build folder, so it has a memo of its own. */
async function newApp(files: Readonly<Record<string, string>>): Promise<string> {
  const appDir = join(await temp.make(), 'build', 'app');
  await writeFiles(appDir, files);
  return appDir;
}

async function writeFiles(appDir: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(appDir, path)), { recursive: true });
    await writeFile(join(appDir, path), content, 'utf8');
  }
}

/** The harness scripts the last runs wrote, by file name, after the harness folder was emptied. */
async function harnessScripts(appDir: string): Promise<readonly string[]> {
  const names = await readdir(join(dirname(appDir), 'harness')).catch(() => []);
  return names.filter((name) => name.endsWith('.ts')).sort();
}

async function clearHarness(appDir: string): Promise<void> {
  await rm(join(dirname(appDir), 'harness'), { recursive: true, force: true });
}

/** A property check of a function in src/logic, whose result must stay at or above zero. */
function check(rule: string, logic: string): string {
  return [
    "import type { RuleCheck } from '@pickle/runtime';",
    `import { ${logic} } from '../../src/logic/${logic}.ts';`,
    '',
    'export const check: RuleCheck<{ readonly amount: number }, { readonly total: number }> = {',
    `  rule: '${rule}',`,
    "  text: 'Total is never negative',",
    `  operation: '${logic}',`,
    '  seed: 7,',
    '  runs: 20,',
    "  input: { kind: 'object', fields: { amount: { kind: 'int', min: 0, max: 100 } } },",
    "  output: { kind: 'object', fields: { total: { kind: 'int' } } },",
    "  property: { kind: 'bounds', on: ['output', 'total'], min: { value: 0 } },",
    '  examples: [],',
    `  call: ${logic},`,
    '};',
    '',
  ].join('\n');
}

const logic = (name: string, body: string): string => `export function ${name}(input: { readonly amount: number }): { readonly total: number } {\n  ${body}\n}\n`;

const CHECKS = ['test/checks/first.check.ts', 'test/checks/second.check.ts'];

async function twoChecks(): Promise<string> {
  return newApp({
    'test/checks/first.check.ts': check('first', 'first'),
    'test/checks/second.check.ts': check('second', 'second'),
    'src/logic/first.ts': logic('first', 'return { total: input.amount };'),
    'src/logic/second.ts': logic('second', 'return { total: input.amount * 2 };'),
  });
}

describe('property checks kept between runs', () => {
  const runner = bunTestRunner({ testkit: TESTKIT });

  test('a second run of unchanged checks runs nothing and gives the same results', async () => {
    const appDir = await twoChecks();
    const first = valueOf(await runner.properties(appDir, CHECKS));
    expect(first.map((r) => r.status)).toEqual(['passed', 'passed']);
    await clearHarness(appDir);
    expect(valueOf(await runner.properties(appDir, CHECKS))).toEqual(first);
    expect(await harnessScripts(appDir)).toEqual([]);
  }, 60_000);

  test('a change to what one check imports runs that check alone', async () => {
    const appDir = await twoChecks();
    valueOf(await runner.properties(appDir, CHECKS));
    await writeFiles(appDir, { 'src/logic/second.ts': logic('second', 'return { total: input.amount * 3 };') });
    await clearHarness(appDir);
    const again = valueOf(await runner.properties(appDir, CHECKS));
    expect(again.map((r) => [r.rule, r.status])).toEqual([['first', 'passed'], ['second', 'passed']]);
    const ran = await Bun.file(join(dirname(appDir), 'harness', 'properties.ts')).text();
    expect(ran).toContain('second.check.ts');
    expect(ran).not.toContain('first.check.ts');
  }, 60_000);

  test('a check that failed runs again every time, and a fix is seen', async () => {
    const appDir = await twoChecks();
    await writeFiles(appDir, { 'src/logic/second.ts': logic('second', 'return { total: input.amount - 1 };') });
    expect(valueOf(await runner.properties(appDir, CHECKS)).map((r) => r.status)).toEqual(['passed', 'failed']);
    await clearHarness(appDir);
    expect(valueOf(await runner.properties(appDir, CHECKS)).map((r) => r.status)).toEqual(['passed', 'failed']);
    expect(await harnessScripts(appDir)).toEqual(['properties.ts']);
    await writeFiles(appDir, { 'src/logic/second.ts': logic('second', 'return { total: input.amount };') });
    expect(valueOf(await runner.properties(appDir, CHECKS)).map((r) => r.status)).toEqual(['passed', 'passed']);
  }, 60_000);

  test('with the memo off, every check runs every time', async () => {
    const appDir = await twoChecks();
    const fresh = bunTestRunner({ testkit: TESTKIT, memo: false });
    valueOf(await fresh.properties(appDir, CHECKS));
    await clearHarness(appDir);
    valueOf(await fresh.properties(appDir, CHECKS));
    expect(await harnessScripts(appDir)).not.toEqual([]);
  }, 60_000);

  test('checks split across processes report in the order asked, as one process does', async () => {
    const appDir = await newApp({
      'test/checks/first.check.ts': check('first', 'first'),
      'test/checks/second.check.ts': check('second', 'second'),
      'test/checks/third.check.ts': check('third', 'third'),
      'src/logic/first.ts': logic('first', 'return { total: input.amount };'),
      'src/logic/second.ts': logic('second', 'return { total: input.amount - 1 };'),
      'src/logic/third.ts': logic('third', 'return { total: 0 };'),
    });
    const checks = ['test/checks/third.check.ts', 'test/checks/first.check.ts', 'test/checks/second.check.ts'];
    const alone = valueOf(await bunTestRunner({ testkit: TESTKIT, memo: false, workers: 1 }).properties(appDir, checks));
    await clearHarness(appDir);
    const split = valueOf(await bunTestRunner({ testkit: TESTKIT, memo: false, workers: 2 }).properties(appDir, checks));
    expect(split).toEqual(alone);
    expect(split.map((r) => r.rule)).toEqual(['third', 'first', 'second']);
    expect(await harnessScripts(appDir)).toEqual(['properties-1.ts', 'properties-2.ts']);
  }, 60_000);
});

const TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'es2023', lib: ['es2023'], strict: true, noEmit: true, module: 'preserve', moduleResolution: 'bundler', allowImportingTsExtensions: true },
  include: ['src/**/*.ts'],
});

describe('a type check kept between runs', () => {
  test('a pass is not reused once a file outside the app that the program read has changed', async () => {
    const roots = await temp.make();
    await writeFiles(roots, { 'greeting/index.d.ts': 'declare const GREETING: string;\n' });
    const tsconfig = JSON.parse(TSCONFIG) as { readonly compilerOptions: object };
    const withGreeting = JSON.stringify({ ...tsconfig, compilerOptions: { ...tsconfig.compilerOptions, types: ['greeting'] } });
    const appDir = await newApp({ 'tsconfig.json': withGreeting, 'src/main.ts': 'export const text: string = GREETING;\n' });
    const checker = typescriptChecker({ typeRoots: [roots] });
    expect(await checker.typeCheck(appDir)).toEqual([]);
    expect(await checker.typeCheck(appDir)).toEqual([]);
    await writeFiles(roots, { 'greeting/index.d.ts': 'declare const GREETING: number;\n' });
    expect(await checker.typeCheck(appDir)).toEqual([{ file: 'src/main.ts', line: 1, message: "Type 'number' is not assignable to type 'string'." }]);
  }, 60_000);

  test('a pass is not reused once a file of the app has changed', async () => {
    const appDir = await newApp({ 'tsconfig.json': TSCONFIG, 'src/main.ts': 'export const n: number = 1;\n' });
    const checker = typescriptChecker({ typeRoots: [] });
    expect(await checker.typeCheck(appDir)).toEqual([]);
    await writeFiles(appDir, { 'src/main.ts': "export const n: number = '1';\n" });
    expect(await checker.typeCheck(appDir)).toEqual([{ file: 'src/main.ts', line: 1, message: "Type 'string' is not assignable to type 'number'." }]);
    await writeFiles(appDir, { 'src/extra.ts': 'export const m: number = 2;\n' });
    expect((await checker.typeCheck(appDir)).length).toBe(1);
  }, 60_000);
});

describe('an incremental type check', () => {
  const amount = "export type Amount = number;\nexport const a: Amount = 1;\n";
  const useAmount = "import { a } from './a.ts';\n\nexport const b: number = a;\n";

  /** Checks the app in a fresh process, which has only the build-info file to go on. */
  async function checkElsewhere(appDir: string): Promise<unknown> {
    const script = join(dirname(appDir), 'check.ts');
    const adapters = join(import.meta.dir, '..', 'src', 'index.ts');
    await writeFile(script, `import { typescriptChecker } from ${JSON.stringify(adapters)};\nconsole.log(JSON.stringify(await typescriptChecker({ typeRoots: [] }).typeCheck(${JSON.stringify(appDir)})));\n`, 'utf8');
    const child = Bun.spawn([process.execPath, script], { stdout: 'pipe', stderr: 'pipe' });
    const [out, exit] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    expect(exit).toBe(0);
    return JSON.parse(out) as unknown;
  }

  test('keeps TypeScript\'s state beside the memo, and a changed type still reaches the files that use it', async () => {
    const appDir = await newApp({ 'tsconfig.json': TSCONFIG, 'src/a.ts': amount, 'src/b.ts': useAmount });
    const checker = typescriptChecker({ typeRoots: [] });
    expect(await checker.typeCheck(appDir)).toEqual([]);
    expect(await Bun.file(join(dirname(appDir), 'gates', 'types.tsbuildinfo')).exists()).toBe(true);
    await writeFiles(appDir, { 'src/a.ts': "export type Amount = string;\nexport const a: Amount = '1';\n" });
    expect(await checker.typeCheck(appDir)).toEqual([{ file: 'src/b.ts', line: 3, message: "Type 'string' is not assignable to type 'number'." }]);
    await writeFiles(appDir, { 'src/a.ts': amount });
    expect(await checker.typeCheck(appDir)).toEqual([]);
  }, 60_000);

  test('an error in a file that did not change is still reported, here and in a fresh process', async () => {
    const appDir = await newApp({ 'tsconfig.json': TSCONFIG, 'src/a.ts': amount, 'src/b.ts': "export const b: number = 'one';\n" });
    const checker = typescriptChecker({ typeRoots: [] });
    const error = [{ file: 'src/b.ts', line: 1, message: "Type 'string' is not assignable to type 'number'." }];
    expect(await checker.typeCheck(appDir)).toEqual(error);
    await writeFiles(appDir, { 'src/a.ts': `// a comment\n${amount}` });
    expect(await checker.typeCheck(appDir)).toEqual(error);
    await writeFiles(appDir, { 'src/a.ts': `// another comment\n${amount}` });
    expect(await checkElsewhere(appDir)).toEqual(error);
    await writeFiles(appDir, { 'src/b.ts': useAmount });
    expect(await checkElsewhere(appDir)).toEqual([]);
  }, 60_000);

  test('an import of a file that is missing passes once the file is written, though the importing file did not change', async () => {
    const appDir = await newApp({ 'tsconfig.json': TSCONFIG, 'src/b.ts': useAmount });
    const checker = typescriptChecker({ typeRoots: [] });
    expect(await checker.typeCheck(appDir)).toEqual([{ file: 'src/b.ts', line: 1, message: "Cannot find module './a.ts' or its corresponding type declarations." }]);
    await writeFiles(appDir, { 'src/a.ts': amount });
    expect(await checker.typeCheck(appDir)).toEqual([]);
  }, 60_000);

  test('a damaged state file means every file is checked', async () => {
    const appDir = await newApp({ 'tsconfig.json': TSCONFIG, 'src/a.ts': amount, 'src/b.ts': useAmount });
    const checker = typescriptChecker({ typeRoots: [] });
    expect(await checker.typeCheck(appDir)).toEqual([]);
    const state = join(dirname(appDir), 'gates', 'types.tsbuildinfo');
    const kept = (await Bun.file(state).json()) as { readonly version: string };
    for (const damaged of ['not json', JSON.stringify({ version: kept.version, fileNames: 3, fileInfos: 'none' })]) {
      await writeFile(state, damaged, 'utf8');
      await writeFiles(appDir, { 'src/b.ts': `${useAmount}export const c: string = 1;\n` });
      expect(await checker.typeCheck(appDir)).toEqual([{ file: 'src/b.ts', line: 4, message: "Type 'number' is not assignable to type 'string'." }]);
      await writeFiles(appDir, { 'src/b.ts': useAmount });
      expect(await checker.typeCheck(appDir)).toEqual([]);
    }
  }, 60_000);
});

describe('lints kept between runs', () => {
  const clean = "import type { TotalInput } from '../types/index.ts';\n\nexport function total(input: TotalInput): number {\n  return input.amount;\n}\n";
  const impure = "export function total(): number {\n  return Date.now();\n}\n";

  test('a pass is kept, and only a pass, by the file and its content', async () => {
    const lintMemo = join(await temp.make(), 'gates', 'lint.json');
    const first = typescriptChecker({ typeRoots: [], lintMemo });
    expect(first.lintLogic('src/logic/total.ts', clean)).toEqual([]);
    expect(first.lintLogic('src/logic/now.ts', impure).length).toBeGreaterThan(0);
    await Bun.sleep(20);
    const keys = (await Bun.file(lintMemo).json()) as readonly string[];
    expect(keys.length).toBe(1);
    // A later build, with the same memo: the kept pass holds only for the same file and content.
    const later = typescriptChecker({ typeRoots: [], lintMemo });
    expect(later.lintLogic('src/logic/total.ts', clean)).toEqual([]);
    expect(later.lintLogic('src/logic/total.ts', impure).length).toBeGreaterThan(0);
    expect(later.lintLogic('src/logic/now.ts', impure).length).toBeGreaterThan(0);
    // Steps are linted by other rules, so a logic file's pass is not a pass for steps.
    expect(later.lintSteps('src/logic/total.ts', clean).length).toBeGreaterThan(0);
  });
});
