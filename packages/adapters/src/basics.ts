import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { isRuleId, normalizeRuleText, parseAssumes, slugify } from '@leadline/core';
import type { Json, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';
import type { DataParser, FileSystem, Hasher, Reporter, RuleIdentity } from '@pickle/ports';

/** SHA-256 as lowercase hex. */
export const sha256: Hasher = (text) => createHash('sha256').update(text).digest('hex');

/** Rule identity is Leadline's: the same text gives the same id in both tools. */
export const leadlineIdentity: RuleIdentity = (text) => {
  const normalized = normalizeRuleText(text);
  return { text, normalized, slug: slugify(normalized), isRuleId: isRuleId(text), assumes: parseAssumes(text) };
};

/** Terminal colour and cursor codes: a command run with FORCE_COLOR (as under Nx or CI) writes them. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'gu');

/** A command's output as plain text for a report: no escape codes, no surrounding blank space. */
export function plain(text: string): string {
  return text.replace(ANSI, '').trim();
}

/** Converts a parsed value to JSON, refusing anything JSON cannot hold. */
export function toCoreJson(value: unknown): Json | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (Array.isArray(value)) {
    const out: Json[] = [];
    for (const item of value) {
      const converted = toCoreJson(item);
      if (converted === undefined) {
        return undefined;
      }
      out.push(converted);
    }
    return out;
  }
  if (typeof value === 'object') {
    const out: (readonly [string, Json])[] = [];
    for (const [k, v] of Object.entries(value)) {
      const converted = toCoreJson(v);
      if (converted === undefined) {
        return undefined;
      }
      out.push([k, converted]);
    }
    return Object.fromEntries(out);
  }
  return undefined;
}

function parsed(read: () => unknown, what: string): Result<Json, string> {
  try {
    const value = toCoreJson(read());
    return value === undefined ? err(`The ${what} holds a value JSON cannot represent.`) : ok(value);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
}

/** YAML through Bun's parser, JSON through the platform's. */
export const bunData: DataParser = {
  yaml: (source) => parsed(() => Bun.YAML.parse(source), 'YAML'),
  json: (source) => parsed((): unknown => JSON.parse(source), 'JSON'),
};

/** The local file system. */
export function localFiles(): FileSystem {
  return {
    async readText(path) {
      try {
        return await readFile(path, 'utf8');
      } catch {
        return undefined;
      }
    },
    async writeText(path, content) {
      // Most writes land in a folder that exists, so make it only when the first write finds none.
      try {
        await writeFile(path, content, 'utf8');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
          throw error;
        }
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content, 'utf8');
      }
    },
    async glob(dir, pattern) {
      try {
        if (!(await stat(dir)).isDirectory()) {
          return [];
        }
      } catch {
        return [];
      }
      const found: string[] = [];
      for await (const file of new Bun.Glob(pattern).scan({ cwd: dir, onlyFiles: true })) {
        found.push(file.split(sep).join('/'));
      }
      return found.sort();
    },
    async exists(path) {
      try {
        await stat(path);
        return true;
      } catch {
        return false;
      }
    },
    async removeOwned(path) {
      const absolute = resolve(path);
      const parts = absolute.split(sep);
      const at = parts.lastIndexOf('.pickle');
      if (at < 0 || at === parts.length - 1 || parts[at + 1] === 'cache') {
        throw new Error(`Refusing to remove ${absolute}: the compiler only removes its build folders inside .pickle.`);
      }
      await rm(absolute, { recursive: true, force: true });
    },
  };
}

/** Progress lines on standard error, so standard output stays free for results. */
export function consoleReporter(write: (text: string) => void): Reporter {
  return {
    progress(text) {
      write(`${text}\n`);
    },
  };
}
