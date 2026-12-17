import type { GeneratedFile, Json, Problem, PropertyResult, RuleTree, ScenarioResult } from '@pickle/core';
import { callables, callablesNamed, canonicalJson, filePath, generateApp, operationReads, readHashes, restate, ruleOfScenario, treeAsChecked } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';
import { CACHE_FILES, cachedExamples, withExample } from './cache.ts';
import type { Attribution, Blame, LibraryFiles } from './gates.ts';
import { attribute, runGates, writeApp } from './gates.ts';
import { joinPath, loadProject } from './project.ts';
import type { BuildMode, LogicUnit, Session, StepsUnit, TreeUnit } from './session.ts';
import { openSession } from './session.ts';
import { emptyRanges } from './ranges.ts';
import { logicUnit, ruleTreeUnit, saveLogic, saveRuleTree, saveSteps, stepsUnit, testedFeatures, writeLogic, writeSteps } from './units.ts';

export type RuleVerdict = 'verified' | 'failed' | 'not-built';

export interface RuleReport {
  readonly id: string;
  readonly text: string;
  readonly level: 'standard' | 'proved';
  readonly operation?: string;
  readonly restated?: string;
  readonly property?: PropertyResult;
  readonly scenarios: readonly ScenarioResult[];
  readonly verdict: RuleVerdict;
}

export interface BuildReport {
  readonly service: string;
  readonly version: string;
  readonly mode: BuildMode;
  readonly ok: boolean;
  readonly rounds: number;
  readonly rules: readonly RuleReport[];
  readonly units: readonly { readonly kind: 'rule-tree' | 'logic' | 'steps'; readonly name: string; readonly status: string; readonly attempts: number }[];
  readonly failures: readonly string[];
  readonly questions: readonly { readonly rule: string; readonly question: string }[];
  readonly problems: readonly Problem[];
  readonly modelCalls: number;
  readonly costUsd: number;
  readonly templateShare: number;
}

export interface BuildResult {
  readonly report: BuildReport;
  readonly files: readonly GeneratedFile[];
}

function lineCount(text: string): number {
  return text.split('\n').filter((l) => l.trim().length > 0).length;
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
  const dir = joinPath(session.project.root, source.path);
  const names = await fs.glob(dir, '**/*.ts');
  if (names.length === 0) {
    return `The profile folder ${source.path} has no TypeScript files.`;
  }
  const profile = new Map<string, string>();
  for (const name of names.filter((n) => !n.endsWith('.test.ts'))) {
    profile.set(name, (await fs.readText(joinPath(dir, name))) ?? '');
  }
  return { runtime, profile };
}

/** The testing API text step definitions are written against, from the runtime the build ships. */
function testingApi(library: LibraryFiles): string {
  const json = library.runtime.get('json.ts') ?? '';
  const testing = library.runtime.get('testing.ts') ?? '';
  const jsonTypes = json.split('\n').filter((l) => !l.startsWith('import')).join('\n');
  return `${jsonTypes.trim()}\n\n${testing.replace(/^import[^\n]*\n/gmu, '').trim()}`;
}

function emptyReport(service: string, mode: BuildMode, problems: readonly Problem[]): BuildReport {
  return { service, version: '', mode, ok: false, rounds: 0, rules: [], units: [], failures: [], questions: [], problems, modelCalls: 0, costUsd: 0, templateShare: 1 };
}

/** A unit the model wrote nothing for fails, whatever the gates said about the placeholder in its place. */
function withMissing(last: Attribution, logic: readonly LogicUnit[], steps: readonly StepsUnit[]): Attribution {
  const missing = (have: string | undefined, error: string | undefined, list: readonly string[] | undefined): readonly string[] | undefined =>
    have === undefined ? [`nothing was generated: ${error ?? 'no answer'}`, ...(list ?? [])] : list;
  const logicFailures = new Map(last.logic);
  for (const u of logic) {
    const list = missing(u.body, u.generationError, logicFailures.get(u.callable.name));
    if (list !== undefined) {
      logicFailures.set(u.callable.name, list);
    }
  }
  const stepFailures = new Map(last.steps);
  for (const u of steps) {
    const list = missing(u.source, u.generationError, stepFailures.get(u.feature.file));
    if (list !== undefined) {
      stepFailures.set(u.feature.file, list);
    }
  }
  return { ...last, logic: logicFailures, steps: stepFailures };
}

