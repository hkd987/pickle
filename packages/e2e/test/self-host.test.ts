// The final exit gate: pickle builds pickle. See docs/self-hosting.md for the check and the ladder.
// Each rung is a todo until it passes, so every test run shows how far self-hosting has come.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Run } from '../src/index.ts';
import { checkout, pickle, REPLACED_BY_SELF_HOSTING, REPO, scratch, SELF_HOSTED, tree, treeDifferences } from '../src/index.ts';

let work: Awaited<ReturnType<typeof scratch>>;
let project = '';
let release: Run;

beforeAll(async () => {
  work = await scratch();
  project = await checkout(join(REPO, SELF_HOSTED.spec), join(work.dir, 'pickle'));
  release = await pickle(['build', '--release', '--dir', project]);
}, 300_000);

afterAll(() => work.cleanup());

/** The types module as a whole: its index, then the declared types it exports from files of their own. */
function typesModule(built: ReadonlyMap<string, string>): string {
  return [...built].filter(([path]) => path === 'types/index.ts' || path.startsWith('types/declared/')).map(([, content]) => content).join('\n');
}

describe('rung 1: pickle builds core/names from spec/pickle', () => {
  test('a release build of spec/pickle, from a fresh checkout and with no model, passes every gate', () => {
    expect(release.code).toBe(0);
    expect(release.out).toContain('model calls 0 ($0.0000)');
    expect(release.out).toContain('build verified');
    expect(release.out).not.toContain('FAIL');
  });

  test("every step of spec/pickle's rules is shown to the model as it runs, with no white space folded", () => {
    expect(release.out).not.toContain('with its white space folded');
  });

  test('the modules it builds are byte for byte the ones committed in packages/core/src/self', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    expect([...built.keys()]).toContain('logic/words.ts');
    expect(treeDifferences(built, await tree(join(REPO, SELF_HOSTED.to)))).toEqual([]);
  });
});

describe('rung 2: pickle builds core/json, result, reply and the gate-report decoders', () => {
  test('the build has their modules, and the types module with JSON, results and the report types', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['canonical-json', 'pretty-json', 'code-block', 'body-block', 'module-block', 'decode-property-results', 'decode-scenario-results']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    const types = typesModule(built);
    for (const name of ['type Json ', 'type Result<', 'type Diagnostic ', 'type PropertyResult ', 'type ScenarioResult ']) {
      expect(types).toContain(name);
    }
  });
});

describe('rung 3b: pickle builds core/model, the types of shapes, features and rule trees', () => {
  test("the types module declares pickle's model, with callables as a union of tagged records", async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const types = typesModule(built);
    for (const name of ['type Shape ', 'type TypeDecl =', 'type ValueType =', 'type Feature ', 'type SpecRule ', 'type RuleTree ', 'type PatternSpec =', 'const PATTERN_VALUES ']) {
      expect(types).toContain(name);
    }
    expect(types).toContain(['export type Callable =', '  | Operation', '  | Fn;'].join('\n'));
    expect(types).toContain(['export type Fn = {', "  readonly kind: 'function';"].join('\n'));
  });
});

describe('rung 3c: pickle builds the readers of the shape file', () => {
  test('the build has their modules, and core no longer defines them by hand', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['type-text', 'split-top-level', 'read-value-type', 'read-type', 'check-form', 'check-name', 'read-fields']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/shape-types.ts');
  });

  test('the build has the readers of declared types and functions, whose hand-written modules stay deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const declared = ['read-enum-values', 'read-record-fields', 'read-variants', 'tag-records', 'read-decl', 'named-in', 'machines-in', 'decl-fields', 'type-uses', 'cycle-from', 'finite-types', 'check-finite', 'read-types', 'reachable-types'];
    const functions = ['read-function', 'check-uses', 'kind-problems', 'signature-types', 'function-types', 'function-view'];
    for (const fn of [...declared, ...functions]) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    for (const path of ['packages/core/src/declared.ts', 'packages/core/src/functions.ts']) {
      expect(REPLACED_BY_SELF_HOSTING).toContain(path);
    }
  });

  test('the build has the readers of machines, operations and the whole shape file, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['read-machine', 'read-operation', 'read-shape', 'shape-units']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/shape.ts');
  });

  test('the build has the reader of pickle.json, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['read-profile', 'read-build', 'decode-config']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/config.ts');
  });
});

describe('rung 3d: pickle builds the readers of rule trees and feature files, and the cache keys', () => {
  test('the build has the signature and restating functions, and core no longer defines them by hand', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['signature-fields', 'output-fields', 'idempotent-param', 'describe-assumption', 'restate']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/ruletree.ts');
  });

  test('the build has the decoder and the encoder of rule trees', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['decode-rule-tree', 'encode-rule-tree']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
  });

  test("the build has the reader of feature files, with Leadline's wordings as data, and core no longer defines it by hand", async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['technology-words', 'technology-word', 'wording-texts', 'wording-of', 'read-step', 'read-scenario', 'read-rule', 'read-spec', 'rule-of-scenario']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/spec.ts');
  });

  test('the build has the inputs of the cache keys, with the hash port as data, and core no longer defines them by hand', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['rule-fingerprint', 'operation-reads', 'read-hashes', 'logic-key-input', 'steps-key-input', 'rule-tree-key-input']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/plan.ts');
  });
});

