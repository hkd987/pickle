import type { Diagnostic, Json, ParsedFeature, ProofTarget, ProofVerdict, Problem, PropertyResult, Result, ScenarioResult } from '@pickle/core';
import { canonicalJson, err, ok } from '@pickle/core';
import type { CompilerPorts, ModelRequest, RuleIdentity } from '@pickle/ports';

export const ROOT = '/project';

/** The fake hash port: Bun's fast hash, as hex. */
export const fakeHash = (text: string): string => Bun.hash(text).toString(16);

/** A cache entry as pickle writes it: sealed with the hash of its canonical JSON (spec/pickle/features/sealed-cache.feature). */
export function sealed(entry: Readonly<Record<string, Json>>): string {
  return JSON.stringify({ ...entry, digest: fakeHash(canonicalJson(entry)) });
}

export const identity: RuleIdentity = (text) => {
  const normalized = text.replace(/\s+/gu, ' ').trim();
  return {
    text,
    normalized,
    slug: normalized
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, ''),
    isRuleId: /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(text),
    assumes: text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('Assumes:'))
      .map((l) => l.slice('Assumes:'.length).trim()),
  };
};

export const SHAPE = JSON.stringify({
  entities: { Cart: { total: 'money', status: 'CartStatus' } },
  machines: { CartStatus: { states: ['open', 'paid'], transitions: ['open -> paid'] } },
  operations: { applyCoupon: { on: 'Cart', input: { percent: 'int' }, changes: ['total'] } },
});

export const FEATURE: ParsedFeature = {
  file: 'features/discounts.feature',
  source: 'Feature: Cart discounts\n\n  @id:never-negative @prove @pattern:bounds\n  Rule: A discount never makes the total negative\n',
  name: 'Cart discounts',
  tags: [],
  background: [],
  rules: [
    {
      name: 'A discount never makes the total negative',
      line: 4,
      tags: [
        { name: '@id:never-negative', line: 3 },
        { name: '@prove', line: 3 },
        { name: '@pattern:bounds', line: 3 },
      ],
      description: '    Assumes: the percent is from 0 to 100',
      scenarios: [{ name: 'full discount', line: 7, tags: [], steps: [{ keyword: 'Then ', text: 'the total is 0', line: 8 }] }],
    },
    {
      name: 'A coupon takes its percent off',
      line: 10,
      tags: [{ name: '@id:percent-off', line: 9 }],
      description: '',
      scenarios: [{ name: 'ten percent', line: 12, tags: [], steps: [{ keyword: 'Then ', text: 'the total is 90', line: 13 }] }],
    },
  ],
  scenarios: [],
};

export const TREE_REPLY = {
  'never-negative': '```json\n{"operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"value": 0}}, "assumes": [{"on": "input.percent", "min": 0, "max": 100}], "ambiguities": []}\n```',
  'percent-off': '```json\n{"operation": "applyCoupon", "pattern": null, "assumes": [], "ambiguities": []}\n```',
} as const;
export const LOGIC_REPLY = '```ts\nreturn { total: input.cart.total };\n```';
export const STEPS_REPLY = "```ts\nexport const steps = [];\n```";

export interface Programmed {
  /** Replies by `<purpose>:<unit>`, used in turn; the last one repeats. */
  readonly replies: Map<string, string[]>;
  /** Gate results per round; the last one repeats. */
  readonly diagnostics: Diagnostic[][];
  readonly properties: (readonly PropertyResult[] | string)[];
  readonly scenarios: (readonly ScenarioResult[] | string)[];
}

export interface Fakes {
  readonly ports: CompilerPorts;
  readonly files: Map<string, string>;
  readonly calls: ModelRequest[];
  readonly progress: string[];
  /** Each file a lint was asked about, as "<lint> <path>". */
  readonly linted: string[];
  readonly program: Programmed;
  modelAvailable: boolean;
  /** What the prover was asked: the project's folder and the rules, once per request. */
  readonly proved: { readonly project: string; readonly rules: readonly ProofTarget[] }[];
  /** What the prover answers every request with. */
  verdicts: readonly ProofVerdict[];
}

function nth<T>(list: readonly T[], index: number, fallback: T): T {
  return list[Math.min(index, list.length - 1)] ?? fallback;
}

export function passing(): Programmed {
  return {
    replies: new Map([
      ['rule-tree:never-negative', [TREE_REPLY['never-negative']]],
      ['rule-tree:percent-off', [TREE_REPLY['percent-off']]],
      ['logic:applyCoupon', [LOGIC_REPLY]],
      ['steps:features/discounts.feature', [STEPS_REPLY]],
    ]),
    diagnostics: [[]],
    properties: [
      [
        { rule: 'never-negative', operation: 'applyCoupon', status: 'passed', runs: 100 },
        { rule: 'percent-off', operation: 'applyCoupon', status: 'passed', runs: 100 },
      ],
    ],
    scenarios: [
      [
        // A real harness records what each scenario called (features/rule-reports.feature, misbound-rules).
        { feature: 'features/discounts.feature', scenario: 'full discount', line: 7, status: 'passed', reached: ['applyCoupon'] },
        { feature: 'features/discounts.feature', scenario: 'ten percent', line: 12, status: 'passed', reached: ['applyCoupon'] },
      ],
    ],
  };
}

