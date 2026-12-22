import { resolve } from 'node:path';
import type { Codebase, DatabaseSchema } from '@pickle/adapters';
import type { CommandBinding, CommandCall } from '@pickle/core';
import { err, parseCommandLine, runCommandLine } from '@pickle/core';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';
import { alwaysBuild, buildKey, outputsDigest, readKeptBuild, writeKeptBuild } from './kept-build.ts';
import type { Env } from './wiring.ts';

/** The adapters and the compiler, loaded when a command runs, so a kept build does not load them. */
async function works() {
  const [adapters, compiler, wiring] = await Promise.all([import('@pickle/adapters'), import('@pickle/compiler'), import('./wiring.ts')]);
  return { adapters, compiler, wiring };
}

export interface CliIo {
  readonly argv: readonly string[];
  readonly env: Env;
  readonly cwd: string;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  /** Replaces the real ports, for tests. */
  readonly ports?: (model: ModelProvider, progress: (text: string) => void, project: string) => CompilerPorts;
  /** Replaces the Postgres schema reader, for tests. */
  readonly database?: (url: string) => DatabaseSchema;
  /** Replaces the TypeScript route reader, for tests. */
  readonly codebase?: Codebase;
}

/** Only `pickle schema` reads a database; every other command is given this. */
const NO_DATABASE: DatabaseSchema = { schema: () => Promise.resolve(err('only pickle schema reads a database')) };

/** The database `pickle schema` reads: the one PICKLE_DATABASE_URL names, read from the environment so its password stays off the command line. */
function database(io: CliIo, call: CommandCall, postgresSchema: (url: string) => DatabaseSchema): DatabaseSchema | string {
  if (call.command !== 'schema') {
    return NO_DATABASE;
  }
  const url = io.env['PICKLE_DATABASE_URL'] ?? '';
  return url === '' ? 'pickle schema reads the database PICKLE_DATABASE_URL names, and it is not set.' : (io.database ?? postgresSchema)(url);
}

/**
 * Binds the ports for one call of pickle's command line. Everything else about the command line,
 * its commands, help, mistakes and what each command does, pickle builds from spec/pickle into
 * @pickle/core. What stays here is the choice of adapters: a model only for a dev build, the
 * project's cache, the shell this process runs in, a database only for `pickle schema`, and a
 * reader of TypeScript's syntax tree for `pickle routes`, which runs nothing it reads.
 */
function binding(io: CliIo, onModelCall?: () => void): (call: CommandCall) => Promise<CommandBinding> {
  return async (call) => {
    const { adapters, compiler, wiring } = await works();
    const chosen = call.command === 'build' ? wiring.modelProvider(call.release ? 'release' : 'dev', io.env) : adapters.noModel;
    if (typeof chosen === 'string') {
      return { ok: false, error: chosen };
    }
    const model: ModelProvider = onModelCall === undefined ? chosen : {
      name: chosen.name,
      complete: (request) => {
        onModelCall();
        return chosen.complete(request);
      },
    };
    const calls = wiring.modelCalls(io.env, compiler.MODEL_CALLS_AT_ONCE);
    if (typeof calls === 'string') {
      return { ok: false, error: calls };
    }
    const schema = database(io, call, adapters.postgresSchema);
    if (typeof schema === 'string') {
      return { ok: false, error: schema };
    }
    // `pickle client` names no project and reads no cache, so it is given the cwd's, untouched.
    const project = resolve(io.cwd, 'dir' in call ? call.dir : '');
    const ports = (io.ports ?? wiring.realPorts)(model, io.err, project);
    const shell = {
      write: (text: string) => {
        io.out(text);
        return Promise.resolve();
      },
      absolute: (path: string) => Promise.resolve(resolve(io.cwd, path)),
    };
    // The cache is the project's own, in the folder the command names: the same folder the
    // command's workflow asks the shell for, since resolving "" and "." both give the cwd.
    return { ok: true, value: { ...compiler.sessionPorts(compiler.openSession(ports, project, { modelCalls: calls })), shell, database: schema, codebase: io.codebase ?? adapters.typescriptRoutes() } };
  };
}

/**
 * Runs pickle's command line and returns its exit code. A build whose every input is the same as
 * the last build's, which passed and asked no model, is not run again: its summary is shown, with
 * a line saying so. Tests that replace the ports, a build asked to rewrite a piece, and
 * PICKLE_ALWAYS_BUILD=1 always run it.
 */
export function runCli(io: CliIo): Promise<number> {
  const read = parseCommandLine(io.argv);
  if (read.ok && read.call.command === 'build' && read.call.rewrite === '' && io.ports === undefined && !alwaysBuild(io.env)) {
    return keptOrBuilt(io, read.call.release, resolve(io.cwd, read.call.dir === '' ? '.' : read.call.dir));
  }
  return runCommandLine(io.argv, binding(io), { out: io.out, err: io.err });
}

async function keptOrBuilt(io: CliIo, release: boolean, project: string): Promise<number> {
  const [key, kept, outputs] = await Promise.all([buildKey(project, release, io.env), readKeptBuild(project), outputsDigest(project)]);
  if (key !== undefined && kept?.key === key && kept.outputs === outputs) {
    io.err('pickle: nothing this build reads has changed since the last one, which passed, so it was not run again. Set PICKLE_ALWAYS_BUILD=1 to run it anyway.\n');
    io.out(kept.out);
    return 0;
  }
  let out = '';
  const model = { calls: 0 };
  const recording: CliIo = {
    ...io,
    out: (text) => {
      out += text;
      io.out(text);
    },
  };
  const exit = await runCommandLine(io.argv, binding(recording, () => {
    model.calls += 1;
  }), { out: recording.out, err: io.err });
  // Kept only when the build passed, asked no model and changed nothing it reads, such as the cache.
  if (key !== undefined && exit === 0 && model.calls === 0 && (await buildKey(project, release, io.env)) === key) {
    await writeKeptBuild(project, { key, outputs: await outputsDigest(project), out });
  }
  return exit;
}
