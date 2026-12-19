import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import type { AppKind, Json, PropertyResult, Result, ScenarioResult } from '@pickle/core';
import { decodePropertyResults, decodeScenarioResults, err, ok } from '@pickle/core';
import type { Library, TestRunner } from '@pickle/ports';
import { bunData, plain } from './basics.ts';
import type { ModuleCache } from './memo.ts';
import { adapterParts, digest, folderParts, importParts, readMemo, writeMemo } from './memo.ts';

export interface TestRunnerOptions {
  /** The testkit's entry file, imported by the harness. */
  readonly testkit: string;
  /** The bun executable that runs the harness. */
  readonly bun?: string;
  readonly timeoutMs?: number;
  /** Whether a run whose every input is unchanged reuses the passes the last run kept. Default true. */
  readonly memo?: boolean;
  /** The most child processes the property checks are split across. Default: one per core. */
  readonly workers?: number;
}

const lit = (text: string): string => JSON.stringify(text);

function propertiesHarness(testkit: string, appDir: string, checks: readonly string[]): string {
  return [
    `import { runCheck } from ${lit(testkit)};`,
    `const checks = ${JSON.stringify(checks.map((c) => ({ path: join(appDir, c), rule: c.replace(/^.*\//u, '').replace(/\.check\.ts$/u, '') })))};`,
    'const out = [];',
    'for (const c of checks) {',
    '  try {',
    '    const m = await import(c.path);',
    '    out.push(runCheck(m.check));',
    '  } catch (error) {',
    "    out.push({ rule: c.rule, operation: '', status: 'errored', runs: 0, message: error instanceof Error ? error.message : String(error) });",
    '  }',
    '}',
    'await Bun.write(process.argv[2], JSON.stringify(out));',
    '',
  ].join('\n');
}

/** How the harness makes a fresh app for each scenario: a service with an empty store, or a library's functions. */
function appUnderTest(kind: AppKind, appDir: string, token: string): { readonly imports: readonly string[]; readonly newService: readonly string[] } {
  if (kind === 'library') {
    return {
      imports: [
        `import * as registry from ${lit(join(appDir, 'test/calls.ts'))};`,
        // A library with a command line has src/command.ts; World.command runs its runCommandLine.
        `const commandFile = ${lit(join(appDir, 'src/command.ts'))};`,
        'const commandLine = (await Bun.file(commandFile).exists()) ? (await import(commandFile)).runCommandLine : undefined;',
      ],
      newService: [
        '  newService: async () => ({',
        '    handle: async () => new Response(null, { status: 404 }),',
        '    close: async () => {},',
        '    calls: registry.calls,',
        "    ...('workflows' in registry ? { workflows: registry.workflows, ports: registry.ports } : {}),",
        '    ...(commandLine === undefined ? {} : { command: commandLine }),',
        '  }),',
      ],
    };
  }
  return {
    // The roles the routes need, from the contract: the scenario user holds them all with `token`,
    // and each set of them with its own token, so a step can sign in with only some.
    imports: [
      `import { bindPorts } from ${lit(join(appDir, 'lib/profile/index.ts'))};`,
      `import { buildApp } from ${lit(join(appDir, 'lib/runtime/index.ts'))};`,
      `import { routes } from ${lit(join(appDir, 'src/http/routes.ts'))};`,
      `import { tables } from ${lit(join(appDir, 'src/schema.ts'))};`,
      `const contractFile = Bun.file(${lit(join(appDir, 'contract.json'))});`,
      'const contract = (await contractFile.exists()) ? await contractFile.json() : { routes: [] };',
      // Each call's route, by its name: a request on an operation's route reached that operation.
      'const callRoutes = (contract.calls ?? []).map((call) => ({ name: call.name, method: call.method, path: call.path }));',
      "const roles = [...new Set(contract.routes.flatMap((route) => route.roles ?? []))].sort();",
      'const roleSets = roles.reduce((sets, role) => sets.concat(sets.map((set) => [...set, role])), [[]]);',
      `const tokenFor = (held) => { const kept = roles.filter((role) => held.includes(role)); return kept.length === roles.length ? ${lit(token)} : ${lit(`${token}-`)} + (kept.length === 0 ? 'without-roles' : kept.join('.')); };`,
      "const apiTokens = roleSets.map((set) => `tester${set.length === 0 ? '' : ':' + set.join('+')}=${tokenFor(set)}`).join(',');",
    ],
    newService: [
      '  tokenFor,',
      '  newService: async () => {',
      "    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_API_TOKENS: apiTokens, PICKLE_LOG: 'silent' });",
      // A table the service adopts is kept by another system, so the empty scenario store has a
      // stand-in made first: the adopted table, with only the columns the service uses.
      '    const standIns = tables.filter((t) => t.adopts !== undefined).map((t) => ({ name: t.adopts, columns: t.columns.map((c) => ({ name: c.column ?? c.name, kind: c.kind, initial: c.initial })) }));',
      '    if (standIns.length > 0) await adapters.store.migrate(standIns);',
      '    await adapters.store.migrate(tables);',
      '    const app = buildApp(routes, adapters);',
      '    return { handle: (request) => app.handle(request), close: () => adapters.store.close(), routes: callRoutes };',
      '  },',
    ],
  };
}

