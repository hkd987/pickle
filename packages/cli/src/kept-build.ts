import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { Env } from './wiring.ts';

/** The pickle checkout this CLI runs from. This module does not load the adapters, so a kept build starts fast. */
const REPO = join(import.meta.dir, '..', '..', '..');

/**
 * A kept build: a build that passed and asked no model is kept with a key over everything it
 * read, and the next `pickle build` with the same key shows the kept output instead of running
 * again. The key covers the project's folder, all of pickle's own source, the installed versions
 * of the packages pickle uses, Bun, and the environment the build reads. The outputs are checked
 * too: a build whose app or report was changed or removed since runs again.
 * See docs/adr/0021-kept-builds.md.
 */
export interface KeptBuild {
  readonly key: string;
  /** A hash of the build folder, but for its kept passes, as the build left it. */
  readonly outputs: string;
  /** What the build wrote to standard output: its summary. */
  readonly out: string;
}

/** What the build left in its folder that a kept build does not compare: the gates' kept passes and this record. */
const PASSES = 'gates';

/** The variables a build reads, and those that hold a secret, which are kept only as whether they are set. */
const BUILD_VARIABLES = ['PICKLE_MODEL_PROVIDER', 'PICKLE_CLAUDE_COMMAND', 'PICKLE_MODEL_CALLS', 'PICKLE_REASONING', 'PICKLE_MODEL_PRICES', 'ANTHROPIC_BASE_URL', 'OPENAI_BASE_URL', 'PATH', 'HOME'];
const SECRET_VARIABLES = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'];

/** Folders no build reads, at any depth. */
const NEVER_READ = new Set(['node_modules', '.git']);

/** Whether a build runs even when nothing changed: PICKLE_ALWAYS_BUILD=1. */
export function alwaysBuild(env: Env): boolean {
  return env['PICKLE_ALWAYS_BUILD'] === '1';
}

export function keptBuildFile(project: string): string {
  return join(project, '.pickle', 'build', PASSES, 'build.json');
}

/**
 * The key of a build of the project, or nothing when a build of it is never kept: when the folder
 * does not exist, and when the project has a leadline.json, since Leadline re-checks its proofs
 * with a Lean toolchain pickle cannot hash.
 */
export async function buildKey(project: string, release: boolean, env: Env): Promise<string | undefined> {
  if (!(await isFolder(project)) || (await isFile(join(project, 'leadline.json')))) {
    return undefined;
  }
  const written = new Set(['build', 'releases', 'tmp'].map((name) => join(project, '.pickle', name)));
  const packages = join(REPO, 'packages');
  const pickleSource = (await readdir(packages)).sort().flatMap((name) => [join(packages, name, 'src'), join(packages, name, 'package.json')]);
  const parts = await Promise.all([
    treeParts(project, project, written),
    Promise.all(pickleSource.map((path) => treeParts(REPO, path, new Set()))),
    installedParts(),
  ]);
  return digest([
    'pickle kept build 1',
    Bun.version,
    process.platform,
    process.arch,
    project,
    release ? 'release' : 'dev',
    ...BUILD_VARIABLES.map((name) => `${name}=${env[name] ?? '(unset)'}`),
    ...SECRET_VARIABLES.map((name) => `${name} ${env[name] === undefined ? 'unset' : 'set'}`),
    ...parts[0],
    ...parts[1].flat(),
    ...parts[2],
  ]);
}

/** A hash of the build folder as a build left it, but for the gates' kept passes. */
export async function outputsDigest(project: string): Promise<string> {
  const build = join(project, '.pickle', 'build');
  return digest(await treeParts(build, build, new Set([join(build, PASSES)])));
}

/** The kept build of the project, if one was kept and can be read. */
export async function readKeptBuild(project: string): Promise<KeptBuild | undefined> {
  const text = await readFile(keptBuildFile(project), 'utf8').catch(() => undefined);
  if (text === undefined) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // A record that cannot be read is no record: the build runs, and writes a new one.
    return undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const { key, outputs, out } = value as Record<string, unknown>;
  return typeof key === 'string' && typeof outputs === 'string' && typeof out === 'string' ? { key, outputs, out } : undefined;
}

export async function writeKeptBuild(project: string, kept: KeptBuild): Promise<void> {
  const file = keptBuildFile(project);
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporary, JSON.stringify(kept), 'utf8');
    await rename(temporary, file);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`pickle: could not keep this build, so the next one runs in full: ${reason}\n`);
  }
}

/**
 * The installed version of each package pickle's packages name: the lock file, and the
 * package.json that was installed for each, so a lock file changed without an install, or an
 * install without a change to the lock file, both count.
 */
async function installedParts(): Promise<readonly string[]> {
  const manifests = [join(REPO, 'package.json'), ...(await readdir(join(REPO, 'packages'))).map((name) => join(REPO, 'packages', name, 'package.json'))];
  const names = new Set<string>();
  for (const manifest of manifests) {
    const text = await readFile(manifest, 'utf8').catch(() => '{}');
    const parsed = JSON.parse(text) as { readonly dependencies?: object; readonly devDependencies?: object };
    for (const name of [...Object.keys(parsed.dependencies ?? {}), ...Object.keys(parsed.devDependencies ?? {})]) {
      if (!name.startsWith('@pickle/')) {
        names.add(name);
      }
    }
  }
  const files = [join(REPO, 'bun.lock'), join(REPO, 'package.json'), ...[...names].sort().map((name) => join(REPO, 'node_modules', name, 'package.json'))];
  return Promise.all(files.map(async (file) => `${relative(REPO, file)} ${await fileHash(file)}`));
}

/**
 * Every file under a folder (or the one file a path names), as its path from the root and a hash
 * of its content, in order, but for the folders given and folders no build reads.
 */
async function treeParts(root: string, path: string, except: ReadonlySet<string>): Promise<readonly string[]> {
  const info = await stat(path).catch(() => undefined);
  if (info === undefined) {
    return [`${relative(root, path)} (missing)`];
  }
  const files = info.isDirectory() ? await filesUnder(path, except) : [path];
  return Promise.all(files.map(async (file) => `${relative(root, file)} ${await fileHash(file)}`));
}

/** The files under a folder, in order, following links, but for the folders given and folders no build reads. */
async function filesUnder(folder: string, except: ReadonlySet<string>): Promise<readonly string[]> {
  const entries = (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const found = await Promise.all(entries.map(async (entry): Promise<readonly string[]> => {
    const path = join(folder, entry.name);
    if (NEVER_READ.has(entry.name) || except.has(path)) {
      return [];
    }
    const folderHere = entry.isSymbolicLink() ? ((await stat(path).catch(() => undefined))?.isDirectory() ?? false) : entry.isDirectory();
    return folderHere ? filesUnder(path, except) : [path];
  }));
  return found.flat();
}

async function fileHash(file: string): Promise<string> {
  const content = await readFile(file).catch(() => undefined);
  return content === undefined ? '(missing)' : createHash('sha256').update(content).digest('hex');
}

function digest(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(`${String(part.length)}:${part}`);
  }
  return hash.digest('hex');
}

async function isFolder(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined))?.isDirectory() ?? false;
}

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined))?.isFile() ?? false;
}
