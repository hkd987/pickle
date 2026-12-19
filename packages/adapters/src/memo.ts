import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { Json } from '@pickle/core';
import { isObject } from '@pickle/core';
import { bunData } from './basics.ts';

/**
 * A gate's passing results, kept between builds so that a run whose every input is unchanged is
 * not run again. Each gate here is deterministic: property checks run with a fixed seed per rule,
 * scenarios against a fresh in-memory store, and the type check reads only files. So a run that
 * reads the same bytes gives the same verdict, and its key is a hash of every byte it reads.
 * Only passes are kept: a failure always runs again, so its report is fresh.
 */

/** One hash of texts in order. Each text is prefixed with its length, so no two lists run together. */
export function digest(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(`${Buffer.byteLength(part)}:`);
    hash.update(part);
  }
  return hash.digest('hex');
}

/** Each file under a folder, as its path relative to the folder and its content, by path. */
export async function folderParts(dir: string): Promise<readonly string[]> {
  let names: string[];
  try {
    names = await readdir(dir, { recursive: true, encoding: 'utf8' });
  } catch {
    return ['(no folder)'];
  }
  const parts: string[] = [];
  for (const name of names.map((n) => n.split('\\').join('/')).sort()) {
    const content = await readFile(join(dir, name)).catch(() => undefined);
    if (content !== undefined) {
      parts.push(name, createHash('sha256').update(content).digest('hex'));
    }
  }
  return parts;
}

/** Each file as its path and a hash of its content; a file that cannot be read is marked so. */
export async function fileParts(files: readonly string[]): Promise<readonly string[]> {
  const hashes = await Promise.all(files.map(async (file) => {
    const content = await readFile(file).catch(() => undefined);
    return content === undefined ? '(missing)' : createHash('sha256').update(content).digest('hex');
  }));
  return files.flatMap((file, index) => [file, hashes[index] ?? '']);
}

const transpiler = new Bun.Transpiler({ loader: 'ts' });

/** The package.json of the package a file in node_modules belongs to. */
async function packageOf(file: string): Promise<string> {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    const text = await readFile(join(dir, 'package.json'), 'utf8').catch(() => undefined);
    if (text !== undefined) {
      return text;
    }
  }
  return '(no package.json)';
}

/** A file as a run reads it: a hash of its content, and the files its imports reach. */
interface ModuleFile {
  readonly hash: string;
  readonly reaches: readonly string[];
}

/** Each file read once, however many closures reach it. */
export type ModuleCache = Map<string, Promise<ModuleFile>>;

async function moduleFile(file: string): Promise<ModuleFile> {
  if (file.includes('/node_modules/')) {
    return { hash: sha256(await packageOf(file)), reaches: [] };
  }
  const source = await readFile(file, 'utf8').catch(() => undefined);
  if (source === undefined) {
    return { hash: '(missing)', reaches: [] };
  }
  const hash = sha256(source);
  let imports: readonly { readonly path: string }[];
  try {
    imports = transpiler.scanImports(source);
  } catch {
    return { hash, reaches: [] };
  }
  const reaches: string[] = [];
  for (const { path } of imports) {
    try {
      const resolved = Bun.resolveSync(path, dirname(file));
      if (resolved.startsWith('/')) {
        reaches.push(resolved);
      }
    } catch {
      reaches.push(`(unresolved ${path})`);
    }
  }
  return { hash, reaches };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * What a module reads at run time through its imports: each file it reaches, with a hash of its
 * content, by path relative to `root`. Each file is read and hashed once per cache. A file in
 * node_modules stands for its package, by its package.json, and is not followed. Type-only imports
 * are erased before run time, so they are not followed either.
 */
export async function importParts(entries: readonly string[], root: string, cache: ModuleCache = new Map()): Promise<readonly string[]> {
  const seen = new Map<string, string>();
  const queue = [...entries];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (seen.has(file)) {
      continue;
    }
    if (file.startsWith('(unresolved')) {
      seen.set(file, '');
      continue;
    }
    const read = cache.get(file) ?? moduleFile(file);
    cache.set(file, read);
    const { hash, reaches } = await read;
    seen.set(file, hash);
    queue.push(...reaches);
  }
  return [...seen.keys()].sort().flatMap((file) => [relative(root, file), seen.get(file) ?? '']);
}

/** The passing results of one gate, by key, as the last run left them. */
export async function readMemo(appDir: string, gate: string): Promise<ReadonlyMap<string, Json>> {
  const text = await readFile(memoFile(appDir, gate), 'utf8').catch(() => undefined);
  const parsed = text === undefined ? undefined : bunData.json(text);
  return parsed?.ok === true && isObject(parsed.value) ? new Map(Object.entries(parsed.value)) : new Map();
}

/** Keeps exactly these passing results for the gate, replacing what the last run left. */
export async function writeMemo(appDir: string, gate: string, results: ReadonlyMap<string, Json>): Promise<void> {
  const file = memoFile(appDir, gate);
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporary, JSON.stringify(Object.fromEntries(results)), 'utf8');
    await rename(temporary, file);
  } catch (error) {
    // The build itself is still sound: only the next one runs the gate again. Say so, since a
    // folder that can never be written makes every build slow for a reason no one would guess.
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`pickle: could not keep the passes of the ${gate} gate, so the next build runs it again: ${reason}\n`);
  }
}

/** The memos sit beside the app, in the build folder, which a build does not remove. */
export function gatesFolder(appDir: string): string {
  return join(dirname(appDir), 'gates');
}

function memoFile(appDir: string, gate: string): string {
  return join(gatesFolder(appDir), `${gate}.json`);
}

/** This module's own source, and the source of the adapter that uses it, so a change to either starts afresh. */
export async function adapterParts(...files: readonly string[]): Promise<readonly string[]> {
  return Promise.all([import.meta.path, ...files].map(async (file) => readFile(file, 'utf8').catch(() => '(missing)')));
}
