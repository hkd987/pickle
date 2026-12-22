// Plants bugs in what the model wrote and lists what the gates miss. It builds each example as a
// release, breaks each logic body in small ways one at a time, and runs the example's scenarios and
// property checks against every break. A break the type check refuses is not counted: it could never
// have been accepted. See docs/planted-bugs.md for how to read the list.
//
//   bun tools/plant-bugs.ts [project folder ...]     (default: every example)
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AppKind } from '../packages/core/src/index.ts';
import type { Break } from '../packages/adapters/src/index.ts';
import { breaksOf, bunTestRunner, fileTypeCheck } from '../packages/adapters/src/index.ts';

const REPO = join(import.meta.dir, '..');
const CLI = join(REPO, 'packages', 'cli', 'src', 'bin.ts');

/** What the report of a build says about one rule. */
interface Rule {
  readonly id: string;
  readonly text: string;
  readonly operation?: string;
  readonly scenarios: readonly { readonly feature: string; readonly line: number }[];
}

interface Planted extends Break {
  /** The logic file, relative to the app, and the operation or function it holds. */
  readonly file: string;
  readonly unit: string;
}

/** The rules whose scenarios, and whose property checks, a break failed. */
interface Noticed {
  readonly scenarios: ReadonlySet<string>;
  readonly properties: ReadonlySet<string>;
}

interface Outcome {
  /** Its place in the list of breaks, since several are tried at once. */
  readonly at: number;
  readonly planted: Planted;
  readonly noticed: Noticed;
}

/** The rules of every scenario or check there is: what a run that could not finish counts as. */
const EVERY = 'every rule';

