import { describe, expect, test } from 'bun:test';
import type { Body, Feature, GeneratedFile, Json, RuleTree, Shape, SpecRule } from '../src/index.ts';
import {
  callablesNamed,
  decodeConfig,
  decodeRuleTree,
  generateApp,
  idempotentParam,
  isCamelName,
  isPascalName,
  isReservedName,
  isStateName,
  kindProblems,
  logicPrompt,
  operationReads,
  readShape,
  restate,
  ruleTreePrompt,
  shapeUnits,
  signatureFields,
  stepsPrompt,
  typeText,
  typesText,
  technologyWords,
} from '../src/index.ts';
import { PILOT_SHAPE, shapeOf } from './fixtures.ts';

/** A library shaped like pickle's own names module, plus a machine and money to reach every type. */
const LIBRARY = {
  machines: { Light: { states: ['red', 'green'], transitions: ['red -> green', 'green -> red'] } },
  functions: {
    words: { input: { name: 'text' }, output: 'text[]', internal: true },
    kebabCase: { input: { name: 'text' }, output: 'text', uses: ['words'] },
    isCamelName: { input: { name: 'text' }, output: 'bool' },
    total: { input: { amounts: 'money[]', light: 'Light' }, output: 'money' },
    grid: { input: { cells: 'int[][]' }, output: 'int' },
  },
};

const library = shapeOf(LIBRARY);

const codes = (value: Json): readonly string[] => readShape(value).problems.map((p) => p.code);

const rule = (id: string, overrides: Partial<SpecRule> = {}): SpecRule => ({
  id,
  text: `Rule ${id}`,
  assumes: [],
  level: 'standard',
  scenarios: [],
  feature: 'features/names.feature',
  location: { file: 'features/names.feature', line: 3 },
  ...overrides,
});

describe('functions in the shape file', () => {
  test('parameters keep their order, and types can be lists of any type', () => {
    const total = library.functions.find((f) => f.name === 'total');
    expect(total).toEqual({
      kind: 'function',
      name: 'total',
      params: [
        { name: 'amounts', type: { kind: 'list', of: { kind: 'scalar', scalar: 'money' } } },
        { name: 'light', type: { kind: 'machine', machine: 'Light' } },
      ],
      output: { kind: 'scalar', scalar: 'money' },
      uses: [],
      internal: false,
    });
    expect(typeText(library.functions.find((f) => f.name === 'grid')?.params[0]?.type ?? { kind: 'scalar', scalar: 'int' })).toBe('int[][]');
    expect(library.functions.find((f) => f.name === 'words')?.internal).toBe(true);
    expect(library.functions.find((f) => f.name === 'kebabCase')?.uses).toEqual(['words']);
  });

  test('each function is one hashed unit', () => {
    expect(shapeUnits(library).find((u) => u.id === 'function:total')?.unit).toEqual({
      params: [
        { name: 'amounts', type: 'money[]' },
        { name: 'light', type: 'Light' },
      ],
      output: 'money',
      uses: [],
      internal: false,
    });
  });

  test('bad functions are reported', () => {
    expect(codes({ functions: { f: 1 } })).toContain('bad-function');
    expect(codes({ functions: { f: { input: { a: 'text' } } } })).toContain('no-output');
    expect(codes({ functions: { f: { output: 'text', extra: 1 } } })).toContain('unknown-key');
    expect(codes({ functions: { f: { input: ['a'], output: 'text' } } })).toContain('bad-fields');
    expect(codes({ functions: { f: { output: 'nope[]' } } })).toContain('unknown-type');
    expect(codes({ functions: { f: { output: 'text', internal: 'yes' } } })).toContain('bad-internal');
    expect(codes({ functions: { f: { output: 'text', uses: 'g' } } })).toContain('bad-uses');
    expect(codes({ functions: { f: { output: 'text', uses: ['g'] } } })).toContain('unknown-function');
    expect(codes({ functions: { f: { output: 'text', uses: ['f'] } } })).toContain('uses-itself');
    expect(codes({ functions: { f: { output: 'text', uses: ['g', 'g'] }, g: { output: 'int' } } })).toContain('duplicate-use');
    expect(codes({ functions: { F: { output: 'text' } } })).toContain('bad-name');
    // A parameter is only a parameter name: words service code reserves are fine, JavaScript's keywords are not.
    expect(codes({ functions: { f: { input: { type: 'text', problems: 'int' }, output: 'text' } } })).toEqual([]);
    expect(codes({ functions: { f: { input: { class: 'text' }, output: 'text' } } })).toEqual(['reserved-name']);
    expect(codes({ functions: { f: { input: { g: 'text', f: 'int' }, output: 'text', uses: ['g'] }, g: { output: 'int' } } })).toEqual(['name-clash', 'name-clash']);
    // A function may not take a name the generated library uses itself, nor a keyword.
    for (const name of ['check', 'calls', 'ok', 'err', 'isObject', 'isJsonArray', 'input', 'if']) {
      expect(codes({ functions: { [name]: { output: 'text' } } })).toEqual(['reserved-name']);
    }
  });

  test('lists are for function signatures only', () => {
    expect(codes({ entities: { Cart: { tags: 'text[]' } } })).toContain('list-in-record');
  });

  test('an operation and a function cannot share a name', () => {
    expect(codes({ ...PILOT_SHAPE, functions: { applyCoupon: { output: 'int' } } })).toContain('name-clash');
  });

  test('a library has functions only; a service has no functions yet', () => {
    expect(kindProblems(library, 'library')).toEqual([]);
    expect(kindProblems(library, 'service').map((p) => p.code)).toEqual(['functions-in-service']);
    const pilot = shapeOf(PILOT_SHAPE);
    expect(kindProblems(pilot, 'service')).toEqual([]);
    expect(kindProblems(pilot, 'library').map((p) => p.code)).toEqual(['not-a-library', 'empty-library']);
  });
});

