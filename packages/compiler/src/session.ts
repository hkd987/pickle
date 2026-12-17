import type { Callable, Feature, Json, Result, RuleTree, SpecRule, UnitHash } from '@pickle/core';
import { canonicalJson, err, ok, ruleFingerprint, shapeUnits } from '@pickle/core';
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
  /** What the feature's steps prompt shows of the app; the key covers it. */
  readonly contract: string;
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
  readonly shapeHashes: readonly UnitHash[];
  readonly version: string;
  modelCalls: number;
  costUsd: number;
}

/** The hash of a JSON value's canonical text, by the hash port: how every cache key is made. */
export function hashOf(session: Session, value: Json): string {
  return session.ports.hash(canonicalJson(value));
}

/** A rule's hash: the hash of its fingerprint. */
export function ruleHash(session: Session, rule: SpecRule): string {
  return hashOf(session, ruleFingerprint(rule));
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
