import type { Callable, Feature, Result, RuleTree, SpecRule } from '@pickle/core';
import { canonicalJson, err, ok, shapeHashes, stepsContract } from '@pickle/core';
import type { CompilerPorts, ModelPurpose } from '@pickle/ports';
import type { CacheStore } from './cache.ts';
import { cacheStore } from './cache.ts';
import type { Layout, Project } from './project.ts';
import { layoutOf } from './project.ts';
import type { Prompt } from '@pickle/core';

export type BuildMode = 'dev' | 'release';

export type UnitStatus = 'reused' | 'generated' | 'repaired' | 'failed';

export interface TreeUnit {
  readonly rule: SpecRule;
  readonly key: string;
  tree?: RuleTree;
  status: UnitStatus;
  readonly problems: string[];
  readonly questions: string[];
}

export interface LogicUnit {
  /** The operation or function whose body this unit writes. */
  readonly callable: Callable;
  readonly rules: readonly { readonly rule: SpecRule; readonly tree: RuleTree }[];
  readonly key: string;
  body?: string;
  /** Why the latest attempt produced no body (the model was unreachable, or never answered in format). */
  generationError?: string;
  status: UnitStatus;
  attempts: number;
  failures: readonly string[];
}

export interface StepsUnit {
  readonly feature: Feature;
  readonly key: string;
  source?: string;
  /** Why the latest attempt produced no step definitions. */
  generationError?: string;
  status: UnitStatus;
  attempts: number;
  failures: readonly string[];
}

/** One build's state: the project, its ports, and what the model was asked. */
export interface Session {
  readonly ports: CompilerPorts;
  readonly project: Project;
  readonly layout: Layout;
  readonly cache: CacheStore;
  readonly mode: BuildMode;
  readonly shapeHashes: ReadonlyMap<string, string>;
  readonly contract: string;
  readonly version: string;
  modelCalls: number;
  costUsd: number;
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
    shapeHashes: shapeHashes(project.shape, ports.hash),
    contract: stepsContract(project.config.kind, project.config.name, project.shape),
    version: `0.0.0+${specHash.slice(0, 12)}`,
    modelCalls: 0,
    costUsd: 0,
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
  session.costUsd += reply.value.costUsd;
  return ok(reply.value.text);
}
