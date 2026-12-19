// Checks the vinegar plugin against pickle itself, so that it cannot teach what pickle refuses:
// - the marketplace and plugin manifests, and each skill's frontmatter, size and links;
// - every example: a ```gherkin block is a feature file, a ```yaml shape block a shape file and a
//   ```json pickle block a pickle.json, each read by pickle's own loader, which must find exactly
//   the problem codes the block lists after "wrong" (none when it lists none); a ```ts adapter
//   <port> block is a project's own adapter module, type-checked against the runtime's ports;
// - every route a skill names is one pickle writes for that skill's example shapes, with only the
//   query names that route takes;
// - the reserved and technology word lists, and every problem code in a reference table, are
//   pickle's own, and every problem code pickle reports is in a reference;
// - `claude plugin validate --strict`, when the claude command is installed.
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { noModel } from '../packages/adapters/src/index.ts';
import { realPorts } from '../packages/cli/src/index.ts';
import { loadProject } from '../packages/compiler/src/index.ts';
import { generateApp, isReservedName, technologyWords } from '../packages/core/src/index.ts';
import { checkSkillFolders } from './lib/skills.ts';

const REPO = join(import.meta.dir, '..');
const PLUGIN = join(REPO, 'plugins', 'vinegar');
const MARKETPLACE = join(REPO, '.claude-plugin', 'marketplace.json');
const SOURCES = ['packages/core/src/self', 'packages/adapters/src', 'packages/compiler/src'].map((dir) => join(REPO, dir));

const failures: string[] = [];
const counted = { examples: 0, routes: 0, codes: 0 };
const fail = (where: string, message: string): void => {
  failures.push(`${relative(REPO, where)}: ${message}`);
};

async function files(dir: string, ending: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile() && e.name.endsWith(ending)).map((e) => join(e.parentPath, e.name)).sort();
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !(value instanceof Array);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined);
const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

async function json(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    fail(path, `not readable JSON: ${String(error)}`);
    return undefined;
  }
}

async function checkManifests(): Promise<void> {
  const market = await json(MARKETPLACE);
  if (!isRecord(market)) {
    fail(MARKETPLACE, 'must be an object');
    return;
  }
  if (text(market['name']) === undefined || !KEBAB.test(String(market['name']))) fail(MARKETPLACE, 'name must be kebab-case');
  if (!isRecord(market['owner']) || text(market['owner']['name']) === undefined) fail(MARKETPLACE, 'owner.name is required');
  const plugins = market['plugins'];
  const entries = plugins instanceof Array ? (plugins as unknown[]) : [];
  if (entries.length === 0) fail(MARKETPLACE, 'plugins must list at least one plugin');
  for (const entry of entries) {
    const name = isRecord(entry) ? text(entry['name']) : undefined;
    const source = isRecord(entry) ? text(entry['source']) : undefined;
    if (name === undefined || source === undefined || !source.startsWith('./') || source.includes('..')) {
      fail(MARKETPLACE, `each plugin needs a name and a source starting with ./: ${JSON.stringify(entry)}`);
      continue;
    }
    const manifestPath = join(REPO, source, '.claude-plugin', 'plugin.json');
    const manifest = await json(manifestPath);
    if (!isRecord(manifest)) continue;
    if (manifest['name'] !== name) fail(manifestPath, `name must be "${name}", the marketplace entry's name`);
    for (const key of ['version', 'description']) {
      if (text(manifest[key]) === undefined) fail(manifestPath, `${key} is required`);
    }
    if (!isRecord(manifest['author']) || text(manifest['author']['name']) === undefined) fail(manifestPath, 'author.name is required');
  }
}

interface Block {
  readonly file: string;
  readonly line: number;
  readonly info: readonly string[];
  readonly source: string;
}

function blocks(file: string, source: string): Block[] {
  const found: Block[] = [];
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = /^```(\S.*)?$/u.exec(lines[i] ?? '');
    if (open === null) continue;
    const close = lines.findIndex((line, j) => j > i && line === '```');
    if (close < 0) {
      fail(file, `line ${String(i + 1)}: a code block is never closed`);
      break;
    }
    found.push({ file, line: i + 1, info: (open[1] ?? '').trim().split(/\s+/u).filter((w) => w !== ''), source: `${lines.slice(i + 1, close).join('\n')}\n` });
    i = close;
  }
  return found;
}

