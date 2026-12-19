import { describe, expect, test } from 'bun:test';
import type { Feature, Fn, GeneratedFile, Json, JsonObject, RuleTree, Shape, SpecRule } from '../src/index.ts';
import {
  callsFile,
  contractText,
  declaredTypeFile,
  finiteTypes,
  functionCheckFile,
  functionFile,
  functionView,
  generateApp,
  kebabCase,
  kindProblems,
  libraryContractMarkdown,
  logicPrompt,
  operationReads,
  readShape,
  ruleTreePrompt,
  shapeUnits,
  stepsContract,
  typesFile,
  typesText,
  typeText,
  valueTypesFile,
} from '../src/index.ts';
import { contractTypes, PILOT_SHAPE, shapeOf } from './fixtures.ts';

/** A library with every kind of declared type: enums, records with optional and nested fields, json and results. */
const REPORTS = {
  machines: { Light: { states: ['red', 'green'], transitions: ['red -> green'] } },
  types: {
    Report: { rule: 'text', outcome: 'Outcome', 'step?': 'Step', 'message?': 'text', light: 'Light', tags: 'text[]' },
    Outcome: ['passed', 'failed'],
    Step: { keyword: 'text', line: 'int' },
    Unused: { flag: 'bool' },
  },
  functions: {
    decode: { input: { value: 'json' }, output: 'result<Report[], text>' },
    summary: { input: { text: 'text' }, output: 'text', uses: ['decode'] },
    count: { input: { reports: 'Report[]' }, output: 'int' },
    plain: { input: { name: 'text' }, output: 'text' },
  },
};

const reports = shapeOf(REPORTS);
const codes = (value: Json): readonly string[] => readShape(value).problems.map((p) => p.code);
const fn = (name: string): Fn => {
  const found = reports.functions.find((f) => f.name === name);
  if (found === undefined) {
    throw new Error(`no function ${name}`);
  }
  return found;
};
const rule = (id: string): SpecRule => ({ id, text: `Rule ${id}`, assumes: [], level: 'standard', scenarios: [], feature: 'features/reports.feature', location: { file: 'features/reports.feature', line: 3 } });
const tree = (id: string, operation: string): RuleTree => ({ rule: id, operation, assumes: [] });
const withTypes = (types: Json, functions: Json = { f: { input: { x: 'text' }, output: 'text' } }): JsonObject => ({ types, functions });

