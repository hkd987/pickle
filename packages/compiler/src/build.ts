import type { BuildMode, BuildReport, GeneratedFile, LogicUnit, Loop, LoopTask, Ports, Problem, RuleExamples, StepsUnit, TreeUnit, UnitFailures } from '@pickle/core';
import {
  cacheFile,
  cachedExamples,
  callables,
  callablesNamed,
  canonicalJson,
  emptyRanges,
  failureLines,
  gateLoop,
  libraryFiles,
  lineShare,
  logicUnit,
  operationReads,
  readHashes,
  ruleReports,
  ruleTreeKey,
  ruleTreeUnit,
  saveLogic,
  saveRuleTree,
  saveSteps,
  stepsUnit,
  testedFeatures,
  testingSurface,
  treeProblems,
  writeLogic,
  writeSteps,
} from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';
import { loadProject } from './project.ts';
import type { Session } from './session.ts';
import { openSession, sessionPorts } from './session.ts';

export interface BuildResult {
  readonly report: BuildReport;
  readonly files: readonly GeneratedFile[];
}

function emptyReport(service: string, mode: BuildMode, problems: readonly Problem[]): BuildReport {
  return { service, version: '', mode, ok: false, rounds: 0, rules: [], units: [], failures: [], questions: [], problems, modelCalls: 0, costMicroUsd: 0, templateLines: 0, modelLines: 0 };
}

function failuresOf(list: readonly UnitFailures[], unit: string): readonly string[] {
  return list.find((u) => u.unit === unit)?.failures ?? [];
}

/** Each rule's tree: from the cache when its key is unchanged, otherwise from the model. */
async function ruleTreesOf(ports: Ports, session: Session): Promise<TreeUnit[]> {
  const { config, shape, rules } = session.project;
  const units: TreeUnit[] = [];
  for (const rule of rules) {
    units.push(await ruleTreeUnit(ports, rule, shape, await ruleTreeKey(ports, rule, config.build.model), config.build.model));
  }
  return units;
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
  const units = sessionPorts(session);
  const read = await libraryFiles(units, project.root, project.config);
  if (!read.ok) {
    return { report: emptyReport(project.config.name, mode, [...loaded.problems, { severity: 'error', code: 'no-profile', message: read.error }]), files: [] };
  }
  const library = read.value;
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
  const examples: RuleExamples[] = [];
  for (const rule of project.rules) {
    const tree = treeOf.get(rule.id);
    const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
    if (operation !== undefined) {
      examples.push({ rule: rule.id, examples: cachedExamples((await session.cache.read(cacheFile('examples', rule.id))) ?? null, canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes))) });
    }
  }
  let loop: Loop | undefined;
  if (!problems.some((p) => p.severity === 'error') && questions.length === 0) {
    const api = testingSurface(library);
    const trees = [...treeOf.values()];
    const written: LogicUnit[] = [];
    for (const u of logic) {
      written.push(await writeLogic(units, u, project.shape, project.rules, trees, [], settings.model));
    }
    const writtenSteps: StepsUnit[] = [];
    for (const u of steps) {
      writtenSteps.push(await writeSteps(units, u, project.config.kind, api, [], settings.testModel));
    }
    const task: LoopTask = { config: project.config, shape: project.shape, features: project.features, rules: project.rules, trees, adapters: project.adapters, library, layout: session.layout, mode, version: session.version };
    loop = await gateLoop(units, task, written, writtenSteps, examples);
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
    for (const { rule, examples: list } of loop.examples) {
      const tree = treeOf.get(rule);
      const [operation] = tree === undefined ? [] : callablesNamed(project.shape, tree.operation);
      if (list.length > 0 && operation !== undefined) {
        await session.cache.write(cacheFile('examples', rule), { rule, signature: canonicalJson(readHashes(operationReads(project.shape, operation), session.shapeHashes)), examples: [...list] });
      }
    }
  }
  const failures = loop === undefined ? [] : failureLines(loop.last);
  const lines = lineShare(loop?.files ?? [], [...library.runtime, ...library.profile].map((f) => f.content));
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
