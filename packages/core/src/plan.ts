import type { Callable, Feature, Machine, RuleTree, Shape, SpecRule } from './model.ts';
import type { Json, JsonObject } from './self/index.ts';
import { canonicalJson } from './self/index.ts';
import { functionTypes, functionView, machinesIn } from './declared.ts';
import { encodeRuleTree } from './ruletree.ts';
import { shapeUnits } from './shape.ts';

/** A content hash, as lowercase hex. Supplied by an adapter, so the core stays free of crypto. */
export type Hasher = (text: string) => string;

/**
 * Bump when a template's output changes shape: every template output is regenerated (cheap) and every
 * gate runs again. Model outputs are not affected.
 */
export const TEMPLATE_VERSION = 1;

/** Bump when a prompt changes in a way that should regenerate model output on the next dev build. */
export const PROMPT_VERSION = 1;

/** Version of the runtime port interfaces generated logic is written against. */
export const PORT_VERSION = 1;

function hashJson(hash: Hasher, value: Json): string {
  return hash(canonicalJson(value));
}

/** Everything that changes what a rule claims or how it is tested end to end. */
export function ruleHash(rule: SpecRule, hash: Hasher): string {
  return hashJson(hash, {
    id: rule.id,
    text: rule.text,
    assumes: rule.assumes,
    pattern: rule.pattern ?? null,
    level: rule.level,
    // Examples and doc strings join a scenario's hash only when there are some, so plain scenarios keep
    // the hashes they had.
    scenarios: rule.scenarios.map((s) => ({
      name: s.name,
      steps: s.steps.map((st) => (st.docString === undefined ? `${st.keyword} ${st.text}` : `${st.keyword} ${st.text}\n${JSON.stringify(st.docString)}`)),
      ...(s.examples.length === 0 ? {} : { examples: s.examples.map((e) => [e.header, ...e.rows]) }),
    })),
  });
}

/** One hash per shape entry: `entity:Cart`, `machine:CartStatus`, `operation:applyCoupon`. */
export function shapeHashes(shape: Shape, hash: Hasher): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const [id, unit] of shapeUnits(shape)) {
    out.set(id, hashJson(hash, unit));
  }
  return out;
}

function machinesOf(shape: Shape, callable: Callable): readonly Machine[] {
  if (callable.kind === 'function') {
    return functionView(shape, callable).machines;
  }
  const types = [...(shape.entities.find((e) => e.name === callable.on)?.fields ?? []), ...callable.input, ...callable.output].map((f) => f.type);
  const names = new Set(types.flatMap(machinesIn));
  return shape.machines.filter((m) => names.has(m.name));
}

/**
 * The shape entries a callable's signature reads: the callable, its entity or the functions it uses,
 * the declared types and machines its types reach.
 */
export function operationReads(shape: Shape, callable: Callable): readonly string[] {
  const own =
    callable.kind === 'function'
      ? [`function:${callable.name}`, ...callable.uses.map((u) => `function:${u}`), ...functionTypes(shape, callable).map((t) => `type:${t.name}`)]
      : [`operation:${callable.name}`, ...(callable.on === undefined ? [] : [`entity:${callable.on}`])];
  return [...own, ...machinesOf(shape, callable).map((m) => `machine:${m.name}`)].sort();
}

/** The hashes of the given shape entries, as a record for the cache. */
export function readHashes(units: readonly string[], hashes: ReadonlyMap<string, string>): Readonly<Record<string, string>> {
  return Object.fromEntries(units.map((unit) => [unit, hashes.get(unit) ?? 'missing']));
}

/** True when every shape entry a cached output read still has the hash it had. */
export function readsUnchanged(reads: Readonly<Record<string, string>>, hashes: ReadonlyMap<string, string>): boolean {
  return Object.entries(reads).every(([unit, h]) => hashes.get(unit) === h);
}

/** Cache key for the logic of one operation or function: its signature, the rules on it, and the generator settings. */
export function logicKey(
  shape: Shape,
  operation: Callable,
  rules: readonly { readonly rule: SpecRule; readonly tree: RuleTree }[],
  hashes: ReadonlyMap<string, string>,
  model: string,
  hash: Hasher,
): string {
  const sorted = [...rules].sort((a, b) => (a.rule.id < b.rule.id ? -1 : a.rule.id > b.rule.id ? 1 : 0));
  return hashJson(hash, {
    stage: 'logic',
    prompt: PROMPT_VERSION,
    ports: PORT_VERSION,
    model,
    reads: readHashes(operationReads(shape, operation), hashes),
    rules: sorted.map(({ rule, tree }) => ({ hash: ruleHash(rule, hash), tree: encodeRuleTree(tree) })),
  });
}

/** Cache key for one feature's step definitions: the feature text and the public surface only. */
export function stepsKey(feature: Feature, contractHash: string, model: string, hash: Hasher): string {
  return hashJson(hash, { stage: 'steps', prompt: PROMPT_VERSION, model, feature: feature.source, contract: contractHash });
}

/** Cache key for one rule's tree: the rule, and the operation catalogue it was chosen from. */
export function ruleTreeKey(rule: SpecRule, model: string, hash: Hasher): string {
  return hashJson(hash, { stage: 'rule-tree', prompt: PROMPT_VERSION, model, rule: ruleHash(rule, hash) });
}

export type UnitStatus = 'reused' | 'generated' | 'repaired';

/** What a build did, for the report every build prints. */
export interface BuildStats {
  readonly rulesTotal: number;
  readonly rulesRegenerated: number;
  readonly operationsTotal: number;
  readonly operationsRegenerated: number;
  readonly featuresTotal: number;
  readonly featuresRegenerated: number;
  readonly modelCalls: number;
  readonly templateLines: number;
  readonly modelLines: number;
}

/** Share of generated lines that came from templates and the library, as opposed to the model. */
export function templateShare(stats: BuildStats): number {
  const total = stats.templateLines + stats.modelLines;
  return total === 0 ? 1 : stats.templateLines / total;
}

/** A record of hashes for the build state file, keyed by unit. */
export function hashRecord(entries: readonly (readonly [string, string])[]): JsonObject {
  return Object.fromEntries([...entries].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}
