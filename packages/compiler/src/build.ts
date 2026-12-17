import type { Attribution, BlameEntry, BuildMode, BuildReport, GeneratedFile, Json, LogicUnit, Problem, PropertyResult, RuleTree, ScenarioResult, StepsUnit, TreeUnit, UnitFailures, UnitOutcome } from '@pickle/core';
import {
  attribute,
  blameAfter,
  cacheFile,
  cachedExamples,
  callables,
  callablesNamed,
  canonicalJson,
  emptyRanges,
  failureLines,
  filePath,
  generateApp,
  joinPath,
  lineShare,
  logicUnit,
  operationReads,
  readHashes,
  repairLine,
  roundEnds,
  ruleReports,
  ruleTreeKey,
  ruleTreeUnit,
  saveLogic,
  saveRuleTree,
  saveSteps,
  stepsUnit,
  testedFeatures,
  testingApi,
  treeProblems,
  waitLine,
  waitsFor,
  withExample,
  withMissing,
  writeLogic,
  writeSteps,
} from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';
import type { LibraryFiles } from './gates.ts';
import { runGates, writeApp } from './gates.ts';
import { loadProject } from './project.ts';
import type { Session, UnitPorts } from './session.ts';
import { openSession, unitPorts } from './session.ts';

export interface BuildResult {
  readonly report: BuildReport;
  readonly files: readonly GeneratedFile[];
}

async function libraryFiles(session: Session): Promise<LibraryFiles | string> {
  const { library, fs } = session.ports;
  const runtime = await library.runtime();
  if (session.project.config.kind === 'library') {
    return { runtime, profile: new Map() };
  }
  const source = session.project.config.profile;
  if (source.kind === 'builtin') {
    const profile = await library.profile(source.name);
    return profile === undefined ? `There is no built-in profile named "${source.name}".` : { runtime, profile };
  }
  const dir = joinPath([session.project.root, source.path]);
  const names = await fs.glob(dir, '**/*.ts');
  if (names.length === 0) {
    return `The profile folder ${source.path} has no TypeScript files.`;
  }
  const profile = new Map<string, string>();
  for (const name of names.filter((n) => !n.endsWith('.test.ts'))) {
    profile.set(name, (await fs.readText(joinPath([dir, name]))) ?? '');
  }
  return { runtime, profile };
}

/** The testing surface step definitions are written against, from the runtime the build ships. */
function apiOf(library: LibraryFiles): string {
  return testingApi(library.runtime.get('json.ts') ?? '', library.runtime.get('testing.ts') ?? '');
}

function emptyReport(service: string, mode: BuildMode, problems: readonly Problem[]): BuildReport {
  return { service, version: '', mode, ok: false, rounds: 0, rules: [], units: [], failures: [], questions: [], problems, modelCalls: 0, costMicroUsd: 0, templateLines: 0, modelLines: 0 };
}

/** Whether the model wrote a unit, and why not when it did not. */
function outcomeOf(unit: string, written: string | undefined, error: string | undefined): UnitOutcome {
  return { unit, written: written !== undefined, ...(error === undefined ? {} : { error }) };
}

function failuresOf(list: readonly UnitFailures[], unit: string): readonly string[] {
  return list.find((u) => u.unit === unit)?.failures ?? [];
}

interface Loop {
  readonly files: readonly GeneratedFile[];
  /** The units as the last round left them. */
  readonly logic: readonly LogicUnit[];
  readonly steps: readonly StepsUnit[];
  readonly last: Attribution;
  readonly properties: readonly PropertyResult[];
  readonly scenarios: readonly ScenarioResult[];
  readonly rounds: number;
}

/**
 * Generates, gates and repairs until everything passes or the repair budget is spent. The decisions
 * (attribute, withMissing, roundEnds, waitsFor, blameAfter) are built from spec/pickle;
 * spec/tla/BuildLoop.tla models them with this loop: change it with them.
 */