describe('declared types in the shape file', () => {
  test('records and enums are read, and may name each other in any order', () => {
    expect(reports.types).toEqual([
      {
        kind: 'record',
        name: 'Report',
        fields: [
          { name: 'rule', type: { kind: 'scalar', scalar: 'text' }, optional: false },
          { name: 'outcome', type: { kind: 'named', name: 'Outcome' }, optional: false },
          { name: 'step', type: { kind: 'named', name: 'Step' }, optional: true },
          { name: 'message', type: { kind: 'scalar', scalar: 'text' }, optional: true },
          { name: 'light', type: { kind: 'machine', machine: 'Light' }, optional: false },
          { name: 'tags', type: { kind: 'list', of: { kind: 'scalar', scalar: 'text' } }, optional: false },
        ],
      },
      { kind: 'enum', name: 'Outcome', values: ['passed', 'failed'] },
      {
        kind: 'record',
        name: 'Step',
        fields: [
          { name: 'keyword', type: { kind: 'scalar', scalar: 'text' }, optional: false },
          { name: 'line', type: { kind: 'scalar', scalar: 'int' }, optional: false },
        ],
      },
      { kind: 'record', name: 'Unused', fields: [{ name: 'flag', type: { kind: 'scalar', scalar: 'bool' }, optional: false }] },
    ]);
  });

  test('json, results and lists of declared types read and print back as written', () => {
    expect(fn('decode').params[0]?.type).toEqual({ kind: 'json' });
    expect(fn('decode').output).toEqual({ kind: 'result', value: { kind: 'list', of: { kind: 'named', name: 'Report' } }, error: { kind: 'scalar', scalar: 'text' } });
    expect(typeText(fn('decode').output)).toBe('result<Report[], text>');
    const nested = shapeOf(withTypes({ A: { x: 'int' } }, { f: { input: { r: 'result< result<A, text> [] , json>' }, output: 'result<text,text>[]' } }));
    expect(nested.functions[0]?.params.map((p) => typeText(p.type))).toEqual(['result<result<A, text>[], json>']);
    expect(typeText(nested.functions[0]?.output ?? { kind: 'json' })).toBe('result<text, text>[]');
  });

  test('each mistake is reported in plain words', () => {
    const cases: readonly (readonly [Json, readonly string[]])[] = [
      [withTypes(['A']), ['bad-types']],
      [withTypes({ A: [] }), ['bad-enum']],
      [withTypes({ A: ['x', 1] }), ['bad-enum']],
      [withTypes({ A: ['x', ''] }), ['bad-enum']],
      [withTypes({ A: ['x', 'y', 'x'] }), ['duplicate-value']],
      [withTypes({ A: 'text' }), ['bad-type-decl']],
      [withTypes({ A: {} }), ['empty-type']],
      [withTypes({ A: { x: 'text', 'x?': 'int' } }), ['duplicate-field']],
      [withTypes({ A: { Bad: 'text' } }), ['bad-name']],
      [withTypes({ a: { x: 'text' } }), ['bad-name']],
      [withTypes({ A: { x: 'B' } }), ['unknown-type']],
      [withTypes({ A: { x: 7 } }), ['bad-type']],
      [withTypes({ A: { x: 'result<text>' } }), ['bad-result']],
      [withTypes({ A: { x: 'result<text, >' } }), ['bad-result']],
      [withTypes({ A: { x: 'result<text, int, bool>' } }), ['bad-result']],
      [withTypes({ A: { a: 'A' } }), ['no-finite-value']],
      [withTypes({ A: { b: 'B' }, B: { a: 'A' } }), ['no-finite-value', 'no-finite-value']],
      [withTypes({ A: { b: 'B' }, B: { 'a?': 'A', c: 'C' }, C: { b: 'B' } }), ['no-finite-value', 'no-finite-value', 'no-finite-value']],
      [withTypes({ A: { union: { x: { a: 'A' }, y: { b: 'result<A, A>' } } } }), ['no-finite-value']],
      [withTypes({ A: { union: {} } }), ['bad-union']],
      [withTypes({ A: { union: 'x' } }), ['bad-union']],
      [withTypes({ A: { union: { x: 'text' } } }), ['bad-union']],
      [withTypes({ A: { union: { x: 'B' } }, B: ['b'] }), ['bad-union']],
      [withTypes({ A: { union: { x: 7 } } }), ['bad-union']],
      [withTypes({ A: { union: { x: 'R' } }, B: { union: { y: 'R' } }, R: { n: 'int' } }), ['kind-clash']],
      [withTypes({ A: { union: { x: 'R', y: 'R' } }, R: { n: 'int' } }), ['kind-clash']],
      [withTypes({ A: { union: { x: 'R' } }, R: { kind: 'text' } }), ['kind-field']],
      [withTypes({ A: { union: { x: 'R' } }, R: { next: 'A' } }), ['no-finite-value', 'no-finite-value']],
      [withTypes({ A: { union: { Bad: {} } } }), ['bad-name']],
      [withTypes({ A: { union: { 'a-': {} } } }), ['bad-name']],
      [withTypes({ A: { union: { x: { kind: 'text' } } } }), ['kind-field']],
      [withTypes({ A: { union: { x: { y: 'Missing' } } } }), ['unknown-type']],
      [withTypes({ Json: { x: 'text' } }), ['name-clash']],
      [{ machines: { A: { states: ['on'] } }, ...withTypes({ A: ['on'] }) }, ['name-clash']],
    ];
    for (const [shape, expected] of cases) {
      expect([JSON.stringify(shape), codes(shape)]).toEqual([JSON.stringify(shape), expected]);
    }
    const [cycle] = readShape(withTypes({ A: { b: 'B' }, B: { a: 'A' } })).problems;
    expect(cycle?.message).toBe(
      'Type A has no finite value: it always contains another (A → B → A). Make one of those fields optional or a list, or give a union a variant without it.',
    );
  });

  test('a service may not declare types, because only functions use them', () => {
    const service: Shape = { ...shapeOf(PILOT_SHAPE), types: reports.types };
    expect(kindProblems(service, 'service').map((p) => p.code)).toEqual(['types-in-service']);
    expect(kindProblems(reports, 'library')).toEqual([]);
  });

  test('each declared type is one hashed unit, and a shape without types has none', () => {
    expect(shapeUnits(reports).find((u) => u.id === 'type:Outcome')?.unit).toEqual({ values: ['passed', 'failed'] });
    expect(shapeUnits(reports).find((u) => u.id === 'type:Step')?.unit).toEqual({
      fields: [
        { name: 'keyword', type: 'text', optional: false },
        { name: 'line', type: 'int', optional: false },
      ],
    });
    expect(shapeUnits(shapeOf(PILOT_SHAPE)).filter((u) => u.id.startsWith('type:'))).toEqual([]);
  });

  test("a function reads the types and machines its signature and its helpers' signatures reach, and no others", () => {
    expect(operationReads(reports, fn('decode'))).toEqual(['function:decode', 'machine:Light', 'type:Outcome', 'type:Report', 'type:Step']);
    expect(operationReads(reports, fn('summary'))).toEqual(['function:decode', 'function:summary', 'machine:Light', 'type:Outcome', 'type:Report', 'type:Step']);
    expect(operationReads(reports, fn('plain'))).toEqual(['function:plain']);
    const view = functionView(reports, fn('count'));
    expect([view.functions.map((f) => f.name), view.types.map((t) => t.name), view.machines.map((m) => m.name)]).toEqual([['count'], ['Report', 'Outcome', 'Step'], ['Light']]);
  });
});

