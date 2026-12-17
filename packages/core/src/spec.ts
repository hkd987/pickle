import type { AssuranceLevel, ExamplesTable, Feature, Location, Pattern, Problem, Scenario, ScenarioResult, SpecRule, Step } from './self/index.ts';
import { PATTERN_VALUES } from './self/index.ts';
import { PATHS } from './templates/common.ts';

/** The parts of a Gherkin document the compiler reads, as the GherkinParser port delivers them. */
export interface ParsedTag {
  readonly name: string;
  readonly line: number;
}

export interface ParsedStep {
  readonly keyword: string;
  readonly text: string;
  readonly line: number;
  /** The text of the step's doc string, if it has one. */
  readonly docString?: string;
}

export interface ParsedScenario {
  readonly name: string;
  readonly line: number;
  readonly tags: readonly ParsedTag[];
  readonly steps: readonly ParsedStep[];
  /** A Scenario Outline's Examples tables. */
  readonly examples?: readonly ExamplesTable[];
}

export interface ParsedRule {
  readonly name: string;
  readonly line: number;
  readonly tags: readonly ParsedTag[];
  readonly description: string;
  readonly scenarios: readonly ParsedScenario[];
}

export interface ParsedFeature {
  readonly file: string;
  readonly source: string;
  readonly name: string;
  readonly tags: readonly ParsedTag[];
  readonly background: readonly ParsedStep[];
  readonly rules: readonly ParsedRule[];
  readonly scenarios: readonly ParsedScenario[];
}

/**
 * How rule text becomes a rule id. Leadline owns these functions; the compiler receives them from its
 * public library through an adapter, so ids match Leadline's exactly.
 */
export interface RuleIdentity {
  normalize(text: string): string;
  slugify(text: string): string;
  isRuleId(id: string): boolean;
  parseAssumes(description: string): readonly string[];
}

export interface SpecReading {
  readonly features: readonly Feature[];
  readonly rules: readonly SpecRule[];
  readonly problems: readonly Problem[];
}

const ID = '@id:';
const PATTERN = '@pattern:';
const PROVE = '@prove';
const PROVES = '@proves:';

/**
 * Words that name a technology. Feature files describe behavior in the business's words (LANG-2), so
 * the compiler, not the spec, decides the stack.
 */
export const TECHNOLOGY_WORDS: readonly string[] = [
  'sql', 'sqlite', 'postgres', 'postgresql', 'mysql', 'mongodb', 'database', 'http', 'https', 'api', 'endpoint',
  'json', 'xml', 'yaml', 'graphql', 'url', 'typescript', 'javascript', 'bun', 'nodejs', 'react', 'docker',
  'kubernetes', 'redis', 'kafka', 'jwt', 'oauth', 'status code', 'request body', 'response body', 'query string',
];

const TECHNOLOGY = new RegExp(`\\b(${TECHNOLOGY_WORDS.map((w) => w.replace(/ /gu, '\\s+')).join('|')})\\b`, 'giu');

/**
 * The first technology word in `text`, if any, other than the project's subject words: the
 * technology words that name what the project itself is about (`subjectWords` in pickle.json).
 */
export function technologyWord(text: string, subjectWords: readonly string[] = []): string | undefined {
  return [...text.matchAll(TECHNOLOGY)].map((m) => m[1] ?? '').find((w) => !subjectWords.includes(w.toLowerCase().replace(/\s+/gu, ' ')));
}

function error(code: string, message: string, location: Location): Problem {
  return { severity: 'error', code, message, location };
}

function warning(code: string, message: string, location: Location): Problem {
  return { severity: 'warning', code, message, location };
}

function tagValues(tags: readonly ParsedTag[], prefix: string): readonly string[] {
  return tags.filter((t) => t.name.startsWith(prefix)).map((t) => t.name.slice(prefix.length));
}

function isPattern(name: string): name is Pattern {
  return (PATTERN_VALUES as readonly string[]).includes(name);
}

function readSteps(steps: readonly ParsedStep[], identity: RuleIdentity): readonly Step[] {
  return steps.map((s) => ({ keyword: s.keyword.trim(), text: identity.normalize(s.text), line: s.line, ...(s.docString === undefined ? {} : { docString: s.docString }) }));
}

function readScenario(s: ParsedScenario, identity: RuleIdentity): Scenario {
  return { name: identity.normalize(s.name), line: s.line, steps: readSteps(s.steps, identity), examples: s.examples ?? [] };
}

function checkWords(texts: readonly { readonly text: string; readonly line: number }[], file: string, subjectWords: readonly string[], problems: Problem[]): void {
  for (const { text, line } of texts) {
    const word = technologyWord(text, subjectWords);
    if (word !== undefined) {
      problems.push(
        error('names-technology', `"${word}" names a technology. Describe what the business needs; the profile decides how.`, { file, line }),
      );
    }
  }
}

