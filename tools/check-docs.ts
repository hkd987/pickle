// Checks the documentation people read first: README.md, docs/, each example's README and the
// vinegar plugin's pages. Each was wrong once in a way a reader could not see until they tried it,
// so:
// - every relative link resolves from the file that holds it, and a link to a heading
//   (page.md#heading) names a heading that page has, by GitHub's rule for anchors;
// - every ```yaml block parses with the parser pickle reads shape files with, and every ```json
//   block is JSON, so an example a reader copies is one pickle can read;
// - every `bun run <script>` names a script in package.json.
// The pages people read to learn pickle (README.md, the pages directly in docs/, each example's
// README and vinegar's) grew hard to read twice, so their prose is held to plain limits: outside
// code blocks, tables, headings and comments, no line is wider than 100 characters (a line with no
// space, such as a bare URL, may be), no paragraph or list item runs past 6 lines, and no sentence
// is longer than 35 words. The decision records in docs/adr and vinegar's skills, which agents read,
// are not held to them.
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const REPO = join(import.meta.dir, '..');

function markdownUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => join(e.parentPath, e.name));
}

const files = [
  join(REPO, 'README.md'),
  ...markdownUnder(join(REPO, 'docs')),
  ...readdirSync(join(REPO, 'examples'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => join(REPO, 'examples', e.name, 'README.md'))
    .filter((f) => existsSync(f)),
  ...markdownUnder(join(REPO, 'plugins', 'vinegar')),
].sort();

const failures: string[] = [];
const fail = (file: string, line: number, message: string): void => {
  failures.push(`${relative(REPO, file)}:${String(line)}: ${message}`);
};
const counted = { links: 0, anchors: 0, blocks: 0, scripts: 0, prose: 0 };

/** The anchors GitHub gives a page's headings: lower case, punctuation dropped, spaces as hyphens, repeats numbered. */
function anchorsOf(source: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  let fenced = false;
  for (const line of source.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line);
    if (heading === null) continue;
    const base = (heading[1] ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/gu, '-');
    const times = seen.get(base) ?? 0;
    seen.set(base, times + 1);
    anchors.add(times === 0 ? base : `${base}-${String(times)}`);
  }
  return anchors;
}

const anchorCache = new Map<string, Set<string>>();
async function anchorsIn(file: string): Promise<Set<string>> {
  const known = anchorCache.get(file);
  if (known !== undefined) return known;
  const anchors = anchorsOf(await readFile(file, 'utf8'));
  anchorCache.set(file, anchors);
  return anchors;
}

/** The line number of each character offset's line, counted from 1. */
const lineAt = (source: string, offset: number): number => source.slice(0, offset).split('\n').length;

async function checkLinks(file: string, source: string): Promise<void> {
  for (const match of source.matchAll(/\]\(([^)\s]+)\)/gu)) {
    const target = match[1] ?? '';
    if (/^[a-z]+:/u.test(target)) continue;
    const line = lineAt(source, match.index);
    const [path = '', anchor] = target.split('#');
    const resolved = path === '' ? file : join(dirname(file), path);
    counted.links++;
    if (!existsSync(resolved)) {
      fail(file, line, `links to ${target}, which does not exist`);
      continue;
    }
    if (anchor !== undefined && resolved.endsWith('.md')) {
      counted.anchors++;
      if (!(await anchorsIn(resolved)).has(anchor)) fail(file, line, `links to ${target}, but ${relative(REPO, resolved)} has no heading with that anchor`);
    }
  }
}

