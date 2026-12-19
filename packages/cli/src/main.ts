import { resolve } from 'node:path';
import type { Codebase, DatabaseSchema } from '@pickle/adapters';
import { noModel, postgresSchema, typescriptRoutes } from '@pickle/adapters';
import type { CommandBinding, CommandCall } from '@pickle/core';
import { err, runCommandLine } from '@pickle/core';
import { MODEL_CALLS_AT_ONCE, openSession, sessionPorts } from '@pickle/compiler';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';
import type { Env } from './wiring.ts';
import { modelCalls, modelProvider, realPorts } from './wiring.ts';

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
function database(io: CliIo, call: CommandCall): DatabaseSchema | string {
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
function binding(io: CliIo): (call: CommandCall) => Promise<CommandBinding> {
  return (call) => {
    const model = call.command === 'build' ? modelProvider(call.release ? 'release' : 'dev', io.env) : noModel;
    if (typeof model === 'string') {
      return Promise.resolve({ ok: false, error: model });
    }
    const calls = modelCalls(io.env, MODEL_CALLS_AT_ONCE);
    if (typeof calls === 'string') {
      return Promise.resolve({ ok: false, error: calls });
    }
    const schema = database(io, call);
    if (typeof schema === 'string') {
      return Promise.resolve({ ok: false, error: schema });
    }
    // `pickle client` names no project and reads no cache, so it is given the cwd's, untouched.
    const project = resolve(io.cwd, 'dir' in call ? call.dir : '');
    const ports = (io.ports ?? realPorts)(model, io.err, project);
    const shell = {
      write: (text: string) => {
        io.out(text);
        return Promise.resolve();
      },
      absolute: (path: string) => Promise.resolve(resolve(io.cwd, path)),
    };
    // The cache is the project's own, in the folder the command names: the same folder the
    // command's workflow asks the shell for, since resolving "" and "." both give the cwd.
    return Promise.resolve({ ok: true, value: { ...sessionPorts(openSession(ports, project, { modelCalls: calls })), shell, database: schema, codebase: io.codebase ?? typescriptRoutes() } });
  };
}

/** Runs pickle's command line and returns its exit code. */
export function runCli(io: CliIo): Promise<number> {
  return runCommandLine(io.argv, binding(io), { out: io.out, err: io.err });
}
