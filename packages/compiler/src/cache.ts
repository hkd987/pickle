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
}

export function cacheStore(dir: string, ports: CompilerPorts): CacheStore {
  return {
    async read(file) {
      const text = await ports.fs.readText(joinPath([dir, file]));
      if (text === undefined) {
        return undefined;
      }
      const parsed = ports.data.json(text);
      return parsed.ok && isObject(parsed.value) ? parsed.value : undefined;
    },
    async write(file, value) {
      await ports.fs.writeText(joinPath([dir, file]), prettyJson(value));
    },
    async files() {
      const found = await ports.fs.glob(dir, '**/*.json');
      return [...found].sort();
    },
  };
}