export function projectFiles(config: Json = { schemaVersion: 1, name: 'cart-discounts', build: { repairRetries: 2 } }): Map<string, string> {
  return new Map([
    [`${ROOT}/pickle.json`, JSON.stringify(config)],
    [`${ROOT}/shape.yaml`, SHAPE],
    [`${ROOT}/features/discounts.feature`, FEATURE.source],
  ]);
}

/** Every port faked in memory, with programmable model replies and gate results. */
export function fakes(files: Map<string, string> = projectFiles(), program: Programmed = passing(), parsed: readonly ParsedFeature[] = [FEATURE]): Fakes {
  const calls: ModelRequest[] = [];
  const progress: string[] = [];
  const linted: string[] = [];
  const lint = (kind: string) => (file: string): readonly Diagnostic[] => {
    linted.push(`${kind} ${file}`);
    return [];
  };
  const used = new Map<string, number>();
  let typeRounds = 0;
  let propertyRounds = 0;
  let scenarioRounds = 0;
  const state: Fakes = {
    files,
    calls,
    progress,
    linted,
    program,
    modelAvailable: true,
    proved: [],
    verdicts: [],
    ports: {
      fs: {
        readText: (path) => Promise.resolve(files.get(path)),
        writeText: (path, content) => {
          files.set(path, content);
          return Promise.resolve();
        },
        glob: (dir, pattern) => {
          const glob = new Bun.Glob(pattern);
          const prefix = `${dir}/`;
          return Promise.resolve([...files.keys()].filter((k) => k.startsWith(prefix) && glob.match(k.slice(prefix.length))).map((k) => k.slice(prefix.length)).sort());
        },
        exists: (path) => Promise.resolve(files.has(path)),
        removeOwned: (path) => {
          for (const key of [...files.keys()]) {
            if (key.startsWith(`${path}/`)) {
              files.delete(key);
            }
          }
          return Promise.resolve();
        },
      },
      gherkin: {
        parse: (file, source): Result<ParsedFeature, Problem> => {
          const found = parsed.find((p) => p.file === file);
          if (source.includes('SYNTAX ERROR') || found === undefined) {
            return err({ severity: 'error', code: 'gherkin-syntax', message: 'bad', location: { file, line: 2 } });
          }
          return ok({ ...found, source });
        },
      },
      data: {
        yaml: (source) => parseJson(source),
        json: (source) => parseJson(source),
      },
      hash: fakeHash,
      identity,
      model: {
        name: 'fake',
        complete: (request) => {
          calls.push(request);
          if (!state.modelAvailable) {
            return Promise.resolve(err(`no model for ${request.unit}`));
          }
          const key = `${request.purpose}:${request.unit}`;
          const index = used.get(key) ?? 0;
          used.set(key, index + 1);
          const reply = nth(program.replies.get(key) ?? [], index, '');
          return Promise.resolve(reply === '' ? err(`no reply for ${key}`) : ok({ text: reply, costMicroUsd: 10_000 }));
        },
      },
      code: {
        typeCheck: () => Promise.resolve(nth(program.diagnostics, typeRounds++, [])),
        lintLogic: lint('logic'),
        lintWorkflow: lint('workflow'),
        lintSteps: lint('steps'),
      },
      tests: {
        properties: () => {
          const r = nth(program.properties, propertyRounds++, []);
          return Promise.resolve(typeof r === 'string' ? err(r) : ok(r));
        },
        scenarios: () => {
          const r = nth(program.scenarios, scenarioRounds++, []);
          return Promise.resolve(typeof r === 'string' ? err(r) : ok(r));
        },
      },
      library: {
        runtime: () => Promise.resolve(new Map([['testing.ts', "import type { JsonValue } from './json.ts';\nexport interface World {}\n"], ['json.ts', 'export type JsonValue = string;\n']])),
        profile: (name) => Promise.resolve(name === 'bun-service' ? new Map([['index.ts', 'export const bindPorts = 1;\n']]) : undefined),
        ui: () => Promise.resolve(new Map([['plain.ts', 'export const plain = 1;\n']])),
      },
      prover: {
        prove: (project, rules) => {
          state.proved.push({ project, rules });
          return Promise.resolve(state.verdicts);
        },
      },
      reporter: { progress: (text) => progress.push(text) },
    },
  };
  return state;
}

function parseJson(source: string): Result<Json, string> {
  try {
    const value: unknown = JSON.parse(source);
    return ok(toJson(value));
  } catch (error) {
    return err(error instanceof Error ? error.message : 'bad json');
  }
}

function toJson(value: unknown): Json {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v: unknown) => toJson(v));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]: [string, unknown]) => [k, toJson(v)]));
  }
  return null;
}