function scenariosHarness(testkit: string, appDir: string, features: readonly { readonly feature: string; readonly steps: string }[], kind: AppKind): string {
  const token = 'scenario-runner-token';
  const app = appUnderTest(kind, appDir, token);
  return [
    `import { runScenarios } from ${lit(testkit)};`,
    ...app.imports,
    `const list = ${JSON.stringify(features.map((f) => ({ file: f.feature, source: join(appDir, f.feature), steps: join(appDir, f.steps) })))};`,
    'const features = [];',
    'const broken = [];',
    'for (const f of list) {',
    '  let source;',
    '  try {',
    '    source = await Bun.file(f.source).text();',
    '  } catch (error) {',
    "    broken.push({ feature: f.file, scenario: '(feature file)', line: 0, status: 'errored', message: error instanceof Error ? error.message : String(error) });",
    '    continue;',
    '  }',
    '  try {',
    '    const m = await import(f.steps);',
    "    if (!Array.isArray(m.steps)) throw new Error('The module does not export `steps` as a list.');",
    '    features.push({ file: f.file, source, steps: m.steps });',
    '  } catch (error) {',
    "    broken.push({ feature: f.file, scenario: '(step definitions)', line: 0, status: 'errored', message: error instanceof Error ? error.message : String(error) });",
    '  }',
    '}',
    'const verdicts = await runScenarios({',
    '  features,',
    `  token: ${lit(token)},`,
    ...app.newService,
    '});',
    'await Bun.write(process.argv[2], JSON.stringify([...broken, ...verdicts]));',
    '',
  ].join('\n');
}

async function runHarness(options: TestRunnerOptions, appDir: string, name: string, source: string): Promise<Result<Json, string>> {
  const dir = join(dirname(appDir), 'harness');
  const script = join(dir, `${name}.ts`);
  const output = join(dir, `${name}.json`);
  let child: Bun.Subprocess<'ignore', 'pipe', 'pipe'>;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(script, source, 'utf8');
    await rm(output, { force: true });
    child = Bun.spawn([options.bun ?? process.execPath, script, output], {
      cwd: dir,
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: options.timeoutMs ?? 300_000,
      env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' },
    });
  } catch (error) {
    return err(`The ${name} run could not start: ${error instanceof Error ? error.message : String(error)}`);
  }
  const [, errText, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  let text: string;
  try {
    text = await readFile(output, 'utf8');
  } catch {
    return err(`The ${name} run stopped before reporting (exit ${code}${child.signalCode === null ? '' : `, ${child.signalCode}`}): ${plain(errText).slice(-2000)}`);
  }
  return bunData.json(text);
}

/** What every run reads besides the app: this runner, the testkit and what it imports, and Bun. */
async function runnerParts(options: TestRunnerOptions, cache: ModuleCache): Promise<readonly string[]> {
  return [Bun.version, options.bun ?? process.execPath, ...(await adapterParts(import.meta.path)), ...(await importParts([options.testkit], dirname(options.testkit), cache))];
}

/** Checks dealt out in turn to at most `count` groups, so that slow and quick checks mix. */
function deal<T>(items: readonly T[], count: number): readonly (readonly T[])[] {
  const groups = Array.from({ length: Math.max(1, Math.min(count, items.length)) }, (): T[] => []);
  items.forEach((item, index) => groups[index % groups.length]?.push(item));
  return groups;
}