function checkBlocks(file: string, source: string): void {
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*```(yaml|yml|json)\s*$/u.exec(lines[i] ?? '');
    if (open === null) continue;
    const start = i + 1;
    const body: string[] = [];
    for (i = start; i < lines.length && !/^\s*```\s*$/u.test(lines[i] ?? ''); i++) body.push(lines[i] ?? '');
    counted.blocks++;
    const text = body.join('\n');
    try {
      if (open[1] === 'json') JSON.parse(text);
      else Bun.YAML.parse(text);
    } catch (error) {
      fail(file, start, `this ${open[1] ?? ''} block does not parse: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function checkScripts(file: string, source: string, scripts: ReadonlySet<string>): void {
  for (const [i, line] of source.split('\n').entries()) {
    for (const match of line.matchAll(/\bbun run ([\w:-]+)/gu)) {
      const name = match[1] ?? '';
      counted.scripts++;
      if (!scripts.has(name)) fail(file, i + 1, `runs "bun run ${name}", but package.json has no script "${name}"`);
    }
  }
}

const MAX_WIDTH = 100;
const MAX_LINES = 6;
const MAX_WORDS = 35;

/** Whether a page is one people read to learn pickle, whose prose is held to the limits above. */
const isGuide = (file: string): boolean => {
  const path = relative(REPO, file);
  return path === 'README.md' || /^docs\/[^/]+\.md$/u.test(path) || /^examples\/[^/]+\/README\.md$/u.test(path) || path === 'plugins/vinegar/README.md';
};

/** A page's paragraphs and list items, outside code blocks, tables, headings and comments. */
function proseOf(source: string): { readonly start: number; readonly lines: readonly string[] }[] {
  const chunks: { start: number; lines: string[] }[] = [];
  let fenced = false;
  let current: { start: number; lines: string[] } | undefined;
  for (const [i, line] of source.split('\n').entries()) {
    const text = line.trim();
    if (text.startsWith('```')) fenced = !fenced;
    if (fenced || text.startsWith('```') || text.startsWith('|') || text.startsWith('#') || text.startsWith('<!--') || text === '') {
      current = undefined;
      continue;
    }
    if (current === undefined || /^\s*([-*+]|\d+\.)\s/u.test(line)) {
      current = { start: i + 1, lines: [] };
      chunks.push(current);
    }
    current.lines.push(line);
  }
  return chunks;
}

function checkProse(file: string, source: string): void {
  for (const { start, lines } of proseOf(source)) {
    counted.prose++;
    for (const [i, line] of lines.entries()) {
      if (line.length > MAX_WIDTH && line.trim().includes(' ')) fail(file, start + i, `this line is ${String(line.length)} characters wide; wrap it at ${String(MAX_WIDTH)}`);
    }
    if (lines.length > MAX_LINES) fail(file, start, `this paragraph runs ${String(lines.length)} lines; split it so none runs past ${String(MAX_LINES)}`);
    const prose = lines
      .map((line) => line.trim())
      .join(' ')
      .replace(/^([-*+]|\d+\.)\s+/u, '')
      .replace(/`[^`]*`/gu, 'X')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1');
    for (const sentence of prose.split(/(?<=[.!?])\s+/u)) {
      const words = sentence.split(/\s+/u).filter((word) => word.length > 0).length;
      if (words > MAX_WORDS) fail(file, start, `a sentence of ${String(words)} words ("${sentence.slice(0, 60)}..."); split it so none is longer than ${String(MAX_WORDS)}`);
    }
  }
}

const manifest = JSON.parse(await readFile(join(REPO, 'package.json'), 'utf8')) as { readonly scripts?: Readonly<Record<string, string>> };
const scripts = new Set(Object.keys(manifest.scripts ?? {}));
for (const file of files) {
  const source = await readFile(file, 'utf8');
  await checkLinks(file, source);
  checkBlocks(file, source);
  checkScripts(file, source, scripts);
  if (isGuide(file)) checkProse(file, source);
}
if (failures.length > 0) {
  console.error(`docs check failed:\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `docs check passed: ${String(files.length)} pages, ${String(counted.links)} links (${String(counted.anchors)} to headings), ${String(counted.blocks)} YAML and JSON blocks, ${String(counted.scripts)} scripts and ${String(counted.prose)} paragraphs of plain prose.`,
);