describe('the app kind in pickle.json', () => {
  test('defaults to a service; a library takes no profile', () => {
    const service = decodeConfig({ schemaVersion: 1, name: 'shop' }, technologyWords());
    expect(service.ok && service.value.kind).toBe('service');
    const lib = decodeConfig({ schemaVersion: 1, name: 'names', kind: 'library' }, technologyWords());
    expect(lib.ok && lib.value.kind).toBe('library');
    expect(decodeConfig({ schemaVersion: 1, name: 'names', kind: 'library', profile: { source: 'builtin:bun-service' } }, technologyWords())).toEqual({
      ok: false,
      error: ['profile: a library has no profile, because it does no I/O; leave "profile" out'],
    });
    expect(decodeConfig({ schemaVersion: 1, name: 'x', kind: 'cli' }, technologyWords())).toEqual({ ok: false, error: ['kind: must be one of service, library'] });
  });
});

describe('name checks', () => {
  test('forms of names', () => {
    expect(isCamelName('applyCoupon')).toBe(true);
    expect(isCamelName('ApplyCoupon')).toBe(false);
    expect(isCamelName('apply_coupon')).toBe(false);
    expect(isPascalName('CartItem')).toBe(true);
    expect(isPascalName('cartItem')).toBe(false);
    expect(isStateName('in_review2')).toBe(true);
    expect(isStateName('inReview')).toBe(false);
  });
  test('reserved names in any letter case', () => {
    expect(isReservedName('id')).toBe(true);
    expect(isReservedName('Type')).toBe(true);
    expect(isReservedName('PROBLEMS')).toBe(true);
    expect(isReservedName('total')).toBe(false);
  });
});

