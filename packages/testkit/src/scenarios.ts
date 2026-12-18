import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import type { GherkinDocument, Pickle, Scenario, Step } from '@cucumber/messages';
import { IdGenerator } from '@cucumber/messages';
import { CucumberExpression, ParameterTypeRegistry } from '@cucumber/cucumber-expressions';
import type { StepArgs, StepDefinition } from '@pickle/runtime';
import { describeError } from './properties.ts';
import type { ServiceUnderTest } from './world.ts';
import { AssertionFailure, createWorld, nothingReached } from './world.ts';

export interface FeatureUnderTest {
  /** The feature's file, as reported back: `features/discounts.feature`. */
  readonly file: string;
  readonly source: string;
  readonly steps: readonly StepDefinition[];
}

export interface ScenarioVerdict {
  readonly feature: string;
  readonly scenario: string;
  /** The line of the Scenario (or Scenario Outline). */
  readonly line: number;
  /** For an outline, the line of the Examples row this run used. */
  readonly example?: number;
  readonly status: 'passed' | 'failed' | 'undefined' | 'ambiguous' | 'errored';
  readonly step?: { readonly keyword: string; readonly text: string; readonly line: number };
  readonly message?: string;
  /** The operations, functions and workflows the scenario called, each once in the order first called. */
  readonly reached?: readonly string[];
  /** Present when the scenario ran the command line, whose workflows are not listed in `reached`. */
  readonly commanded?: true;
}

export interface ScenarioRun {
  readonly features: readonly FeatureUnderTest[];
  /** A new service with an empty store, for each scenario. */
  readonly newService: () => Promise<ServiceUnderTest>;
  /** A token the service accepts, for a user holding every role its routes need. */
  readonly token: string;
  /** A token for the same user holding only these roles. Without it, every token is `token`. */
  readonly tokenFor?: (roles: readonly string[]) => string;
  readonly stepTimeoutMs?: number;
}

interface AstIndex {
  readonly scenarios: ReadonlyMap<string, Scenario>;
  readonly steps: ReadonlyMap<string, Step>;
}

function indexDocument(document: GherkinDocument): AstIndex {
  const scenarios = new Map<string, Scenario>();
  const steps = new Map<string, Step>();
  const addSteps = (list: readonly Step[]): void => {
    for (const s of list) {
      steps.set(s.id, s);
    }
  };
  for (const child of document.feature?.children ?? []) {
    const nested = child.rule?.children ?? [child];
    for (const c of nested) {
      if (c.background !== undefined) {
        addSteps(c.background.steps);
      }
      if (c.scenario !== undefined) {
        scenarios.set(c.scenario.id, c.scenario);
        addSteps(c.scenario.steps);
      }
    }
  }
  return { scenarios, steps };
}

interface Compiled {
  readonly definition: StepDefinition;
  readonly expression: CucumberExpression;
}

function compileDefinitions(definitions: readonly StepDefinition[]): readonly Compiled[] {
  const registry = new ParameterTypeRegistry();
  return definitions.map((definition) => ({ definition, expression: new CucumberExpression(definition.expression, registry) }));
}

/** A step argument as a number: blank text is not zero. */
function numeric(v: unknown): number {
  if (typeof v === 'number') {
    return v;
  }
  const text = String(v).trim();
  return text.length === 0 ? Number.NaN : Number(text);
}