describe('templates for declared types', () => {
  test("the types module holds json's guards and the result type only when signatures use them, and no Money", () => {
    expect(typesText(reports)).toBe(
      [
        '// Generated by pickle from the shape file. Do not edit: change the shape file instead.',
        '',
        '/** Any JSON value. */',
        'export type Json = string | number | boolean | null | readonly Json[] | JsonObject;',
        'export interface JsonObject {',
        '  readonly [key: string]: Json;',
        '}',
        '',
        '/** Whether a value is a JSON object: not null and not a list. */',
        'export function isObject(value: unknown): value is JsonObject {',
        "  return typeof value === 'object' && value !== null && !Array.isArray(value);",
        '}',
        '',
        '/** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */',
        'export function isJsonArray(value: Json | undefined): value is readonly Json[] {',
        '  return Array.isArray(value);',
        '}',
        '',
        '/** A value, or the reason it could not be produced. */',
        'export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };',
        '',
        'export function ok<T>(value: T): { readonly ok: true; readonly value: T } {',
        '  return { ok: true, value };',
        '}',
        '',
        'export function err<E>(error: E): { readonly ok: false; readonly error: E } {',
        '  return { ok: false, error };',
        '}',
        '',
        "export const LIGHT_VALUES = ['red', 'green'] as const;",
        'export type Light = (typeof LIGHT_VALUES)[number];',
        'export const LIGHT_TRANSITIONS: readonly (readonly [Light, Light])[] = [',
        "  ['red', 'green'],",
        '];',
        '',
        'export type Report = {',
        '  readonly rule: string;',
        '  readonly outcome: Outcome;',
        '  readonly step?: Step;',
        '  readonly message?: string;',
        '  readonly light: Light;',
        '  readonly tags: readonly string[];',
        '};',
        '',
        "export const OUTCOME_VALUES = ['passed', 'failed'] as const;",
        'export type Outcome = (typeof OUTCOME_VALUES)[number];',
        '',
        'export type Step = {',
        '  readonly keyword: string;',
        '  readonly line: number;',
        '};',
        '',
        'export type Unused = {',
        '  readonly flag: boolean;',
        '};',
        '',
      ].join('\n'),
    );
    const plainOnly = shapeOf(withTypes({ Level: ['low', 'high'] }));
    expect(typesFile(plainOnly)).not.toContain('Json');
    expect(typesFile(plainOnly)).not.toContain('Result');
    expect(typesFile(plainOnly)).not.toContain('Money');
  });

  test('a function file reaches the types module as T only when its signature names something from it', () => {
    expect(functionFile(fn('decode'), [rule('decodes')], 'return T.ok([]);')).toContain(
      "import * as T from '../types/index.ts';\n\nexport function decode(value: T.Json): T.Result<readonly T.Report[], string> {",
    );
    const plain = functionFile(fn('plain'), [rule('plain')], 'return name;');
    expect(plain).not.toContain('import');
    expect(plain).toContain('export function plain(name: string): string {');
  });

  test('checks and calls describe records, optional fields, enums, json and results', () => {
    const check = functionCheckFile(rule('decodes'), tree('decodes', 'decode'), reports, fn('decode'), { seed: 1, runs: 10 }, []);
    expect(check).toContain("import type { Json, Report, Result } from '../../src/types/index.ts';");
    expect(check).toContain('export const check: RuleCheck<{ readonly value: Json }, Result<readonly Report[], string>> = {');
    expect(check).toContain("    value: { kind: 'json' },");
    // Declared types are named, and spelled out once in test/value-types.ts.
    expect(check).toContain("import { VALUE_TYPES } from '../value-types.ts';");
    expect(check).toContain("  output: { kind: 'result', value: { kind: 'list', of: { kind: 'ref', name: 'Report' } }, error: { kind: 'text' } },\n");
    expect(check).toContain('\n  types: VALUE_TYPES,\n');
    expect(valueTypesFile(reports)).toBe(
      [
        '// Generated by pickle from the shape file. Do not edit: change the shape file instead.',
        '',
        "import type { ValueTypes } from '@pickle/runtime';",
        '',
        '/** Every declared type, as property checks and scenario calls see it. */',
        'export const VALUE_TYPES: ValueTypes = {',
        "  Report: { kind: 'object', fields: { rule: { kind: 'text' }, outcome: { kind: 'ref', name: 'Outcome' }, step: { kind: 'ref', name: 'Step' }, message: { kind: 'text' }, light: { kind: 'enum', values: ['red', 'green'] }, tags: { kind: 'list', of: { kind: 'text' } } }, optional: ['step', 'message'] },",
        "  Outcome: { kind: 'enum', values: ['passed', 'failed'] },",
        "  Step: { kind: 'object', fields: { keyword: { kind: 'text' }, line: { kind: 'int', min: -1000000, max: 1000000 } } },",
        "  Unused: { kind: 'object', fields: { flag: { kind: 'bool' } } },",
        '};',
        '',
      ].join('\n'),
    );
    const calls = callsFile(reports);
    expect(calls).toContain("import type { Json, Report, Result } from '../src/types/index.ts';");
    expect(calls).toContain("import { VALUE_TYPES } from './value-types.ts';");
    expect(calls).toContain('const call_count: FunctionCall<{ readonly reports: readonly Report[] }, number> = {');
  });

  test('the contract tells the test writer how values of each type look', () => {
    const markdown = libraryContractMarkdown('reports', reports);
    expect(markdown).toContain('- `decode(value: json)` returns result<list of Report, text>.');
    expect(markdown).toContain(
      [
        '## Types',
        '',
        '- A `result<value, error>` is either {"ok": true, "value": <value>} or {"ok": false, "error": <error>}.',
        '- `json` is any JSON value.',
        '- `Report` is an object {"rule": text, "outcome": Outcome, "step"?: Step, "message"?: text, "light": one of red | green, "tags": list of text}. A field marked ? may be left out.',
        '- `Outcome` is one of "passed", "failed".',
        '- `Step` is an object {"keyword": text, "line": int}.',
      ].join('\n'),
    );
    expect(contractTypes('reports', reports)).toEqual([
      {
        name: 'Report',
        fields: [
          { name: 'rule', type: 'text', optional: false },
          { name: 'outcome', type: 'Outcome', optional: false },
          { name: 'step', type: 'Step', optional: true },
          { name: 'message', type: 'text', optional: true },
          { name: 'light', type: 'one of red | green', optional: false },
          { name: 'tags', type: 'list of text', optional: false },
        ],
      },
      { name: 'Outcome', values: ['passed', 'failed'] },
      { name: 'Step', fields: [{ name: 'keyword', type: 'text', optional: false }, { name: 'line', type: 'int', optional: false }] },
      { name: 'Unused', fields: [{ name: 'flag', type: 'bool', optional: false }] },
    ]);
    const plain = shapeOf({ functions: { f: { input: { x: 'text' }, output: 'text' } } });
    expect(libraryContractMarkdown('plain', plain)).not.toContain('## Types');
    expect(contractTypes('plain', plain)).toBeUndefined();
  });

  test('the logic prompt shows only the types the function works with, reached through T', () => {
    const prompt = logicPrompt({ operation: fn('decode'), shape: reports, types: typesText(reports), rules: [{ rule: rule('decodes'), tree: tree('decodes', 'decode') }], helpers: [] });
    expect(prompt.user).toContain('export function decode(value: T.Json): T.Result<readonly T.Report[], string> {');
    // It used to say to write T.<name> for the module's "types and helpers", and bodies then called
    // the imported functions, which the prompt also calls helpers, as T.name.
    expect(prompt.user).toContain("The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else.");
    expect(prompt.user).toContain('export type Report = {');
    expect(prompt.user).toContain('export type Step = {');
    expect(prompt.user).toContain('export type Light =');
    expect(prompt.user).not.toContain('Unused');
    expect(prompt.user).toContain('- Return a value of type T.Result<readonly T.Report[], string>.');
    expect(prompt.user).toContain("- Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof.");
    expect(prompt.user).toContain('- Build results with T.ok(value) and T.err(error).');
    const plain = logicPrompt({ operation: fn('plain'), shape: reports, types: typesText(reports), rules: [{ rule: rule('plain'), tree: tree('plain', 'plain') }], helpers: [] });
    expect(plain.user).not.toContain('types module');
    expect(plain.user).not.toContain('T.');
  });

  test('the rule-tree prompt names json, results and declared types in words', () => {
    const prompt = ruleTreePrompt({ rule: rule('decodes'), shape: reports });
    expect(prompt.user).toContain('    input.value (any JSON value): ');
    expect(prompt.user).toContain('    output (result<list of Report, text>): ');
    expect(prompt.user).toContain('    input.reports (list of Report): ');
  });

  test("a feature's steps contract shows the functions its rules are about, and the types those reach", () => {
    const feature = (rules: readonly string[], loose: boolean): Feature => ({
      file: 'features/reports.feature',
      name: 'Reports',
      source: '',
      rules: rules.map(rule),
      scenarios: loose ? [{ name: 'loose', line: 9, steps: [], examples: [] }] : [],
      background: [],
    });
    const trees = [tree('decodes', 'decode'), tree('plain', 'plain')];
    const decoding = stepsContract('library', 'reports', reports, feature(['decodes'], false), trees);
    expect(decoding).toContain('`decode(value: json)`');
    expect(decoding).toContain('`Report`');
    expect(decoding).not.toContain('`plain(');
    expect(decoding).not.toContain('`count(');
    expect(decoding).not.toContain('Unused');
    const plain = stepsContract('library', 'reports', reports, feature(['plain'], false), trees);
    expect(plain).toContain('`plain(name: text)`');
    expect(plain).not.toContain('`Report`');
    const changedElsewhere = { ...reports, functions: reports.functions.filter((f) => f.name !== 'count'), types: reports.types.filter((t) => t.name !== 'Unused') };
    expect(stepsContract('library', 'reports', changedElsewhere, feature(['decodes'], false), trees)).toBe(decoding);
    const whole = libraryContractMarkdown('reports', { ...reports, types: reports.types.filter((t) => t.name !== 'Unused') });
    expect(stepsContract('library', 'reports', reports, feature(['decodes'], true), trees)).toBe(whole);
    expect(stepsContract('library', 'reports', reports, feature(['decodes', 'untreed'], false), trees)).toBe(whole);
    expect(stepsContract('service', 'pilot', reports, feature(['decodes'], false), trees)).toBe(contractText('service', 'pilot', reports));
  });

  test('a library with declared types writes its types module, and the index exports it', () => {
    const files: readonly GeneratedFile[] = generateApp({
      name: 'reports',
      kind: 'library',
      version: '1.0.0',
      shape: reports,
      features: [],
      trees: [],
      bodies: [],
      steps: [],
      examples: [],
      propertyRuns: 10,
      adapters: [],
      settings: [],
    });
    const paths = files.map((f) => f.path);
    expect(paths).toContain('src/types/index.ts');
    expect(paths).toContain('test/value-types.ts');
    expect(files.find((f) => f.path === 'src/index.ts')?.content).toContain("export * from './types/index.ts';");
  });
});

