import type { AppKind, Callable, Feature, Json, RuleTree, Shape, SpecRule } from '../self/index.ts';
import { architectureFile, callables, callablesNamed, callsFile, checkFile, codecFile, contractJson, contractMarkdown, declaredTypeFile, entityRoutesFile, featureSlug, functionCheckFile, functionFile, indexFile, kebabCase, leadlineFeature, libraryArchitectureFile, libraryContractJson, libraryContractMarkdown, logicFile, mainFile, needsTypes, operationsFile, prettyJson, reachableTypes, routesFile, schemaFile, tsconfigFile, typesFile, valueTypesFile } from '../self/index.ts';

/** Who wrote a generated file: a template (deterministic), or the model (checked by the gates). */
export type Origin = 'template' | 'model';

export interface GeneratedFile {
  readonly path: string;
  readonly content: string;
  readonly origin: Origin;
}

/** A file of the generated app, by what it holds; `filePath` says where it goes. */
export type AppFile =
  | { readonly kind: 'types' }
  | { readonly kind: 'declared-type'; readonly name: string }
  | { readonly kind: 'logic'; readonly name: string }
  | { readonly kind: 'index' }
  | { readonly kind: 'calls' }
  | { readonly kind: 'value-types' }
  | { readonly kind: 'codec' }
  | { readonly kind: 'entity-routes'; readonly entity: string }
  | { readonly kind: 'operation-routes' }
  | { readonly kind: 'routes' }
  | { readonly kind: 'schema' }
  | { readonly kind: 'main' }
  | { readonly kind: 'check'; readonly rule: string }
  | { readonly kind: 'steps'; readonly feature: string }
  | { readonly kind: 'feature'; readonly file: string }
  | { readonly kind: 'contract-json' }
  | { readonly kind: 'contract-md' }
  | { readonly kind: 'tsconfig' }
  | { readonly kind: 'architecture' };

/** Where a file of the generated app lives inside the build's app folder. */
export function filePath(file: AppFile): string {
  switch (file.kind) {
    case 'types':
      return 'src/types/index.ts';
    case 'declared-type':
      return `src/types/declared/${kebabCase(file.name)}.ts`;
    case 'logic':
      return `src/logic/${kebabCase(file.name)}.ts`;
    case 'index':
      return 'src/index.ts';
    case 'calls':
      return 'test/calls.ts';
    case 'value-types':
      return 'test/value-types.ts';
    case 'codec':
      return 'src/http/codec.ts';
    case 'entity-routes':
      return `src/http/${kebabCase(file.entity)}.ts`;
    case 'operation-routes':
      return 'src/http/operations.ts';
    case 'routes':
      return 'src/http/routes.ts';
    case 'schema':
      return 'src/schema.ts';
    case 'main':
      return 'src/main.ts';
    case 'check':
      return `test/checks/${file.rule}.check.ts`;
    case 'steps':
      return `test/steps/${featureSlug(file.feature)}.steps.ts`;
    case 'feature':
      return `features/${file.file.startsWith('features/') ? file.file.slice('features/'.length) : file.file}`;
    case 'contract-json':
      return 'contract.json';
    case 'contract-md':
      return 'contract.md';
    case 'tsconfig':
      return 'tsconfig.json';
    case 'architecture':
      return 'architecture.json';
  }
}

/** A callable's body, as the model wrote it. */
export interface Body {
  readonly name: string;
  readonly body: string;
}

/** A feature's step definitions, as the model wrote them. */
export interface StepsSource {
  readonly feature: string;
  readonly source: string;
}

/** A rule's stored counterexamples: replayed first by every property check. */
export interface RuleExamples {
  readonly rule: string;
  readonly examples: readonly Json[];
}

