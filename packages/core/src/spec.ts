import type { AssuranceLevel, ExamplesTable, Feature, Location, Pattern, Problem, Scenario, ScenarioResult, SpecRule, Step } from './self/index.ts';
import { PATTERN_VALUES } from './self/index.ts';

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
 * What Leadline makes of one text of a feature file: its normalized form, the rule id it gives the
 * normalized text, whether the text itself is a rule id, and the Assumes: lines it holds. Leadline
 * owns these functions; the RuleIdentity port answers with them, so ids match Leadline's exactly.
 */
export interface Wording {
  readonly text: string;
  readonly normalized: string;
  readonly slug: string;
  readonly isRuleId: boolean;
  readonly assumes: readonly string[];
}

export interface RuleReading {
  readonly rule: SpecRule;
  readonly problems: readonly Problem[];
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
export function technologyWords(): readonly string[] {
  return [
    'sql', 'sqlite', 'postgres', 'postgresql', 'mysql', 'mongodb', 'database', 'http', 'https', 'api', 'endpoint',
    'json', 'xml', 'yaml', 'graphql', 'url', 'typescript', 'javascript', 'bun', 'nodejs', 'react', 'docker',
    'kubernetes', 'redis', 'kafka', 'jwt', 'oauth', 'status code', 'request body', 'response body', 'query string',
  ];
}

const WELL_FORMED = /^[a-z0-9]+(?: [a-z0-9]+)*$/u;

function wordPattern(word: string): string {
  return word.replace(/[a-z]/gu, (c) => `[${c}${c.toUpperCase()}]`).replaceAll(' ', '\\s+');
}

/**
 * The first technology word in `text`, as the text writes it, other than the project's subject words:
 * the technology words that name what the project itself is about (`subjectWords` in pickle.json).
 * Empty when there is none. Only the 26 letters a to z match in either case.
 */
export function technologyWord(text: string, words: readonly string[], subjectWords: readonly string[]): string {
  const found = words.filter((w) => WELL_FORMED.test(w));
  if (found.length === 0) {
    return '';
  }
  const pattern = new RegExp(`(?<![A-Za-z0-9_])(?:${found.map(wordPattern).join('|')})(?![A-Za-z0-9_])`, 'gu');
  return [...text.matchAll(pattern)].map((m) => m[0]).find((w) => !subjectWords.includes(w.toLowerCase().replace(/\s+/gu, ' '))) ?? '';
}

function tagValues(tags: readonly ParsedTag[], prefix: string): readonly string[] {
  return tags.filter((t) => t.name.startsWith(prefix)).map((t) => t.name.slice(prefix.length));
}

function scenarioTexts(s: ParsedScenario): readonly string[] {
  return [s.name, ...s.steps.map((st) => st.text)];
}

/** The texts of the feature files the RuleIdentity port is asked about, each once, in order. */
export function wordingTexts(features: readonly ParsedFeature[]): readonly string[] {
  const texts = features.flatMap((f) => [
    f.name,
    ...f.background.map((s) => s.text),
    ...f.rules.flatMap((r) => [r.name, r.description, ...tagValues(r.tags, ID), ...r.scenarios.flatMap(scenarioTexts)]),
    ...f.scenarios.flatMap(scenarioTexts),
  ]);
  return texts.filter((t, i) => texts.indexOf(t) === i);
}

/** Leadline's wording of a text: the first one given for it, or the text as itself when there is none. */
export function wordingOf(text: string, wordings: readonly Wording[]): Wording {
  return wordings.find((w) => w.text === text) ?? { text, normalized: text, slug: text, isRuleId: false, assumes: [] };
}

function error(code: string, message: string, location: Location): Problem {
  return { severity: 'error', code, message, location };
}

function warning(code: string, message: string, location: Location): Problem {
  return { severity: 'warning', code, message, location };
}

function isPattern(name: string): name is Pattern {
  return (PATTERN_VALUES as readonly string[]).includes(name);
}

/** A step as the compiler keeps it: its keyword trimmed, its text normalized. */
export function readStep(step: ParsedStep, wordings: readonly Wording[]): Step {
  return { keyword: step.keyword.trim(), text: wordingOf(step.text, wordings).normalized, line: step.line, ...(step.docString === undefined ? {} : { docString: step.docString }) };
}

/** A scenario as the compiler keeps it: its name normalized, its steps read, its examples, if any. */
export function readScenario(scenario: ParsedScenario, wordings: readonly Wording[]): Scenario {
  return { name: wordingOf(scenario.name, wordings).normalized, line: scenario.line, steps: scenario.steps.map((s) => readStep(s, wordings)), examples: scenario.examples ?? [] };
}

interface Placed {
  readonly text: string;
  readonly line: number;
}

/** The names-technology problems of some texts, each at its line. */
function wordProblems(texts: readonly Placed[], file: string, words: readonly string[], subjectWords: readonly string[]): readonly Problem[] {
  return texts.flatMap(({ text, line }) => {
    const word = technologyWord(text, words, subjectWords);
    return word === '' ? [] : [error('names-technology', `"${word}" names a technology. Describe what the business needs; the profile decides how.`, { file, line })];
  });
}

function scenarioWords(s: Scenario): readonly Placed[] {
  return [{ text: s.name, line: s.line }, ...s.steps.map((st) => ({ text: st.text, line: st.line }))];
}

/** One Rule: block of a feature file, with the problems found in it. */
export function readRule(feature: ParsedFeature, parsed: ParsedRule, wordings: readonly Wording[], words: readonly string[], subjectWords: readonly string[]): RuleReading {
  const problems: Problem[] = [];
  const location: Location = { file: feature.file, line: parsed.line };
  const named = wordingOf(parsed.name, wordings);
  const text = named.normalized;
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
  } else if (explicitId !== undefined && !wordingOf(explicitId, wordings).isRuleId) {
    problems.push(error('bad-id', `@id:${explicitId} must be lowercase words joined by hyphens.`, location));
  }
  const assumes = wordingOf(parsed.description, wordings).assumes;
  const scenarios = parsed.scenarios.map((s) => readScenario(s, wordings));
  if (scenarios.length === 0) {
    problems.push(warning('no-scenario', `Rule "${text}" has no scenario, so no end-to-end test checks it.`, location));
  }
  const placed: readonly Placed[] = [{ text, line: parsed.line }, ...assumes.map((a) => ({ text: a, line: parsed.line })), ...scenarios.flatMap(scenarioWords)];
  problems.push(...wordProblems(placed, feature.file, words, subjectWords));
  const rule: SpecRule = {
    id: explicitId ?? named.slug,
    text,
    assumes,
    ...(pattern === undefined ? {} : { pattern }),
    level,
    scenarios,
    feature: feature.file,
    location,
  };
  return { rule, problems };
}