async function gateLoop(
  session: Session,
  library: LibraryFiles,
  trees: ReadonlyMap<string, RuleTree>,
  written: { readonly logic: readonly LogicUnit[]; readonly steps: readonly StepsUnit[] },
  examples: Map<string, readonly Json[]>,
): Promise<Loop> {
  const { config, shape, features, rules } = session.project;
  const ports = unitPorts(session);
  let { logic, steps } = written;
  let blame: readonly BlameEntry[] = [];
  const api = apiOf(library);
  await session.ports.fs.removeOwned(session.layout.rejected);
  for (let round = 0; ; round += 1) {
    const files = generateApp({
      name: config.name,
      kind: config.kind,
      version: session.version,
      shape,
      features,
      trees: [...trees.values()],
      bodies: logic.flatMap((u) => (u.body === undefined ? [] : [{ name: u.callable.name, body: u.body }])),
      steps: steps.flatMap((u) => (u.source === undefined ? [] : [{ feature: u.feature.file, source: u.source }])),
      examples: [...examples].map(([rule, list]) => ({ rule, examples: list })),
      propertyRuns: config.build.propertyRuns,
      adapters: config.adapters,
    });
    await writeApp(session, files, library);
    session.ports.reporter.progress(`  gates: round ${round + 1}`);
    const run = await runGates(session, files, steps);
    const attributed = attribute(run, logic.map((u) => u.callable.name), steps.map((u) => u.feature.file), [...trees.values()], features, shape, blame);
    const last = withMissing(
      attributed,
      logic.map((u) => outcomeOf(u.callable.name, u.body, u.generationError)),
      steps.map((u) => outcomeOf(u.feature.file, u.source, u.generationError)),
    );
    for (const c of last.counterexamples) {
      examples.set(c.rule, withExample(examples.get(c.rule) ?? [], c.example));
    }
    logic = logic.map((u) => ({ ...u, failures: failuresOf(last.logic, u.callable.name) }));
    steps = steps.map((u) => ({ ...u, failures: failuresOf(last.steps, u.feature.file) }));
    if (roundEnds(last, session.mode, round, config.build.repairRetries)) {
      return { files, logic, steps, last, properties: run.properties, scenarios: run.scenarios, rounds: round + 1 };
    }
    const failing = logic.filter((u) => u.failures.length > 0).map((u) => u.callable.name);
    const uses = logic.map((u) => ({ name: u.callable.name, uses: u.callable.kind === 'function' ? u.callable.uses : [] }));
    const sent: string[] = [];
    const repairedLogic: LogicUnit[] = [];
    for (const u of logic) {
      const waits = waitsFor(uses, failing, u.callable.name);
      if (u.failures.length > 0 && waits.length > 0) {
        session.ports.reporter.progress(waitLine(u.callable.name, waits));
        repairedLogic.push(u);
      } else if (u.failures.length > 0) {
        session.ports.reporter.progress(repairLine('logic', u.callable.name, u.failures));
        await keepRejected(session, round, files, filePath({ kind: 'logic', name: u.callable.name }), u.failures);
        repairedLogic.push(await writeLogic(ports, u, shape, rules, [...trees.values()], u.failures, config.build.model));
        sent.push(u.callable.name);
      } else {
        repairedLogic.push(u);
      }
    }
    logic = repairedLogic;
    blame = blameAfter(blame, last.blamed, sent);
    const repairedSteps: StepsUnit[] = [];
    for (const u of steps) {
      if (u.failures.length > 0) {
        session.ports.reporter.progress(repairLine('steps', u.feature.file, u.failures));
        await keepRejected(session, round, files, filePath({ kind: 'steps', feature: u.feature.file }), u.failures);
        repairedSteps.push(await writeSteps(ports, u, config.kind, api, u.failures, config.build.testModel));
      } else {
        repairedSteps.push(u);
      }
    }
    steps = repairedSteps;
  }
}

/** Each rule's tree: from the cache when its key is unchanged, otherwise from the model. */
async function ruleTreesOf(ports: UnitPorts, session: Session): Promise<TreeUnit[]> {
  const { config, shape, rules } = session.project;
  const units: TreeUnit[] = [];
  for (const rule of rules) {
    units.push(await ruleTreeUnit(ports, rule, shape, await ruleTreeKey(ports, rule, config.build.model), config.build.model));
  }
  return units;
}

/**
 * A file going back to the model stays under `.pickle/build/rejected/round-<n>/`, with every failure
 * beside it: the log names only the first, which can be a symptom, such as an unused import on a
 * line above the one that broke.
 */
async function keepRejected(session: Session, round: number, files: readonly GeneratedFile[], path: string, failures: readonly string[]): Promise<void> {
  const dir = joinPath([session.layout.rejected, `round-${String(round + 1)}`]);
  const file = files.find((f) => f.path === path);
  if (file !== undefined) {
    await session.ports.fs.writeText(joinPath([dir, path]), file.content);
  }
  await session.ports.fs.writeText(joinPath([dir, `${path}.failures.txt`]), `${failures.join('\n\n')}\n`);
}

/**
 * Builds a project: rule trees, logic and steps (from the cache, or the model in a dev build), then
 * every gate, with bounded repair. Writes the app to .pickle/build/app and, for units that passed,
 * the cache.
 */
