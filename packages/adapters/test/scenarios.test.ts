import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bunTestRunner } from '../src/index.ts';
import { errorOf, TESTKIT, tempDirs, valueOf } from './helpers.ts';

const temp = tempDirs();
const runner = bunTestRunner({ testkit: TESTKIT });

/**
 * A hand-written stand-in for a generated app: the four modules the harness imports, a service that
 * answers GET /ping for the scenario runner's token, and step definitions over the World.
 */
const STUB_APP: Readonly<Record<string, string>> = {
  'lib/profile/index.ts': [
    'export function bindPorts(env: Record<string, string>) {',
    "  if (env.PICKLE_DATABASE !== ':memory:' || env.PICKLE_LOG !== 'silent') throw new Error('unexpected env');",
    '  return { token: env.PICKLE_API_TOKENS, store: { migrate: async (_tables: unknown) => {}, close: async () => {} } };',
    '}',
  ].join('\n'),
  'lib/runtime/index.ts': [
    'export function buildApp(_routes: unknown, ports: { token: string }) {',
    '  return {',
    '    handle: async (request: Request) => {',
    "      const signedIn = ports.token === 'tester=' + (request.headers.get('authorization') ?? '').replace('Bearer ', '');",
    "      if (!signedIn) return Response.json({ error: 'unauthorized' }, { status: 401 });",
    "      if (new URL(request.url).pathname === '/ping') return Response.json({ pong: true });",
    "      return Response.json({ error: 'not found' }, { status: 404 });",
    '    },',
    '  };',
    '}',
  ].join('\n'),
  'src/http/routes.ts': 'export function routes(_ports: unknown) {\n  return [];\n}\n',
  'src/schema.ts': 'export const tables = [];\n',
  'features/ping.feature': [
    'Feature: Ping',
    '',
    '  Scenario: The service answers',
    '    When I ping the service',
    '    Then the reply says pong',
    '',
    '  Scenario: The service answers with the wrong status',
    '    When I ping the service',
    '    Then the reply status is 201',
    '',
    '  Scenario: Nobody wrote this step',
    '    When I do something nobody defined',
    '',
  ].join('\n'),
  'test/steps/ping.steps.ts': [
    "import type { StepDefinition } from '@pickle/runtime';",
    'export const steps: readonly StepDefinition[] = [',
    "  { keyword: 'When', expression: 'I ping the service', run: async (world) => { await world.request('GET', '/ping'); } },",
    "  { keyword: 'Then', expression: 'the reply says pong', run: async (world) => { world.expectEqual(world.last().body, { pong: true }, 'the reply'); } },",
    "  { keyword: 'Then', expression: 'the reply status is {int}', run: async (world, args) => { world.expectStatus(world.last(), args.int(0)); } },",
    '];',
  ].join('\n'),
  'features/broken.feature': 'Feature: Broken\n  Scenario: Never runs\n    When I ping the service\n',
  'test/steps/broken.steps.ts': "export const steps = 'not a list';\n",
};

async function writeApp(appDir: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(appDir, path)), { recursive: true });
    await writeFile(join(appDir, path), content, 'utf8');
  }
}

let appDir = '';

beforeAll(async () => {
  appDir = join(await temp.make(), 'app');
  await writeApp(appDir, STUB_APP);
});

afterAll(() => temp.cleanup());

describe('bunTestRunner.scenarios', () => {
  test('runs each scenario against a fresh service and reports every verdict', async () => {
    const results = valueOf(await runner.scenarios(appDir, [{ feature: 'features/ping.feature', steps: 'test/steps/ping.steps.ts' }]));
    expect(results.map((r) => [r.scenario, r.line, r.status])).toEqual([
      ['The service answers', 3, 'passed'],
      ['The service answers with the wrong status', 7, 'failed'],
      ['Nobody wrote this step', 11, 'undefined'],
    ]);
    expect(results.every((r) => r.feature === 'features/ping.feature')).toBe(true);
    expect(results[1]?.step).toEqual({ keyword: 'Then', text: 'the reply status is 201', line: 9 });
    expect(results[2]?.step).toEqual({ keyword: 'When', text: 'I do something nobody defined', line: 12 });
  }, 30_000);

  test('reports a step module that does not export a list, ahead of the other verdicts', async () => {
    const results = valueOf(
      await runner.scenarios(appDir, [
        { feature: 'features/ping.feature', steps: 'test/steps/ping.steps.ts' },
        { feature: 'features/broken.feature', steps: 'test/steps/broken.steps.ts' },
      ]),
    );
    expect(results[0]).toEqual({
      feature: 'features/broken.feature',
      scenario: '(step definitions)',
      line: 0,
      status: 'errored',
      message: 'The module does not export `steps` as a list.',
    });
    expect(results.slice(1).map((r) => r.status)).toEqual(['passed', 'failed', 'undefined']);
  }, 30_000);

  test('reports a step module that cannot be imported', async () => {
    const [result, ...rest] = valueOf(await runner.scenarios(appDir, [{ feature: 'features/broken.feature', steps: 'test/steps/missing.steps.ts' }]));
    expect(rest).toEqual([]);
    expect(result?.scenario).toBe('(step definitions)');
    expect(result?.status).toBe('errored');
    expect(result?.message).toContain('missing.steps.ts');
  }, 30_000);

  test('an empty feature list gives no verdicts', async () => {
    expect(valueOf(await runner.scenarios(appDir, []))).toEqual([]);
  }, 30_000);

  test('returns an error, not a throw, for an app folder that is not an app', async () => {
    const empty = join(await temp.make(), 'app');
    await mkdir(empty, { recursive: true });
    const error = errorOf(await runner.scenarios(empty, [{ feature: 'features/ping.feature', steps: 'test/steps/ping.steps.ts' }]));
    expect(error).toStartWith('The scenarios run stopped before reporting (exit 1): ');
    expect(error).toContain('lib/profile/index.ts');
  }, 30_000);

  // A missing feature used to stop the whole run; now it is one errored entry and the rest still run.
  test('a missing feature file is one errored entry', async () => {
    const verdicts = valueOf(await runner.scenarios(appDir, [{ feature: 'features/gone.feature', steps: 'test/steps/ping.steps.ts' }]));
    expect(verdicts.map((v) => [v.feature, v.scenario, v.status])).toEqual([['features/gone.feature', '(feature file)', 'errored']]);
    expect(verdicts[0]?.message).toContain('gone.feature');
  }, 30_000);
});
