import type { Feature, Operation, Repair, RuleTree, SpecRule } from '@pickle/core';
import {
  bodyBlock,
  decodeRuleTree,
  encodeRuleTree,
  jsonBlock,
  logicKey,
  logicPrompt,
  moduleBlock,
  restate,
  ruleTreeKey,
  ruleTreePrompt,
  stepsKey,
  stepsPrompt,
  typesFile,
} from '@pickle/core';
import { CACHE_FILES, cachedText } from './cache.ts';
import type { LogicUnit, Session, StepsUnit, TreeUnit } from './session.ts';
import { ask } from './session.ts';

/** Attempts the model gets to answer in the requested format before a unit fails. */
const FORMAT_ATTEMPTS = 2;

/** One rule's tree: from the cache when the rule is unchanged, otherwise from the model, checked against the shape. */
export async function ruleTreeUnit(session: Session, rule: SpecRule): Promise<TreeUnit> {
  const { config, shape } = session.project;
  const key = ruleTreeKey(rule, config.build.model, session.ports.hash);
  const unit: TreeUnit = { rule, key, status: 'failed', problems: [], questions: [] };
  const cached = await session.cache.read(CACHE_FILES.ruleTree(rule.id));
  if (cached?.['key'] === key) {
    const decoded = decodeRuleTree(cached['tree'], rule, shape);
    if (decoded.ok && decoded.value.ambiguities.length === 0) {
      unit.tree = decoded.value.tree;
      unit.status = 'reused';
      return unit;
    }
  }
  let repair: Repair | undefined;
  for (let attempt = 0; attempt < FORMAT_ATTEMPTS; attempt += 1) {
    const reply = await ask(session, 'rule-tree', rule.id, config.build.model, ruleTreePrompt(rule, shape, repair));
    if (!reply.ok) {
      unit.problems.push(reply.error);
      return unit;
    }
    const json = jsonBlock(reply.value, (text) => session.ports.data.json(text));
    const decoded = json.ok ? decodeRuleTree(json.value, rule, shape) : json;
    if (decoded.ok) {
      if (decoded.value.ambiguities.length > 0) {
        unit.questions.push(...decoded.value.ambiguities);
        return unit;
      }
      unit.tree = decoded.value.tree;
      unit.status = 'generated';
      return unit;
    }
    const failures = typeof decoded.error === 'string' ? [decoded.error] : decoded.error;
    repair = { previous: reply.value, failures };
    unit.problems.splice(0, unit.problems.length, ...failures);
  }
  return unit;
}

export async function saveRuleTree(session: Session, unit: TreeUnit): Promise<void> {
  if (unit.tree === undefined || unit.status === 'reused') {
    return;
  }
  await session.cache.write(CACHE_FILES.ruleTree(unit.rule.id), {
    key: unit.key,
    rule: unit.rule.id,
    text: unit.rule.text,
    restated: restate(unit.tree, session.project.shape),
    tree: encodeRuleTree(unit.tree),
  });
}

export function logicUnit(session: Session, operation: Operation, rules: readonly { readonly rule: SpecRule; readonly tree: RuleTree }[]): LogicUnit {
  const { config, shape } = session.project;
  const key = logicKey(shape, operation, rules, session.shapeHashes, config.build.model, session.ports.hash);
  return { operation, rules, key, status: 'failed', attempts: 0, failures: [] };
}

/** Writes an operation's body: from the cache, or from the model (with the failures to fix, when repairing). */
export async function writeLogic(session: Session, unit: LogicUnit, failures: readonly string[]): Promise<void> {
  const { config, shape } = session.project;
  if (unit.attempts === 0 && failures.length === 0) {
    const cached = cachedText(await session.cache.read(CACHE_FILES.logic(unit.operation.name)), unit.key, 'body');
    if (cached !== undefined) {
      unit.body = cached;
      unit.status = 'reused';
      return;
    }
  }
  let repair: Repair | undefined = failures.length > 0 ? { previous: unit.body ?? '', failures } : undefined;
  for (let attempt = 0; attempt < FORMAT_ATTEMPTS; attempt += 1) {
    unit.attempts += 1;
    const prompt = logicPrompt({ operation: unit.operation, shape, types: typesFile(shape), rules: unit.rules }, repair);
    const reply = await ask(session, 'logic', unit.operation.name, config.build.model, prompt);
    if (!reply.ok) {
      unit.generationError = reply.error;
      return;
    }
    const body = bodyBlock(reply.value, unit.operation.name);
    if (body.ok) {
      unit.body = body.value;
      delete unit.generationError;
      unit.status = failures.length > 0 ? 'repaired' : 'generated';
      return;
    }
    unit.generationError = `the model never answered in the requested format: ${body.error}`;
    repair = { previous: reply.value, failures: [body.error] };
  }
}

export async function saveLogic(session: Session, unit: LogicUnit): Promise<void> {
  if (unit.body === undefined || unit.status === 'reused') {
    return;
  }
  await session.cache.write(CACHE_FILES.logic(unit.operation.name), {
    key: unit.key,
    operation: unit.operation.name,
    rules: unit.rules.map((r) => r.rule.id),
    body: unit.body,
  });
}

export function stepsUnit(session: Session, feature: Feature): StepsUnit {
  const key = stepsKey(feature, session.ports.hash(session.contract), session.project.config.build.testModel, session.ports.hash);
  return { feature, key, status: 'failed', attempts: 0, failures: [] };
}

/** Writes a feature's step definitions from the feature and the public surface only. */
export async function writeSteps(session: Session, unit: StepsUnit, api: string, failures: readonly string[]): Promise<void> {
  const { config } = session.project;
  if (unit.attempts === 0 && failures.length === 0) {
    const cached = cachedText(await session.cache.read(CACHE_FILES.steps(unit.feature.file)), unit.key, 'source');
    if (cached !== undefined) {
      unit.source = cached;
      unit.status = 'reused';
      return;
    }
  }
  let repair: Repair | undefined = failures.length > 0 ? { previous: unit.source ?? '', failures } : undefined;
  for (let attempt = 0; attempt < FORMAT_ATTEMPTS; attempt += 1) {
    unit.attempts += 1;
    const reply = await ask(session, 'steps', unit.feature.file, config.build.testModel, stepsPrompt({ feature: unit.feature, contract: session.contract, api }, repair));
    if (!reply.ok) {
      unit.generationError = reply.error;
      return;
    }
    const source = moduleBlock(reply.value);
    if (source.ok) {
      unit.source = source.value;
      delete unit.generationError;
      unit.status = failures.length > 0 ? 'repaired' : 'generated';
      return;
    }
    unit.generationError = `the model never answered in the requested format: ${source.error}`;
    repair = { previous: reply.value, failures: [source.error] };
  }
}

export async function saveSteps(session: Session, unit: StepsUnit): Promise<void> {
  if (unit.source === undefined || unit.status === 'reused') {
    return;
  }
  await session.cache.write(CACHE_FILES.steps(unit.feature.file), { key: unit.key, feature: unit.feature.file, source: unit.source });
}

/** Features that have scenarios, and so need step definitions. */
export function testedFeatures(features: readonly Feature[]): readonly Feature[] {
  return features.filter((f) => f.scenarios.length > 0 || f.rules.some((r) => r.scenarios.length > 0));
}
