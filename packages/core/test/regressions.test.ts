import { describe, expect, test } from 'bun:test';
import type { Shape } from '../src/index.ts';
import { pilot, shapeOf, specOf } from './fixtures.ts';
import { generateApp, bodyBlock, canonicalJson, codecFile, contractMarkdown, decodeConfig, filePath, decodePropertyResults, decodeScenarioResults, jobsFile, outputFields, prettyJson, readTypes, routeFiles, signatureFields, technologyWords, wordsIn } from '../src/index.ts';

describe('regressions', () => {
  // Names were found as whole words anywhere in generated code, messages included. An operation
  // that changes a machine field has the check message 'status is not a TodoStatus state', so the
  // codec imported TodoStatus, which nothing used, and examples/todo failed its type check.
  test('a name only in a message or a comment is not imported', () => {
    const shape = shapeOf({
      entities: { Todo: { title: 'text', status: 'TodoStatus' }, Digest: { count: 'int' } },
      machines: { TodoStatus: { states: ['open', 'done', 'archived'], transitions: ['open -> done', 'done -> archived'] } },
      operations: { archive: { on: 'Todo', changes: ['status'] }, tally: { on: 'Digest', input: { title: 'text' }, changes: ['count'] } },
      jobs: { countTodos: { each: 'Todo', schedule: '* * * * *', into: 'Digest', run: 'tally' } },
    });
    const codec = codecFile(shape, []);
    expect(codec).toContain("'status is not a TodoStatus state'");
    expect(codec.split('\n').filter((line) => line.startsWith('import type') && line.includes('../types/index.ts'))).toEqual([
      "import type { Todo, TodoFields, Digest, DigestFields, ArchiveInput, ArchiveOutput, ArchiveRequest, TallyInput, TallyOutput, TallyRequest } from '../types/index.ts';",
    ]);
    const jobs = jobsFile(shape);
    expect(jobs).toContain("summary: 'Makes a Digest by running tally for every Todo.',");
    expect(jobs).toContain("import type { DigestFields, TallyInput } from '../types/index.ts';");
    expect(wordsIn(['Todo', 'Money', 'rowId'], "/* a Todo's row */ const id = rowId(row); const m = 'Money';")).toEqual(['rowId']);
  });

  // The codec of a service with no entities used to import Row, which only entities use, so the
  // build's type check failed on examples/hello with "'Row' is declared but never used".
  test('the codec of a service with no entities imports no Row', () => {
    const shape = shapeOf({ operations: { greet: { input: { name: 'text' }, output: { message: 'text' } } }, public: ['greet'] });
    expect(codecFile(shape, []).split('\n').filter((line) => line.startsWith('import type') && line.includes('@pickle/runtime'))).toEqual([
      "import type { JsonValue } from '@pickle/runtime';",
    ]);
  });

  // outputFields used to give every field of the entity with a changed name, while signatureFields
  // gave the first, so the two disagreed on an entity that repeats a field name.
  test('outputFields and signatureFields take the first entity field with a changed name', () => {
    const money = { kind: 'scalar', scalar: 'money' } as const;
    const int = { kind: 'scalar', scalar: 'int' } as const;
    const shape: Shape = {
      entities: [{ name: 'Cart', fields: [{ name: 'total', type: money }, { name: 'total', type: int }], access: 'public' }],
      machines: [],
      operations: [{ kind: 'operation', name: 'reset', on: 'Cart', input: [], changes: ['total'], output: [], access: 'public' }],
      functions: [],
      types: [],
    };
    const [reset] = shape.operations;
    expect(reset === undefined ? [] : outputFields(shape, reset)).toEqual([{ name: 'total', type: money }]);
    expect(reset === undefined ? [] : signatureFields(shape, reset).filter((f) => f.side === 'output').map((f) => f.type)).toEqual([money]);
  });

  // decodeConfig used to give features, shape, kind and settings their defaults when pickle.json set
  // them to null, but refused null for profile, build and subjectWords.
  test('pickle.json refuses null for every key; only a key left out takes its default', () => {
    for (const [key, message] of [
      ['features', 'features: must list one or more globs'],
      ['shape', 'shape: must be the path of the shape file'],
      ['kind', 'kind: must be one of service, library'],
      ['settings', 'settings: must map names to strings'],
    ] as const) {
      expect(decodeConfig({ schemaVersion: 1, name: 'shop', [key]: null }, technologyWords())).toEqual({ ok: false, error: [message] });
    }
  });

  // decodeConfig used to report a bad build.targets before the other build settings, though it is
  // the last of them.
  test('build problems come in the order of the build settings', () => {
    expect(decodeConfig({ schemaVersion: 1, name: 'shop', build: { targets: [], repairRetries: -1 } }, technologyWords())).toEqual({
      ok: false,
      error: ['build.repairRetries: must be an integer from 0 to 10', 'build.targets: must list one or more of bun-linux-x64, bun-linux-arm64, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64'],
    });
  });

  // prettyJson used to print with JSON.stringify, which puts integer-like keys first in numeric order,
  // so its key order disagreed with canonicalJson for keys such as "10" and "9".
  test('prettyJson sorts every key as text, the same order as canonicalJson', () => {
    const value = { b: 1, '10': 2, '9': 3, A: 4 };
    expect(prettyJson(value)).toBe('{\n  "10": 2,\n  "9": 3,\n  "A": 4,\n  "b": 1\n}\n');
    expect(canonicalJson(value)).toBe('{"10":2,"9":3,"A":4,"b":1}');
  });

  // The report decoders used to accept any number of runs and any line, so a fraction passed through
  // into results whose types say whole numbers.
  test('the report decoders accept only whole numbers of runs and lines', () => {
    const property = { rule: 'r', operation: 'f', status: 'passed', runs: 1.5 };
    expect(decodePropertyResults([property])).toEqual({ ok: false, error: `A property result is malformed: ${JSON.stringify(property)}` });
    const scenario = { feature: 'f', scenario: 's', line: 2.5, status: 'passed' };
    expect(decodeScenarioResults([scenario])).toEqual({ ok: false, error: `A scenario result is malformed: ${JSON.stringify(scenario)}` });
    expect(decodeScenarioResults([{ feature: 'f', scenario: 's', line: 2, status: 'failed', example: 3.5, step: { keyword: 'When', text: 't', line: 1.5 } }])).toEqual({
      ok: true,
      value: [{ feature: 'f', scenario: 's', line: 2, status: 'failed' }],
    });
  });

  // bodyBlock used to build a pattern from the function name unescaped, so a name with pattern
  // characters threw (an invalid pattern) or matched other names.
  test('bodyBlock matches the function name literally', () => {
    expect(bodyBlock('```ts\nreturn 1;\n```', '(')).toEqual({ ok: true, value: 'return 1;' });
    expect(bodyBlock('```ts\nfunction aXb(): number {\n  return 1;\n}\n```', 'a.b')).toEqual({ ok: true, value: 'function aXb(): number {\n  return 1;\n}' });
    expect(bodyBlock('```ts\nfunction a.b(): number {\n  return 1;\n}\n```', 'a.b')).toEqual({ ok: true, value: 'return 1;' });
  });

  // When a record was named as a variant by two unions under the same name, and then by a third
  // variant under another name, the kind-clash message named the second union, not the first
  // variant that gave the record its kind.
  test('a kind clash names the first variant that gave the record its kind', () => {
    const types = { A: { union: { x: 'R' } }, B: { union: { x: 'R', y: 'R' } }, R: { n: 'int' } };
    expect(readTypes(types, { machines: [], types: Object.keys(types) }).problems).toEqual([
      { severity: 'error', code: 'kind-clash', message: 'R is variant "x" of A.x and variant "y" of B.y; a record has one kind.' },
    ]);
  });

  // readRule used to look up the slug by the rule's normalized text, but the port is asked about the
  // name as written, so a name with extra white space fell back to its own text as its id.
  test("a rule's id is Leadline's slug of its name as written", () => {
    const rule = { name: 'Totals  are kept ', line: 3, tags: [], description: '', scenarios: [] };
    const feature = { file: 'features/a.feature', source: '', name: 'A', tags: [], background: [], rules: [rule], scenarios: [] };
    expect(specOf([feature]).rules.map((r) => [r.id, r.text])).toEqual([['totals-are-kept', 'Totals are kept']]);
  });

  // The contract named an operation's record in its reply by lowering the entity's first letter,
  // but the route names it in camel case, so for an entity such as HTTPServer the contract
  // promised "hTTPServer" and the service replied with "httpServer".
  test("the contract names an operation's record in its reply as the route does", () => {
    const shape = shapeOf({
      entities: { HTTPServer: { port: 'int' } },
      operations: { restart: { on: 'HTTPServer', input: {}, changes: ['port'] } },
    });
    const route = routeFiles(shape).find((f) => f.path === filePath({ kind: 'entity-routes', entity: 'HTTPServer' }))?.content ?? '';
    expect(route).toContain('return reply(200, { httpServer: updated });');
    expect(contractMarkdown('servers', shape)).toContain('Reply: 200 with {"httpServer": the updated HTTPServer}');
  });

  // The codec imported a machine's values whenever its name was part of another's, so with the
  // machines CartStatus and Status it imported STATUS_VALUES, unused, and the app failed its type
  // check as a compiler fault.
  test("the codec imports a machine's values only when it uses them", () => {
    const shape = shapeOf({
      entities: { Cart: { status: 'CartStatus' } },
      machines: { CartStatus: { states: ['open', 'paid'], transitions: ['open -> paid'] }, Status: { states: ['on', 'off'], transitions: [] } },
      operations: { pay: { on: 'Cart', input: {}, changes: ['status'] } },
    });
    const imports = codecFile(shape, []).split('\n').filter((line) => line.startsWith('import {'));
    expect(imports).toContain("import { CART_STATUS_VALUES } from '../types/index.ts';");
  });

  // An operation on an entity that changed no machine field left the slot for its transition
  // checks empty, and the route file had a line of four spaces in its place.
  test("an entity's routes have no line that ends in white space", () => {
    const shape = shapeOf({
      entities: { Cart: { total: 'money', status: 'CartStatus' } },
      machines: { CartStatus: { states: ['open', 'paid'], transitions: ['open -> paid'] } },
      operations: { discount: { on: 'Cart', input: { percent: 'int' }, changes: ['total'] }, pay: { on: 'Cart', input: {}, changes: ['status'] } },
    });
    const route = routeFiles(shape).find((f) => f.path === filePath({ kind: 'entity-routes', entity: 'Cart' }))?.content ?? '';
    expect(route).toContain('const updated: Cart = { ...cart, total: output.total };');
    expect(route.split('\n').filter((line) => /\s$/u.test(line))).toEqual([]);
  });

  // generateApp used to drop every file under src/ui while main.ts went on importing
  // ./ui/index.html: the release build verified, because the type check accepts any .html import,
  // and the service failed to start. Every relative import a generated file makes, and the page's
  // script, must name a file the build writes (a project's own adapters are copied in, not written).
  test('every relative import in a generated service names a file the build writes', () => {
    const { shape, features, trees } = pilot();
    const files = generateApp({
      name: 'cart-discounts',
      kind: 'service',
      version: '0.0.0+test',
      shape,
      features,
      trees: [...trees.values()],
      bodies: [{ name: 'applyCoupon', body: 'return { total: input.cart.total };' }],
      steps: [],
      examples: [],
      propertyRuns: 50,
      adapters: [],
      settings: [],
    });
    const paths = new Set(files.map((f) => f.path));
    expect([...paths].filter((p) => p.startsWith('src/ui/'))).toEqual(['src/ui/contract.ts', 'src/ui/index.html', 'src/ui/main.ts']);
    const resolve = (from: string, target: string): string => {
      const parts = from.split('/').slice(0, -1);
      for (const step of target.split('/')) {
        if (step === '..') {
          parts.pop();
        } else if (step !== '.') {
          parts.push(step);
        }
      }
      return parts.join('/');
    };
    const missing = files.flatMap((f) =>
      [...f.content.matchAll(/(?:from |import |src=)['"](\.{1,2}\/[^'"]+)['"]/gu)]
        .map((m) => resolve(f.path, m[1] ?? ''))
        .filter((target) => target.startsWith('src/') && !target.startsWith('src/adapters/') && !paths.has(target))
        .map((target) => `${f.path} -> ${target}`),
    );
    expect(missing).toEqual([]);
  });
});
