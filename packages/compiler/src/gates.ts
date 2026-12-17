import type { Diagnostic, GeneratedFile, Json, PropertyResult, RuleTree, ScenarioResult } from '@pickle/core';
import { canonicalJson, featureSlug, filePath, joinPath, restate, ruleOfScenario, treeAsChecked } from '@pickle/core';
import type { LogicUnit, Session, StepsUnit } from './session.ts';

export interface GateRun {
  readonly diagnostics: readonly Diagnostic[];
  readonly properties: readonly PropertyResult[];
  readonly scenarios: readonly ScenarioResult[];
  /** A harness that could not report: a compiler or environment fault, not the generated code's. */
  readonly harness: readonly string[];
}

/** The library files every build carries: the runtime, and the profile's adapters. */
export interface LibraryFiles {
  readonly runtime: ReadonlyMap<string, string>;
  readonly profile: ReadonlyMap<string, string>;
}

/**
 * Writes the app to the build folder: generated files, the project's own adapter modules in
 * src/adapters, then the copied runtime and profile.
 */
export async function writeApp(session: Session, files: readonly GeneratedFile[], library: LibraryFiles): Promise<void> {
  const { fs } = session.ports;
  await fs.removeOwned(session.layout.app);
  for (const file of files) {
    await fs.writeText(joinPath([session.layout.app, file.path]), file.content);
  }
  for (const [path, content] of session.project.adapters) {
    await fs.writeText(joinPath([session.layout.app, 'src/adapters', path]), content);
  }
  for (const [path, content] of library.runtime) {
    await fs.writeText(joinPath([session.layout.app, 'lib/runtime', path]), content);
  }
  for (const [path, content] of library.profile) {
    await fs.writeText(joinPath([session.layout.app, 'lib/profile', path]), content);
  }
}

/** Runs every gate over the written app: types, lints, property checks, scenarios. */
export async function runGates(session: Session, files: readonly GeneratedFile[], steps: readonly StepsUnit[]): Promise<GateRun> {
  const { code, tests } = session.ports;
  const app = session.layout.app;
  const diagnostics: Diagnostic[] = [...(await code.typeCheck(app))];
  for (const file of files) {
    if (file.path.startsWith('src/logic/')) {
      diagnostics.push(...code.lintLogic(file.path, file.content));
    } else if (file.path.startsWith('test/steps/')) {
      diagnostics.push(...code.lintSteps(file.path, file.content));
    }
  }
  const harness: string[] = [];
  const checks = files.filter((f) => f.path.startsWith('test/checks/')).map((f) => f.path);
  const properties = checks.length === 0 ? { ok: true as const, value: [] } : await tests.properties(app, checks);
  if (!properties.ok) {
    harness.push(`Property checks: ${properties.error}`);
  }
  const withSteps = steps.filter((s) => s.source !== undefined).map((s) => ({ feature: filePath({ kind: 'feature', file: s.feature.file }), steps: filePath({ kind: 'steps', feature: s.feature.file }) }));
  const scenarios = withSteps.length === 0 ? { ok: true as const, value: [] } : await tests.scenarios(app, withSteps, session.project.config.kind);
  if (!scenarios.ok) {
    harness.push(`Scenarios: ${scenarios.error}`);
  }
  return { diagnostics, properties: properties.ok ? properties.value : [], scenarios: scenarios.ok ? scenarios.value : [], harness };
}

/** Failures sorted to the unit that must change to fix them. */
export interface Attribution {
  readonly logic: ReadonlyMap<string, readonly string[]>;
  readonly steps: ReadonlyMap<string, readonly string[]>;
  /** Failures in template output: a compiler bug, never sent to the model. */
  readonly internal: readonly string[];
  readonly counterexamples: ReadonlyMap<string, Json>;
  /** Each scenario that ran and failed: its key, and the unit its failure went to. */
  readonly blamed: readonly Blamed[];
}

/** The party that last went back to the model for a failing scenario, by scenario key. */
export type Blame = Map<string, 'logic' | 'steps'>;

export interface Blamed {
  readonly key: string;
  readonly party: 'logic' | 'steps';
  readonly unit: string;
}

