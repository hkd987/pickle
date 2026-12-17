import { resolve } from 'node:path';
import { noModel } from '@pickle/adapters';
import type { CheckOutcome } from '@pickle/core';
import { buildSummary, checkSummary } from '@pickle/core';
import type { Loaded } from '@pickle/compiler';
import { build, loadProject } from '@pickle/compiler';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';
import type { Env } from './wiring.ts';
import { modelProvider, realPorts } from './wiring.ts';

export interface CliIo {
  readonly argv: readonly string[];
  readonly env: Env;
  readonly cwd: string;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  /** Replaces the real ports, for tests. */
  readonly ports?: (model: ModelProvider, progress: (text: string) => void) => CompilerPorts;
}

const USAGE = `pickle: feature files and a shape file in, a verified service out.

Usage:
  pickle check [--dir <folder>]               Find every problem in pickle.json, the shape file and the
                                              feature files, without building or asking a model
  pickle build [--release] [--dir <folder>]   Build and verify the project
  pickle help                                 Show this help

A dev build asks the model for what is not in .pickle/cache; a release build (--release) asks no model.
Environment: PICKLE_MODEL_PROVIDER=claude-cli|anthropic|none (dev builds; default claude-cli).
`;

/** What pickle check found, as its summary needs it. */
function outcomeOf(loaded: Loaded): CheckOutcome {
  const project = loaded.project;
  if (project === undefined) {
    return { problems: loaded.problems };
  }
  const callables = project.config.kind === 'library' ? project.shape.functions.length : project.shape.operations.length;
  return {
    problems: loaded.problems,
    project: { name: project.config.name, kind: project.config.kind, features: project.features.length, rules: project.rules.length, callables },
  };
}

function option(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

/** Runs the CLI and returns its exit code. */
export async function runCli(io: CliIo): Promise<number> {
  const [command, ...rest] = io.argv;
  if (command === undefined || command === 'help' || command === '--help') {
    io.out(USAGE);
    return command === undefined ? 2 : 0;
  }
  if (command === 'check') {
    const root = resolve(io.cwd, option(rest, '--dir') ?? '.');
    const loaded = await loadProject(root, (io.ports ?? realPorts)(noModel, io.err));
    io.out(checkSummary(outcomeOf(loaded)));
    return loaded.project === undefined ? 1 : 0;
  }
  if (command === 'build') {
    const mode = rest.includes('--release') ? 'release' : 'dev';
    const root = resolve(io.cwd, option(rest, '--dir') ?? '.');
    const model = modelProvider(mode, io.env);
    if (typeof model === 'string') {
      io.err(`${model}\n`);
      return 2;
    }
    const ports = (io.ports ?? realPorts)(model, io.err);
    const result = await build(ports, root, mode);
    io.out(buildSummary(result.report));
    return result.report.ok ? 0 : 1;
  }
  io.err(`Unknown command "${command}".\n\n${USAGE}`);
  return 2;
}