/** Pickle's own kind of type: a union that contains itself, through lists, results and records. */
const TYPES = {
  types: {
    Type: {
      union: {
        scalar: { scalar: 'Scalar' },
        list: { of: 'Type' },
        result: { value: 'Type', error: 'Type' },
        named: { name: 'text', 'note?': 'text' },
        json: {},
        'round-trip': { fields: 'Field[]' },
      },
    },
    Scalar: ['int', 'text'],
    Field: { name: 'text', type: 'Type', light: 'Light' },
  },
  machines: { Light: { states: ['red', 'green'], transitions: ['red -> green'] } },
  functions: {
    printType: { input: { type: 'Type' }, output: 'text' },
    plain: { input: { name: 'text' }, output: 'text' },
  },
};

describe('unions and types that contain themselves', () => {
  const shape = shapeOf(TYPES);
  const printType = shape.functions.find((f) => f.name === 'printType');

  test('a union is read with its variants in order, and may contain itself', () => {
    expect(readShape(TYPES).problems).toEqual([]);
    const [type] = shape.types;
    expect(type?.kind === 'union' ? type.variants.map((v) => [v.name, v.fields.map((f) => `${f.name}${f.optional ? '?' : ''}`)]) : []).toEqual([
      ['scalar', ['scalar']],
      ['list', ['of']],
      ['result', ['value', 'error']],
      ['named', ['name', 'note?']],
      ['json', []],
      ['round-trip', ['fields']],
    ]);
    expect(finiteTypes(shape.types)).toEqual(['Type', 'Scalar', 'Field']);
  });

  test('the types module writes a union as one object type per variant, told apart by kind', () => {
    expect(typesText(shape)).toContain(
      [
        'export type Type =',
        "  | { readonly kind: 'scalar'; readonly scalar: Scalar }",
        "  | { readonly kind: 'list'; readonly of: Type }",
        "  | { readonly kind: 'result'; readonly value: Type; readonly error: Type }",
        "  | { readonly kind: 'named'; readonly name: string; readonly note?: string }",
        "  | { readonly kind: 'json' }",
        "  | { readonly kind: 'round-trip'; readonly fields: readonly Field[] };",
        '',
      ].join('\n'),
    );
  });

  test('value specs, the contract and the shape units spell out every variant', () => {
    expect(valueTypesFile(shape)).toContain(
      "  Type: { kind: 'union', variants: { 'scalar': { kind: 'object', fields: { scalar: { kind: 'ref', name: 'Scalar' } } }, 'list': { kind: 'object', fields: { of: { kind: 'ref', name: 'Type' } } }, 'result': { kind: 'object', fields: { value: { kind: 'ref', name: 'Type' }, error: { kind: 'ref', name: 'Type' } } }, 'named': { kind: 'object', fields: { name: { kind: 'text' }, note: { kind: 'text' } }, optional: ['note'] }, 'json': { kind: 'object', fields: {} }, 'round-trip': { kind: 'object', fields: { fields: { kind: 'list', of: { kind: 'ref', name: 'Field' } } } } } },",
    );
    expect(libraryContractMarkdown('types', shape)).toContain(
      '- `Type` is an object whose "kind" says which of these it is: {"kind": "scalar", "scalar": Scalar} or {"kind": "list", "of": Type} or {"kind": "result", "value": Type, "error": Type} or {"kind": "named", "name": text, "note"?: text} or {"kind": "json"} or {"kind": "round-trip", "fields": list of Field}. A field marked ? may be left out.',
    );
    expect(contractTypes('types', shape)).toContainEqual({
      name: 'Type',
      variants: [
        { kind: 'scalar', fields: [{ name: 'scalar', type: 'Scalar', optional: false }] },
        { kind: 'list', fields: [{ name: 'of', type: 'Type', optional: false }] },
        { kind: 'result', fields: [{ name: 'value', type: 'Type', optional: false }, { name: 'error', type: 'Type', optional: false }] },
        { kind: 'named', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'note', type: 'text', optional: true }] },
        { kind: 'json', fields: [] },
        { kind: 'round-trip', fields: [{ name: 'fields', type: 'list of Field', optional: false }] },
      ],
    });
    expect(shapeUnits(shape).find((u) => u.id === 'type:Type')?.unit).toEqual({
      variants: [
        { name: 'scalar', fields: [{ name: 'scalar', type: 'Scalar', optional: false }] },
        { name: 'list', fields: [{ name: 'of', type: 'Type', optional: false }] },
        { name: 'result', fields: [{ name: 'value', type: 'Type', optional: false }, { name: 'error', type: 'Type', optional: false }] },
        { name: 'named', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'note', type: 'text', optional: true }] },
        { name: 'json', fields: [] },
        { name: 'round-trip', fields: [{ name: 'fields', type: 'Field[]', optional: false }] },
      ],
    });
  });

  test("a function's view follows a union's variants to the types and machines they reach", () => {
    expect(printType === undefined ? [] : operationReads(shape, printType)).toEqual(['function:printType', 'machine:Light', 'type:Field', 'type:Scalar', 'type:Type']);
  });

  test('the logic prompt tells the model to switch on kind only when the function works with a union', () => {
    const hint = "- Tell a union's variants apart with a switch on its kind field, and handle every variant.";
    const prompt = (name: string): string => {
      const operation = shape.functions.find((f) => f.name === name);
      return operation === undefined ? '' : logicPrompt({ operation, shape, types: typesText(shape), rules: [{ rule: rule(name), tree: tree(name, name) }], helpers: [] }).user;
    };
    expect(prompt('printType')).toContain(hint);
    expect(prompt('plain')).not.toContain(hint);
  });
});