function readRule(
  feature: ParsedFeature,
  parsed: ParsedRule,
  identity: RuleIdentity,
  subjectWords: readonly string[],
  problems: Problem[],
): SpecRule | undefined {
  const location: Location = { file: feature.file, line: parsed.line };
  const text = identity.normalize(parsed.name);
  if (text.length === 0) {
    problems.push(error('empty-rule', 'A Rule: line needs a statement.', location));
    return undefined;
  }
  if (tagValues(parsed.tags, PROVES).length > 0 || tagValues(feature.tags, PROVES).length > 0) {
    problems.push(error('proves-tag', `Rule "${text}" has a @proves tag. Leave it out: the compiler binds each rule to its code.`, location));
  }
  const patterns = tagValues(parsed.tags, PATTERN);
  const [patternName] = patterns;
  let pattern: Pattern | undefined;
  if (patterns.length > 1) {
    problems.push(error('several-patterns', `Rule "${text}" has more than one @pattern tag.`, location));
  } else if (patternName !== undefined) {
    if (isPattern(patternName)) {
      pattern = patternName;
    } else {
      problems.push(error('unknown-pattern', `Unknown pattern "${patternName}"; use one of: ${PATTERN_VALUES.join(', ')}.`, location));
    }
  }
  const level: AssuranceLevel = parsed.tags.some((t) => t.name === PROVE) ? 'proved' : 'standard';
  if (level === 'proved' && patternName === undefined) {
    problems.push(error('prove-needs-pattern', `Rule "${text}" is tagged @prove but has no @pattern tag; a proof needs one.`, location));
  }
  const ids = tagValues(parsed.tags, ID);
  const [explicitId] = ids;
  if (ids.length > 1) {
    problems.push(error('several-ids', `Rule "${text}" has more than one @id tag.`, location));
  } else if (explicitId !== undefined && !identity.isRuleId(explicitId)) {
    problems.push(error('bad-id', `@id:${explicitId} must be lowercase words joined by hyphens.`, location));
  }
  const assumes = identity.parseAssumes(parsed.description);
  const scenarios = parsed.scenarios.map((s) => readScenario(s, identity));
  if (scenarios.length === 0) {
    problems.push(warning('no-scenario', `Rule "${text}" has no scenario, so no end-to-end test checks it.`, location));
  }
  checkWords(
    [
      { text, line: parsed.line },
      ...assumes.map((a) => ({ text: a, line: parsed.line })),
      ...parsed.scenarios.flatMap((s) => [{ text: s.name, line: s.line }, ...s.steps.map((st) => ({ text: st.text, line: st.line }))]),
    ],
    feature.file,
    subjectWords,
    problems,
  );
  return {
    id: explicitId ?? identity.slugify(text),
    text,
    assumes,
    ...(pattern === undefined ? {} : { pattern }),
    level,
    scenarios,
    feature: feature.file,
    location,
  };
}

/**
 * Reads every rule from parsed feature files, with the problems found on the way. `subjectWords` are
 * the technology words the project is about, which its feature files may use.
 */
export function readSpec(parsed: readonly ParsedFeature[], identity: RuleIdentity, subjectWords: readonly string[]): SpecReading {
  const problems: Problem[] = [];
  const features: Feature[] = [];
  const rules: SpecRule[] = [];
  const seen = new Map<string, Location>();
  for (const pf of [...parsed].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))) {
    const featureRules: SpecRule[] = [];
    checkWords([{ text: pf.name, line: 1 }, ...pf.background.map((s) => ({ text: s.text, line: s.line }))], pf.file, subjectWords, problems);
    for (const pr of pf.rules) {
      const rule = readRule(pf, pr, identity, subjectWords, problems);
      if (rule === undefined) {
        continue;
      }
      const first = seen.get(rule.id);
      if (first !== undefined) {
        problems.push(error('duplicate-rule', `Rule id "${rule.id}" is already used at ${first.file}:${first.line}; add an @id tag.`, rule.location));
        continue;
      }
      seen.set(rule.id, rule.location);
      featureRules.push(rule);
    }
    for (const s of pf.scenarios) {
      problems.push(warning('scenario-outside-rule', `Scenario "${s.name}" belongs to no Rule:, so it tests no rule.`, { file: pf.file, line: s.line }));
      checkWords([{ text: s.name, line: s.line }, ...s.steps.map((st) => ({ text: st.text, line: st.line }))], pf.file, subjectWords, problems);
    }
    rules.push(...featureRules);
    features.push({
      file: pf.file,
      name: identity.normalize(pf.name),
      source: pf.source,
      rules: featureRules,
      scenarios: pf.scenarios.map((s) => readScenario(s, identity)),
      background: readSteps(pf.background, identity),
    });
  }
  return { features, rules, problems };
}

/**
 * The rule a scenario run belongs to, found by the scenario's line in its feature file. The harness
 * names the file as the generated app lays it out, so both paths are compared in that form.
 */
export function ruleOfScenario(features: readonly Feature[], result: ScenarioResult): SpecRule | undefined {
  const feature = features.find((f) => PATHS.feature(f.file) === PATHS.feature(result.feature));
  return feature?.rules.find((r) => r.scenarios.some((s) => s.line === result.line));
}
