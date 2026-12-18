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
  modelCalls: number;
  /** In whole millionths of a dollar. */
  costMicroUsd: number;
}

export function openSession(ports: CompilerPorts, root: string): Session {
  return { ports, cache: cacheStore(layoutOf(root).cache, ports), modelCalls: 0, costMicroUsd: 0 };
}

/** Asks the model, counting the call; a release build never gets here with a working provider. */
export async function ask(session: Session, purpose: ModelPurpose, unit: string, model: string, prompt: Prompt): Promise<Result<string, string>> {
  session.ports.reporter.progress(`  model: ${purpose} for ${unit}`);
  const reply = await session.ports.model.complete({ purpose, unit, model, prompt });
  session.modelCalls += 1;
  if (!reply.ok) {
    return err(reply.error);
  }
  session.costMicroUsd += reply.value.costMicroUsd;
  return ok(reply.value.text);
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