describe('rule trees on functions', () => {
  test('parameters are input paths and the result is output', () => {
    const [total] = callablesNamed(library, 'total');
    expect(total === undefined ? [] : signatureFields(library, total).map((f) => `${f.side} ${f.path}: ${f.words}`)).toEqual([
      'input input.amounts: the amounts',
      'input input.light: the light',
      'output output: the result',
    ]);
  });

  test('a rule names a function, and numeric paths are checked', () => {
    const decoded = decodeRuleTree({ operation: 'total', pattern: { kind: 'bounds', on: 'output', min: { value: 0 } }, assumes: [] }, rule('r', { pattern: 'bounds' }), library);
    expect(decoded).toEqual({ ok: true, value: { tree: { rule: 'r', operation: 'total', pattern: { kind: 'bounds', on: 'output', min: { kind: 'value', value: 0 } }, assumes: [] }, ambiguities: [] } });
    const bad = decodeRuleTree({ operation: 'total', pattern: { kind: 'bounds', on: 'input.light', min: { value: 0 } } }, rule('r', { pattern: 'bounds' }), library);
    expect(bad.ok).toBe(false);
    const unknown = decodeRuleTree({ operation: 'nope' }, rule('r'), library);
    expect(unknown.ok ? '' : unknown.error.join(' ')).toContain("the shape file's functions: words, kebabCase, isCamelName, total, grid");
  });

  test('an idempotent function feeds its result back into its one parameter of that type', () => {
    const kebab = library.functions.find((f) => f.name === 'kebabCase');
    expect(kebab === undefined ? undefined : idempotentParam(kebab)).toBe('name');
    const ok = decodeRuleTree({ operation: 'kebabCase', pattern: { kind: 'idempotent' } }, rule('stable', { pattern: 'idempotent' }), library);
    expect(ok.ok).toBe(true);
    const noParam = decodeRuleTree({ operation: 'isCamelName', pattern: { kind: 'idempotent' } }, rule('stable', { pattern: 'idempotent' }), library);
    expect(noParam.ok ? '' : noParam.error.join(' ')).toContain('exactly one parameter of its result');
  });

  test('read back in words', () => {
    expect(restate({ rule: 'r', operation: 'kebabCase', pattern: { kind: 'idempotent' }, assumes: [] }, library)).toBe(
      'For any call to kebab case, calling it again on its result gives the same result.',
    );
    expect(restate({ rule: 'r', operation: 'total', pattern: { kind: 'bounds', on: 'output', min: { kind: 'value', value: 0 } }, assumes: [] }, library)).toBe(
      'For any call to total, the result is at least 0.00.',
    );
  });

  test('a function reads its own unit, the functions it uses and the machines it names', () => {
    const [kebab] = callablesNamed(library, 'kebabCase');
    const [total] = callablesNamed(library, 'total');
    expect(kebab === undefined ? [] : operationReads(library, kebab)).toEqual(['function:kebabCase', 'function:words']);
    expect(total === undefined ? [] : operationReads(library, total)).toEqual(['function:total', 'machine:Light']);
  });
});

const NAMES_FEATURE: Feature = {
  file: 'features/names.feature',
  name: 'Names',
  source: 'Feature: Names\n',
  rules: [rule('kebab-is-stable', { pattern: 'idempotent' }), rule('words-split'), rule('totals')],
  scenarios: [],
  background: [],
};

const trees: readonly RuleTree[] = [
  { rule: 'kebab-is-stable', operation: 'kebabCase', pattern: { kind: 'idempotent' }, assumes: [] },
  { rule: 'words-split', operation: 'words', assumes: [] },
  { rule: 'totals', operation: 'total', pattern: { kind: 'bounds', on: 'output', min: { kind: 'value', value: 0 } }, assumes: [{ on: 'input.light', min: 0 }] },
];

function libraryApp(shape: Shape, bodies: readonly Body[] = []): readonly GeneratedFile[] {
  return generateApp({
    name: 'names',
    kind: 'library',
    version: '0.0.0+test',
    shape,
    features: [NAMES_FEATURE],
    trees,
    bodies,
    steps: [{ feature: 'features/names.feature', source: 'export const steps = [];\n' }],
    examples: [{ rule: 'kebab-is-stable', examples: [{ name: 'A' }] }],
    propertyRuns: 20,
    adapters: [],
    settings: [],
  });
}