function push(map: Map<string, string[]>, key: string, message: string): void {
  map.set(key, [...(map.get(key) ?? []), message]);
}

/**
 * Decides which unit each failure belongs to. Type and lint findings belong to the file they are in;
 * a property failure belongs to the operation's or function's logic; a scenario that cannot run belongs to its
 * steps. A scenario that runs and fails could be either: it goes to the logic, unless the logic was
 * the last to go back to the model for it, and then to the steps. `blame` records only what went
 * back: a logic that waits for a function it uses has not been corrected, so the scenario's next
 * failure goes to it again.
 */
export function attribute(
  session: Session,
  run: GateRun,
  logic: readonly LogicUnit[],
  steps: readonly StepsUnit[],
  trees: ReadonlyMap<string, RuleTree>,
  blame: Blame,
): Attribution {
  const logicFailures = new Map<string, string[]>();
  const stepsFailures = new Map<string, string[]>();
  const internal: string[] = [...run.harness];
  const counterexamples = new Map<string, Json>();
  const blamed: Blamed[] = [];
  const logicByFile = new Map(logic.map((u) => [filePath({ kind: 'logic', name: u.callable.name }), u.callable.name]));
  const stepsByFile = new Map(steps.map((u) => [filePath({ kind: 'steps', feature: u.feature.file }), u.feature.file]));
  for (const d of run.diagnostics) {
    const operation = logicByFile.get(d.file);
    const feature = stepsByFile.get(d.file);
    if (operation !== undefined) {
      push(logicFailures, operation, `line ${d.line}: ${d.message}`);
    } else if (feature !== undefined) {
      push(stepsFailures, feature, `line ${d.line}: ${d.message}`);
    } else {
      internal.push(`${d.file}:${d.line}: ${d.message}`);
    }
  }
  for (const p of run.properties) {
    if (p.status === 'passed') {
      continue;
    }
    const tree = trees.get(p.rule);
    const operation = tree?.operation ?? p.operation;
    const claim = tree === undefined ? '' : ` The rule, as checked: ${restate(treeAsChecked(tree, [...trees.values()], session.project.shape), session.project.shape)}`;
    if (p.status === 'errored' && p.counterexample === undefined) {
      push(logicFailures, operation, `The check of rule ${p.rule} could not run: ${p.message ?? 'unknown error'}.${claim}`);
      continue;
    }
    if (p.counterexample !== undefined) {
      counterexamples.set(p.rule, p.counterexample);
    }
    push(logicFailures, operation, `Rule ${p.rule} fails for input ${canonicalJson(p.counterexample ?? null)}: ${p.message ?? 'the property does not hold'}.${claim}`);
  }
  for (const s of run.scenarios) {
    if (s.status === 'passed') {
      continue;
    }
    const step = s.step === undefined ? '' : ` at step "${s.step.keyword} ${s.step.text}" (line ${s.step.line})`;
    const message = `Scenario "${s.scenario}"${step}: ${s.status}. ${s.message ?? ''}`.trim();
    const featureFile = steps.find((u) => filePath({ kind: 'feature', file: u.feature.file }) === s.feature)?.feature.file ?? s.feature;
    const [rule] = ruleOfScenario(session.project.features, s);
    const operation = rule === undefined ? undefined : trees.get(rule.id)?.operation;
    if (s.status !== 'failed' || operation === undefined) {
      push(stepsFailures, featureFile, message);
      continue;
    }
    const key = `${featureSlug(featureFile)}:${s.line}`;
    if (blame.get(key) === 'logic') {
      blamed.push({ key, party: 'steps', unit: featureFile });
      push(stepsFailures, featureFile, `${message} The service's logic was already corrected once for this scenario, so check that the steps follow the feature and the public surface exactly.`);
    } else {
      blamed.push({ key, party: 'logic', unit: operation });
      push(logicFailures, operation, `${message} (rule ${rule?.id ?? ''}: ${rule?.text ?? ''})`);
    }
  }
  return { logic: logicFailures, steps: stepsFailures, internal, counterexamples, blamed };
}
