import type { Json, Result } from './self/index.ts';
import { err, isObject, ok } from './self/index.ts';
import { isStringArray } from './lists.ts';
import { TECHNOLOGY_WORDS } from './spec.ts';

export const CONFIG_FILE = 'pickle.json';
export const LOCK_FILE = 'pickle.lock';
export const CONFIG_SCHEMA_VERSION = 1;

/** Where the profile comes from: the built-in one, or a folder in the repository (version 1). */
export type ProfileSource = { readonly kind: 'builtin'; readonly name: string } | { readonly kind: 'path'; readonly path: string };

export interface BuildSettings {
  /** Repair attempts per failing operation before the compiler asks the spec owner. */
  readonly repairRetries: number;
  /** Model for rule trees, logic and repair. */
  readonly model: string;
  /** Model for test generation; a different model reduces a shared blind spot. */
  readonly testModel: string;
  /** Property-test runs per rule. */
  readonly propertyRuns: number;
  /** bun build --compile targets for release binaries. */
  readonly targets: readonly string[];
}

/**
 * What a project builds: a service (entities and operations behind HTTP routes, over a profile) or
 * a library (functions, exported from one module, with no profile and no I/O).
 */
export const APP_KINDS = ['service', 'library'] as const;
export type AppKind = (typeof APP_KINDS)[number];

export interface Config {
  readonly schemaVersion: 1;
  /** The service's name: the binary's name and the manifest's subject. */
  readonly name: string;
  readonly kind: AppKind;
  readonly features: readonly string[];
  readonly shape: string;
  readonly profile: ProfileSource;
  /** Project settings (profile tier 1). Keys the profile locks cannot be set here. */
  readonly settings: Readonly<Record<string, string>>;
  /**
   * Technology words that name what the project itself is about, such as json for a project that
   * reads and writes JSON. Its feature files may use them; every other technology word is refused.
   */
  readonly subjectWords: readonly string[];
  readonly build: BuildSettings;
}

export const DEFAULT_BUILD: BuildSettings = {
  repairRetries: 3,
  model: 'sonnet',
  testModel: 'sonnet',
  propertyRuns: 200,
  targets: ['bun-linux-x64'],
};

export const TARGETS = ['bun-linux-x64', 'bun-linux-arm64', 'bun-darwin-x64', 'bun-darwin-arm64', 'bun-windows-x64'] as const;

function unknownKeys(value: Readonly<Record<string, Json>>, allowed: readonly string[], where: string): readonly string[] {
  return Object.keys(value)
    .filter((k) => !allowed.includes(k))
    .map((k) => `${where}${k}: unknown key`);
}

function readProfile(value: Json | undefined, errors: string[]): ProfileSource {
  if (value === undefined) {
    return { kind: 'builtin', name: 'bun-service' };
  }
  const source = isObject(value) ? value['source'] : undefined;
  if (typeof source !== 'string') {
    errors.push('profile.source: must be "builtin:<name>" or "path:<folder>"');
    return { kind: 'builtin', name: 'bun-service' };
  }
  if (isObject(value)) {
    errors.push(...unknownKeys(value, ['source'], 'profile.'));
  }
  if (source.startsWith('builtin:')) {
    return { kind: 'builtin', name: source.slice('builtin:'.length) };
  }
  if (source.startsWith('path:')) {
    const path = source.slice('path:'.length);
    if (path.length === 0 || path.startsWith('/') || path.split('/').includes('..')) {
      errors.push('profile.source: a path profile must be a folder inside the repository');
    }
    return { kind: 'path', path };
  }
  if (source.startsWith('npm:') || source.startsWith('git:')) {
    errors.push('profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:');
  } else {
    errors.push('profile.source: must be "builtin:<name>" or "path:<folder>"');
  }
  return { kind: 'builtin', name: 'bun-service' };
}

