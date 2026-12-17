import type { Callable, Json, JsonObject, Machine, RuleTree, Shape, SpecRule } from './self/index.ts';
import { encodeRuleTree, functionTypes, functionView, machinesIn } from './self/index.ts';

/** The hash of one shape entry, by its id, such as entity:Cart. */
export interface UnitHash {
  readonly unit: string;
  readonly hash: string;
}

/** A rule on a callable, for the callable's logic key: its id, the hash of its fingerprint and its tree. */
export interface HashedRule {
  readonly id: string;
  readonly hash: string;
  readonly tree: RuleTree;
}

/** Bump when a prompt changes in a way that should regenerate model output on the next dev build. */
const PROMPT_VERSION = 1;

/** Version of the runtime port interfaces generated logic is written against. */
const PORT_VERSION = 1;

/** Everything that changes what a rule claims or how it is tested end to end; its hash is the rule's hash. */
export function ruleFingerprint(rule: SpecRule): Json {
  return {
    id: rule.id,
    text: rule.text,
    assumes: rule.assumes,
    pattern: rule.pattern ?? null,
    level: rule.level,
    // Examples and doc strings join a scenario's fingerprint only when there are some, so plain
    // scenarios keep the hashes they had.
    scenarios: rule.scenarios.map((s) => ({
      name: s.name,
      steps: s.steps.map((st) => (st.docString === undefined ? `${st.keyword} ${st.text}` : `${st.keyword} ${st.text}\n${JSON.stringify(st.docString)}`)),
      ...(s.examples.length === 0 ? {} : { examples: s.examples.map((e) => [e.header, ...e.rows]) }),
    })),
  };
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
export function operationReads(shape: Shape, callable: Callable): string[] {
  const own =
    callable.kind === 'function'
      ? [`function:${callable.name}`, ...callable.uses.map((u) => `function:${u}`), ...functionTypes(shape, callable).map((t) => `type:${t.name}`)]
      : [`operation:${callable.name}`, ...(callable.on === undefined ? [] : [`entity:${callable.on}`])];
  return [...own, ...machinesOf(shape, callable).map((m) => `machine:${m.name}`)].sort();
}

/** The hashes of the given shape entries, keyed by entry; an entry with no hash reads as missing. */
export function readHashes(units: readonly string[], hashes: readonly UnitHash[]): JsonObject {
  return Object.fromEntries(units.map((unit) => [unit, hashes.find((h) => h.unit === unit)?.hash ?? 'missing']));
}

/** What the cache key for one callable's logic hashes: its signature's reads, the rules on it, and the generator settings. */
export function logicKeyInput(shape: Shape, callable: Callable, rules: readonly HashedRule[], hashes: readonly UnitHash[], model: string): Json {
  const sorted = [...rules].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    stage: 'logic',
    prompt: PROMPT_VERSION,
    ports: PORT_VERSION,
    model,
    reads: readHashes(operationReads(shape, callable), hashes),
    rules: sorted.map(({ hash, tree }) => ({ hash, tree: encodeRuleTree(tree) })),
  };
}

/** What the cache key for one feature's step definitions hashes: the feature's text and the public surface only. */
export function stepsKeyInput(source: string, contractHash: string, model: string): Json {
  return { stage: 'steps', prompt: PROMPT_VERSION, model, feature: source, contract: contractHash };
}

/** What the cache key for one rule's tree hashes: the rule's hash and the model. */
export function ruleTreeKeyInput(ruleHash: string, model: string): Json {
  return { stage: 'rule-tree', prompt: PROMPT_VERSION, model, rule: ruleHash };
}
