import type { Json } from '@pickle/core';
import { isObject, joinPath, prettyJson } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';

/**
 * The committed cache: every model output that passed the gates, keyed by a hash of everything it
 * was generated from. A release build reads only this, so it needs no model. Which file holds a unit
 * and what an entry gives back are decided in core (`cacheFile`, `cachedText`, `cachedExamples`).
 */
export interface CacheStore {
  /** The entry a file holds; undefined when there is no such file or it does not hold a JSON object. */
  read(file: string): Promise<Json | undefined>;
  write(file: string, value: Json): Promise<void>;
  /** Every entry file the cache holds, relative to its folder, in order of their paths. */
  files(): Promise<string[]>;
  /** Leaves an entry out of what this session reads, until it is written again or put back. The file is not touched. */
  setAside(file: string): Promise<void>;
  /**
   * Gives every file that was set aside what it held then. A build that fails can still have
   * written one: a body nothing blames is saved even when another unit fails.
   */
  putBack(): Promise<void>;
}

export function cacheStore(dir: string, ports: CompilerPorts): CacheStore {
  /** The files not to be read, and what each file that was set aside held. */
  const aside = new Set<string>();
  const held = new Map<string, string>();
  return {
    async read(file) {
      if (aside.has(file)) {
        return undefined;
      }
      const text = await ports.fs.readText(joinPath([dir, file]));
      if (text === undefined) {
        return undefined;
      }
      const parsed = ports.data.json(text);
      return parsed.ok && isObject(parsed.value) ? parsed.value : undefined;
    },
    async write(file, value) {
      await ports.fs.writeText(joinPath([dir, file]), prettyJson(value));
      aside.delete(file);
    },
    async files() {
      const found = await ports.fs.glob(dir, '**/*.json');
      return found.filter((file) => !aside.has(file)).sort();
    },
    async setAside(file) {
      const text = await ports.fs.readText(joinPath([dir, file]));
      if (text !== undefined && !held.has(file)) {
        held.set(file, text);
      }
      aside.add(file);
    },
    async putBack() {
      await Promise.all([...held].map(([file, text]) => ports.fs.writeText(joinPath([dir, file]), text)));
      held.clear();
      aside.clear();
    },
  };
}