/**
 * Reads every rule from parsed feature files, with the problems found on the way. `words` are the
 * technology words; `subjectWords` are those the project is about, which its feature files may use.
 */
export function readSpec(parsed: readonly ParsedFeature[], wordings: readonly Wording[], words: readonly string[], subjectWords: readonly string[]): SpecReading {
  const problems: Problem[] = [];
  const features: Feature[] = [];
  const rules: SpecRule[] = [];
  for (const pf of [...parsed].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))) {
    const featureRules: SpecRule[] = [];
    const name = wordingOf(pf.name, wordings).normalized;
    const background = pf.background.map((s) => readStep(s, wordings));
    problems.push(...wordProblems([{ text: name, line: 1 }, ...background.map((s) => ({ text: s.text, line: s.line }))], pf.file, words, subjectWords));
    for (const pr of pf.rules) {
      if (wordingOf(pr.name, wordings).normalized === '') {
        problems.push(error('empty-rule', 'A Rule: line needs a statement.', { file: pf.file, line: pr.line }));
        continue;
      }
      const { rule, problems: found } = readRule(pf, pr, wordings, words, subjectWords);
      problems.push(...found);
      const first = rules.find((r) => r.id === rule.id) ?? featureRules.find((r) => r.id === rule.id);
      if (first !== undefined) {
        problems.push(error('duplicate-rule', `Rule id "${rule.id}" is already used at ${first.location.file}:${first.location.line}; add an @id tag.`, rule.location));
        continue;
      }
      featureRules.push(rule);
    }
    const scenarios = pf.scenarios.map((s) => readScenario(s, wordings));
    for (const s of scenarios) {
      problems.push(warning('scenario-outside-rule', `Scenario "${s.name}" belongs to no Rule:, so it tests no rule.`, { file: pf.file, line: s.line }));
      problems.push(...wordProblems(scenarioWords(s), pf.file, words, subjectWords));
    }
    rules.push(...featureRules);
    features.push({ file: pf.file, name, source: pf.source, rules: featureRules, scenarios, background });
  }
  return { features, rules, problems };
}

/**
 * The rule a scenario run belongs to, found by the scenario's line in its feature file, or none. The
 * harness names the file as the generated app lays it out, so paths are compared without a leading
 * `features/`.
 */
export function ruleOfScenario(features: readonly Feature[], result: ScenarioResult): readonly SpecRule[] {
  const bare = (file: string): string => file.replace(/^features\//u, '');
  const feature = features.find((f) => bare(f.file) === bare(result.feature));
  const rule = feature?.rules.find((r) => r.scenarios.some((s) => s.line === result.line));
  return rule === undefined ? [] : [rule];
}
