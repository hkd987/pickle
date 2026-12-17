import { describe, expect, test } from 'bun:test';
import type { ScenarioResult } from '@pickle/core';
import { build } from '../src/index.ts';
import { fakes, passing, projectFiles, ROOT } from './fakes.ts';

describe('regressions', () => {
  // A rule's report used to count every scenario run on the line of one of its scenarios, in any
  // feature file, so a run of another feature on the same line was counted, and could fail the rule.
  test("a rule's report counts only its own feature's scenario runs", async () => {
    const program = passing();
    const other: ScenarioResult = { feature: 'features/other.feature', scenario: 'elsewhere', line: 7, status: 'passed' };
    const scenarios = program.scenarios.map((round) => (typeof round === 'string' ? round : [...round, other]));
    const { report } = await build(fakes(projectFiles(), { ...program, scenarios }).ports, ROOT, 'dev');
    expect(report.rules.map((r) => [r.id, r.scenarios.length])).toEqual([
      ['never-negative', 1],
      ['percent-off', 1],
    ]);
  });
});
