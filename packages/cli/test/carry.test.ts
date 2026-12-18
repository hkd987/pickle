// A dev build carries a body forward when only what it reads changed, and a release build never
// does (docs/adr/0011-carrying-bodies-forward.md). The model here is a script, so the test is
// deterministic: it answers once, and after the shape changes it refuses every request.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompilerPorts, ModelProvider, ModelRequest } from '@pickle/ports';
import type { CliIo } from '../src/index.ts';
import { realPorts, runCli } from '../src/index.ts';

const FEATURE = `Feature: Greetings
  A caller asks the service to greet them by name.

  @id:greeting-names-the-caller
  Rule: A greeting is "Hello, ", the caller's name and "!"

    Scenario: greeting a caller
      When a caller named "Ada" asks for a greeting
      Then the message is "Hello, Ada!"
`;

const SHAPE = `operations:
  greet:
    input:
      name: text
    output:
      message: text
`;

const ANSWERS: Readonly<Record<ModelRequest['purpose'], string>> = {
  'rule-tree': '```json\n{"operation": "greet", "assumes": []}\n```\n',
  logic: '```ts\nexport function greet(input: GreetInput): GreetOutput {\n  return { message: "Hello, " + input.name + "!" };\n}\n```\n',
  steps: [
    '```ts',
    "import type { StepDefinition } from '@pickle/runtime';",
    '',
    'export const steps: readonly StepDefinition[] = [',
    '  {',
    "    keyword: 'When',",
    "    expression: 'a caller named {string} asks for a greeting',",
    '    run: async (world, args) => {',
    "      await world.request('POST', '/operations/greet', { name: args.text(0) });",
    '    },',
    '  },',
    '  {',
    "    keyword: 'Then',",
    "    expression: 'the message is {string}',",
    '    run: async (world, args) => {',
    '      const reply = world.last();',
    '      world.expectStatus(reply, 200);',
    "      world.expectEqual(world.text(reply.body, 'message'), args.text(0), 'message');",
    '    },',
    '  },',
    '];',
    '```',
    '',
  ].join('\n'),
};

/** A model that answers from the script while it is on, and refuses once it is off. */
function scriptedModel(): { readonly provider: ModelProvider; readonly asked: string[]; on: boolean } {
  const state = {
    asked: [] as string[],
    on: true,
    provider: {
      name: 'script',
      complete: (request: ModelRequest) => {
        state.asked.push(`${request.purpose} ${request.unit}`);
        return Promise.resolve(state.on ? { ok: true as const, value: { text: ANSWERS[request.purpose], costMicroUsd: 0 } } : { ok: false as const, error: 'the script is off' });
      },
    },
  };
  return state;
}

let dir = '';
const model = scriptedModel();

/** Runs pickle in the scratch folder, with the script as the model of a dev build. */
async function pickle(argv: readonly string[]): Promise<{ readonly exit: number; readonly out: string }> {
  const out: string[] = [];
  const io: CliIo = {
    argv,
    env: { PICKLE_MODEL_PROVIDER: 'claude-cli' },
    cwd: dir,
    out: (text) => {
      out.push(text);
    },
    err: () => undefined,
    ports: (chosen: ModelProvider, progress: (text: string) => void): CompilerPorts => ({ ...realPorts(chosen, progress), model: chosen.name === 'none' ? chosen : model.provider }),
  };
  return { exit: await runCli(io), out: out.join('') };
}

interface UnitLine {
  readonly kind: string;
  readonly name: string;
  readonly status: string;
}

/** The units of the last build's report, each as its kind, name and status. */
async function units(): Promise<readonly UnitLine[]> {
  const report = JSON.parse(await readFile(join(dir, 'greeter', '.pickle', 'build', 'report.json'), 'utf8')) as { readonly units: readonly UnitLine[] };
  return report.units.map(({ kind, name, status }) => ({ kind, name, status }));
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pickle-carry-'));
  const project = join(dir, 'greeter');
  await mkdir(join(project, 'features'), { recursive: true });
  await writeFile(join(project, 'pickle.json'), JSON.stringify({ schemaVersion: 1, name: 'greeter' }));
  await writeFile(join(project, 'shape.yaml'), SHAPE);
  await writeFile(join(project, 'features', 'greetings.feature'), FEATURE);
});

afterAll(() => rm(dir, { recursive: true, force: true }));

describe('carrying a body forward', () => {
  test('a dev build asks the model for each unit once, and a release build then reuses them', async () => {
    const dev = await pickle(['build', '--dir', 'greeter']);
    expect(dev.out).toContain('build verified');
    expect(model.asked).toEqual(['rule-tree greeting-names-the-caller', 'logic greet', 'steps features/greetings.feature']);
    expect(await units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'generated' },
      { kind: 'logic', name: 'greet', status: 'generated' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'generated' },
    ]);
    expect((await pickle(['build', '--release', '--dir', 'greeter'])).exit).toBe(0);
  }, 120_000);

  test('after a change to what greet reads, a release build fails, since the cache has nothing under the new key', async () => {
    await writeFile(join(dir, 'greeter', 'shape.yaml'), `${SHAPE}\npublic: [greet]\n`);
    model.on = false;
    model.asked.length = 0;
    const release = await pickle(['build', '--release', '--dir', 'greeter']);
    expect(release.exit).toBe(1);
    expect(model.asked).toEqual([]);
    expect((await units()).find((unit) => unit.kind === 'logic')?.status).toBe('failed');
  }, 120_000);

  test('a dev build carries the body forward, asks the model nothing, and saves it under the new key', async () => {
    const dev = await pickle(['build', '--dir', 'greeter']);
    expect(dev.out).toContain('build verified');
    expect(model.asked).toEqual([]);
    expect(await units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'reused' },
      { kind: 'logic', name: 'greet', status: 'carried' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'carried' },
    ]);
    const release = await pickle(['build', '--release', '--dir', 'greeter']);
    expect(release.exit).toBe(0);
    expect(await units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'reused' },
      { kind: 'logic', name: 'greet', status: 'reused' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'reused' },
    ]);
  }, 120_000);
});
