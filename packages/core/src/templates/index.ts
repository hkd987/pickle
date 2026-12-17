import type { Json } from '../json.ts';
import { canonicalJson, prettyJson } from '../json.ts';
import type { Feature, Operation, RuleTree, Shape, SpecRule } from '../model.ts';
import { architectureFile, leadlineFeature, mainFile, schemaFile, tsconfigFile } from './app.ts';
import { checkFile } from './checks.ts';
import { codecFile, logicFile, typesFile } from './code.ts';
import { PATHS } from './common.ts';
import { contractJson, contractMarkdown } from './contract.ts';
import { routeFiles } from './routes.ts';

export { APP_COMPILER_OPTIONS, architectureFile, leadlineFeature, mainFile, schemaFile, tsconfigFile } from './app.ts';
export { checkFile, INT_RANGE, MONEY_RANGE } from './checks.ts';
export { BODY_END, BODY_START, bodyOf, codecFile, logicFile, typesFile } from './code.ts';
export { featureSlug, PATHS } from './common.ts';
export { contractJson, contractMarkdown, contractRoutes } from './contract.ts';
export type { ContractRoute } from './contract.ts';
export { routeFiles } from './routes.ts';

/** Who wrote a generated file: a template (deterministic), or the model (checked by the gates). */
export type Origin = 'template' | 'model';

export interface GeneratedFile {
  readonly path: string;
  readonly content: string;
  readonly origin: Origin;
}

export interface AppInput {
  readonly name: string;
  readonly version: string;
  readonly shape: Shape;
  readonly features: readonly Feature[];
  /** Rule trees by rule id. */
  readonly trees: ReadonlyMap<string, RuleTree>;
  /** Function bodies by operation name. */
  readonly bodies: ReadonlyMap<string, string>;
  /** Step definition modules by feature file. */
  readonly steps: ReadonlyMap<string, string>;
  /** Stored counterexamples by rule id: replayed first by every property check. */
  readonly examples: ReadonlyMap<string, readonly Json[]>;
  readonly propertyRuns: number;
}

/** A property check's seed: fixed per rule, so the check gives the same verdict everywhere (FNV-1a). */
export function seedOf(rule: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < rule.length; i += 1) {
    hash ^= rule.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** The rules whose trees name an operation, in feature-file order. */
export function rulesOf(operation: Operation, features: readonly Feature[], trees: ReadonlyMap<string, RuleTree>): readonly SpecRule[] {
  return features.flatMap((f) => f.rules).filter((r) => trees.get(r.id)?.operation === operation.name);
}

/** The placeholder body of an operation the model has not written yet. It never passes the gates. */
export const MISSING_BODY = "throw new Error('not generated yet');";

/** Every file of the generated app except the copied runtime and profile, in a stable order. */
export function generateApp(input: AppInput): readonly GeneratedFile[] {
  const { shape, features, trees } = input;
  const files: GeneratedFile[] = [];
  const add = (path: string, content: string, origin: Origin = 'template'): void => {
    files.push({ path, content, origin });
  };
  const treesByOperation = new Map<string, RuleTree[]>();
  for (const tree of trees.values()) {
    treesByOperation.set(tree.operation, [...(treesByOperation.get(tree.operation) ?? []), tree]);
  }
  add(PATHS.types, typesFile(shape));
  for (const o of shape.operations) {
    add(PATHS.logic(o.name), logicFile(o, rulesOf(o, features, trees), input.bodies.get(o.name) ?? MISSING_BODY), input.bodies.has(o.name) ? 'model' : 'template');
  }
  add(PATHS.codec, codecFile(shape, treesByOperation));
  for (const [path, content] of routeFiles(shape)) {
    add(path, content);
  }
  add(PATHS.schema, schemaFile(shape));
  add(PATHS.main, mainFile(input.name, input.version));
  const operationOfRule = new Map<string, string>();
  for (const rule of features.flatMap((f) => f.rules)) {
    const tree = trees.get(rule.id);
    const operation = tree === undefined ? undefined : shape.operations.find((o) => o.name === tree.operation);
    if (tree === undefined || operation === undefined) {
      continue;
    }
    operationOfRule.set(rule.id, operation.name);
    add(PATHS.check(rule.id), checkFile(rule, tree, shape, operation, { seed: seedOf(rule.id), runs: input.propertyRuns }, input.examples.get(rule.id) ?? []));
  }
  for (const feature of features) {
    add(PATHS.feature(feature.file), leadlineFeature(feature, operationOfRule));
    const steps = input.steps.get(feature.file);
    if (steps !== undefined) {
      add(PATHS.steps(feature.file), steps, 'model');
    }
  }
  add(PATHS.contractJson, prettyJson(contractJson(input.name, shape)));
  add(PATHS.contractMd, contractMarkdown(input.name, shape));
  add(PATHS.tsconfig, tsconfigFile());
  add(PATHS.architecture, architectureFile());
  return [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The hash input of a whole app: every path and its content, in order. */
export function appHashInput(files: readonly GeneratedFile[]): string {
  return canonicalJson(files.map((f) => [f.path, f.content]));
}
