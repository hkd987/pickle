import type { Config, Feature, ParsedFeature, Problem, Shape, SpecRule, Wording } from '@pickle/core';
import { decodeConfig, kindProblems, readShape, readSpec, technologyWords, wordingOf, wordingTexts } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';

/** The project's settings file, in the project's folder. */
const CONFIG_FILE = 'pickle.json';

/** Joins path parts with `/`, without doubling separators. */
export function joinPath(...parts: readonly string[]): string {
  return parts
    .filter((p) => p.length > 0)
    .join('/')
    .replace(/\/{2,}/gu, '/');
}

/**
 * The logic prompt shows a rule's scenarios as pickle reads them, with each step's text as Leadline
 * words it, which folds runs of white space. A step whose text that changes, such as one that
 * quotes two spaces, is shown to the model as a step that is not the one that runs.
 */
function foldedSteps(parsed: readonly ParsedFeature[], wordings: readonly Wording[]): Problem[] {
  return parsed.flatMap((feature) =>
    feature.rules
      .flatMap((rule) => rule.scenarios.flatMap((scenario) => scenario.steps))
      .flatMap((step): Problem[] => {
        const shown = wordingOf(step.text, wordings).normalized;
        if (shown === step.text) {
          return [];
        }
        const message = `Step "${step.text}" is shown to the model as "${shown}", with its white space folded. Write a value whose white space matters in a doc string.`;
        return [{ severity: 'warning', code: 'folded-step', message, location: { file: feature.file, line: step.line } }];
      }),
  );
}

/** Where the compiler keeps its state inside a project. */
export interface Layout {
  readonly root: string;
  /** Committed: model outputs that passed every gate, and stored counterexamples. */
  readonly cache: string;
  /** Not committed: the generated app and the gate harnesses. */
  readonly build: string;
  readonly app: string;
  readonly report: string;
  /** Not committed: each file a dev build sent back to the model, and why, by round. */
  readonly rejected: string;
  /** Not committed: release binaries and their manifests. */
  readonly releases: string;
}

export function layoutOf(root: string): Layout {
  return {
    root,
    cache: joinPath(root, '.pickle/cache'),
    build: joinPath(root, '.pickle/build'),
    app: joinPath(root, '.pickle/build/app'),
    report: joinPath(root, '.pickle/build/report.json'),
    rejected: joinPath(root, '.pickle/build/rejected'),
    releases: joinPath(root, '.pickle/releases'),
  };
}

export interface Project {
  readonly root: string;
  readonly config: Config;
  readonly shape: Shape;
  /** The shape file's text, for the spec hash. */
  readonly shapeSource: string;
  readonly features: readonly Feature[];
  readonly rules: readonly SpecRule[];
}

export interface Loaded {
  readonly project?: Project;
  readonly problems: readonly Problem[];
}

const fail = (code: string, message: string, file: string): Problem => ({ severity: 'error', code, message, location: { file, line: 1 } });

/** Reads pickle.json, the shape file and every feature file, with everything wrong found on the way. */
export async function loadProject(root: string, ports: CompilerPorts): Promise<Loaded> {
  const configText = await ports.fs.readText(joinPath(root, CONFIG_FILE));
  if (configText === undefined) {
    return { problems: [fail('no-config', `There is no ${CONFIG_FILE} here. Run pickle in the project's folder.`, CONFIG_FILE)] };
  }
  const configJson = ports.data.json(configText);
  if (!configJson.ok) {
    return { problems: [fail('bad-config', `${CONFIG_FILE} is not valid JSON: ${configJson.error}`, CONFIG_FILE)] };
  }
  const config = decodeConfig(configJson.value, technologyWords());
  if (!config.ok) {
    return { problems: config.error.map((e) => fail('bad-config', `${CONFIG_FILE}: ${e}`, CONFIG_FILE)) };
  }
  const problems: Problem[] = [];
  const shapeSource = await ports.fs.readText(joinPath(root, config.value.shape));
  let shape: Shape | undefined;
  if (shapeSource === undefined) {
    problems.push(fail('no-shape', `The shape file ${config.value.shape} is missing.`, config.value.shape));
  } else {
    const yaml = ports.data.yaml(shapeSource);
    if (!yaml.ok) {
      problems.push(fail('bad-shape', `${config.value.shape} is not valid YAML: ${yaml.error}`, config.value.shape));
    } else {
      const reading = readShape(yaml.value);
      const kind = reading.shape === undefined ? [] : kindProblems(reading.shape, config.value.kind);
      problems.push(...[...reading.problems, ...kind].map((p) => ({ ...p, location: p.location ?? { file: config.value.shape, line: 1 } })));
      shape = reading.shape;
    }
  }
  const files = [...new Set((await Promise.all(config.value.features.map((g) => ports.fs.glob(root, g)))).flat())].sort();
  if (files.length === 0) {
    problems.push(fail('no-features', `No feature files match ${config.value.features.join(', ')}.`, CONFIG_FILE));
  }
  const parsed: ParsedFeature[] = [];
  for (const file of files) {
    const source = await ports.fs.readText(joinPath(root, file));
    if (source === undefined) {
      continue;
    }
    const result = ports.gherkin.parse(file, source);
    if (result.ok) {
      parsed.push(result.value);
    } else {
      problems.push(result.error);
    }
  }
  const wordings = wordingTexts(parsed).map((text) => ports.identity(text));
  const spec = readSpec(parsed, wordings, technologyWords(), config.value.subjectWords);
  problems.push(...spec.problems, ...foldedSteps(parsed, wordings));
  if (shape === undefined || problems.some((p) => p.severity === 'error')) {
    return { problems };
  }
  return { project: { root, config: config.value, shape, shapeSource: shapeSource ?? '', features: spec.features, rules: spec.rules }, problems };
}
