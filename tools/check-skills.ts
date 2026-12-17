// Checks the instructions written for agents working on pickle: the skills in .claude/skills, and
// CLAUDE.md. An instruction that names a file which has moved, or a command that no longer exists,
// sends an agent the wrong way with full confidence, so:
// - each skill has the shape tools/lib/skills.ts checks;
// - every path in inline code or a code block exists, read from the repository's root, from
//   packages/, or from one package's folder. A path under a .pickle folder is a project's own and
//   is not checked, nor is a word with a placeholder (<name>), a variable or a glob in it;
// - every `bun run <script>` names a script in package.json;
// - every relative link resolves from the file that holds it.
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { checkSkillFolders } from './lib/skills.ts';

const REPO = join(import.meta.dir, '..');
const SKILLS = join(REPO, '.claude', 'skills');
const PACKAGES = join(REPO, 'packages');
const BASES = [REPO, PACKAGES, ...readdirSync(PACKAGES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(PACKAGES, e.name))];

const failures: string[] = [];
const fail = (where: string, message: string): void => {
  failures.push(`${relative(REPO, where)}: ${message}`);
};

/** A word that names a path: it has a slash, and no placeholder, variable, glob, scheme or flag. */
const PATH = /^[\w.][\w.@-]*(?:\/[\w.@-]+)*\/[\w.@-]*$/u;
const counted = { paths: 0, scripts: 0, links: 0 };

/** The words of every inline code span and every code block line, with the line each is on. */
function codeWords(source: string): { readonly word: string; readonly line: number }[] {
  const words: { word: string; line: number }[] = [];
  let fenced = false;
  for (const [i, line] of source.split('\n').entries()) {
    if (line.startsWith('```')) {
      fenced = !fenced;
      continue;
    }
    const spans = fenced ? [line] : [...line.matchAll(/`([^`]+)`/gu)].map((m) => m[1] ?? '');
    for (const span of spans) {
      for (const raw of span.split(/\s+/u)) {
        const word = raw.replace(/^[("']+|[)"',;:.]+$/gu, '');
        if (word !== '') words.push({ word, line: i + 1 });
      }
    }
  }
  return words;
}

function checkPaths(file: string, source: string): void {
  for (const { word, line } of codeWords(source)) {
    if (!PATH.test(word) || word.startsWith('.pickle/') || word.includes('/.pickle/build')) continue;
    counted.paths++;
    if (!BASES.some((base) => existsSync(join(base, word)))) {
      fail(file, `line ${String(line)} names ${word}, which is not in the repository (read from its root, from packages/ or from a package)`);
    }
  }
}

function checkScripts(file: string, source: string, scripts: ReadonlySet<string>): void {
  for (const [i, line] of source.split('\n').entries()) {
    for (const match of line.matchAll(/\bbun run ([\w:-]+)/gu)) {
      const name = match[1] ?? '';
      counted.scripts++;
      if (!scripts.has(name)) fail(file, `line ${String(i + 1)} runs "bun run ${name}", but package.json has no script "${name}"`);
    }
  }
}

function checkLinks(file: string, source: string): void {
  for (const match of source.matchAll(/\]\(([^)\s]+)\)/gu)) {
    const target = match[1] ?? '';
    if (/^[a-z]+:/u.test(target) || target.startsWith('#')) continue;
    counted.links++;
    if (!existsSync(join(dirname(file), target.split('#')[0] ?? ''))) fail(file, `links to ${target}, which does not exist`);
  }
}

const manifest = JSON.parse(await readFile(join(REPO, 'package.json'), 'utf8')) as { readonly scripts?: Readonly<Record<string, string>> };
const scripts = new Set(Object.keys(manifest.scripts ?? {}));
const skills = existsSync(SKILLS) ? await checkSkillFolders(SKILLS, fail) : [];
if (skills.length === 0) fail(SKILLS, 'has no skills');
for (const file of [...skills, join(REPO, 'CLAUDE.md')]) {
  const source = await readFile(file, 'utf8');
  checkPaths(file, source);
  checkScripts(file, source, scripts);
  checkLinks(file, source);
}
if (failures.length > 0) {
  console.error(`skills check failed:\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`skills check passed: ${String(skills.length)} skills and CLAUDE.md name ${String(counted.paths)} paths, ${String(counted.scripts)} scripts and ${String(counted.links)} links that exist.`);