function stepArgs(values: readonly unknown[], docString: string | undefined, table: readonly (readonly string[])[] | undefined): StepArgs {
  const value = (index: number): unknown => {
    if (index < 0 || index >= values.length) {
      throw new Error(`The step has ${values.length} arguments; there is none at ${index}.`);
    }
    return values[index];
  };
  return {
    int(index) {
      const v = value(index);
      const n = numeric(v);
      if (!Number.isInteger(n)) {
        throw new Error(`Argument ${index} is not a whole number: ${String(v)}`);
      }
      return n;
    },
    number(index) {
      const v = value(index);
      const n = numeric(v);
      if (!Number.isFinite(n)) {
        throw new Error(`Argument ${index} is not a number: ${String(v)}`);
      }
      return n;
    },
    text(index) {
      return String(value(index));
    },
    docString,
    table,
  };
}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what} took longer than ${ms} ms`));
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

async function runPickle(feature: FeatureUnderTest, pickle: Pickle, index: AstIndex, definitions: readonly Compiled[], run: ScenarioRun): Promise<ScenarioVerdict> {
  const scenario = index.scenarios.get(pickle.astNodeIds[0] ?? '');
  const row = pickle.astNodeIds.length > 1 ? pickle.location?.line : undefined;
  const base = { feature: feature.file, scenario: pickle.name, line: scenario?.location.line ?? pickle.location?.line ?? 0, ...(row === undefined ? {} : { example: row }) };
  let service: ServiceUnderTest;
  try {
    service = await run.newService();
  } catch (error) {
    return { ...base, status: 'errored', message: `The service could not start: ${describeError(error)}` };
  }
  const reached = nothingReached();
  const world = createWorld(service, run.token, run.tokenFor, reached);
  // What the scenario reached, read when its verdict is made: after the steps it ran.
  const reach = (): Pick<ScenarioVerdict, 'reached' | 'commanded'> => ({
    ...(reached.names.length === 0 ? {} : { reached: [...reached.names] }),
    ...(reached.commanded ? { commanded: true } : {}),
  });
  try {
    for (const step of pickle.steps) {
      const ast = index.steps.get(step.astNodeIds[0] ?? '');
      const where = { keyword: ast?.keyword.trim() ?? '', text: step.text, line: ast?.location.line ?? 0 };
      const matches = definitions.flatMap((d) => {
        const args = d.expression.match(step.text);
        return args === null ? [] : [{ d, args }];
      });
      const [match] = matches;
      if (match === undefined) {
        return { ...base, status: 'undefined', step: where, message: `No step definition matches "${step.text}".`, ...reach() };
      }
      if (matches.length > 1) {
        return {
          ...base,
          status: 'ambiguous',
          step: where,
          message: `Several step definitions match "${step.text}": ${matches.map((m) => m.d.definition.expression).join(' | ')}`,
          ...reach(),
        };
      }
      const values = match.args.map((a) => a.getValue(null));
      const table = step.argument?.dataTable?.rows.map((r) => r.cells.map((c) => c.value));
      const args = stepArgs(values, step.argument?.docString?.content, table);
      try {
        await withTimeout(match.d.definition.run(world, args), run.stepTimeoutMs ?? 10_000, `The step "${step.text}"`);
      } catch (error) {
        const status = error instanceof AssertionFailure ? 'failed' : 'errored';
        return { ...base, status, step: where, message: describeError(error), ...reach() };
      }
    }
    return { ...base, status: 'passed', ...reach() };
  } finally {
    await service.close();
  }
}

/** Runs every scenario of every feature against a fresh service, one at a time, in file order. */
export async function runScenarios(run: ScenarioRun): Promise<readonly ScenarioVerdict[]> {
  const verdicts: ScenarioVerdict[] = [];
  for (const feature of run.features) {
    const newId = IdGenerator.incrementing();
    let document: GherkinDocument;
    try {
      document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(feature.source);
    } catch (error) {
      verdicts.push({ feature: feature.file, scenario: '(feature file)', line: 0, status: 'errored', message: describeError(error) });
      continue;
    }
    const index = indexDocument(document);
    let definitions: readonly Compiled[];
    try {
      definitions = compileDefinitions(feature.steps);
    } catch (error) {
      verdicts.push({ feature: feature.file, scenario: '(step definitions)', line: 0, status: 'errored', message: describeError(error) });
      continue;
    }
    for (const pickle of compile(document, feature.file, newId)) {
      verdicts.push(await runPickle(feature, pickle, index, definitions, run));
    }
  }
  return verdicts;
}