async function runProperties(options: TestRunnerOptions, appDir: string, checks: readonly string[]): Promise<Result<readonly PropertyResult[], string>> {
  if (checks.length === 0) {
    return ok([]);
  }
  const groups = deal(checks, options.workers ?? availableParallelism());
  const reports = await Promise.all(
    groups.map(async (group, index) => {
      const name = groups.length === 1 ? 'properties' : `properties-${index + 1}`;
      const report = await runHarness(options, appDir, name, propertiesHarness(options.testkit, appDir, group));
      return report.ok ? decodePropertyResults(report.value) : report;
    }),
  );
  const byCheck = new Map<string, PropertyResult>();
  for (const [index, report] of reports.entries()) {
    if (!report.ok) {
      return report;
    }
    (groups[index] ?? []).forEach((check, at) => {
      const result = report.value[at];
      if (result !== undefined) {
        byCheck.set(check, result);
      }
    });
  }
  return ok(checks.flatMap((check) => {
    const result = byCheck.get(check);
    return result === undefined ? [] : [result];
  }));
}

/**
 * Runs property checks and scenarios in child Bun processes, through the testkit. Property checks
 * are split across one process per core. A check, or a whole scenario run, that passed before and
 * whose every input is unchanged is not run again (see memo.ts).
 */
export function bunTestRunner(options: TestRunnerOptions): TestRunner {
  const memo = options.memo ?? true;
  return {
    async properties(appDir, checks): Promise<Result<readonly PropertyResult[], string>> {
      const cache: ModuleCache = new Map();
      const runner = await runnerParts(options, cache);
      const keys = await Promise.all(checks.map(async (check) => digest(['properties', check, ...runner, ...(await importParts([join(appDir, check)], appDir, cache))])));
      const kept = memo ? await readMemo(appDir, 'properties') : new Map<string, Json>();
      const reused = new Map<string, PropertyResult>();
      for (const [index, check] of checks.entries()) {
        const json = kept.get(keys[index] ?? '');
        const decoded = json === undefined ? undefined : decodePropertyResults([json]);
        const result = decoded?.ok === true ? decoded.value[0] : undefined;
        if (result?.status === 'passed') {
          reused.set(check, result);
        }
      }
      const fresh = await runProperties(options, appDir, checks.filter((check) => !reused.has(check)));
      if (!fresh.ok) {
        return fresh;
      }
      const results: PropertyResult[] = [];
      let next = 0;
      for (const check of checks) {
        const result = reused.get(check) ?? fresh.value[next++];
        if (result !== undefined) {
          results.push(result);
        }
      }
      if (memo) {
        await writeMemo(appDir, 'properties', new Map(results.flatMap((result, index) => (result.status === 'passed' ? [[keys[index] ?? '', result]] : []))));
      }
      return ok(results);
    },
    async scenarios(appDir, features, kind): Promise<Result<readonly ScenarioResult[], string>> {
      const key = digest(['scenarios', kind, JSON.stringify(features), ...(await runnerParts(options, new Map())), ...(await folderParts(appDir))]);
      if (memo) {
        const kept = (await readMemo(appDir, 'scenarios')).get(key);
        const decoded = kept === undefined ? undefined : decodeScenarioResults(kept);
        if (decoded?.ok === true) {
          return decoded;
        }
      }
      const report = await runHarness(options, appDir, 'scenarios', scenariosHarness(options.testkit, appDir, features, kind));
      const decoded = report.ok ? decodeScenarioResults(report.value) : report;
      if (memo && decoded.ok && decoded.value.every((result) => result.status === 'passed') && report.ok) {
        await writeMemo(appDir, 'scenarios', new Map([[key, report.value]]));
      }
      return decoded;
    },
  };
}

async function readTree(dir: string): Promise<ReadonlyMap<string, string> | undefined> {
  let names: string[];
  try {
    names = (await readdir(dir, { recursive: true })).map((n) => n.split('\\').join('/'));
  } catch {
    return undefined;
  }
  const files = new Map<string, string>();
  for (const name of names.filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts')).sort()) {
    files.set(name, await readFile(join(dir, name), 'utf8'));
  }
  return files;
}

/** The runtime and built-in profiles, read from their source folders. */
export function folderLibrary(options: { readonly runtimeDir: string; readonly profiles: Readonly<Record<string, string>>; readonly uiDir: string }): Library {
  return {
    async runtime() {
      return (await readTree(options.runtimeDir)) ?? new Map<string, string>();
    },
    async profile(name) {
      const dir = options.profiles[name];
      return dir === undefined ? undefined : readTree(dir);
    },
    async ui() {
      return (await readTree(options.uiDir)) ?? new Map<string, string>();
    },
  };
}
