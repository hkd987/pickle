import type { Config, Feature, ParsedFeature, Problem, Shape, SpecRule } from '@pickle/core';
import { decodeConfig, foldedSteps, joinPath, kindProblems, readShape, readSpec, technologyWords, wordingTexts } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';

/** The project's settings file, in the project's folder. */
const CONFIG_FILE = 'pickle.json';
/** The folder of the modules with which a project binds ports itself (ADR 8), in the project's folder. */
const ADAPTERS = 'adapters';

export interface Project {
  readonly root: string;
  readonly config: Config;
  readonly shape: Shape;
  /** The shape file's text, for the spec hash. */
  readonly shapeSource: string;
  readonly features: readonly Feature[];
  readonly rules: readonly SpecRule[];
  /**
   * The files of the project's adapters folder, by their path in it, when pickle.json names a port
   * the project binds itself; the build copies them into the app as they are.
   */
  readonly adapters: ReadonlyMap<string, string>;
}

export interface Loaded {
  readonly project?: Project;
  readonly problems: readonly Problem[];
}

const fail = (code: string, message: string, file: string): Problem => ({ severity: 'error', code, message, location: { file, line: 1 } });

/** The adapters folder's files, with a problem for each port pickle.json names whose module is missing. */
async function ownAdapters(root: string, config: Config, ports: CompilerPorts, problems: Problem[]): Promise<ReadonlyMap<string, string>> {
  if (config.adapters.length === 0) {
    return new Map();
  }
  for (const port of config.adapters) {
    if (!(await ports.fs.exists(joinPath([root, ADAPTERS, `${port}.ts`])))) {
      problems.push(fail('no-adapter', `pickle.json says the project binds ${port} itself, but ${ADAPTERS}/${port}.ts is missing.`, CONFIG_FILE));
    }
  }
  const files = await ports.fs.glob(joinPath([root, ADAPTERS]), '**/*');
  const read = await Promise.all(files.map(async (file) => [file, await ports.fs.readText(joinPath([root, ADAPTERS, file]))] as const));
  return new Map(read.flatMap(([file, text]) => (text === undefined ? [] : [[file, text] as const])));
}

/** Reads pickle.json, the shape file and every feature file, with everything wrong found on the way. */
export async function loadProject(root: string, ports: CompilerPorts): Promise<Loaded> {
  const configText = await ports.fs.readText(joinPath([root, CONFIG_FILE]));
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
  const adapters = await ownAdapters(root, config.value, ports, problems);
  const shapeSource = await ports.fs.readText(joinPath([root, config.value.shape]));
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
    const source = await ports.fs.readText(joinPath([root, file]));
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
  return { project: { root, config: config.value, shape, shapeSource: shapeSource ?? '', features: spec.features, rules: spec.rules, adapters }, problems };
}
