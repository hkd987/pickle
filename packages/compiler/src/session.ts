import type { BuildMode, Layout, Ports, Prompt, Result, UnitHash } from '@pickle/core';
import { canonicalJson, err, layoutOf, ok, shapeUnits } from '@pickle/core';
import type { CompilerPorts, ModelPurpose } from '@pickle/ports';
import type { CacheStore } from './cache.ts';
import { cacheStore } from './cache.ts';
import type { Project } from './project.ts';
import { loaderPorts } from './project.ts';

/** One build's state: the project, its ports, and what the model was asked. */
export interface Session {
  readonly ports: CompilerPorts;
  readonly project: Project;
  readonly layout: Layout;
  readonly cache: CacheStore;
  readonly mode: BuildMode;
  readonly shapeHashes: readonly UnitHash[];
  readonly version: string;
  modelCalls: number;
  /** In whole millionths of a dollar. */
  costMicroUsd: number;
}

export function openSession(ports: CompilerPorts, project: Project, mode: BuildMode): Session {
  const layout = layoutOf(project.root);
  const specHash = ports.hash(canonicalJson([project.shapeSource, ...project.features.map((f) => [f.file, f.source])]));
  return {
    ports,
    project,
    layout,
    cache: cacheStore(layout.cache, ports),
    mode,
    shapeHashes: shapeUnits(project.shape).map(({ id, unit }) => ({ unit: id, hash: ports.hash(canonicalJson(unit)) })),
    version: `0.0.0+${specHash.slice(0, 12)}`,
    modelCalls: 0,
    costMicroUsd: 0,
  };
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

/** The ports the unit workflows reach (spec/pickle/features/build-units.feature), over the session's. */
export type UnitPorts = Pick<Ports, 'cache' | 'model' | 'hash' | 'data'>;

export function unitPorts(session: Session): UnitPorts {
  return {
    cache: session.cache,
    model: { complete: (request) => ask(session, request.purpose, request.unit, request.model, request.prompt) },
    hash: { of: (source) => Promise.resolve(session.ports.hash(source)) },
    data: loaderPorts(session.ports).data,
  };
}