export interface AppInput {
  readonly name: string;
  readonly kind: AppKind;
  readonly version: string;
  readonly shape: Shape;
  readonly features: readonly Feature[];
  readonly trees: readonly RuleTree[];
  readonly bodies: readonly Body[];
  readonly steps: readonly StepsSource[];
  readonly examples: readonly RuleExamples[];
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

/** The tree of a rule, if there is one. */
function treeOf(trees: readonly RuleTree[], rule: string): readonly RuleTree[] {
  return trees.filter((t) => t.rule === rule).slice(0, 1);
}

/** The rules whose trees name an operation or function, in feature-file order. */
export function rulesOf(operation: Callable, features: readonly Feature[], trees: readonly RuleTree[]): readonly SpecRule[] {
  return features.flatMap((f) => f.rules).filter((r) => treeOf(trees, r.id).some((t) => t.operation === operation.name));
}

/** The placeholder body of a callable the model has not written yet. It never passes the gates. */
export function missingBody(): string {
  return "throw new Error('not generated yet');";
}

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
export function stepsContract(kind: AppKind, name: string, shape: Shape, feature: Feature, trees: readonly RuleTree[]): string {
  if (kind !== 'library') {
    return contractText(kind, name, shape);
  }
  const named = feature.rules.map((r) => treeOf(trees, r.id).map((t) => t.operation));
  const whole = feature.scenarios.length > 0 || named.some((n) => n.length === 0);
  const functions = whole ? shape.functions : shape.functions.filter((f) => named.some((n) => n.includes(f.name)));
  const types = reachableTypes(
    shape.types,
    functions.flatMap((f) => [...f.params.map((p) => p.type), f.output]),
  );
  return contractText(kind, name, { ...shape, functions, types });
}

const template = (path: string, content: string): GeneratedFile => ({ path, content, origin: 'template' });

/** Every file under `src/http/` except the codec. */
export function routeFiles(shape: Shape): readonly GeneratedFile[] {
  return [
    ...shape.entities.map((e) => template(filePath({ kind: 'entity-routes', entity: e.name }), entityRoutesFile(shape, e))),
    template(filePath({ kind: 'operation-routes' }), operationsFile(shape)),
    template(filePath({ kind: 'routes' }), routesFile(shape)),
  ];
}

/** The types module and a file per declared type: always for a service, and for a library that has types. */
export function typeFiles(kind: AppKind, shape: Shape): readonly GeneratedFile[] {
  return kind !== 'library' || needsTypes(shape)
    ? [template(filePath({ kind: 'types' }), typesFile(shape)), ...shape.types.map((t) => template(filePath({ kind: 'declared-type', name: t.name }), declaredTypeFile(t)))]
    : [];
}

/** A logic file per operation and function, with the model's body or, until it has one, the placeholder. */
export function logicFiles(input: AppInput): readonly GeneratedFile[] {
  return callables(input.shape).map((c) => {
    const rules = rulesOf(c, input.features, input.trees);
    const written = input.bodies.filter((b) => b.name === c.name).slice(0, 1);
    const body = written.map((b) => b.body)[0] ?? missingBody();
    return { path: filePath({ kind: 'logic', name: c.name }), content: c.kind === 'function' ? functionFile(c, rules, body) : logicFile(c, rules, body), origin: written.length > 0 ? 'model' : 'template' };
  });
}

/** What callers reach: a library's public module, or a service's codec, routes, schema and entry point. */
export function surfaceFiles(input: AppInput): readonly GeneratedFile[] {
  const { shape } = input;
  return input.kind === 'library'
    ? [template(filePath({ kind: 'index' }), indexFile(shape, needsTypes(shape)))]
    : [
        template(filePath({ kind: 'codec' }), codecFile(shape, input.trees)),
        ...routeFiles(shape),
        template(filePath({ kind: 'schema' }), schemaFile(shape)),
        template(filePath({ kind: 'main' }), mainFile(input.name, input.version)),
      ];
}

/** A library's calls, when it has functions, and its declared types as value specs, when it has any. */
export function testDataFiles(shape: Shape): readonly GeneratedFile[] {
  return [
    ...(shape.functions.length > 0 ? [template(filePath({ kind: 'calls' }), callsFile(shape))] : []),
    ...(shape.types.length > 0 ? [template(filePath({ kind: 'value-types' }), valueTypesFile(shape))] : []),
  ];
}

/** A property check per rule whose tree names an operation or function of the shape. */
export function checkFiles(input: AppInput): readonly GeneratedFile[] {
  const { shape } = input;
  return input.features.flatMap((f) => f.rules).flatMap((rule) =>
    treeOf(input.trees, rule.id).flatMap((tree) =>
      callablesNamed(shape, tree.operation).slice(0, 1).map((callable) => {
        const settings = { seed: seedOf(rule.id), runs: input.propertyRuns };
        const examples = input.examples.filter((e) => e.rule === rule.id).slice(0, 1).flatMap((e) => e.examples);
        return template(filePath({ kind: 'check', rule: rule.id }), callable.kind === 'function' ? functionCheckFile(rule, tree, shape, callable, settings, examples) : checkFile(rule, tree, shape, callable, settings, examples));
      }),
    ),
  );
}

/** Each feature file, copied for Leadline with its proved rules marked, and its steps when the model has written them. */
export function featureFiles(input: AppInput): readonly GeneratedFile[] {
  return input.features.flatMap((feature) => {
    const proved = feature.rules.flatMap((rule) =>
      treeOf(input.trees, rule.id).flatMap((tree) => (rule.level === 'proved' && callablesNamed(input.shape, tree.operation).length > 0 ? [{ line: rule.location.line, operation: tree.operation }] : [])),
    );
    const steps = input.steps.filter((s) => s.feature === feature.file).slice(0, 1);
    return [
      template(filePath({ kind: 'feature', file: feature.file }), leadlineFeature(feature.source, proved)),
      ...steps.map((s): GeneratedFile => ({ path: filePath({ kind: 'steps', feature: feature.file }), content: s.source, origin: 'model' })),
    ];
  });
}

/** The contract, as JSON and in words, the TypeScript settings and the architecture. */
export function projectFiles(kind: AppKind, name: string, shape: Shape): readonly GeneratedFile[] {
  const library = kind === 'library';
  return [
    template(filePath({ kind: 'contract-json' }), prettyJson(library ? libraryContractJson(name, shape) : contractJson(name, shape))),
    template(filePath({ kind: 'contract-md' }), contractText(kind, name, shape)),
    template(filePath({ kind: 'tsconfig' }), tsconfigFile()),
    template(filePath({ kind: 'architecture' }), library ? libraryArchitectureFile() : architectureFile()),
  ];
}

/** Every file of the generated app except the copied runtime and profile, sorted by path. */
export function generateApp(input: AppInput): readonly GeneratedFile[] {
  const files = [
    ...typeFiles(input.kind, input.shape),
    ...logicFiles(input),
    ...surfaceFiles(input),
    ...testDataFiles(input.shape),
    ...checkFiles(input),
    ...featureFiles(input),
    ...projectFiles(input.kind, input.name, input.shape),
  ];
  return [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
