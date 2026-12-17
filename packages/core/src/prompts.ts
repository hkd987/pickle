import type { AppKind, Callable, Feature, Fn, Pattern, RuleTree, Shape, SpecRule, ValueType } from './self/index.ts';
import { callables, functionSignature, functionView, inputType, outputFields, outputType, restate, signatureFields, signatureTypes, tsType, typeImports, typesText, usesTypesModule } from './self/index.ts';

/** One request to the model: fixed instructions and the task. */
export interface Prompt {
  readonly system: string;
  readonly user: string;
}

/** What went wrong with a previous answer, so the next attempt can fix exactly that. */
export interface Repair {
  readonly previous: string;
  readonly failures: readonly string[];
}

function typeWords(shape: Shape, type: ValueType): string {
  switch (type.kind) {
    case 'machine': {
      const m = shape.machines.find((x) => x.name === type.machine);
      return `${type.machine}: one of ${(m?.states ?? []).map((s) => `'${s}'`).join(' | ')}`;
    }
    case 'list':
      return `list of ${typeWords(shape, type.of)}`;
    case 'json':
      return 'any JSON value';
    case 'named':
      return type.name;
    case 'result':
      return `result<${typeWords(shape, type.value)}, ${typeWords(shape, type.error)}>`;
    case 'scalar':
      return type.scalar;
  }
}

function callableLabel(c: Callable): string {
  if (c.kind === 'function') {
    return `${c.name} (a function)`;
  }
  return `${c.name}${c.on === undefined ? '' : ` (acts on one ${c.on})`}`;
}

/** One row of an Examples table, escaped as Gherkin writes it: a backslash, a pipe and a line break. */
function tableRow(cells: readonly string[]): string {
  return `| ${cells.map((c) => c.replace(/\\/gu, '\\\\').replace(/\|/gu, '\\|').replace(/\n/gu, '\\n')).join(' | ')} |`;
}

/** A step's doc string as the feature file writes it, between triple quotes. */
function docStringLines(text: string | undefined, pad: string): readonly string[] {
  if (text === undefined) {
    return [];
  }
  const fence = '"'.repeat(3);
  return [`${pad}${fence}`, ...text.split('\n').map((line) => (line === '' ? '' : `${pad}${line}`)), `${pad}${fence}`];
}

function scenarioLines(rule: SpecRule, pad: string): readonly string[] {
  return rule.scenarios.flatMap((s) => [
    `${pad}${s.examples.length === 0 ? 'Scenario' : 'Scenario Outline'}: ${s.name}`,
    ...s.steps.flatMap((st) => [`${pad}  ${st.keyword} ${st.text}`, ...docStringLines(st.docString, `${pad}    `)]),
    ...s.examples.flatMap((e) => [`${pad}  Examples:`, ...[e.header, ...e.rows].map((row) => `${pad}    ${tableRow(row)}`)]),
  ]);
}

function repairSection(repair: Repair | undefined, what: string): readonly string[] {
  if (repair === undefined) {
    return [];
  }
  return [
    '',
    `Your previous ${what} failed the checks:`,
    '```',
    repair.previous.trim(),
    '```',
    '',
    'The failures, each found by a deterministic check:',
    ...repair.failures.map((f) => `- ${f}`),
    '',
    `Fix every failure. Change only what the failures require.`,
  ];
}

const PATTERN_FORMS: Readonly<Record<Pattern, string>> = {
  bounds: '{"kind": "bounds", "on": "<output path>", "min": {"value": <integer>} or {"ref": "<path>"}, "max": {"value": <integer>} or {"ref": "<path>"}} (give min, max or both)',
  monotonic: '{"kind": "monotonic", "in": "<input path>", "on": "<output path>", "direction": "increasing" or "decreasing"}',
  conservation: '{"kind": "conservation", "from": ["<input path>", ...], "to": ["<output path>", ...]}',
  idempotent: '{"kind": "idempotent"}',
  total: '{"kind": "total"}',
  'round-trip': '(not supported yet)',
};

