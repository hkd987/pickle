import type { AppKind, Callable, Feature, Json, RuleTree, Shape, SpecRule } from '../self/index.ts';
import { canonicalJson, prettyJson, reachableTypes } from '../self/index.ts';
import { callables, findCallable } from '../shape.ts';
import { architectureFile, leadlineFeature, libraryArchitectureFile, mainFile, schemaFile, tsconfigFile } from './app.ts';
import { callsFile, checkFile, functionCheckFile, valueTypesFile } from './checks.ts';
import { codecFile, declaredTypeFile, functionFile, indexFile, logicFile, typesFile } from './code.ts';
import { needsTypes, PATHS } from './common.ts';
import { contractJson, contractMarkdown, libraryContractJson, libraryContractMarkdown } from './contract.ts';
import { routeFiles } from './routes.ts';

export { APP_COMPILER_OPTIONS, architectureFile, leadlineFeature, libraryArchitectureFile, mainFile, schemaFile, tsconfigFile } from './app.ts';
export { callsFile, checkFile, functionCheckFile, INT_RANGE, MONEY_RANGE, valueTypesFile } from './checks.ts';
export { BODY_END, BODY_START, bodyOf, codecFile, declaredTypeFile, functionFile, indexFile, logicFile, typesFile, typesText } from './code.ts';
export { featureSlug, functionSignature, PATHS } from './common.ts';
export { contractJson, contractMarkdown, contractRoutes, libraryContractJson, libraryContractMarkdown } from './contract.ts';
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
  readonly kind: AppKind;
  readonly version: string;
  readonly shape: Shape;
  readonly features: readonly Feature[];
  /** Rule trees by rule id. */
  readonly trees: ReadonlyMap<string, RuleTree>;
  /** Function bodies by operation or function name. */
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

/** The rules whose trees name an operation or function, in feature-file order. */
export function rulesOf(operation: Callable, features: readonly Feature[], trees: ReadonlyMap<string, RuleTree>): readonly SpecRule[] {
  return features.flatMap((f) => f.rules).filter((r) => trees.get(r.id)?.operation === operation.name);
}

/** The placeholder body of a callable the model has not written yet. It never passes the gates. */
export const MISSING_BODY = "throw new Error('not generated yet');";

/** The public surface in words, which the test generator reads: routes for a service, functions for a library. */
export function contractText(kind: AppKind, name: string, shape: Shape): string {
  return kind === 'library' ? libraryContractMarkdown(name, shape) : contractMarkdown(name, shape);
}

/**
 * The contract one feature's steps prompt shows, and its steps cache key reads. A service's is its
 * whole contract. A library's shows the functions the feature's rules are about, by their trees, and
 * the declared types those reach; so a change to another function, or a type no function of the
 * feature uses, changes none of the feature's steps. A feature with scenarios outside any rule, or
 * with no rule tree yet, sees every function.
 */
export function stepsContract(kind: AppKind, name: string, shape: Shape, feature: Feature, trees: ReadonlyMap<string, RuleTree>): string {
  if (kind !== 'library') {
    return contractText(kind, name, shape);
  }
  const named = feature.rules.map((r) => trees.get(r.id)?.operation);
  const whole = feature.scenarios.length > 0 || named.includes(undefined);
  const functions = whole ? shape.functions : shape.functions.filter((f) => named.includes(f.name));
  const types = reachableTypes(
    shape.types,
    functions.flatMap((f) => [...f.params.map((p) => p.type), f.output]),
  );
  return contractText(kind, name, { ...shape, functions, types });
}

/** Every file of the generated app except the copied runtime and profile, in a stable order. */
export function generateApp(input: AppInput): readonly GeneratedFile[] {
  const { shape, features, trees } = input;
  const files: GeneratedFile[] = [];
  const add = (path: string, content: string, origin: Origin = 'template'): void => {
    files.push({ path, content, origin });
  };
  const library = input.kind === 'library';
  if (!library || needsTypes(shape)) {
    add(PATHS.types, typesFile(shape));
    for (const t of shape.types) {
      add(PATHS.declaredType(t.name), declaredTypeFile(t));
    }
  }
  for (const c of callables(shape)) {
    const rules = rulesOf(c, features, trees);
    const body = input.bodies.get(c.name) ?? MISSING_BODY;
    add(PATHS.logic(c.name), c.kind === 'function' ? functionFile(c, rules, body) : logicFile(c, rules, body), input.bodies.has(c.name) ? 'model' : 'template');
  }
  if (library) {
    add(PATHS.index, indexFile(shape, needsTypes(shape)));
  } else {
    const treesByOperation = new Map<string, RuleTree[]>();
    for (const tree of trees.values()) {
      treesByOperation.set(tree.operation, [...(treesByOperation.get(tree.operation) ?? []), tree]);
    }
    add(PATHS.codec, codecFile(shape, treesByOperation));
    for (const [path, content] of routeFiles(shape)) {
      add(path, content);
    }
    add(PATHS.schema, schemaFile(shape));
    add(PATHS.main, mainFile(input.name, input.version));
  }
  if (shape.functions.length > 0) {
    add(PATHS.calls, callsFile(shape));
  }
  if (shape.types.length > 0) {
    add(PATHS.valueTypes, valueTypesFile(shape));
  }
  const operationOfRule = new Map<string, string>();
  for (const rule of features.flatMap((f) => f.rules)) {
    const tree = trees.get(rule.id);
    const callable = tree === undefined ? undefined : findCallable(shape, tree.operation);
    if (tree === undefined || callable === undefined) {
      continue;
    }
    operationOfRule.set(rule.id, callable.name);
    const settings = { seed: seedOf(rule.id), runs: input.propertyRuns };
    const examples = input.examples.get(rule.id) ?? [];
    add(PATHS.check(rule.id), callable.kind === 'function' ? functionCheckFile(rule, tree, shape, callable, settings, examples) : checkFile(rule, tree, shape, callable, settings, examples));
  }
  for (const feature of features) {
    add(PATHS.feature(feature.file), leadlineFeature(feature, operationOfRule));
    const steps = input.steps.get(feature.file);
    if (steps !== undefined) {
      add(PATHS.steps(feature.file), steps, 'model');
    }
  }
  add(PATHS.contractJson, prettyJson(library ? libraryContractJson(input.name, shape) : contractJson(input.name, shape)));
  add(PATHS.contractMd, contractText(input.kind, input.name, shape));
  add(PATHS.tsconfig, tsconfigFile());
  add(PATHS.architecture, library ? libraryArchitectureFile() : architectureFile());
  return [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The hash input of a whole app: every path and its content, in order. */
export function appHashInput(files: readonly GeneratedFile[]): string {
  return canonicalJson(files.map((f) => [f.path, f.content]));
}
