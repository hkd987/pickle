import { AstBuilder, Errors, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import type { Background, Rule, Scenario, Step, Tag } from '@cucumber/messages';
import { IdGenerator } from '@cucumber/messages';
import type { ParsedFeature, ParsedRule, ParsedScenario, ParsedStep, ParsedTag, Problem, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';
import type { GherkinParser } from '@pickle/ports';

const tags = (list: readonly Tag[]): readonly ParsedTag[] => list.map((t) => ({ name: t.name, line: t.location.line }));
const steps = (list: readonly Step[]): readonly ParsedStep[] =>
  list.map((s) => ({ keyword: s.keyword, text: s.text, line: s.location.line, ...(s.docString === undefined ? {} : { docString: s.docString.content }) }));

function scenario(s: Scenario): ParsedScenario {
  const examples = s.examples.map((e) => ({ header: e.tableHeader?.cells.map((c) => c.value) ?? [], rows: e.tableBody.map((r) => r.cells.map((c) => c.value)) }));
  return { name: s.name, line: s.location.line, tags: tags(s.tags), steps: steps(s.steps), ...(examples.length === 0 ? {} : { examples }) };
}

function rule(r: Rule): ParsedRule {
  return {
    name: r.name,
    line: r.location.line,
    tags: tags(r.tags),
    description: r.description,
    scenarios: r.children.flatMap((c) => (c.scenario === undefined ? [] : [scenario(c.scenario)])),
  };
}

function firstError(error: unknown): { readonly message: string; readonly line: number } {
  if (error instanceof Errors.CompositeParserException) {
    const [first] = error.errors;
    if (first instanceof Errors.GherkinException) {
      return { message: first.message, line: first.location.line };
    }
  }
  if (error instanceof Errors.GherkinException) {
    return { message: error.message, line: error.location.line };
  }
  return { message: error instanceof Error ? error.message : String(error), line: 1 };
}

/** Feature files through Cucumber's own parser. */
export function cucumberGherkin(): GherkinParser {
  return {
    parse(file: string, source: string): Result<ParsedFeature, Problem> {
      try {
        const document = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(source);
        const feature = document.feature;
        if (feature === undefined) {
          return err({ severity: 'error', code: 'no-feature', message: 'The file has no Feature: line.', location: { file, line: 1 } });
        }
        const background: Background | undefined = feature.children.find((c) => c.background !== undefined)?.background;
        return ok({
          file,
          source,
          name: feature.name,
          tags: tags(feature.tags),
          background: background === undefined ? [] : steps(background.steps),
          rules: feature.children.flatMap((c) => (c.rule === undefined ? [] : [rule(c.rule)])),
          scenarios: feature.children.flatMap((c) => (c.scenario === undefined ? [] : [scenario(c.scenario)])),
        });
      } catch (error) {
        const { message, line } = firstError(error);
        return err({ severity: 'error', code: 'gherkin-syntax', message, location: { file, line } });
      }
    },
  };
}