async function releaseBuild(project: string, to: string): Promise<string> {
  await cp(project, to, { recursive: true, filter: (source) => !source.startsWith(join(project, '.pickle', 'build')) });
  const child = Bun.spawn([process.execPath, CLI, 'build', '--release', '--dir', to], { stdout: 'pipe', stderr: 'pipe', env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) {
    throw new Error(`The release build of ${project} failed:\n${out}${err}`);
  }
  return join(to, '.pickle', 'build');
}

/** Runs an app's gates, and says which rules they fail. */
async function gates(app: string, rules: readonly Rule[]): Promise<Noticed> {
  const runner = bunTestRunner({ testkit: join(REPO, 'packages', 'testkit', 'src', 'index.ts'), memo: false, workers: 1, timeoutMs: 20_000 });
  const kind: AppKind = existsSync(join(app, 'src', 'http', 'routes.ts')) ? 'service' : 'library';
  const stepFiles = (await readdir(join(app, 'test', 'steps'), { recursive: true })).filter((name) => name.endsWith('.steps.ts')).sort();
  const features = stepFiles.map((name) => ({ feature: `features/${name.replace(/\.steps\.ts$/u, '.feature')}`, steps: `test/steps/${name}` }));
  const checks = (await readdir(join(app, 'test', 'checks'))).filter((name) => name.endsWith('.check.ts')).sort().map((name) => `test/checks/${name}`);
  const byScenario = new Map(rules.flatMap((rule) => rule.scenarios.map(({ feature, line }) => [`${feature}:${String(line)}`, rule.id] as const)));
  const scenarios = await runner.scenarios(app, features, kind);
  const properties = await runner.properties(app, checks);
  return {
    scenarios: new Set(scenarios.ok ? scenarios.value.flatMap((each) => (each.status === 'passed' ? [] : [byScenario.get(`${each.feature}:${String(each.line)}`) ?? EVERY])) : [EVERY]),
    properties: new Set(properties.ok ? properties.value.flatMap((each) => (each.status === 'passed' ? [] : [each.rule])) : [EVERY]),
  };
}

const noticedBy = (rules: ReadonlySet<string>, rule: string): boolean => rules.has(rule) || rules.has(EVERY);
const count = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? '' : 's'}`;

async function plant(project: string, work: string): Promise<void> {
  const name = project.replace(`${REPO}/`, '');
  const built = await releaseBuild(project, join(work, 'project'));
  const app = join(built, 'app');
  const { rules } = JSON.parse(await readFile(join(built, 'report.json'), 'utf8')) as { readonly rules: readonly Rule[] };
  const before = await gates(app, rules);
  if (before.scenarios.size + before.properties.size > 0) {
    throw new Error(`${name} fails its gates before anything is broken: ${[...before.scenarios, ...before.properties].join(', ')}`);
  }

  const passesTypes = fileTypeCheck(app, [join(REPO, 'node_modules', '@types')]);
  const files = (await readdir(join(app, 'src', 'logic'))).filter((file) => file.endsWith('.ts')).sort().map((file) => `src/logic/${file}`);
  const all: Planted[] = [];
  for (const file of files) {
    const source = await readFile(join(app, file), 'utf8');
    if (!passesTypes(file, source)) {
      throw new Error(`${name}: ${file} does not pass the type check before it is broken.`);
    }
    const unit = /^\/\/ Generated by pickle for \w+ (\w+)\./u.exec(source)?.[1];
    if (unit === undefined) {
      throw new Error(`${name}: ${file} does not say what it was generated for.`);
    }
    all.push(...breaksOf(file, source).map((each) => ({ ...each, file, unit })));
  }
  const planted = all.filter((each) => passesTypes(each.file, each.source));

  const queue = [...planted.entries()];
  const outcomes: Outcome[] = [];
  await Promise.all(
    Array.from({ length: availableParallelism() }, async (_, worker) => {
      const copy = join(work, `worker-${String(worker)}`, 'app');
      await cp(app, copy, { recursive: true });
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const [at, planted] = next;
        const path = join(copy, planted.file);
        await writeFile(path, planted.source);
        outcomes.push({ at, planted, noticed: await gates(copy, rules) });
        await cp(join(app, planted.file), path);
      }
    }),
  );
  print(name, rules, all.length - planted.length, outcomes.sort((a, b) => a.at - b.at));
}

function print(name: string, rules: readonly Rule[], refusedByTypes: number, outcomes: readonly Outcome[]): void {
  const byScenarios = outcomes.filter(({ noticed }) => noticed.scenarios.size > 0);
  const byProperties = outcomes.filter(({ noticed }) => noticed.properties.size > 0);
  const byPropertiesAlone = byProperties.filter(({ noticed }) => noticed.scenarios.size === 0);
  const missed = outcomes.filter(({ noticed }) => noticed.scenarios.size + noticed.properties.size === 0);
  console.log(`\n${name}: ${count(rules.length, 'rule')}, ${count(outcomes.length, 'break')} the type check allows (${String(refusedByTypes)} more it refuses)`);
  console.log(`  ${String(byScenarios.length)} noticed by a scenario, ${String(byProperties.length)} by a property check (${String(byPropertiesAlone.length)} of them by no scenario), ${String(missed.length)} by nothing`);
  console.log('  breaks in its function that each rule\'s own scenarios noticed:');
  for (const rule of rules) {
    const own = outcomes.filter(({ planted }) => planted.unit === rule.operation);
    const seen = own.filter(({ noticed }) => noticedBy(noticed.scenarios, rule.id)).length;
    console.log(`    ${seen === 0 ? 'NONE ' : '     '}${String(seen).padStart(3)} of ${String(own.length).padEnd(3)} ${rule.id}${rule.operation === undefined ? ' (no function)' : ` (${rule.operation})`}`);
  }
  if (missed.length > 0) {
    console.log('  breaks nothing noticed:');
    for (const { planted } of missed) {
      console.log(`    ${planted.file}:${String(planted.line)}  ${planted.before}  ->  ${planted.after}`);
    }
  }
}

const chosen = process.argv.slice(2).map((path) => resolve(path));
const examples = readdirSync(join(REPO, 'examples')).sort().map((name) => join(REPO, 'examples', name)).filter((dir) => existsSync(join(dir, 'pickle.json')));
for (const project of chosen.length > 0 ? chosen : examples) {
  const work = await mkdtemp(join(tmpdir(), 'pickle-plant-'));
  try {
    await plant(project, work);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