const HELLO_SHAPE = 'operations:\n  greet:\n    input:\n      name: text\n    output:\n      message: text\n\npublic: [greet]\n';
const HELLO_FEATURE = 'Feature: Greetings\n  A visitor asks to be greeted.\n\n  @id:greeting\n  Rule: A greeting names the visitor\n\n    Scenario: greeting Ada\n      When a visitor named "Ada" asks for a greeting\n      Then the message is "Hello, Ada!"\n';
const LIBRARY_SHAPE = 'functions:\n  double:\n    input:\n      n: int\n    output: int\n';

/** The problem codes pickle's loader finds in a project made of these files. */
async function codesOf(project: { readonly config: string; readonly shape: string; readonly feature: string }): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'vinegar-'));
  try {
    await mkdir(join(dir, 'features'));
    await writeFile(join(dir, 'pickle.json'), project.config);
    await writeFile(join(dir, 'shape.yaml'), project.shape);
    await writeFile(join(dir, 'features', 'example.feature'), project.feature);
    const loaded = await loadProject(dir, realPorts(noModel, () => undefined));
    return [...new Set(loaded.problems.map((p) => p.code))].sort();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const config = (kind: 'service' | 'library'): string => JSON.stringify({ schemaVersion: 1, name: 'example', kind });

/** The ports a project may bind with its own module (docs/adr/0008-adapters-a-project-plugs-in.md). */
const OWN_PORTS = ['auth', 'logger', 'secrets'];

/**
 * What TypeScript finds wrong with an adapter module from a skill, checked as a project's
 * `adapters/<port>.ts` that a generated main file hands to the profile, under the strict settings
 * every pickle app is checked with.
 */
async function adapterErrors(port: string, source: string): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'vinegar-adapter-'));
  try {
    await mkdir(join(dir, 'adapters'));
    await writeFile(join(dir, 'adapters', `${port}.ts`), source);
    await writeFile(join(dir, 'main.ts'), `import type { OwnAdapters } from '@pickle/runtime';\nimport { ${port} } from './adapters/${port}.ts';\n\nexport const own: OwnAdapters = { ${port} };\n`);
    const compilerOptions = { types: ['bun'], typeRoots: [join(REPO, 'node_modules', '@types')], paths: { '@pickle/runtime': [join(REPO, 'packages', 'runtime', 'src', 'index.ts')] } };
    await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({ extends: join(REPO, 'tsconfig.base.json'), compilerOptions, include: ['main.ts', 'adapters'] }));
    const run = Bun.spawnSync([process.execPath, join(REPO, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', dir], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
    return run.exitCode === 0 ? [] : `${run.stdout.toString()}${run.stderr.toString()}`.split('\n').filter((line) => line.trim() !== '');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Checks an example block; gives the shape it declares when it is a service's shape. */
async function checkBlock(block: Block): Promise<string | undefined> {
  const [language, ...rest] = block.info;
  const wrong = rest.indexOf('wrong');
  const words = wrong < 0 ? rest : rest.slice(0, wrong);
  const expected = wrong < 0 ? [] : [...new Set(rest.slice(wrong + 1))].sort();
  const where = `${relative(REPO, block.file)}:${String(block.line)}`;
  let found: string[];
  let serviceShape: string | undefined;
  if (language === 'sh' || language === 'text') {
    return undefined;
  } else if (language === 'ts' && words[0] === 'adapter' && words.length === 2 && wrong < 0 && OWN_PORTS.includes(words[1] ?? '')) {
    counted.examples++;
    for (const error of await adapterErrors(words[1] ?? '', block.source)) {
      failures.push(`${where}: ${error}`);
    }
    return undefined;
  } else if (language === 'gherkin' && words.length === 0) {
    found = await codesOf({ config: config('service'), shape: HELLO_SHAPE, feature: block.source });
  } else if (language === 'yaml' && words[0] === 'shape' && words.length <= 2) {
    const kind = words[1] === 'library' ? 'library' : 'service';
    if (words.length === 2 && words[1] !== 'library') {
      failures.push(`${where}: a shape block is "yaml shape" or "yaml shape library"`);
      return undefined;
    }
    found = await codesOf({ config: config(kind), shape: block.source, feature: HELLO_FEATURE });
    serviceShape = kind === 'service' ? block.source : undefined;
  } else if (language === 'json' && words.length === 1 && words[0] === 'pickle') {
    const kind = block.source.includes('"library"') ? 'library' : 'service';
    found = await codesOf({ config: block.source, shape: kind === 'library' ? LIBRARY_SHAPE : HELLO_SHAPE, feature: HELLO_FEATURE });
  } else {
    failures.push(`${where}: a code block must be gherkin, yaml shape, json pickle, sh, text, each optionally followed by "wrong" and the problem codes pickle must find, or ts adapter and one of ${OWN_PORTS.join(', ')}; got "${block.info.join(' ')}"`);
    return undefined;
  }
  counted.examples++;
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    failures.push(`${where}: pickle finds ${found.length === 0 ? 'no problems' : found.join(', ')}, but the block expects ${expected.length === 0 ? 'none' : expected.join(', ')}`);
  }
  return serviceShape;
}

const ROUTE = /`(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)`/gu;

/** The routes pickle writes for a service shape, read from the contract it generates, each with the query names it takes. */
async function routesOf(shapeSource: string): Promise<(readonly [string, readonly string[]])[]> {
  const ports = realPorts(noModel, () => undefined);
  const dir = await mkdtemp(join(tmpdir(), 'vinegar-'));
  try {
    await mkdir(join(dir, 'features'));
    await writeFile(join(dir, 'pickle.json'), config('service'));
    await writeFile(join(dir, 'shape.yaml'), shapeSource);
    await writeFile(join(dir, 'features', 'example.feature'), HELLO_FEATURE);
    const loaded = await loadProject(dir, ports);
    if (loaded.project === undefined) return [];
    const files = generateApp({ name: 'example', kind: 'service', version: '0', shape: loaded.project.shape, features: [], trees: [], bodies: [], steps: [], examples: [], propertyRuns: 10, adapters: [], settings: [] });
    const contract = files.find((f) => f.path === 'contract.md')?.content ?? '';
    return contract.split('\n').flatMap((line) => {
      const m = /^- `(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)`/u.exec(line);
      if (m === null) return [];
      // "Query: limit, 1 to 100 (default 100); after, ...; project, the id of a Project, ..." names
      // each query parameter first in its part.
      const query = /Query: (.*?)\. Reply:/u.exec(line)?.[1] ?? '';
      const names = query === '' ? [] : query.split('; ').map((part) => part.split(',')[0]?.trim() ?? '');
      return [[`${m[1] ?? ''} ${m[2] ?? ''}`, names] as const];
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The words between an HTML comment marker and <!-- end -->, split at commas. */
function markedList(source: string, marker: string): string[] | undefined {
  const start = source.indexOf(`<!-- ${marker} -->`);
  const end = source.indexOf('<!-- end -->', start);
  if (start < 0 || end < 0) return undefined;
  return source.slice(start + marker.length + 9, end).split(',').map((w) => w.trim().replace(/\s+/gu, ' ')).filter((w) => w !== '');
}

async function checkLists(): Promise<void> {
  const tech = join(PLUGIN, 'skills', 'features', 'reference.md');
  const techList = markedList(await readFile(tech, 'utf8'), 'technology words');
  if (JSON.stringify(techList) !== JSON.stringify(technologyWords())) fail(tech, `the technology words must be pickle's, in order: ${technologyWords().join(', ')}`);
  const reserved = join(PLUGIN, 'skills', 'shape', 'reference.md');
  const reservedList = markedList(await readFile(reserved, 'utf8'), 'reserved words') ?? [];
  const names = await readFile(join(REPO, 'spec', 'pickle', 'features', 'names.feature'), 'utf8');
  const table = names.slice(names.indexOf('Examples: the reserved words'), names.indexOf('Examples:', names.indexOf('Examples: the reserved words') + 1));
  const truth = [...table.matchAll(/^\s*\| (\w+)\s*\| yes\s*\|$/gmu)].map((m) => m[1] ?? '');
  if (truth.length === 0 || JSON.stringify(reservedList) !== JSON.stringify(truth)) fail(reserved, `the reserved words must be those of spec/pickle's names.feature, in order: ${truth.join(', ')}`);
  for (const word of reservedList.filter((w) => !isReservedName(w))) fail(reserved, `"${word}" is not reserved`);
}

/**
 * Every problem code pickle reports: the codes of the problems in spec/pickle's scenarios, and the
 * codes the hand-written compiler raises. The build summary's scenarios are left out: they print
 * made-up problems, such as one with the code "e".
 */
async function reportedCodes(): Promise<Set<string>> {
  const codes = new Set<string>();
  for (const file of await files(join(REPO, 'spec', 'pickle', 'features'), '.feature')) {
    if (file.endsWith('build-summary.feature')) continue;
    for (const m of (await readFile(file, 'utf8')).matchAll(/"severity": "(?:error|warning)", "code": "([a-z][a-z-]*)"/gu)) codes.add(m[1] ?? '');
  }
  for (const dir of ['packages/compiler/src', 'packages/adapters/src', 'packages/cli/src']) {
    for (const file of await files(join(REPO, dir), '.ts')) {
      for (const m of (await readFile(file, 'utf8')).matchAll(/(?:fail\(|code: )'([a-z][a-z-]*)'/gu)) codes.add(m[1] ?? '');
    }
  }
  return codes;
}

async function checkCodes(): Promise<void> {
  const source = (await Promise.all(SOURCES.map(async (dir) => Promise.all((await files(dir, '.ts')).map(async (f) => readFile(f, 'utf8')))))).flat().join('\n');
  const documented = new Set<string>();
  for (const file of await files(PLUGIN, 'reference.md')) {
    const body = await readFile(file, 'utf8');
    for (const m of body.matchAll(/^\| `([a-z][a-z-]*)`/gmu)) {
      const code = m[1] ?? '';
      counted.codes++;
      if (!['\'', '"', '`'].some((q) => source.includes(`${q}${code}${q}`))) fail(file, `problem code "${code}" is not one pickle has`);
    }
    for (const m of body.matchAll(/`([a-z][a-z-]*)`/gu)) documented.add(m[1] ?? '');
  }
  const missing = [...(await reportedCodes())].filter((code) => !documented.has(code)).sort();
  if (missing.length > 0) fail(PLUGIN, `pickle reports problem codes no reference.md explains, so an agent meets them blind: ${missing.join(', ')}. Add each to the reference of the skill whose files it is about.`);
}

async function checkLinksAndExamples(): Promise<void> {
  for (const file of await files(PLUGIN, '.md')) {
    const source = await readFile(file, 'utf8');
    for (const m of source.matchAll(/\]\(([^)\s]+)\)/gu)) {
      const target = m[1] ?? '';
      if (!/^[a-z]+:/u.test(target) && !target.startsWith('#') && !existsSync(join(dirname(file), target.split('#')[0] ?? ''))) fail(file, `links to ${target}, which does not exist`);
    }
    const shapes: string[] = [];
    for (const block of blocks(file, source)) {
      const shape = await checkBlock(block);
      if (shape !== undefined) shapes.push(shape);
    }
    const named = [...source.matchAll(ROUTE)].map((m) => `${m[1] ?? ''} ${m[2] ?? ''}`);
    if (named.length > 0) {
      const written = new Map((await Promise.all(shapes.map(routesOf))).flat());
      counted.routes += named.length;
      for (const route of named) {
        // A route may be named with a query, such as GET /tasks?project=3; each name in it must be
        // one the route takes.
        const [path = '', query] = route.split('?');
        const takes = written.get(path);
        if (takes === undefined) {
          fail(file, `names the route ${route}, which pickle does not write for any of the file's example shapes`);
        } else if (query !== undefined) {
          const unknown = [...new URLSearchParams(query).keys()].filter((name) => !takes.includes(name));
          if (unknown.length > 0) fail(file, `names the route ${route}, but ${path} takes no query parameter ${unknown.join(', ')}; it takes ${takes.length === 0 ? 'none' : takes.join(', ')}`);
        }
      }
    }
  }
}

function checkWithClaude(): void {
  if (Bun.which('claude') === null) {
    console.log('claude is not installed: skipped claude plugin validate');
    return;
  }
  for (const target of [PLUGIN, REPO]) {
    const run = Bun.spawnSync(['claude', 'plugin', 'validate', '--strict', target], { stdout: 'pipe', stderr: 'pipe' });
    if (run.exitCode !== 0) fail(target === REPO ? MARKETPLACE : PLUGIN, `claude plugin validate --strict failed:\n${run.stdout.toString()}${run.stderr.toString()}`);
  }
}

await checkManifests();
await checkSkillFolders(join(PLUGIN, 'skills'), fail);
await checkLists();
await checkCodes();
await checkLinksAndExamples();
checkWithClaude();
if (failures.length > 0) {
  console.error(`vinegar check failed:\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`vinegar check passed: ${String(counted.examples)} examples, ${String(counted.routes)} routes and ${String(counted.codes)} problem codes match pickle, with the manifests, skills and word lists.`);
