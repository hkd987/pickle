import type { Ports, Prompt, Result, TextFile } from '@pickle/core';
import { err, layoutOf, ok } from '@pickle/core';
import type { CompilerPorts, ModelPurpose } from '@pickle/ports';
import type { CacheStore } from './cache.ts';
import { cacheStore } from './cache.ts';
import { loaderPorts } from './project.ts';

/** One build's state: the compiler's ports, the project's cache, and what the model was asked. */
export interface Session {
  readonly ports: CompilerPorts;
  readonly cache: CacheStore;
  /** Runs one model call once fewer than the session's limit are running. */
  readonly slot: <T>(work: () => Promise<T>) => Promise<T>;
  modelCalls: number;
  /** In whole millionths of a dollar. */
  costMicroUsd: number;
}

/** How many model calls run at once by default: enough to overlap their wait, few enough for rate limits. */
export const MODEL_CALLS_AT_ONCE = 4;

export function openSession(ports: CompilerPorts, root: string, options: { readonly modelCalls?: number } = {}): Session {
  return { ports, cache: cacheStore(layoutOf(root).cache, ports), slot: slots(options.modelCalls ?? MODEL_CALLS_AT_ONCE), modelCalls: 0, costMicroUsd: 0 };
}

/**
 * A gate that lets at most `count` pieces of work run at once; the rest wait their turn, first
 * come first served. The build asks for independent units together, and this keeps a project with
 * many new rules from starting a model call for each of them at the same moment.
 */
export function slots(count: number): <T>(work: () => Promise<T>) => Promise<T> {
  let free = Math.max(1, Math.floor(count));
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) {
      free -= 1;
    } else {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        free += 1;
      } else {
        next();
      }
    }
  };
}

/** Asks the model, counting the call; a release build never gets here with a working provider. */
export async function ask(session: Session, purpose: ModelPurpose, unit: string, model: string, prompt: Prompt): Promise<Result<string, string>> {
  const reply = await session.slot(() => {
    session.ports.reporter.progress(`  model: ${purpose} for ${unit}`);
    return session.ports.model.complete({ purpose, unit, model, prompt });
  });
  session.modelCalls += 1;
  // A refused or cut-off reply is paid for too.
  session.costMicroUsd += reply.ok ? reply.value.costMicroUsd : (reply.costMicroUsd ?? 0);
  return reply.ok ? ok(reply.value.text) : err(reply.error);
}

/**
 * Every port the workflows built from spec/pickle reach, over the session's, but the shell, the
 * database and the codebase, which only pickle's own commands take and the CLI binds. Their methods answer with a
 * promise; the compiler's parsers, hash and lints answer at once, so they are wrapped.
 */
export function sessionPorts(session: Session): Omit<Ports, 'shell' | 'database' | 'codebase'> {
  const { code, tests, library, fs } = session.ports;
  const files = (map: ReadonlyMap<string, string>): readonly TextFile[] => [...map].map(([path, content]) => ({ path, content }));
  return {
    ...loaderPorts(session.ports),
    cache: session.cache,
    model: {
      complete: (request) => ask(session, request.purpose, request.unit, request.model, request.prompt),
      spent: () => Promise.resolve({ calls: session.modelCalls, costMicroUsd: session.costMicroUsd }),
    },
    hash: { of: (source) => Promise.resolve(session.ports.hash(source)) },
    code: {
      typeCheck: (app) => code.typeCheck(app),
      lintLogic: (file, source) => Promise.resolve(code.lintLogic(file, source)),
      lintWorkflow: (file, source) => Promise.resolve(code.lintWorkflow(file, source)),
      lintSteps: (file, source) => Promise.resolve(code.lintSteps(file, source)),
    },
    tests,
    prover: session.ports.prover,
    reporter: {
      progress: (text) => {
        session.ports.reporter.progress(text);
        return Promise.resolve();
      },
      report: (file, report) => fs.writeText(file, `${JSON.stringify(report, null, 2)}\n`),
    },
    library: {
      runtime: async () => files(await library.runtime()),
      profile: async (name) => {
        const profile = await library.profile(name);
        return profile === undefined ? undefined : files(profile);
      },
      ui: async () => files(await library.ui()),
    },
  };
}
