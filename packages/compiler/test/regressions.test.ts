import { describe, expect, test } from 'bun:test';
import type { ScenarioResult } from '@pickle/core';
import { build } from '../src/index.ts';
import { fakes, passing, projectFiles, ROOT, STEPS_REPLY } from './fakes.ts';

describe('regressions', () => {
  // A rule with no assumptions of its own was checked on any input, though a service refuses a
  // request outside any rule's assumptions about its operation before the logic runs. A rule that
  // says such a request is refused fed the logic requests it never sees, so the model had to invent
  // a result for them, and the build read the rule back as holding "For any call".
  test("a rule about an operation is checked and read back on every rule's assumptions about it", async () => {
    const f = fakes();
    const { report } = await build(f.ports, ROOT, 'dev');
    const checked = "For any call to apply coupon where the percent is at least 0 and at most 100, the rule's scenarios must pass.";
    expect(report.rules.find((r) => r.id === 'percent-off')?.restated).toBe(checked);
    const check = f.files.get(`${ROOT}/.pickle/build/app/test/checks/percent-off.check.ts`) ?? '';
    expect(check).toContain(`// Read back: ${checked}`);
    expect(check).toContain('percent: { kind: \'int\', min: 0, max: 100 }');
    const logic = f.calls.find((c) => c.purpose === 'logic')?.prompt.user ?? '';
    expect(logic).toContain(`2. percent-off: A coupon takes its percent off\n   Checked as: ${checked}`);
  });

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

  // Two functions that use each other both failed in a round. Each waited for the other, so neither
  // went back to the model, and the build spent every repair round waiting until the budget ran out.
  test('functions that use each other and both fail are repaired together, not held back', async () => {
    const feature = {
      file: 'features/parity.feature',
      source: 'Feature: Parity\n',
      name: 'Parity',
      tags: [],
      background: [],
      rules: [
        { name: 'Even counts down', line: 3, tags: [{ name: '@id:even', line: 2 }], description: '', scenarios: [{ name: 'zero is even', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'it is even', line: 6 }] }] },
        { name: 'Odd counts down', line: 8, tags: [{ name: '@id:odd', line: 7 }], description: '', scenarios: [{ name: 'one is odd', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'it is odd', line: 11 }] }] },
      ],
      scenarios: [],
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'parity', kind: 'library', build: { repairRetries: 2 } })],
      [`${ROOT}/shape.yaml`, JSON.stringify({ functions: { isEven: { input: { n: 'int' }, output: 'bool', uses: ['isOdd'] }, isOdd: { input: { n: 'int' }, output: 'bool', uses: ['isEven'] } } })],
      [`${ROOT}/features/parity.feature`, feature.source],
    ]);
    const tree = (fn: string): string => `\`\`\`json\n{"operation": "${fn}", "pattern": null, "assumes": [], "ambiguities": []}\n\`\`\``;
    const failed = (rule: string, fn: string) => ({ rule, operation: fn, status: 'failed' as const, runs: 1, counterexample: { n: 1 }, message: `${fn} threw` });
    const passed = (rule: string, fn: string) => ({ rule, operation: fn, status: 'passed' as const, runs: 100 });
    const program = {
      replies: new Map([
        ['rule-tree:even', [tree('isEven')]],
        ['rule-tree:odd', [tree('isOdd')]],
        ['logic:isEven', ['```ts\nreturn isOdd(n);\n```', '```ts\nreturn n === 0 || isOdd(n - 1);\n```']],
        ['logic:isOdd', ['```ts\nreturn isEven(n);\n```', '```ts\nreturn n !== 0 && isEven(n - 1);\n```']],
        ['steps:features/parity.feature', [STEPS_REPLY]],
      ]),
      diagnostics: [[]],
      properties: [[failed('even', 'isEven'), failed('odd', 'isOdd')], [passed('even', 'isEven'), passed('odd', 'isOdd')]],
      scenarios: [[
        { feature: 'features/parity.feature', scenario: 'zero is even', line: 5, status: 'passed' as const },
        { feature: 'features/parity.feature', scenario: 'one is odd', line: 10, status: 'passed' as const },
      ]],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect(f.progress.filter((line) => line.includes('wait:'))).toEqual([]);
    expect(f.calls.filter((c) => c.purpose === 'logic').map((c) => c.unit)).toEqual(['isEven', 'isOdd', 'isEven', 'isOdd']);
    expect(report.units.filter((u) => u.kind === 'logic').map((u) => `${u.name} ${u.status}`)).toEqual(['isEven repaired', 'isOdd repaired']);
  });
});