/** Asks which operation or function a rule constrains, and what its pattern and assumptions mean in field paths. */
export function ruleTreePrompt(rule: SpecRule, shape: Shape, repair?: Repair): Prompt {
  const catalogue = callables(shape).flatMap((o) => [
    `- ${callableLabel(o)}:`,
    ...signatureFields(shape, o).map((f) => `    ${f.path} (${typeWords(shape, f.type)}): ${f.words}`),
  ]);
  const library = shape.operations.length === 0;
  const what = library ? 'function of the library' : 'operation of the service';
  const listed = library ? 'functions' : 'operations';
  return {
    system: [
      `You read one business rule from a feature file and record, as JSON, which ${what} it constrains and what it claims.`,
      `Use only the ${listed} and field paths listed. Never invent one.`,
      'Answer with exactly one ```json block and nothing else.',
    ].join(' '),
    user: [
      `Rule: ${rule.text}`,
      ...rule.assumes.map((a) => `Assumes: ${a}`),
      `Pattern tag: ${rule.pattern ?? 'none'}`,
      'Scenarios:',
      ...scenarioLines(rule, '  '),
      '',
      `${library ? 'Functions' : 'Operations'} and the field paths you may use${library ? " (a function's result is the path output)" : ''}:`,
      ...catalogue,
      '',
      'Money is a whole number of cents: 50.00 is 5000.',
      '',
      'Answer with this JSON object:',
      '{',
      `  "operation": "<the ${library ? 'function' : 'operation'} the rule constrains>",`,
      `  "pattern": ${rule.pattern === undefined ? 'null' : PATTERN_FORMS[rule.pattern]},`,
      '  "assumes": [{"on": "<input path>", "min": <integer>, "max": <integer>}],',
      '  "ambiguities": []',
      '}',
      '"assumes" records the rule\'s Assumes: lines only, each as a range on one numeric input path (min, max or both); use [] when there are none.',
      '"ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].',
      ...repairSection(repair, 'answer'),
    ].join('\n'),
  };
}

export interface LogicTask {
  readonly operation: Callable;
  readonly shape: Shape;
  /** The generated types module, which the function imports from, as one text (see typesText). */
  readonly types: string;
  readonly rules: readonly { readonly rule: SpecRule; readonly tree: RuleTree }[];
  /** The functions it may call, with the rules on each, so the model knows what they do. */
  readonly helpers?: readonly { readonly fn: Fn; readonly rules: readonly SpecRule[] }[];
}

function helperLines(task: LogicTask): readonly string[] {
  const helpers = task.helpers ?? [];
  if (helpers.length === 0) {
    return [];
  }
  const example = helpers[0]?.fn.name ?? '';
  return [
    `These functions are already imported by name, and are not in the types module: call each by its bare name, as ${example}(...), never as T.${example}(...). The body must call every one of them: an import it never calls fails the type check. Each satisfies its rules:`,
    ...helpers.flatMap(({ fn, rules }) => [`- ${functionSignature(fn)}`, ...rules.map((r) => `    ${r.id}: ${r.text}`)]),
    '',
  ];
}

/** Asks for the body of one operation's or function's code, whose signature the template fixes. */
export function logicPrompt(task: LogicTask, repair?: Repair): Prompt {
  const o = task.operation;
  const isFunction = o.kind === 'function';
  const rules = task.rules.flatMap(({ rule, tree }, i) => [
    `${i + 1}. ${rule.id}: ${rule.text}`,
    ...rule.assumes.map((a) => `   Assumes: ${a}`),
    `   Checked as: ${restate(tree, task.shape)}`,
    isFunction ? '   Examples, run by calling the function directly:' : '   Examples, run end to end through the service:',
    ...scenarioLines(rule, '     '),
  ]);
  const signature = isFunction ? functionSignature(o) : `${o.name}(input: ${inputType(o.name)}): ${outputType(o.name)}`;
  const withModule = isFunction && usesTypesModule(o);
  const used = isFunction ? typeImports(signatureTypes(task.shape, o)) : [];
  const typesSection = !isFunction
    ? ['These types are already defined in the types module (do not redeclare or import anything):', '```ts', task.types.trim(), '```', '']
    : withModule
      ? [
          "The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:",
          '```ts',
          typesText(functionView(task.shape, o)).trim(),
          '```',
          '',
        ]
      : [];
  const result = isFunction
    ? `- Return a value of type ${tsType(o.output, withModule ? 'T.' : '')}.`
    : `- Return an object literal with exactly these fields: ${outputFields(task.shape, o).map((f) => f.name).join(', ')}.`;
  const helpersFor = [
    ...(used.includes('Json')
      ? ["- Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof."]
      : []),
    ...(used.includes('Result') ? ['- Build results with T.ok(value) and T.err(error).'] : []),
    ...(isFunction && functionView(task.shape, o).types.some((t) => t.kind === 'union')
      ? ["- Tell a union's variants apart with a switch on its kind field, and handle every variant."]
      : []),
  ];
  return {
    system: [
      'You write the body of one TypeScript function that implements business rules exactly.',
      'The function is pure: its result depends only on its input. Deterministic checks run every rule against your code: type checks, a lint, property tests over many inputs, and the scenarios.',
      'Answer with exactly one ```ts block that holds only the statements of the function body.',
    ].join(' '),
    user: [
      'Write the body of:',
      '',
      '```ts',
      `export function ${signature} {`,
      '  // your statements',
      '}',
      '```',
      '',
      ...typesSection,
      ...helperLines(task),
      'The rules the function must satisfy, every one:',
      ...rules,
      '',
      'Requirements:',
      '- Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.',
      result,
      ...helpersFor,
      '- Handle every input the types allow, and never throw.',
      '- No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.',
      '- No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.',
      "- Machine fields hold state names as strings, such as input.cart.status === 'paid'.",
      ...repairSection(repair, 'body'),
    ].join('\n'),
  };
}

