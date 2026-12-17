import type { Feature, FieldType, Operation, Pattern, RuleTree, Shape, SpecRule } from './model.ts';
import { outputFields, restate, signatureFields } from './ruletree.ts';
import { inputType, outputType } from './templates/common.ts';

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

function typeWords(shape: Shape, type: FieldType): string {
  if (type.kind === 'machine') {
    const m = shape.machines.find((x) => x.name === type.machine);
    return `${type.machine}: one of ${(m?.states ?? []).map((s) => `'${s}'`).join(' | ')}`;
  }
  return type.scalar;
}

function scenarioLines(rule: SpecRule, pad: string): readonly string[] {
  return rule.scenarios.flatMap((s) => [`${pad}Scenario: ${s.name}`, ...s.steps.map((st) => `${pad}  ${st.keyword} ${st.text}`)]);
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

/** Asks which operation a rule constrains, and what its pattern and assumptions mean in field paths. */
export function ruleTreePrompt(rule: SpecRule, shape: Shape, repair?: Repair): Prompt {
  const catalogue = shape.operations.flatMap((o) => [
    `- ${o.name}${o.on === undefined ? '' : ` (acts on one ${o.on})`}:`,
    ...signatureFields(shape, o).map((f) => `    ${f.path} (${typeWords(shape, f.type)}): ${f.words}`),
  ]);
  return {
    system: [
      'You read one business rule from a feature file and record, as JSON, which operation of the service it constrains and what it claims.',
      'Use only the operations and field paths listed. Never invent one.',
      'Answer with exactly one ```json block and nothing else.',
    ].join(' '),
    user: [
      `Rule: ${rule.text}`,
      ...rule.assumes.map((a) => `Assumes: ${a}`),
      `Pattern tag: ${rule.pattern ?? 'none'}`,
      'Scenarios:',
      ...scenarioLines(rule, '  '),
      '',
      'Operations and the field paths you may use:',
      ...catalogue,
      '',
      'Money is a whole number of cents: 50.00 is 5000.',
      '',
      'Answer with this JSON object:',
      '{',
      '  "operation": "<the operation the rule constrains>",',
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
  readonly operation: Operation;
  readonly shape: Shape;
  /** The generated types module, which the function imports from. */
  readonly types: string;
  readonly rules: readonly { readonly rule: SpecRule; readonly tree: RuleTree }[];
}

/** Asks for the body of one operation's function, whose signature the template fixes. */
export function logicPrompt(task: LogicTask, repair?: Repair): Prompt {
  const o = task.operation;
  const outs = outputFields(task.shape, o).map((f) => f.name);
  const rules = task.rules.flatMap(({ rule, tree }, i) => [
    `${i + 1}. ${rule.id}: ${rule.text}`,
    ...rule.assumes.map((a) => `   Assumes: ${a}`),
    `   Checked as: ${restate(tree, task.shape)}`,
    '   Examples, run end to end through the service:',
    ...scenarioLines(rule, '     '),
  ]);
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
      `export function ${o.name}(input: ${inputType(o)}): ${outputType(o)} {`,
      '  // your statements',
      '}',
      '```',
      '',
      'These types are already defined in the types module (do not redeclare or import anything):',
      '```ts',
      task.types.trim(),
      '```',
      '',
      'The rules the function must satisfy, every one:',
      ...rules,
      '',
      'Requirements:',
      '- Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.',
      `- Return an object literal with exactly these fields: ${outs.join(', ')}.`,
      '- Handle every input the types allow, and never throw.',
      '- No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.',
      '- No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.',
      '- Machine fields hold state names as strings, such as input.cart.status === \'paid\'.',
      ...repairSection(repair, 'body'),
    ].join('\n'),
  };
}

export interface StepsTask {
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
  return {
    system: [
      'You write Cucumber step definitions in TypeScript that test a web service only through its public HTTP surface.',
      'You never see the implementation: test what the feature file says.',
      'Answer with exactly one ```ts block that holds the whole module.',
    ].join(' '),
    user: [
      `The feature file (${task.feature.file}):`,
      '```gherkin',
      task.feature.source.trim(),
      '```',
      '',
      'The service:',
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
      "    keyword: 'Given',",
      "    expression: 'a cart with a total of {float}',",
      '    run: async (world, args) => {',
      '      // ...',
      '    },',
      '  },',
      '];',
      '```',
      '',
      'Requirements:',
      '- Every step of every scenario, Background included, must match exactly one definition. Steps are matched by their text only; And and But steps are matched like any other.',
      '- Expressions are Cucumber expressions: {int}, {float}, {string} (a quoted string) and {word}. Read arguments with args.int(i), args.number(i) and args.text(i), counting from 0.',
      '- Amounts written in steps are dollars, and the service uses cents: convert with world.cents(args.number(0)).',
      '- Each scenario starts with an empty service. Create records through the routes, and keep their ids with world.remember and world.recall.',
      '- Check outcomes with world.expectStatus and world.expectEqual. Read stored state back through GET routes when a step is about what is stored.',
      "- Import nothing except `import type` from '@pickle/runtime'. No fetch, no timers, no randomness, no global state.",
      '- No `any`, no type assertions, no non-null assertions, no @ts- comments.',
      ...repairSection(repair, 'module'),
    ].join('\n'),
  };
}
