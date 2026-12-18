import { describe, expect, test } from 'bun:test';
import type { ScenarioResult } from '@pickle/core';
import { build } from '../src/index.ts';
import { fakes, passing, projectFiles, ROOT, STEPS_REPLY } from './fakes.ts';

describe('regressions', () => {
  // The model wrote assumptions for rules that had no Assumes: lines: it read "a member with fewer
  // than 3 open loans" in one rule and "with 3 or more" in the next as ranges. Together they left no
  // input, and the build stopped before any gate. A tree now assumes only what the rule's Assumes:
  // lines say.
  test('a tree assumes nothing for a rule with no Assumes: lines, whatever the model wrote', async () => {
    const program = passing();
    program.replies.set('rule-tree:percent-off', ['```json\n{"operation": "applyCoupon", "pattern": null, "assumes": [{"on": "input.percent", "min": 101}], "ambiguities": []}\n```']);
    const { report } = await build(fakes(projectFiles(), program).ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.rules.find((r) => r.id === 'percent-off')?.restated).toBe(
      "For any call to apply coupon where the percent is at least 0 and at most 100, the rule's scenarios must pass.",
    );
  });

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
        { feature: 'features/parity.feature', scenario: 'zero is even', line: 5, status: 'passed' as const, reached: ['isEven'] },
        { feature: 'features/parity.feature', scenario: 'one is odd', line: 10, status: 'passed' as const, reached: ['isOdd'] },
      ]],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect(f.progress.filter((line) => line.includes('wait:'))).toEqual([]);
    expect(f.calls.filter((c) => c.purpose === 'logic').map((c) => c.unit)).toEqual(['isEven', 'isOdd', 'isEven', 'isOdd']);
    expect(report.units.filter((u) => u.kind === 'logic').map((u) => `${u.name} ${u.status}`)).toEqual(['isEven repaired', 'isOdd repaired']);
  });

  // Found by the TLA+ model in spec/tla. A failing scenario went to the logic first and to the steps
  // on its next failure, counting failures, not repairs. When the logic waited for a failing function
  // it uses, it was never rewritten, yet the scenario's next failure went to the steps, telling the
  // model "the logic was already corrected once". The right steps were rewritten, the wrong logic
  // was not, and the build ran out of rounds.
  test('a scenario goes to the steps only after its logic has gone back to the model', async () => {
    const feature = {
      file: 'features/prices.feature',
      source: 'Feature: Prices\n',
      name: 'Prices',
      tags: [],
      background: [],
      rules: [
        { name: 'A price adds its tax', line: 3, tags: [{ name: '@id:price-adds-tax', line: 2 }], description: '', scenarios: [{ name: 'a taxed price', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'a price of 100 is 110', line: 6 }] }] },
        { name: 'A tax is a tenth', line: 8, tags: [{ name: '@id:tax-is-a-tenth', line: 7 }], description: '', scenarios: [{ name: 'a tax', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'the tax on 100 is 10', line: 11 }] }] },
      ],
      scenarios: [],
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'prices', kind: 'library', build: { repairRetries: 2 } })],
      [`${ROOT}/shape.yaml`, JSON.stringify({ functions: { price: { input: { amount: 'int' }, output: 'int', uses: ['tax'] }, tax: { input: { amount: 'int' }, output: 'int' } } })],
      [`${ROOT}/features/prices.feature`, feature.source],
    ]);
    const tree = (fn: string): string => `\`\`\`json\n{"operation": "${fn}", "pattern": null, "assumes": [], "ambiguities": []}\n\`\`\``;
    const property = (rule: string, fn: string, status: 'passed' | 'failed') =>
      status === 'passed' ? { rule, operation: fn, status, runs: 100 } : { rule, operation: fn, status, runs: 1, counterexample: { amount: 100 }, message: `${fn} is wrong` };
    // price uses tax, so a scenario that calls price reaches both rules' functions.
    const scenario = (name: string, line: number, status: 'passed' | 'failed') => ({ feature: 'features/prices.feature', scenario: name, line, status, reached: ['price'] });
    const program = {
      replies: new Map([
        ['rule-tree:price-adds-tax', [tree('price')]],
        ['rule-tree:tax-is-a-tenth', [tree('tax')]],
        ['logic:price', ['```ts\nreturn amount;\n```', '```ts\nreturn amount + tax(amount);\n```']],
        ['logic:tax', ['```ts\nreturn 0;\n```', '```ts\nreturn amount / 10;\n```']],
        ['steps:features/prices.feature', [STEPS_REPLY]],
      ]),
      diagnostics: [[]],
      properties: [
        [property('price-adds-tax', 'price', 'passed'), property('tax-is-a-tenth', 'tax', 'failed')],
        [property('price-adds-tax', 'price', 'passed'), property('tax-is-a-tenth', 'tax', 'passed')],
      ],
      scenarios: [
        [scenario('a taxed price', 5, 'failed'), scenario('a tax', 10, 'passed')],
        [scenario('a taxed price', 5, 'failed'), scenario('a tax', 10, 'passed')],
        [scenario('a taxed price', 5, 'passed'), scenario('a tax', 10, 'passed')],
      ],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(f.progress.filter((line) => line.startsWith('  wait:'))).toEqual(['  wait: logic for price until tax pass']);
    expect(f.calls.filter((c) => c.purpose !== 'rule-tree').map((c) => `${c.purpose}:${c.unit}`)).toEqual([
      'logic:price',
      'logic:tax',
      'steps:features/prices.feature',
      'logic:tax',
      'logic:price',
    ]);
    expect(f.calls.some((c) => c.prompt.user.includes('already corrected'))).toBe(false);
    expect(report.ok).toBe(true);
    expect(report.rounds).toBe(3);
  });

  // Found by the TLA+ model in spec/tla. A failing function waited for a failing function it uses
  // unless that one reached it back through failing functions. In a cycle a -> b -> c -> a where only
  // c was wrong and b's checks passed, a's property failed because a reaches c, so c waited for a;
  // a went back to the model every round, never passed, and c was never rewritten.
  test('a failing function never waits for one that can reach it back', async () => {
    const feature = {
      file: 'features/ring.feature',
      source: 'Feature: Ring\n',
      name: 'Ring',
      tags: [],
      background: [],
      rules: [
        { name: 'A counts down through b', line: 3, tags: [{ name: '@id:a-rule', line: 2 }], description: '', scenarios: [{ name: 'a of 3', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'a of 3 is 0', line: 6 }] }] },
        { name: 'B counts down through c', line: 8, tags: [{ name: '@id:b-rule', line: 7 }], description: '', scenarios: [{ name: 'b of 0', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'b of 0 is 0', line: 11 }] }] },
        { name: 'C counts down through a', line: 13, tags: [{ name: '@id:c-rule', line: 12 }], description: '', scenarios: [{ name: 'c of 3', line: 15, tags: [], steps: [{ keyword: 'Then ', text: 'c of 3 is 0', line: 16 }] }] },
      ],
      scenarios: [],
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'ring', kind: 'library', build: { repairRetries: 3 } })],
      [`${ROOT}/shape.yaml`, JSON.stringify({ functions: { ringA: { input: { n: 'int' }, output: 'int', uses: ['ringB'] }, ringB: { input: { n: 'int' }, output: 'int', uses: ['ringC'] }, ringC: { input: { n: 'int' }, output: 'int', uses: ['ringA'] } } })],
      [`${ROOT}/features/ring.feature`, feature.source],
    ]);
    const tree = (fn: string): string => `\`\`\`json\n{"operation": "${fn}", "pattern": null, "assumes": [], "ambiguities": []}\n\`\`\``;
    const property = (rule: string, fn: string, status: 'passed' | 'failed') =>
      status === 'passed' ? { rule, operation: fn, status, runs: 100 } : { rule, operation: fn, status, runs: 1, counterexample: { n: 3 }, message: `${fn} is wrong` };
    const scenario = (name: string, line: number, status: 'passed' | 'failed') => ({ feature: 'features/ring.feature', scenario: name, line, status, reached: ['ringA'] });
    const wrong = [property('a-rule', 'ringA', 'failed'), property('b-rule', 'ringB', 'passed'), property('c-rule', 'ringC', 'passed')];
    const right = [property('a-rule', 'ringA', 'passed'), property('b-rule', 'ringB', 'passed'), property('c-rule', 'ringC', 'passed')];
    const program = {
      replies: new Map([
        ['rule-tree:a-rule', [tree('ringA')]],
        ['rule-tree:b-rule', [tree('ringB')]],
        ['rule-tree:c-rule', [tree('ringC')]],
        ['logic:ringA', ['```ts\nreturn n <= 0 ? 0 : ringB(n - 1);\n```']],
        ['logic:ringB', ['```ts\nreturn n <= 0 ? 0 : ringC(n - 1);\n```']],
        ['logic:ringC', ['```ts\nreturn n;\n```', '```ts\nreturn n <= 0 ? 0 : ringA(n - 1);\n```']],
        ['steps:features/ring.feature', [STEPS_REPLY]],
      ]),
      diagnostics: [[]],
      properties: [wrong, right],
      scenarios: [
        [scenario('a of 3', 5, 'passed'), scenario('b of 0', 10, 'passed'), scenario('c of 3', 15, 'failed')],
        [scenario('a of 3', 5, 'passed'), scenario('b of 0', 10, 'passed'), scenario('c of 3', 15, 'passed')],
      ],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(f.progress.filter((line) => line.startsWith('  wait:'))).toEqual([]);
    expect(f.calls.filter((c) => c.purpose === 'logic').map((c) => c.unit)).toEqual(['ringA', 'ringB', 'ringC', 'ringA', 'ringC']);
    expect(report.ok).toBe(true);
    expect(report.rounds).toBe(2);
  });
});
