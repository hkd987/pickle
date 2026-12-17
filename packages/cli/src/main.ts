import { resolve } from 'node:path';
import { noModel } from '@pickle/adapters';
import type { Problem } from '@pickle/core';
import type { BuildReport, Loaded } from '@pickle/compiler';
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

function where(p: Problem): string {
  return p.location === undefined ? '' : `${p.location.file}:${p.location.line}: `;
}

/** The build report in words, for the person who ran the build. */
export function summary(report: BuildReport): string {
  const lines: string[] = [];
  for (const p of report.problems) {
    lines.push(`${p.severity}: ${where(p)}${p.message}`);
  }
  for (const q of report.questions) {
    lines.push(`question about rule ${q.rule}: ${q.question}`);
  }
  if (report.rules.length > 0) {
    lines.push('', `${report.service} ${report.version}`);
  }
  for (const r of report.rules) {
    const mark = r.verdict === 'verified' ? 'ok  ' : r.verdict === 'failed' ? 'FAIL' : '--  ';
    const property = r.property === undefined ? '' : `, property ${r.property.status} (${r.property.runs} runs)`;
    const scenarios = r.scenarios.length === 0 ? '' : `, scenarios ${r.scenarios.filter((s) => s.status === 'passed').length}/${r.scenarios.length}`;
    lines.push(`  ${mark} ${r.id}${r.level === 'proved' ? ' [@prove]' : ''}${property}${scenarios}`);
    if (r.restated !== undefined) {
      lines.push(`       read as: ${r.restated}`);
    }
  }
  for (const f of report.failures) {
    lines.push(`  failure: ${f}`);
  }
  if (report.units.length > 0) {
    const counts = (kind: string): string => {
      const units = report.units.filter((u) => u.kind === kind);
      const by = (s: string): number => units.filter((u) => u.status === s).length;
      return `${units.length} (${by('reused')} reused, ${by('generated')} generated, ${by('repaired')} repaired, ${by('failed')} failed)`;
    };
    lines.push('', `rule trees ${counts('rule-tree')}; logic ${counts('logic')}; steps ${counts('steps')}`);
    lines.push(`gate rounds ${report.rounds}; model calls ${report.modelCalls} ($${report.costUsd.toFixed(4)}); template share ${(report.templateShare * 100).toFixed(1)}%`);
  }
  lines.push(report.ok ? 'build verified' : 'build failed');
  return `${lines.join('\n')}\n`;
}

/** What pickle check found, in words: each problem, then what was read and the verdict. */
export function checkSummary(loaded: Loaded): string {
  const lines = loaded.problems.map((p) => `${p.severity}: ${where(p)}${p.message}`);
  const project = loaded.project;
  if (project !== undefined) {
    const count = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? '' : 's'}`;
    const callables = project.config.kind === 'library' ? count(project.shape.functions.length, 'function') : count(project.shape.operations.length, 'operation');
    lines.push(`${project.config.name}: ${count(project.features.length, 'feature file')}, ${count(project.rules.length, 'rule')}, ${callables}`);
  }
  lines.push(project === undefined ? 'check failed' : 'check passed');
  return `${lines.join('\n')}\n`;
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
    io.out(checkSummary(loaded));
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
    io.out(summary(result.report));
    return result.report.ok ? 0 : 1;
  }
  io.err(`Unknown command "${command}".\n\n${USAGE}`);
  return 2;
}