interface Loop {
  readonly files: readonly GeneratedFile[];
  readonly last: Attribution;
  readonly properties: readonly PropertyResult[];
  readonly scenarios: readonly ScenarioResult[];
  readonly rounds: number;
}

/**
 * Generates, gates and repairs until everything passes or the repair budget is spent.
 * spec/tla/BuildLoop.tla models this loop, `waitsFor` and gates.ts `attribute`: change it with them.
 */
async function gateLoop(
  session: Session,
  library: LibraryFiles,
  trees: ReadonlyMap<string, RuleTree>,
  logic: readonly LogicUnit[],
  steps: readonly StepsUnit[],
  examples: Map<string, readonly Json[]>,
): Promise<Loop> {
  const { config, shape, features } = session.project;
  const blame: Blame = new Map();
  const api = testingApi(library);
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
    });
    await writeApp(session, files, library);
    session.ports.reporter.progress(`  gates: round ${round + 1}`);
    const run = await runGates(session, files, steps);
    const last = withMissing(attribute(session, run, logic, steps, trees, blame), logic, steps);
    for (const [rule, example] of last.counterexamples) {
      examples.set(rule, withExample(examples.get(rule) ?? [], example));
    }
    for (const u of logic) {
      u.failures = last.logic.get(u.callable.name) ?? [];
    }
    for (const u of steps) {
      u.failures = last.steps.get(u.feature.file) ?? [];
    }
    const clean = last.logic.size === 0 && last.steps.size === 0 && last.internal.length === 0;
    if (clean || last.internal.length > 0 || session.mode === 'release' || round >= config.build.repairRetries) {
      return { files, last, properties: run.properties, scenarios: run.scenarios, rounds: round + 1 };
    }
    const failing = new Set(logic.filter((u) => u.failures.length > 0).map((u) => u.callable.name));
    const uses = new Map(logic.map((u) => [u.callable.name, u.callable.kind === 'function' ? u.callable.uses : []]));
    const sent = new Set<string>();
    for (const u of logic) {
      const waits = waitsFor(uses, failing, u.callable.name);
      if (u.failures.length > 0 && waits.length > 0) {
        session.ports.reporter.progress(`  wait: logic for ${u.callable.name} until ${waits.join(', ')} pass`);
      } else if (u.failures.length > 0) {
        session.ports.reporter.progress(repairLine('logic', u.callable.name, u.failures));
        await keepRejected(session, round, files, filePath({ kind: 'logic', name: u.callable.name }), u.failures);
        await writeLogic(session, u, trees, u.failures);
        sent.add(u.callable.name);
      }
    }
    for (const b of last.blamed) {
      if (b.party === 'steps' || sent.has(b.unit)) {
        blame.set(b.key, b.party);
      }
    }
    for (const u of steps) {
      if (u.failures.length > 0) {
        session.ports.reporter.progress(repairLine('steps', u.feature.file, u.failures));
        await keepRejected(session, round, files, filePath({ kind: 'steps', feature: u.feature.file }), u.failures);
        await writeSteps(session, u, api, u.failures);
      }
    }
  }
}

/**
 * The functions a failing function waits for: those it uses that also failed this round, less any
 * that can reach it back. Those share a cycle with it, so their failure may be its own, and they go
 * back to the model with it. A cycle that waited on itself would spend every round until the budget
 * ran out, even when the function closing it passed its checks this round (spec/tla found this).
 */