export async function build(ports: CompilerPorts, root: string, mode: BuildMode): Promise<BuildResult> {
  const loaded = await loadProject(root, ports);
  if (loaded.project === undefined) {
    return { report: emptyReport('', mode, loaded.problems), files: [] };
  }
  const session = openSession(ports, loaded.project, mode);
  const { project } = session;
  const counted = project.config.kind === 'library' ? `${project.shape.functions.length} functions` : `${project.shape.operations.length} operations`;
  ports.reporter.progress(`pickle ${mode} build: ${project.config.name} (${project.rules.length} rules, ${counted})`);
  const library = await libraryFiles(session);
  if (typeof library === 'string') {
    return { report: emptyReport(project.config.name, mode, [...loaded.problems, { severity: 'error', code: 'no-profile', message: library }]), files: [] };
  }
  const units = unitPorts(session);
  const { build: settings } = project.config;
  const ruleTrees = await ruleTreesOf(units, session);
  const treeOf = new Map(ruleTrees.flatMap((u) => (u.tree === undefined ? [] : [[u.rule.id, u.tree] as const])));
  const problems: Problem[] = [...loaded.problems, ...treeProblems(ruleTrees, project.shape), ...emptyRanges(project.shape, project.rules, [...treeOf.values()])];
  const questions = ruleTrees.flatMap((u) => u.questions.map((question) => ({ rule: u.rule.id, question })));
  let logic: LogicUnit[] = [];
  for (const callable of callables(project.shape)) {
    const rules = project.rules.flatMap((rule) => {
      const tree = treeOf.get(rule.id);
      return tree?.operation === callable.name ? [{ rule, tree }] : [];
    });
    logic.push(await logicUnit(units, project.shape, callable, rules, session.shapeHashes, settings.model));
  }
  let steps: StepsUnit[] = [];
  for (const feature of testedFeatures(project.features)) {
    steps.push(await stepsUnit(units, project.config.kind, project.config.name, project.shape, feature, [...treeOf.values()], settings.testModel));
  }
  const examples = new Map<string, readonly Json[]>();
  for (const rule of project.rules) {
    const tree = treeOf.get(rule.id);
    const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
    if (operation !== undefined) {
      examples.set(rule.id, cachedExamples((await session.cache.read(cacheFile('examples', rule.id))) ?? null, canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes))));
    }
  }
  let loop: Loop | undefined;
  if (!problems.some((p) => p.severity === 'error') && questions.length === 0) {
    const api = apiOf(library);
    const trees = [...treeOf.values()];
    const written: LogicUnit[] = [];
    for (const u of logic) {
      written.push(await writeLogic(units, u, project.shape, project.rules, trees, [], settings.model));
    }
    const writtenSteps: StepsUnit[] = [];
    for (const u of steps) {
      writtenSteps.push(await writeSteps(units, u, project.config.kind, api, [], settings.testModel));
    }
    loop = await gateLoop(session, library, treeOf, { logic: written, steps: writtenSteps }, examples);
    logic = [...loop.logic];
    steps = [...loop.steps];
    for (const u of ruleTrees) {
      const operation = u.tree?.operation;
      if (operation !== undefined && failuresOf(loop.last.logic, operation).length === 0) {
        await saveRuleTree(units, u, project.shape);
      }
    }
    for (const u of logic.filter((x) => x.failures.length === 0)) {
      await saveLogic(units, u);
    }
    for (const u of steps.filter((x) => x.failures.length === 0)) {
      await saveSteps(units, u);
    }
    for (const [rule, list] of examples) {
      const tree = treeOf.get(rule);
      const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
      if (list.length > 0 && operation !== undefined) {
        await session.cache.write(cacheFile('examples', rule), { rule, signature: canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes)), examples: [...list] });
      }
    }
  }
  const failures = loop === undefined ? [] : failureLines(loop.last);
  const lines = lineShare(loop?.files ?? [], [...library.runtime.values(), ...library.profile.values()]);
  const gates = loop === undefined ? {} : { gates: { properties: loop.properties, scenarios: loop.scenarios, failing: loop.last.logic.map((u) => u.unit) } };
  const report: BuildReport = {
    service: project.config.name,
    version: session.version,
    mode,
    ok: loop !== undefined && failures.length === 0,
    rounds: loop?.rounds ?? 0,
    rules: ruleReports({ rules: ruleTrees, features: project.features, shape: project.shape, ...gates }),
    units: [
      ...ruleTrees.map((u) => ({ kind: 'rule-tree' as const, name: u.rule.id, status: u.status, attempts: u.status === 'reused' ? 0 : 1 })),
      ...logic.map((u) => ({ kind: 'logic' as const, name: u.callable.name, status: u.failures.length > 0 ? 'failed' : u.status, attempts: u.attempts })),
      ...steps.map((u) => ({ kind: 'steps' as const, name: u.feature.file, status: u.failures.length > 0 ? 'failed' : u.status, attempts: u.attempts })),
    ],
    failures,
    questions,
    problems,
    modelCalls: session.modelCalls,
    costMicroUsd: session.costMicroUsd,
    templateLines: lines.template,
    modelLines: lines.model,
  };
  await ports.fs.writeText(session.layout.report, `${JSON.stringify(report, null, 2)}\n`);
  return { report, files: loop?.files ?? [] };
}
