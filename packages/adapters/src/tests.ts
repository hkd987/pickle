import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AppKind, Json, PropertyResult, Result, ScenarioResult } from '@pickle/core';
import { decodePropertyResults, decodeScenarioResults, err } from '@pickle/core';
import type { Library, TestRunner } from '@pickle/ports';
import { bunData, plain } from './basics.ts';

export interface TestRunnerOptions {
  /** The testkit's entry file, imported by the harness. */
  readonly testkit: string;
  /** The bun executable that runs the harness. */
  readonly bun?: string;
  readonly timeoutMs?: number;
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
      "    const adapters = bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_API_TOKENS: apiTokens, PICKLE_LOG: 'silent' });",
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

/** Runs property checks and scenarios in a child Bun process, through the testkit. */
export function bunTestRunner(options: TestRunnerOptions): TestRunner {
  return {
    async properties(appDir, checks): Promise<Result<readonly PropertyResult[], string>> {
      const report = await runHarness(options, appDir, 'properties', propertiesHarness(options.testkit, appDir, checks));
      return report.ok ? decodePropertyResults(report.value) : report;
    },
    async scenarios(appDir, features, kind): Promise<Result<readonly ScenarioResult[], string>> {
      const report = await runHarness(options, appDir, 'scenarios', scenariosHarness(options.testkit, appDir, features, kind));
      return report.ok ? decodeScenarioResults(report.value) : report;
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