function waitsFor(uses: ReadonlyMap<string, readonly string[]>, failing: ReadonlySet<string>, name: string): string[] {
  return (uses.get(name) ?? []).filter((used) => failing.has(used) && !reaches(uses, used, name));
}

function reaches(uses: ReadonlyMap<string, readonly string[]>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const next = [from];
  for (let at = next.pop(); at !== undefined; at = next.pop()) {
    if (at === to) {
      return true;
    }
    if (!seen.has(at)) {
      seen.add(at);
      next.push(...(uses.get(at) ?? []));
    }
  }
  return false;
}

/**
 * A file going back to the model stays under `.pickle/build/rejected/round-<n>/`, with every failure
 * beside it: the log names only the first, which can be a symptom, such as an unused import on a
 * line above the one that broke.
 */
async function keepRejected(session: Session, round: number, files: readonly GeneratedFile[], path: string, failures: readonly string[]): Promise<void> {
  const dir = joinPath(session.layout.rejected, `round-${String(round + 1)}`);
  const file = files.find((f) => f.path === path);
  if (file !== undefined) {
    await session.ports.fs.writeText(joinPath(dir, path), file.content);
  }
  await session.ports.fs.writeText(joinPath(dir, `${path}.failures.txt`), `${failures.join('\n\n')}\n`);
}

/** Why a unit goes back to the model: the first line of its first failure, so the log shows what each repair was for. */
function repairLine(purpose: string, unit: string, failures: readonly string[]): string {
  const first = (failures[0] ?? '').split('\n')[0] ?? '';
  const more = failures.length > 1 ? ` (and ${String(failures.length - 1)} more)` : '';
  return `  repair: ${purpose} for ${unit}: ${first.length > 200 ? `${first.slice(0, 200)}...` : first}${more}`;
}

