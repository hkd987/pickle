import { resolve } from 'node:path';
import { noModel } from '@pickle/adapters';
import type { CommandBinding, CommandCall } from '@pickle/core';
import { runCommandLine } from '@pickle/core';
import { openSession, sessionPorts } from '@pickle/compiler';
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

/**
 * Binds the ports for one call of pickle's command line. Everything else about the command line,
 * its commands, help, mistakes and what each command does, pickle builds from spec/pickle into
 * @pickle/core. What stays here is the choice of adapters: a model only for a dev build, the
 * project's cache, and the shell this process runs in.
 */
function binding(io: CliIo): (call: CommandCall) => Promise<CommandBinding> {
  return (call) => {
    const model = call.command === 'build' ? modelProvider(call.release ? 'release' : 'dev', io.env) : noModel;
    if (typeof model === 'string') {
      return Promise.resolve({ ok: false, error: model });
    }
    const ports = (io.ports ?? realPorts)(model, io.err);
    const shell = {
      write: (text: string) => {
        io.out(text);
        return Promise.resolve();
      },
      absolute: (path: string) => Promise.resolve(resolve(io.cwd, path)),
    };
    // The cache is the project's own, in the folder the command names: the same folder the
    // command's workflow asks the shell for, since resolving "" and "." both give the cwd.
    return Promise.resolve({ ok: true, value: { ...sessionPorts(openSession(ports, resolve(io.cwd, call.dir))), shell } });
  };
}

/** Runs pickle's command line and returns its exit code. */
export function runCli(io: CliIo): Promise<number> {
  return runCommandLine(io.argv, binding(io), { out: io.out, err: io.err });
}