function readBuild(value: Json | undefined, errors: string[]): BuildSettings {
  if (value === undefined) {
    return DEFAULT_BUILD;
  }
  if (!isObject(value)) {
    errors.push('build: must be an object');
    return DEFAULT_BUILD;
  }
  errors.push(...unknownKeys(value, ['repairRetries', 'model', 'testModel', 'propertyRuns', 'targets'], 'build.'));
  const int = (key: string, fallback: number, min: number, max: number): number => {
    const v = value[key];
    if (v === undefined) {
      return fallback;
    }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      errors.push(`build.${key}: must be an integer from ${min} to ${max}`);
      return fallback;
    }
    return v;
  };
  const text = (key: string, fallback: string): string => {
    const v = value[key];
    if (v === undefined) {
      return fallback;
    }
    if (typeof v !== 'string' || v.length === 0) {
      errors.push(`build.${key}: must be a non-empty string`);
      return fallback;
    }
    return v;
  };
  const targetsValue = value['targets'];
  let targets = DEFAULT_BUILD.targets;
  if (targetsValue !== undefined) {
    if (!isStringArray(targetsValue) || targetsValue.length === 0 || targetsValue.some((t) => !(TARGETS as readonly string[]).includes(t))) {
      errors.push(`build.targets: must list one or more of ${TARGETS.join(', ')}`);
    } else {
      targets = targetsValue;
    }
  }
  return {
    repairRetries: int('repairRetries', DEFAULT_BUILD.repairRetries, 0, 10),
    model: text('model', DEFAULT_BUILD.model),
    testModel: text('testModel', DEFAULT_BUILD.testModel),
    propertyRuns: int('propertyRuns', DEFAULT_BUILD.propertyRuns, 10, 100_000),
    targets,
  };
}

/** Subject words are technology words, in lower case: a word that is not one has nothing to allow. */
function readSubjectWords(value: Json | undefined, errors: string[]): readonly string[] {
  if (value === undefined) {
    return [];
  }
  if (!isStringArray(value) || value.some((w) => !TECHNOLOGY_WORDS.includes(w))) {
    errors.push(`subjectWords: must list technology words in lower case, from: ${TECHNOLOGY_WORDS.join(', ')}`);
    return [];
  }
  return value;
}

/** Decodes and validates `pickle.json`. */
export function decodeConfig(value: unknown): Result<Config, readonly string[]> {
  if (!isObject(value)) {
    return err(['pickle.json must be a JSON object']);
  }
  const errors: string[] = [...unknownKeys(value, ['$schema', 'schemaVersion', 'name', 'kind', 'features', 'shape', 'profile', 'settings', 'subjectWords', 'build'], '')];
  if (value['schemaVersion'] !== CONFIG_SCHEMA_VERSION) {
    errors.push(`schemaVersion: must be ${CONFIG_SCHEMA_VERSION}`);
  }
  const name = value['name'];
  if (typeof name !== 'string' || !/^[a-z][a-z0-9-]*$/u.test(name)) {
    errors.push('name: must be lowercase letters, digits and hyphens, starting with a letter');
  }
  const features = value['features'] ?? ['features/**/*.feature'];
  if (!isStringArray(features) || features.length === 0) {
    errors.push('features: must list one or more globs');
  }
  const shape = value['shape'] ?? 'shape.yaml';
  if (typeof shape !== 'string' || shape.length === 0) {
    errors.push('shape: must be the path of the shape file');
  }
  const kindValue = value['kind'] ?? 'service';
  const kind = APP_KINDS.find((k) => k === kindValue);
  if (kind === undefined) {
    errors.push(`kind: must be one of ${APP_KINDS.join(', ')}`);
  } else if (kind === 'library' && value['profile'] !== undefined) {
    errors.push('profile: a library has no profile, because it does no I/O; leave "profile" out');
  }
  const settingsValue = value['settings'] ?? {};
  const settingEntries: (readonly [string, string])[] = [];
  if (!isObject(settingsValue)) {
    errors.push('settings: must map names to strings');
  } else {
    for (const [k, v] of Object.entries(settingsValue)) {
      if (typeof v === 'string') {
        settingEntries.push([k, v]);
      } else {
        errors.push(`settings.${k}: must be a string`);
      }
    }
  }
  const settings: Readonly<Record<string, string>> = Object.fromEntries(settingEntries);
  const subjectWords = readSubjectWords(value['subjectWords'], errors);
  const profile = readProfile(value['profile'], errors);
  const build = readBuild(value['build'], errors);
  if (errors.length > 0 || typeof name !== 'string' || kind === undefined || !isStringArray(features) || typeof shape !== 'string') {
    return err(errors);
  }
  return ok({ schemaVersion: CONFIG_SCHEMA_VERSION, name, kind, features, shape, profile, settings, subjectWords, build });
}