function ruleReports(session: Session, units: readonly TreeUnit[], loop: Loop | undefined): readonly RuleReport[] {
  const trees = units.flatMap((u) => (u.tree === undefined ? [] : [u.tree]));
  return units.map((u) => {
    const property = loop?.properties.find((p) => p.rule === u.rule.id);
    const scenarios = (loop?.scenarios ?? []).filter((s) => ruleOfScenario(session.project.features, s).some((r) => r.id === u.rule.id));
    const operation = u.tree?.operation;
    const failed = (property !== undefined && property.status !== 'passed') || scenarios.some((s) => s.status !== 'passed') || (operation !== undefined && (loop?.last.logic.has(operation) ?? true));
    return {
      id: u.rule.id,
      text: u.rule.text,
      level: u.rule.level,
      ...(operation === undefined ? {} : { operation }),
      ...(u.tree === undefined ? {} : { restated: restate(treeAsChecked(u.tree, trees, session.project.shape), session.project.shape) }),
      ...(property === undefined ? {} : { property }),
      scenarios,
      verdict: loop === undefined || u.tree === undefined ? 'not-built' : failed ? 'failed' : 'verified',
    };
  });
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
  const treeUnits: TreeUnit[] = [];
  for (const rule of project.rules) {
    treeUnits.push(await ruleTreeUnit(session, rule));
  }
  const trees = new Map(treeUnits.flatMap((u) => (u.tree === undefined ? [] : [[u.rule.id, u.tree] as const])));
  const problems: Problem[] = [...loaded.problems];
  const questions = treeUnits.flatMap((u) => u.questions.map((question) => ({ rule: u.rule.id, question })));
  for (const u of treeUnits.filter((t) => t.tree === undefined && t.questions.length === 0)) {
    problems.push({ severity: 'error', code: 'rule-not-understood', message: `Rule ${u.rule.id} could not be turned into a checkable claim: ${u.problems.join(' ')}`, location: u.rule.location });
  }
  const logic: LogicUnit[] = [];
  for (const callable of callables(project.shape)) {
    const rules = project.rules.flatMap((rule) => {
      const tree = trees.get(rule.id);
      return tree?.operation === callable.name ? [{ rule, tree }] : [];
    });
    if (rules.length === 0 && treeUnits.every((u) => u.tree !== undefined)) {
      const what = callable.kind === 'function' ? 'Function' : 'Operation';
      problems.push({ severity: 'error', code: `${callable.kind}-without-rule`, message: `${what} ${callable.name} has no rule, so nothing says what it should do. Add a Rule: about it to a feature file.` });
    }
    logic.push(logicUnit(session, callable, rules));
  }
  problems.push(...emptyRanges(project.shape, project.rules, trees));
  const steps = testedFeatures(project.features).map((f) => stepsUnit(session, f, trees));
  const examples = new Map<string, readonly Json[]>();
  for (const rule of project.rules) {
    const tree = trees.get(rule.id);
    const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
    if (operation !== undefined) {
      examples.set(rule.id, cachedExamples(await session.cache.read(CACHE_FILES.examples(rule.id)), canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes))));
    }
  }
  let loop: Loop | undefined;
  if (!problems.some((p) => p.severity === 'error') && questions.length === 0) {
    const api = testingApi(library);
    for (const u of logic) {
      await writeLogic(session, u, trees, []);
    }
    for (const u of steps) {
      await writeSteps(session, u, api, []);
    }
    loop = await gateLoop(session, library, trees, logic, steps, examples);
    for (const u of treeUnits) {
      const operation = u.tree?.operation;
      if (operation !== undefined && !loop.last.logic.has(operation)) {
        await saveRuleTree(session, u);
      }
    }
    for (const u of logic.filter((x) => x.failures.length === 0)) {
      await saveLogic(session, u);
    }
    for (const u of steps.filter((x) => x.failures.length === 0)) {
      await saveSteps(session, u);
    }
    for (const [rule, list] of examples) {
      const tree = trees.get(rule);
      const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
      if (list.length > 0 && operation !== undefined) {
        await session.cache.write(CACHE_FILES.examples(rule), { rule, signature: canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes)), examples: [...list] });
      }
    }
  }
  const failures = loop === undefined ? [] : [
    ...loop.last.internal.map((m) => `compiler: ${m}`),
    ...[...loop.last.logic].flatMap(([op, list]) => list.map((m) => `logic ${op}: ${m}`)),
    ...[...loop.last.steps].flatMap(([feature, list]) => list.map((m) => `steps ${feature}: ${m}`)),
  ];
  const modelLines = (loop?.files ?? []).filter((f) => f.origin === 'model').reduce((n, f) => n + lineCount(f.content), 0);
  const templateLines = (loop?.files ?? []).filter((f) => f.origin === 'template').reduce((n, f) => n + lineCount(f.content), 0) + [...library.runtime.values(), ...library.profile.values()].reduce((n, t) => n + lineCount(t), 0);
  const report: BuildReport = {
    service: project.config.name,
    version: session.version,
    mode,
    ok: loop !== undefined && failures.length === 0,
    rounds: loop?.rounds ?? 0,
    rules: ruleReports(session, treeUnits, loop),
    units: [
      ...treeUnits.map((u) => ({ kind: 'rule-tree' as const, name: u.rule.id, status: u.status, attempts: u.status === 'reused' ? 0 : 1 })),
      ...logic.map((u) => ({ kind: 'logic' as const, name: u.callable.name, status: u.failures.length > 0 ? 'failed' : u.status, attempts: u.attempts })),
      ...steps.map((u) => ({ kind: 'steps' as const, name: u.feature.file, status: u.failures.length > 0 ? 'failed' : u.status, attempts: u.attempts })),
    ],
    failures,
    questions,
    problems,
    modelCalls: session.modelCalls,
    costUsd: session.costUsd,
    templateShare: templateLines + modelLines === 0 ? 1 : templateLines / (templateLines + modelLines),
  };
  await ports.fs.writeText(session.layout.report, `${JSON.stringify(report, null, 2)}\n`);
  return { report, files: loop?.files ?? [] };
}