export interface StepsTask {
  readonly kind?: AppKind;
  readonly feature: Feature;
  /** The public surface in words (contract.md). */
  readonly contract: string;
  /** The testing API step definitions are written against (the runtime's testing types). */
  readonly api: string;
}

/**
 * Asks for one feature's step definitions. The model sees the feature and the public surface, never
 * the implementation, so a test cannot be bent to fit the code.
 */
export function stepsPrompt(task: StepsTask, repair?: Repair): Prompt {
  const surface = task.kind === 'library' ? LIBRARY_STEPS : SERVICE_STEPS;
  return {
    system: [surface.system, 'You never see the implementation: test what the feature file says.', 'Answer with exactly one ```ts block that holds the whole module.'].join(' '),
    user: [
      `The feature file (${task.feature.file}):`,
      '```gherkin',
      task.feature.source.trim(),
      '```',
      '',
      surface.contract,
      task.contract.trim(),
      '',
      "The testing API, from '@pickle/runtime' (types only):",
      '```ts',
      task.api.trim(),
      '```',
      '',
      'Write a module in this form:',
      '```ts',
      "import type { StepDefinition } from '@pickle/runtime';",
      '',
      'export const steps: readonly StepDefinition[] = [',
      '  {',
      ...surface.example,
      '  },',
      '];',
      '```',
      '',
      'Requirements:',
      '- Every step of every scenario, Background included, must match exactly one definition. Steps are matched by their text only; And and But steps are matched like any other.',
      '- Expressions are Cucumber expressions: {int}, {float}, {string} (a quoted string) and {word}. Read arguments with args.int(i), args.number(i) and args.text(i), counting from 0.',
      '- Use the values a scenario gives as they are written, and compare with exactly the outcome it expects: never reshape an input, and never accept a second reading of an expected value. Table cells and Scenario Outline values arrive already unescaped.',
      ...surface.requirements,
      "- Read a JSON object's keys with brackets, value['key']: the type checker rejects value.key on an index signature such as JsonFields.",
      '- No `any`, no type assertions, no non-null assertions, no @ts- comments.',
      ...repairSection(repair, 'module'),
    ].join('\n'),
  };
}

/** What differs between testing a service and testing a library: how the tests reach it. */
interface StepsSurface {
  readonly system: string;
  readonly contract: string;
  readonly example: readonly string[];
  readonly requirements: readonly string[];
}

const SERVICE_STEPS: StepsSurface = {
  system: 'You write Cucumber step definitions in TypeScript that test a web service only through its public HTTP surface.',
  contract: 'The service:',
  example: ["    keyword: 'Given',", "    expression: 'a cart with a total of {float}',", '    run: async (world, args) => {', '      // ...', '    },'],
  requirements: [
    '- Amounts written in steps are dollars, and the service uses cents: convert with world.cents(args.number(0)).',
    '- Each scenario starts with an empty service. Create records through the routes, and keep their ids with world.remember and world.recall.',
    '- Check outcomes with world.expectStatus and world.expectEqual. Read stored state back through GET routes when a step is about what is stored.',
    "- Import nothing except `import type` from '@pickle/runtime'. No fetch, no timers, no randomness, no global state.",
  ],
};

const LIBRARY_STEPS: StepsSurface = {
  system: 'You write Cucumber step definitions in TypeScript that test a library only by calling its functions.',
  contract: 'The library:',
  example: [
    "    keyword: 'When',",
    "    expression: 'the name {string} is written in camel case',",
    '    run: async (world, args) => {',
    "      world.remember('result', world.call('camelCase', [args.text(0)]));",
    '    },',
  ],
  requirements: [
    "- Call the library's functions with world.call(name, [arguments in order]); it returns the result. Keep values between steps with world.remember and world.recall.",
    '- Check outcomes with world.expectEqual. The library has no routes: never use world.request.',
    '- A text argument written as "" in a step is the empty string.',
    "- Import nothing except `import type` from '@pickle/runtime'. No timers, no randomness, no global state.",
  ],
};
