import type { Json, JsonObject } from '@pickle/core';
import { canonicalJson, featureSlug, isJsonArray, isObject, kebabCase, prettyJson } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';
import { joinPath } from './project.ts';

/**
 * The committed cache: every model output that passed the gates, keyed by a hash of everything it
 * was generated from. A release build reads only this, so it needs no model.
 */
export const CACHE_FILES = {
  ruleTree: (rule: string): string => `rule-trees/${rule}.json`,
  logic: (operation: string): string => `logic/${kebabCase(operation)}.json`,
  steps: (feature: string): string => `steps/${featureSlug(feature)}.json`,
  examples: (rule: string): string => `examples/${rule}.json`,
} as const;

export interface CacheStore {
  read(file: string): Promise<JsonObject | undefined>;
  write(file: string, value: JsonObject): Promise<void>;
}

export function cacheStore(dir: string, ports: CompilerPorts): CacheStore {
  return {
    async read(file) {
      const text = await ports.fs.readText(joinPath(dir, file));
      if (text === undefined) {
        return undefined;
      }
      const parsed = ports.data.json(text);
      return parsed.ok && isObject(parsed.value) ? parsed.value : undefined;
    },
    async write(file, value) {
      await ports.fs.writeText(joinPath(dir, file), prettyJson(value));
    },
  };
}

/** A cached entry's text field, when the entry was made for `key`. */
export function cachedText(entry: JsonObject | undefined, key: string, field: string): string | undefined {
  if (entry?.['key'] !== key) {
    return undefined;
  }
  const value = entry[field];
  return typeof value === 'string' ? value : undefined;
}

/** Stored counterexamples of one rule, kept only while the operation's signature is unchanged. */
export function cachedExamples(entry: JsonObject | undefined, signature: string): readonly Json[] {
  if (entry?.['signature'] !== signature) {
    return [];
  }
  const examples = entry['examples'];
  return isJsonArray(examples) ? examples : [];
}

/** Adds a counterexample once. */
export function withExample(examples: readonly Json[], example: Json): readonly Json[] {
  const text = canonicalJson(example);
  return examples.some((e) => canonicalJson(e) === text) ? examples : [...examples, example];
}