/** Pickle's own callables: a union whose variants are records declared on their own. */
const CALLABLES = {
  types: {
    Callable: { union: { operation: 'Operation', function: 'Fn' } },
    Operation: { name: 'text', 'on?': 'text' },
    Fn: { name: 'text', uses: 'text[]' },
    Program: { operations: 'Operation[]', functions: 'Fn[]', also: 'Other' },
    Other: { union: { function: 'Fn', none: {} } },
  },
  functions: {
    names: { input: { program: 'Program' }, output: 'text[]' },
    describe: { input: { callable: 'Callable' }, output: 'text' },
  },
};

describe('a union whose variants are declared records', () => {
  const shape = shapeOf(CALLABLES);
  const byName = (name: string): Fn | undefined => shape.functions.find((f) => f.name === name);

  test('each named record takes its variant as its kind, and the variant takes its fields', () => {
    expect(readShape(CALLABLES).problems).toEqual([]);
    const [callable, operation, function_] = shape.types;
    expect(operation).toMatchObject({ kind: 'record', name: 'Operation', tag: 'operation' });
    expect(function_).toMatchObject({ kind: 'record', name: 'Fn', tag: 'function' });
    expect(shape.types.find((t) => t.name === 'Program')).not.toHaveProperty('tag');
    expect(callable?.kind === 'union' ? callable.variants.map((v) => [v.name, v.record, v.fields.map((f) => f.name)]) : []).toEqual([
      ['operation', 'Operation', ['name', 'on']],
      ['function', 'Fn', ['name', 'uses']],
    ]);
  });

  test('the types module names the records in the union, and each record carries its kind', () => {
    const types = typesText(shape);
    expect(types).toContain(['export type Callable =', '  | Operation', '  | Fn;', ''].join('\n'));
    expect(types).toContain(['export type Operation = {', "  readonly kind: 'operation';", '  readonly name: string;', '  readonly on?: string;', '};'].join('\n'));
    expect(types).toContain(['export type Program = {', '  readonly operations: readonly Operation[];'].join('\n'));
    expect(types).toContain(['export type Other =', '  | Fn', "  | { readonly kind: 'none' };"].join('\n'));
  });

  test('each declared type has a file of its own, which the types module exports, and imports only the names it uses', () => {
    const index = typesFile(shape);
    for (const t of shape.types) {
      expect(index).toContain(`export * from './declared/${kebabCase(t.name)}.ts';`);
      expect(index).not.toContain(`export type ${t.name} `);
    }
    const files = new Map(shape.types.map((t) => [t.name, declaredTypeFile(t)]));
    expect(files.get('Callable')).toBe(
      [
        '// Generated by pickle from the shape file. Do not edit: change the shape file instead.',
        '',
        "import type { Fn, Operation } from '../index.ts';",
        '',
        'export type Callable =',
        '  | Operation',
        '  | Fn;',
        '',
      ].join('\n'),
    );
    expect(files.get('Operation')).not.toContain('import');
    expect(files.get('Program')).toContain("import type { Fn, Operation, Other } from '../index.ts';");
    expect(files.get('Other')).toContain("import type { Fn } from '../index.ts';");
  });

  test('value specs, the contract and the shape units show the kind and the record', () => {
    const specs = valueTypesFile(shape);
    expect(specs).toContain("  Operation: { kind: 'object', fields: { kind: { kind: 'enum', values: ['operation'] }, name: { kind: 'text' }, on: { kind: 'text' } }, optional: ['on'] },");
    expect(specs).toContain(
      "  Callable: { kind: 'union', variants: { 'operation': { kind: 'object', fields: { name: { kind: 'text' }, on: { kind: 'text' } }, optional: ['on'] }, 'function': { kind: 'object', fields: { name: { kind: 'text' }, uses: { kind: 'list', of: { kind: 'text' } } } } } },",
    );
    expect(libraryContractMarkdown('callables', shape)).toContain('- `Operation` is an object {"kind": "operation", "name": text, "on"?: text}. A field marked ? may be left out.');
    expect(contractTypes('callables', shape)).toContainEqual({ name: 'Fn', kind: 'function', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'uses', type: 'list of text', optional: false }] });
    expect(contractTypes('callables', shape)).toContainEqual({
      name: 'Callable',
      variants: [
        { kind: 'operation', record: 'Operation', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'on', type: 'text', optional: true }] },
        { kind: 'function', record: 'Fn', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'uses', type: 'list of text', optional: false }] },
      ],
    });
    expect(shapeUnits(shape).find((u) => u.id === 'type:Fn')?.unit).toEqual({ fields: [{ name: 'name', type: 'text', optional: false }, { name: 'uses', type: 'text[]', optional: false }], tag: 'function' });
    expect(shapeUnits(shape).find((u) => u.id === 'type:Other')?.unit).toEqual({
      variants: [
        { name: 'function', fields: [{ name: 'name', type: 'text', optional: false }, { name: 'uses', type: 'text[]', optional: false }], record: 'Fn' },
        { name: 'none', fields: [] },
      ],
    });
  });

  test("a function's view reaches the records its unions name", () => {
    const describeFn = byName('describe');
    const names = byName('names');
    expect(describeFn === undefined ? [] : operationReads(shape, describeFn)).toEqual(['function:describe', 'type:Callable', 'type:Fn', 'type:Operation']);
    expect(names === undefined ? [] : functionView(shape, names).types.map((t) => t.name)).toEqual(['Operation', 'Fn', 'Program', 'Other']);
  });
});
