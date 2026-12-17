import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bunTestRunner } from '../src/index.ts';
import { errorOf, TESTKIT, tempDirs, valueOf } from './helpers.ts';

const temp = tempDirs();
const runner = bunTestRunner({ testkit: TESTKIT });
let appDir = '';

/** A property check in the generated form, with a plain `call` instead of an imported function. */
function checkSource(options: { readonly rule: string | number; readonly body: string; readonly examples?: string }): string {
  return [
    "import type { RuleCheck } from '@pickle/runtime';",
    '',
    'export const check: RuleCheck<{ readonly amount: number }, { readonly total: number }> = {',
    `  rule: ${JSON.stringify(options.rule)},`,
    "  text: 'Total is never negative',",
    "  operation: 'total',",
    '  seed: 42,',
    '  runs: 30,',
    "  input: { kind: 'object', fields: { amount: { kind: 'int', min: 0, max: 100 } } },",
    "  output: { kind: 'object', fields: { total: { kind: 'int' } } },",
    "  property: { kind: 'bounds', on: ['output', 'total'], min: { value: 0 } },",
    `  examples: [${options.examples ?? ''}],`,
    `  call(input) { ${options.body} },`,
    '};',
    '',
  ].join('\n');
}

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(appDir, path)), { recursive: true });
  await writeFile(join(appDir, path), content, 'utf8');
}

beforeAll(async () => {
  appDir = join(await temp.make(), 'app');
  await write('test/checks/total-never-negative.check.ts', checkSource({ rule: 'total-never-negative', body: 'return { total: input.amount };' }));
  await write('test/checks/total-at-least-zero.check.ts', checkSource({ rule: 'total-at-least-zero', body: 'return { total: input.amount - 50 };' }));
  await write('test/checks/known-bad.check.ts', checkSource({ rule: 'known-bad', body: 'return { total: input.amount - 1 };', examples: '{ amount: 0 }' }));
  await write('test/checks/broken-rule.check.ts', "throw new Error('the check cannot load');\n");
  await write('test/checks/numbered.check.ts', checkSource({ rule: 42, body: 'return { total: 0 };' }));
  await write('test/checks/endless.check.ts', checkSource({ rule: 'endless', body: 'for (;;) { /* spin */ }' }));
});

afterAll(() => temp.cleanup());

describe('bunTestRunner.properties', () => {
  test('reports a check that holds as passed, with its run count', async () => {
    const results = valueOf(await runner.properties(appDir, ['test/checks/total-never-negative.check.ts']));
    expect(results).toEqual([{ rule: 'total-never-negative', operation: 'total', status: 'passed', runs: 30 }]);
  }, 30_000);

  test('reports a check that fails with its counterexample and why', async () => {
    const [result] = valueOf(await runner.properties(appDir, ['test/checks/total-at-least-zero.check.ts']));
    expect(result?.rule).toBe('total-at-least-zero');
    expect(result?.status).toBe('failed');
    expect(result?.counterexample).toEqual({ amount: 0 });
    expect(result?.message).toContain('below the minimum 0');
  }, 30_000);

  test('replays stored counterexamples before generating any', async () => {
    const results = valueOf(await runner.properties(appDir, ['test/checks/known-bad.check.ts']));
    expect(results).toEqual([
      { rule: 'known-bad', operation: 'total', status: 'failed', runs: 0, counterexample: { amount: 0 }, message: 'output.total is -1, below the minimum 0' },
    ]);
  }, 30_000);

  test('reports a check file that fails to import as errored, named after the file', async () => {
    const results = valueOf(await runner.properties(appDir, ['test/checks/broken-rule.check.ts', 'test/checks/missing-rule.check.ts']));
    expect(results.map((r) => [r.rule, r.operation, r.status, r.runs])).toEqual([
      ['broken-rule', '', 'errored', 0],
      ['missing-rule', '', 'errored', 0],
    ]);
    expect(results[0]?.message).toBe('the check cannot load');
    expect(results[1]?.message).toContain('missing-rule.check.ts');
  }, 30_000);

  test('runs every check in order, and an empty list gives no results', async () => {
    const results = valueOf(await runner.properties(appDir, ['test/checks/broken-rule.check.ts', 'test/checks/total-never-negative.check.ts']));
    expect(results.map((r) => `${r.rule}:${r.status}`)).toEqual(['broken-rule:errored', 'total-never-negative:passed']);
    expect(valueOf(await runner.properties(appDir, []))).toEqual([]);
  }, 30_000);

  test('writes its harness and report next to the app folder', async () => {
    await runner.properties(appDir, ['test/checks/total-never-negative.check.ts']);
    const harness = join(dirname(appDir), 'harness');
    expect(await readFile(join(harness, 'properties.ts'), 'utf8')).toContain(JSON.stringify(join(appDir, 'test/checks/total-never-negative.check.ts')));
    const report: unknown = JSON.parse(await readFile(join(harness, 'properties.json'), 'utf8'));
    expect(report).toEqual([{ rule: 'total-never-negative', operation: 'total', status: 'passed', runs: 30 }]);
  }, 30_000);

  test('refuses a report it cannot decode', async () => {
    const error = errorOf(await runner.properties(appDir, ['test/checks/numbered.check.ts']));
    expect(error).toStartWith('A property result is malformed: ');
  }, 30_000);

  test('reports a harness that stops before reporting, with its exit code and standard error', async () => {
    const broken = bunTestRunner({ testkit: join(appDir, 'no-such-testkit.ts') });
    const error = errorOf(await broken.properties(appDir, ['test/checks/total-never-negative.check.ts']));
    expect(error).toStartWith('The properties run stopped before reporting (exit 1): ');
    expect(error).toContain('no-such-testkit.ts');
  }, 30_000);

  test('stops a run that passes its timeout', async () => {
    const quick = bunTestRunner({ testkit: TESTKIT, timeoutMs: 1_500 });
    const error = errorOf(await quick.properties(appDir, ['test/checks/endless.check.ts']));
    expect(error).toStartWith('The properties run stopped before reporting (exit ');
    expect(error).toContain('SIGTERM');
  }, 30_000);

  test('runs the harness with the bun it is given', async () => {
    const explicit = bunTestRunner({ testkit: TESTKIT, bun: process.execPath });
    const results = valueOf(await explicit.properties(appDir, ['test/checks/total-never-negative.check.ts']));
    expect(results.map((r) => r.status)).toEqual(['passed']);
  }, 30_000);
});
