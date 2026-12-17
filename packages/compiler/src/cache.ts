import type { JsonObject } from '@pickle/core';
import { isObject, joinPath, prettyJson } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';

/**
 * The committed cache: every model output that passed the gates, keyed by a hash of everything it
 * was generated from. A release build reads only this, so it needs no model. Which file holds a unit
 * and what an entry gives back are decided in core (`cacheFile`, `cachedText`, `cachedExamples`).
 */
export interface CacheStore {
  read(file: string): Promise<JsonObject | undefined>;
  write(file: string, value: JsonObject): Promise<void>;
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
  };
}