describe('rung 3e: pickle builds the prompts and the templates', () => {
  test('the build has the helpers that write types as TypeScript', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const names = ['machine-type', 'ts-type', 'type-imports', 'own-signature-types', 'uses-types-module', 'function-signature', 'args-type', 'spread-call', 'call-arrow', 'library-types', 'needs-types'];
    for (const fn of names) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
  });

  test('the build has the names and field code of generated files, and core no longer finds callables by hand', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const names = ['callables', 'callables-named', 'feature-slug', 'header', 'values-const', 'transitions-const', 'fields-type', 'entity-param', 'table-name', 'input-type', 'output-type', 'request-type'];
    for (const fn of [...names, 'read-call', 'store-expr', 'column-kind', 'initial-value', 'field-machine', 'indent', 'quote']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/shape.ts');
  });

  test('the build has the public surface of services and libraries, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const service = ['type-words', 'entity-routes', 'transition-routes', 'operation-route', 'contract-routes', 'contract-json', 'contract-markdown'];
    for (const fn of [...service, 'type-entry', 'type-line', 'library-contract-json', 'library-type-lines', 'library-contract-markdown']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/contract.ts');
  });

  test("the build has the app's own files and the Leadline copy, whose hand-written module stays deleted", async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['schema-file', 'main-file', 'tsconfig-file', 'architecture-file', 'library-architecture-file', 'leadline-feature']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/app.ts');
  });

  test('the build has the types module, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['json-prelude', 'result-prelude', 'record-field-text', 'declared-type-lines', 'declared-type-names', 'declared-type-file', 'machine-lines', 'entity-type-lines', 'operation-type-lines', 'types-module', 'types-file', 'types-text']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/types.ts');
  });

  test('the build has the logic files, the public module and the codec, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    for (const fn of ['logic-header', 'body-lines', 'logic-file', 'function-file', 'index-file', 'entity-codec', 'bound-text', 'output-checks', 'assumption-checks', 'operation-codec', 'words-in', 'codec-file']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/code.ts');
  });

  test('the build has the value specs and the check files, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const fns = ['named-spec', 'record-spec', 'decl-spec', 'value-types-file', 'value-spec', 'assumed-range', 'object-spec', 'input-spec', 'params-spec'];
    for (const fn of [...fns, 'path-ref', 'property-spec', 'check-header', 'examples-text', 'check-file', 'function-check-file', 'calls-file']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/checks.ts');
  });

  test('the build has the route templates, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const fns = ['route-policy', 'checked-call-lines', 'load-row-lines', 'create-route-code', 'list-route-code', 'read-route-code'];
    for (const fn of [...fns, 'transition-route-code', 'entity-operation-route-code', 'entity-routes-file', 'operation-handler-code', 'operations-file', 'routes-file']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/routes.ts');
  });

  test('the build assembles the whole app, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const fns = ['file-path', 'seed-of', 'rules-of', 'missing-body', 'contract-text', 'steps-contract', 'route-files', 'type-files'];
    for (const fn of [...fns, 'logic-files', 'surface-files', 'test-data-files', 'check-files', 'feature-files', 'project-files', 'generate-app']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/templates/index.ts');
  });

  test('the build writes the prompts, whose hand-written module stays deleted', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    const fns = ['prompt-type-words', 'callable-label', 'table-row', 'doc-string-lines', 'scenario-lines', 'repair-lines', 'pattern-form', 'rule-tree-prompt'];
    for (const fn of [...fns, 'helper-lines', 'logic-rule-lines', 'logic-types-lines', 'logic-result-lines', 'logic-prompt', 'steps-surface', 'steps-prompt']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
    expect(REPLACED_BY_SELF_HOSTING).toContain('packages/core/src/prompts.ts');
  });
});

test('rung 3: all of core but its index is built by pickle', async () => {
  expect((await readdir(join(REPO, 'packages', 'core', 'src'))).sort()).toEqual(['index.ts', 'self']);
});

test('the hand-written modules that pickle now builds stay deleted', () => {
  expect(REPLACED_BY_SELF_HOSTING.filter((path) => existsSync(join(REPO, path)))).toEqual([]);
});

describe('rung 4: pickle builds its compiler and its command line, over its adapters', () => {
  test('the build has the command line and every workflow its commands run, from loading a project to the report', async () => {
    const built = await tree(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from));
    expect([...built.keys()]).toContain('command.ts');
    const fns = ['check-command', 'build-command', 'load-project', 'check-summary', 'run-build', 'build-project', 'prepare-units', 'gate-loop', 'repair-round', 'save-units'];
    for (const fn of [...fns, 'build-report', 'build-summary']) {
      expect([...built.keys()]).toContain(`logic/${fn}.ts`);
    }
  });

  test('the pickle that ran the build answers with the command line the build just wrote', async () => {
    const command: unknown = await import(join(project, '.pickle', 'build', 'app', SELF_HOSTED.from, 'command.ts'));
    const usage = typeof command === 'object' && command !== null ? new Map<string, unknown>(Object.entries(command)).get('commandUsage') : undefined;
    expect(typeof usage).toBe('string');
    const help = await pickle(['help']);
    expect(help.code).toBe(0);
    expect(help.out).toBe(String(usage));
    const bare = await pickle([]);
    expect(bare.code).toBe(2);
    expect(bare.err).toBe(String(usage));
  });
});

test.todo('rung 5: fixed point — rebuilt pickle reproduces the committed modules byte for byte and builds the pilot identically');
