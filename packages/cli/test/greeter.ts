// A one-rule service in a scratch folder, and a model that is a script, so a test of dev builds is
// deterministic and can see what the model was asked.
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

export const SHAPE = `operations:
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

export interface UnitLine {
  readonly kind: string;
  readonly name: string;
  readonly status: string;
}

export interface Greeter {
  readonly project: string;
  /** What the model was asked since this was last emptied, each as its model, purpose and unit. */
  readonly asked: string[];
  /** Whether the script answers; off, it refuses every request. */
  on: boolean;
  /** Another answer for a purpose, in place of the script's own. */
  readonly answers: Map<ModelRequest['purpose'], string>;
  /** Names the model the project's builds use. */
  uses(model: string): Promise<void>;
  /** Runs pickle beside the project, with the script as the model of a dev build. */
  pickle(argv: readonly string[]): Promise<{ readonly exit: number; readonly out: string }>;
  /** The units of the last build's report. */
  units(): Promise<readonly UnitLine[]>;
  /** The text of a cache entry, by its file without ".json". */
  entry(piece: string): Promise<string>;
  /** The model a cache entry says wrote it. */
  writer(piece: string): Promise<unknown>;
  cleanup(): Promise<void>;
}

/** The greeter, in a folder of its own named `greeter`, inside a scratch folder pickle runs in. */
export async function greeter(): Promise<Greeter> {
  const dir = await mkdtemp(join(tmpdir(), 'pickle-greeter-'));
  const project = join(dir, 'greeter');
  const settings = (model: string): Promise<void> => writeFile(join(project, 'pickle.json'), JSON.stringify({ schemaVersion: 1, name: 'greeter', build: { model, testModel: model } }));
  await mkdir(join(project, 'features'), { recursive: true });
  await settings('first-model');
  await writeFile(join(project, 'shape.yaml'), SHAPE);
  await writeFile(join(project, 'features', 'greetings.feature'), FEATURE);
  const state: Greeter = {
    project,
    asked: [],
    on: true,
    answers: new Map(),
    uses: settings,
    async pickle(argv) {
      const out: string[] = [];
      const provider: ModelProvider = {
        name: 'script',
        complete: (request) => {
          state.asked.push(`${request.model}: ${request.purpose} ${request.unit}`);
          return Promise.resolve(
            state.on
              ? { ok: true as const, value: { text: state.answers.get(request.purpose) ?? ANSWERS[request.purpose], costMicroUsd: 0 } }
              : { ok: false as const, error: 'the script is off' },
          );
        },
      };
      const io: CliIo = {
        argv,
        env: { PICKLE_MODEL_PROVIDER: 'claude-cli' },
        cwd: dir,
        out: (text) => {
          out.push(text);
        },
        err: () => undefined,
        ports: (chosen: ModelProvider, progress: (text: string) => void): CompilerPorts => ({ ...realPorts(chosen, progress), model: chosen.name === 'none' ? chosen : provider }),
      };
      return { exit: await runCli(io), out: out.join('') };
    },
    async units() {
      const report = JSON.parse(await readFile(join(project, '.pickle', 'build', 'report.json'), 'utf8')) as { readonly units: readonly UnitLine[] };
      return report.units.map(({ kind, name, status }) => ({ kind, name, status }));
    },
    entry: (piece) => readFile(join(project, '.pickle', 'cache', `${piece}.json`), 'utf8'),
    async writer(piece) {
      return (JSON.parse(await state.entry(piece)) as { readonly origin?: { readonly model?: unknown } }).origin?.model;
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
  return state;
}