const fileOf = (files: readonly GeneratedFile[], path: string): string => {
  const file = files.find((f) => f.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in ${files.map((f) => f.path).join(', ')}`);
  }
  return file.content;
};

describe('a library app', () => {
  const files = libraryApp(library, [{ name: 'words', body: 'return [name];' }]);

  test('has functions, an index, the calls table and checks, and nothing of a service', () => {
    expect(files.map((f) => f.path)).toEqual([
      'architecture.json',
      'contract.json',
      'contract.md',
      'features/names.feature',
      'src/index.ts',
      'src/logic/grid.ts',
      'src/logic/is-camel-name.ts',
      'src/logic/kebab-case.ts',
      'src/logic/total.ts',
      'src/logic/words.ts',
      'src/types/index.ts',
      'test/calls.ts',
      'test/checks/kebab-is-stable.check.ts',
      'test/checks/totals.check.ts',
      'test/checks/words-split.check.ts',
      'test/steps/names.steps.ts',
      'tsconfig.json',
    ]);
    expect(files.find((f) => f.path === 'src/logic/words.ts')?.origin).toBe('model');
    expect(files.find((f) => f.path === 'src/logic/total.ts')?.origin).toBe('template');
  });

  test('a function file imports the types and the functions it uses, around a fixed signature', () => {
    expect(fileOf(files, 'src/logic/kebab-case.ts')).toBe(
      [
        '// Generated by pickle for function kebabCase. Do not edit: change the feature files instead.',
        '// The rules this function must satisfy:',
        '//   kebab-is-stable: Rule kebab-is-stable',
        '// The signature comes from the shape file; the body came from the model and passed every gate.',
        "import { words } from './words.ts';",
        '',
        'export function kebabCase(name: string): string {',
        '  // --- body: generated by the model, checked by the gates ---',
        "  throw new Error('not generated yet');",
        '  // --- end of body ---',
        '}',
        '',
      ].join('\n'),
    );
    // A signature that names something from the types module reaches it as T, so no import is ever unused.
    expect(fileOf(files, 'src/logic/total.ts')).toContain("import * as T from '../types/index.ts';\n\nexport function total(amounts: readonly T.Money[], light: T.Light): T.Money {");
    expect(fileOf(files, 'src/logic/words.ts')).toContain('export function words(name: string): readonly string[] {\n  // --- body');
    expect(fileOf(files, 'src/logic/grid.ts')).toContain('export function grid(cells: readonly (readonly number[])[]): number {');
  });

  test('the index exports every function that is not internal, and the types', () => {
    const index = fileOf(files, 'src/index.ts');
    expect(index).toContain("export { kebabCase } from './logic/kebab-case.ts';");
    expect(index).not.toContain('words');
    expect(index).toContain("export * from './types/index.ts';");
  });

  test('the calls table types each function and lists them all, internal ones too', () => {
    const calls = fileOf(files, 'test/calls.ts');
    expect(calls).toContain(
      [
        'const call_total: FunctionCall<{ readonly amounts: readonly Money[]; readonly light: Light }, Money> = {',
        "  name: 'total',",
        "  params: ['amounts', 'light'],",
        "  input: { kind: 'object', fields: {",
        "    amounts: { kind: 'list', of: { kind: 'money', min: -1000000000, max: 1000000000 } },",
        "    light: { kind: 'enum', values: ['red', 'green'] },",
        '  } },',
        "  output: { kind: 'money', min: -1000000000, max: 1000000000 },",
        '  call: (input) => total(input.amounts, input.light),',
        '};',
      ].join('\n'),
    );
    expect(calls).toContain('export const calls: readonly FunctionCall[] = [call_words, call_kebabCase, call_isCamelName, call_total, call_grid];');
  });

  test('checks call the function with named arguments and feed idempotent results back', () => {
    const check = fileOf(files, 'test/checks/kebab-is-stable.check.ts');
    expect(check).toContain('export const check: RuleCheck<{ readonly name: string }, string> = {');
    expect(check).toContain("property: { kind: 'idempotent-function', param: 'name' },");
    expect(check).toContain('examples: [\n    {"name":"A"},\n  ],');
    expect(check).toContain('call: (input) => kebabCase(input.name),');
    const totals = fileOf(files, 'test/checks/totals.check.ts');
    expect(totals).toContain("import type { Light, Money } from '../../src/types/index.ts';");
    expect(totals).toContain("property: { kind: 'bounds', on: ['output'], min: { value: 0 } },");
  });

  test('the contract names every function with its types in words', () => {
    const md = fileOf(files, 'contract.md');
    expect(md).toContain("`world.call('<function>', [<arguments in order>])`");
    expect(md).toContain('- `words(name: text)` returns list of text. Internal: the library does not export it, but scenarios may call it.');
    expect(md).toContain('- `total(amounts: list of money, light: one of red | green)` returns money.');
    expect(JSON.parse(fileOf(files, 'contract.json'))).toMatchObject({ library: 'names', functions: [{ name: 'words', exported: false }, {}, {}, {}, {}] });
  });

  test('a library without machines or money has no types module', () => {
    const plain = shapeOf({ functions: { words: { input: { name: 'text' }, output: 'text[]' } } });
    const paths = generateApp({
      name: 'names',
      kind: 'library',
      version: '1',
      shape: plain,
      features: [],
      trees: [],
      bodies: [],
      steps: [],
      examples: [],
      propertyRuns: 10,
      adapters: [],
      settings: [],
    }).map((f) => f.path);
    expect(paths).not.toContain('src/types/index.ts');
    expect(paths).toContain('src/index.ts');
  });

  test('generation is deterministic', () => {
    expect(libraryApp(library)).toEqual(libraryApp(library));
  });
});

describe('prompts for a library', () => {
  test('the rule-tree prompt lists functions and their result path', () => {
    const prompt = ruleTreePrompt({ rule: rule('r'), shape: library });
    expect(prompt.system).toContain('which function of the library it constrains');
    expect(prompt.user).toContain("Functions and the field paths you may use (a function's result is the path output):");
    expect(prompt.user).toContain('- total (a function):\n    input.amounts (list of money): the amounts\n    input.light (Light: one of \'red\' | \'green\'): the light\n    output (money): the result');
    expect(prompt.user).toContain('"operation": "<the function the rule constrains>"');
  });

  test('the logic prompt fixes the signature and shows the functions it may call', () => {
    const kebab = library.functions.find((f) => f.name === 'kebabCase');
    const words = library.functions.find((f) => f.name === 'words');
    if (kebab === undefined || words === undefined) {
      throw new Error('fixture');
    }
    const prompt = logicPrompt({
      operation: kebab,
      shape: library,
      types: typesText(library),
      rules: [{ rule: rule('kebab-is-stable'), tree: { rule: 'kebab-is-stable', operation: 'kebabCase', pattern: { kind: 'idempotent' }, assumes: [] } }],
      helpers: [{ fn: words, rules: [rule('words-split')] }],
    });
    expect(prompt.user).toContain('export function kebabCase(name: string): string {');
    // The prompt told the model to write T.<name> for the types module's "types and helpers", and
    // called these functions helpers too, so bodies called them as T.name: each call failed, and its
    // import, never used, failed the type check on a line above, which the log showed first.
    expect(prompt.user).toContain(
      'These functions are already imported by name, and are not in the types module: call each by its bare name, as words(...), never as T.words(...). The body must call every one of them: an import it never calls fails the type check. Each satisfies its rules:\n- words(name: string): readonly string[]\n    words-split: Rule words-split',
    );
    expect(prompt.user).toContain('- Return a value of type string.');
    expect(prompt.user).not.toContain('These types are already defined');
    expect(prompt.user).toContain('Examples, run by calling the function directly:');
  });

  test('the logic prompt shows the Examples of a Scenario Outline, so the model sees every golden case', () => {
    const words = library.functions.find((f) => f.name === 'words');
    if (words === undefined) {
      throw new Error('fixture');
    }
    const outline = {
      name: 'splitting',
      line: 4,
      steps: [{ keyword: 'When', text: '"<name>" is split', line: 5 }],
      examples: [{ header: ['name', 'words'], rows: [['a|b', 'a b'], ['', ''], ['two\nlines', 'x']] }],
    };
    const prompt = logicPrompt({
      operation: words,
      shape: library,
      types: '',
      rules: [{ rule: rule('words-split', { scenarios: [outline] }), tree: { rule: 'words-split', operation: 'words', assumes: [] } }],
      helpers: [],
    });
    expect(prompt.user).toContain(
      ['     Scenario Outline: splitting', '       When "<name>" is split', '       Examples:', '         | name | words |', '         | a\\|b | a b |', '         |  |  |', '         | two\\nlines | x |'].join('\n'),
    );
  });

  test("the logic prompt shows a step's doc string, so the model sees multi-line examples", () => {
    const words = library.functions.find((f) => f.name === 'words');
    if (words === undefined) {
      throw new Error('fixture');
    }
    const fence = '"'.repeat(3);
    const scenario = { name: 'a long name', line: 4, examples: [], steps: [{ keyword: 'When', text: 'this name is split', line: 5, docString: 'first line\n\n  indented' }] };
    const prompt = logicPrompt({
      operation: words,
      shape: library,
      types: '',
      rules: [{ rule: rule('words-split', { scenarios: [scenario] }), tree: { rule: 'words-split', operation: 'words', assumes: [] } }],
      helpers: [],
    });
    expect(prompt.user).toContain(['     Scenario: a long name', '       When this name is split', `         ${fence}`, '         first line', '', '           indented', `         ${fence}`].join('\n'));
  });

  test('the steps prompt tests through world.call', () => {
    const prompt = stepsPrompt({ kind: 'library', feature: NAMES_FEATURE, contract: '# names: functions', api: 'interface World {}' });
    expect(prompt.system).toContain('test a library only by calling its functions');
    expect(prompt.user).toContain("world.call('camelCase', [args.text(0)])");
    expect(prompt.user).toContain('never use world.request');
    const service = stepsPrompt({ kind: 'service', feature: NAMES_FEATURE, contract: '# x', api: '' });
    expect(service.system).toContain('public HTTP surface');
  });

  // Three times the model made a failing scenario pass by bending its steps: once by reshaping an
  // example's input, once by accepting a second reading of an expected value, and once by leaving
  // out of the outcome the problems a scenario did not expect.
  test('the steps prompt asks for values used as written and one reading of each expectation', () => {
    for (const prompt of [stepsPrompt({ kind: 'library', feature: NAMES_FEATURE, contract: '', api: '' }), stepsPrompt({ kind: 'service', feature: NAMES_FEATURE, contract: '', api: '' })]) {
      expect(prompt.user).toContain('never reshape an input, never leave out or change any part of an outcome before comparing it, and never accept a second reading of an expected value');
      expect(prompt.user).toContain('Table cells and Scenario Outline values arrive already unescaped.');
    }
  });

  // In two builds running, the first steps for a feature read item.name from a JSON object and
  // failed the type check, which spent a repair round each time.
  test("the steps prompt asks for a JSON object's keys to be read with brackets", () => {
    for (const prompt of [stepsPrompt({ kind: 'library', feature: NAMES_FEATURE, contract: '', api: '' }), stepsPrompt({ kind: 'service', feature: NAMES_FEATURE, contract: '', api: '' })]) {
      expect(prompt.user).toContain("- Read a JSON object's keys with brackets, value['key']: the type checker rejects value.key on an index signature such as JsonFields.");
    }
  });
});
