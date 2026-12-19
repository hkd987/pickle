import { describe, expect, test } from 'bun:test';
import { cacheFile } from '@pickle/core';
import { build } from '../src/index.ts';
import { slots } from '../src/session.ts';
import { fakes, FEATURE, LOGIC_REPLY, passing, projectFiles, ROOT, sealed, STEPS_REPLY } from './fakes.ts';

const cachePath = (file: string): string => `${ROOT}/.pickle/cache/${file}`;

describe('a dev build', () => {
  test('generates every unit, passes the gates and fills the cache', async () => {
    const f = fakes();
    const { report, files } = await build(f.ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.rounds).toBe(1);
    expect(report.modelCalls).toBe(4);
    expect(report.costMicroUsd).toBe(40_000);
    expect(f.calls.map((c) => `${c.purpose}:${c.unit}`)).toEqual(['rule-tree:never-negative', 'rule-tree:percent-off', 'logic:applyCoupon', 'steps:features/discounts.feature']);
    expect(report.rules.map((r) => [r.id, r.verdict, r.scenarios.length])).toEqual([
      ['never-negative', 'verified', 1],
      ['percent-off', 'verified', 1],
    ]);
    expect(report.units.map((u) => `${u.kind} ${u.status}`)).toEqual(['rule-tree generated', 'rule-tree generated', 'logic generated', 'steps generated']);
    expect(files.some((file) => file.path === 'src/logic/apply-coupon.ts')).toBe(true);
    for (const file of [cacheFile('rule-tree', 'never-negative'), cacheFile('rule-tree', 'percent-off'), cacheFile('logic', 'applyCoupon'), cacheFile('steps', FEATURE.file)]) {
      expect(f.files.has(cachePath(file))).toBe(true);
    }
    expect(f.files.get(`${ROOT}/.pickle/build/app/lib/profile/index.ts`)).toContain('bindPorts');
    expect(f.files.get(`${ROOT}/.pickle/build/app/src/logic/apply-coupon.ts`)).toContain('return { total: input.cart.total };');
    expect(f.files.get(`${ROOT}/.pickle/build/report.json`)).toContain('"ok": true');
    expect(report.version).toMatch(/^0\.0\.0\+[0-9a-f]+$/u);
    expect(report.templateLines).toBeGreaterThan(report.modelLines);
  });

  test('a second build reuses the cache and asks no model', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const again = fakes(files);
    const { report } = await build(again.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(again.calls).toEqual([]);
    expect(report.units.every((u) => u.status === 'reused')).toBe(true);
  });

  test('a changed rule regenerates its tree and the logic, not the untouched tree', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const edited = { ...FEATURE, rules: FEATURE.rules.map((r) => (r.name.startsWith('A coupon') ? { ...r, name: 'A coupon takes its percent off the total' } : r)) };
    const again = fakes(files, passing(), [edited]);
    await build(again.ports, ROOT, 'dev');
    expect(again.calls.map((c) => `${c.purpose}:${c.unit}`)).toEqual(['rule-tree:percent-off', 'logic:applyCoupon']);
  });
});

// spec/pickle/features/rule-reports.feature, misbound-rules: a tree must name what its scenarios call.
describe('a rule whose scenarios never call what its tree names', () => {
  test('fails the build, and the next dev build asks for its tree again with what they called', async () => {
    const files = projectFiles();
    const program = {
      ...passing(),
      scenarios: [[
        { feature: 'features/discounts.feature', scenario: 'full discount', line: 7, status: 'passed' as const, reached: ['applyCoupon'] },
        { feature: 'features/discounts.feature', scenario: 'ten percent', line: 12, status: 'passed' as const, reached: ['create', 'get'] },
      ]],
    };
    const first = await build(fakes(files, program).ports, ROOT, 'dev');
    expect(first.report.ok).toBe(false);
    expect(first.report.failures).toEqual([
      'rule percent-off: none of its scenarios calls applyCoupon, the operation its tree names, or a function that uses it; they call create, get. The next dev build asks for its tree again.',
    ]);
    expect(first.report.rules.map((r) => [r.id, r.verdict])).toEqual([['never-negative', 'verified'], ['percent-off', 'failed']]);
    const entry: unknown = JSON.parse(files.get(cachePath(cacheFile('rule-tree', 'percent-off'))) ?? 'null');
    expect(entry).toMatchObject({ rule: 'percent-off', misbound: { tree: { operation: 'applyCoupon' }, reached: ['create', 'get'] } });
    // No tree: the entry is never reused as one. The cache writes its keys sorted.
    expect(Object.keys(entry ?? {})).toEqual(['digest', 'key', 'misbound', 'rule', 'text']);

    const again = fakes(files);
    const second = await build(again.ports, ROOT, 'dev');
    expect(again.calls.map((c) => `${c.purpose}:${c.unit}`)).toEqual(['rule-tree:percent-off']);
    expect(JSON.stringify(again.calls[0]?.prompt)).toContain('Its scenarios call create, get, and none of those is or uses the one this tree names.');
    expect(second.report.ok).toBe(true);
  });
});

// spec/pickle/features/sealed-cache.feature: an entry changed after pickle wrote it is refused.
describe('the sealed cache', () => {
  test('a dev build seals each entry it writes and records where it came from', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const logic: unknown = JSON.parse(files.get(cachePath(cacheFile('logic', 'applyCoupon'))) ?? 'null');
    expect(logic).toMatchObject({ operation: 'applyCoupon', origin: { status: 'generated' } });
    const { digest, ...rest } = logic as { digest: string };
    expect(sealed(rest)).toBe(JSON.stringify({ ...rest, digest }));
  });

  test('an entry edited by hand stops the next build before any unit is read', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const path = cachePath(cacheFile('logic', 'applyCoupon'));
    files.set(path, (files.get(path) ?? '').replace('input.cart.total', '0'));
    const release = fakes(files);
    release.modelAvailable = false;
    const { report, files: built } = await build(release.ports, ROOT, 'release');
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      {
        severity: 'error',
        code: 'cache-entry',
        message: 'The cache entry was changed after pickle wrote it: its digest does not match. Restore it from git, or delete it and run a dev build to make it again.',
        location: { file: '.pickle/cache/logic/apply-coupon.json', line: 1 },
      },
    ]);
    expect(built).toEqual([]);
    expect(release.calls).toEqual([]);
  });

  test('restoring the entry, or deleting it and building again, clears the fault', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const path = cachePath(cacheFile('logic', 'applyCoupon'));
    const original = files.get(path) ?? '';
    files.set(path, original.replace('input.cart.total', '0'));
    expect((await build(fakes(files).ports, ROOT, 'dev')).report.ok).toBe(false);
    files.set(path, original);
    expect((await build(fakes(files).ports, ROOT, 'dev')).report.ok).toBe(true);
    files.delete(path);
    const again = fakes(files);
    expect((await build(again.ports, ROOT, 'dev')).report.ok).toBe(true);
    expect(again.calls.map((c) => `${c.purpose}:${c.unit}`)).toEqual(['logic:applyCoupon']);
  });
});

describe('the prover', () => {
  test('is asked about the rule tagged @prove once the gates pass, and its proof sets the rule\'s assurance', async () => {
    const f = fakes();
    f.verdicts = [{ rule: 'never-negative', outcome: 'proved-on-model', reason: 'the proof checks' }];
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(f.proved).toEqual([{ project: ROOT, rules: [{ rule: 'never-negative', operation: 'applyCoupon' }] }]);
    expect(f.progress).toContain('  prove: never-negative');
    expect(report.ok).toBe(true);
    expect(report.rules.map((r) => [r.id, r.verdict, r.assurance, r.proof?.outcome])).toEqual([
      ['never-negative', 'verified', 'proved-on-model', 'proved-on-model'],
      ['percent-off', 'verified', 'checked', undefined],
    ]);
    expect(f.files.get(`${ROOT}/.pickle/build/report.json`)).toContain('"assurance": "proved-on-model"');
  });

  test('a refuted rule fails the build, though every gate passed', async () => {
    const f = fakes();
    f.verdicts = [{ rule: 'never-negative', outcome: 'refuted', reason: 'a total of 1 with 101 percent gives -1' }];
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.failures).toEqual(['rule never-negative: the prover refuted it: a total of 1 with 101 percent gives -1']);
    expect(report.rules.map((r) => [r.id, r.verdict, r.assurance])).toEqual([
      ['never-negative', 'failed', undefined],
      ['percent-off', 'verified', 'checked'],
    ]);
  });

  test('is not asked when the gates fail', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const f = fakes(files, passing());
    f.program.scenarios.splice(0, 1, [
      { feature: FEATURE.file, scenario: 'full discount', line: 7, status: 'failed', message: 'expected 0.00', reached: ['applyCoupon'] },
      { feature: FEATURE.file, scenario: 'ten percent', line: 12, status: 'passed', reached: ['applyCoupon'] },
    ]);
    f.modelAvailable = false;
    const { report } = await build(f.ports, ROOT, 'release');
    expect(report.ok).toBe(false);
    expect(f.proved).toEqual([]);
    expect(report.rules.every((r) => r.proof === undefined)).toBe(true);
  });
});

describe('a release build', () => {
  test('passes from the committed cache alone', async () => {
    const files = projectFiles();
    await build(fakes(files).ports, ROOT, 'dev');
    const release = fakes(files);
    release.modelAvailable = false;
    const { report } = await build(release.ports, ROOT, 'release');
    expect(report.ok).toBe(true);
    expect(report.mode).toBe('release');
    expect(report.modelCalls).toBe(0);
  });

  test('fails on a cache miss and never repairs', async () => {
    const f = fakes();
    f.modelAvailable = false;
    const { report } = await build(f.ports, ROOT, 'release');
    expect(report.ok).toBe(false);
    expect(report.problems.map((p) => p.code)).toEqual(['rule-not-understood', 'rule-not-understood']);
    expect(report.problems[0]?.message).toContain('no model for never-negative');
  });
});

describe('repair', () => {
  test('a property failure sends the counterexample back and stores it', async () => {
    const program = passing();
    program.properties.unshift([
      { rule: 'never-negative', operation: 'applyCoupon', status: 'failed', runs: 7, counterexample: { cart: { total: 0, status: 'open' }, percent: 5 }, message: 'output.total is -1, below the minimum 0' },
    ]);
    program.replies.set('logic:applyCoupon', ['```ts\nreturn { total: -1 };\n```', LOGIC_REPLY]);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(report.rounds).toBe(2);
    const repair = f.calls.at(-1);
    expect(repair?.purpose).toBe('logic');
    expect(repair?.prompt.user).toContain(
      'Rule never-negative fails for input {"cart":{"status":"open","total":0},"percent":5}: output.total is -1, below the minimum 0. The rule, as checked: For any call to apply coupon where the percent is at least 0 and at most 100, the total after is at least 0.00.',
    );
    expect(repair?.prompt.user).toContain('return { total: -1 };');
    expect(report.units.find((u) => u.kind === 'logic')?.status).toBe('repaired');
    expect(f.files.get(cachePath(cacheFile('examples', 'never-negative')))).toContain('"percent": 5');
    expect(f.progress).toContain('  repair: logic for applyCoupon: Rule never-negative fails for input {"cart":{"status":"open","total":0},"percent":5}: output.total is -1, below the minimum 0. The rule, as checked: For any call to apply coupon where the percent is a...');
    const rejected = `${ROOT}/.pickle/build/rejected/round-1/src/logic/apply-coupon.ts`;
    expect(f.files.get(rejected)).toContain('return { total: -1 };');
    expect(f.files.get(`${rejected}.failures.txt`)).toStartWith('Rule never-negative fails for input {"cart":{"status":"open","total":0},"percent":5}');
  });

  test('a failing scenario blames the logic first, then the steps', async () => {
    const program = passing();
    const failing = [
      { feature: 'features/discounts.feature', scenario: 'ten percent', line: 12, status: 'failed' as const, step: { keyword: 'Then', text: 'the total is 90', line: 13 }, message: 'expected 90, got 100' },
    ];
    program.scenarios.unshift(failing, failing);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(f.calls.slice(4).map((c) => c.purpose)).toEqual(['logic', 'steps']);
    expect(f.calls.at(-1)?.prompt.user).toContain('already corrected once');
  });

  test('a step that matches nothing goes to the steps', async () => {
    const program = passing();
    program.scenarios.unshift([{ feature: 'features/discounts.feature', scenario: 'full discount', line: 7, status: 'undefined', message: 'No step definition matches' }]);
    const f = fakes(projectFiles(), program);
    await build(f.ports, ROOT, 'dev');
    expect(f.calls.slice(4).map((c) => c.purpose)).toEqual(['steps']);
  });

  test('a type error in a logic file goes to that logic', async () => {
    const program = passing();
    program.diagnostics.unshift([{ file: 'src/logic/apply-coupon.ts', line: 12, message: "Type 'string' is not assignable to type 'number'." }]);
    const f = fakes(projectFiles(), program);
    await build(f.ports, ROOT, 'dev');
    expect(f.calls.at(-1)?.prompt.user).toContain("line 12: Type 'string' is not assignable");
  });

  test('a failure in template output is a compiler fault and is never sent to the model', async () => {
    const program = passing();
    program.diagnostics.splice(0, 1, [{ file: 'src/http/codec.ts', line: 3, message: 'broken' }]);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.rounds).toBe(1);
    expect(report.failures).toEqual(['compiler: src/http/codec.ts:3: broken']);
    expect(f.calls).toHaveLength(4);
  });

  test('a harness that cannot report is a compiler fault', async () => {
    const program = passing();
    program.properties.splice(0, 1, 'crashed');
    const { report } = await build(fakes(projectFiles(), program).ports, ROOT, 'dev');
    expect(report.failures).toEqual(['compiler: Property checks: crashed']);
  });

  test('the repair budget is bounded, and failing units are not cached', async () => {
    const program = passing();
    program.properties.splice(0, 1, [{ rule: 'never-negative', operation: 'applyCoupon', status: 'errored', runs: 0, message: 'import failed' }]);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.rounds).toBe(3);
    expect(f.calls.filter((c) => c.purpose === 'logic')).toHaveLength(3);
    expect(report.failures[0]).toContain('could not run: import failed');
    expect(report.rules.find((r) => r.id === 'never-negative')?.verdict).toBe('failed');
    expect(f.files.has(cachePath(cacheFile('logic', 'applyCoupon')))).toBe(false);
    expect(f.files.has(cachePath(cacheFile('steps', FEATURE.file)))).toBe(true);
  });

  test('a reply in the wrong format is asked again', async () => {
    const program = passing();
    program.replies.set('logic:applyCoupon', ['I would write it like this.', LOGIC_REPLY]);
    program.replies.set('steps:features/discounts.feature', ['nothing', STEPS_REPLY]);
    program.replies.set('rule-tree:percent-off', ['```json\n{"operation": "nope"}\n```', '```json\n{"operation": "applyCoupon", "assumes": []}\n```']);
    program.replies.set('rule-tree:never-negative', ['```json\n{oops\n```', ...(program.replies.get('rule-tree:never-negative') ?? [])]);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(f.calls).toHaveLength(8);
    // The JSON that does not parse is named in the second request, so the model can fix exactly that.
    const retried = f.calls.filter((c) => c.unit === 'never-negative')[1];
    expect(retried?.prompt.user).toContain('The json block does not parse: ');
  });
});

describe('a library build', () => {
  // A function failed only because a function it calls threw. It was sent back to the model in the
  // same round as the function it calls, and its repair caught what that function threw and fell
  // back to a copy of its own, which the checks never ran once the called function was fixed.
  test('holds back a function whose used functions failed, until they pass', async () => {
    const feature = {
      file: 'features/words.feature',
      source: 'Feature: Words\n',
      name: 'Words',
      tags: [],
      background: [],
      rules: [
        { name: 'Words split on spaces', line: 3, tags: [{ name: '@id:words-split', line: 2 }], description: '', scenarios: [{ name: 'two words', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'it splits', line: 6 }] }] },
        { name: 'Kebab case joins words', line: 8, tags: [{ name: '@id:kebab-joins', line: 7 }], description: '', scenarios: [{ name: 'joined', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'it joins', line: 11 }] }] },
      ],
      scenarios: [],
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'words', kind: 'library', build: { repairRetries: 2 } })],
      [`${ROOT}/shape.yaml`, JSON.stringify({ functions: { words: { input: { name: 'text' }, output: 'text[]' }, kebabCase: { input: { name: 'text' }, output: 'text', uses: ['words'] } } })],
      [`${ROOT}/features/words.feature`, feature.source],
    ]);
    const tree = (fn: string): string => `\`\`\`json\n{"operation": "${fn}", "pattern": null, "assumes": [], "ambiguities": []}\n\`\`\``;
    const failed = (rule: string, fn: string) => ({ rule, operation: fn, status: 'failed' as const, runs: 1, counterexample: { name: 'a b' }, message: `${fn} threw` });
    const passed = (rule: string, fn: string) => ({ rule, operation: fn, status: 'passed' as const, runs: 100 });
    const program = {
      replies: new Map([
        ['rule-tree:words-split', [tree('words')]],
        ['rule-tree:kebab-joins', [tree('kebabCase')]],
        ['logic:words', ['```ts\nreturn [];\n```', '```ts\nreturn name.split(" ");\n```']],
        ['logic:kebabCase', ['```ts\nreturn words(name).join("-");\n```']],
        ['steps:features/words.feature', [STEPS_REPLY]],
      ]),
      diagnostics: [[]],
      properties: [[failed('words-split', 'words'), failed('kebab-joins', 'kebabCase')], [passed('words-split', 'words'), passed('kebab-joins', 'kebabCase')]],
      scenarios: [[
        { feature: 'features/words.feature', scenario: 'two words', line: 5, status: 'passed' as const, reached: ['words'] },
        { feature: 'features/words.feature', scenario: 'joined', line: 10, status: 'passed' as const, reached: ['kebabCase'] },
      ]],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect({ ok: report.ok, rounds: report.rounds }).toEqual({ ok: true, rounds: 2 });
    expect(f.progress).toContain('  wait: logic for kebabCase until words pass');
    expect(f.calls.filter((c) => c.purpose === 'logic').map((c) => c.unit)).toEqual(['words', 'kebabCase', 'words']);
    expect(report.units.filter((u) => u.kind === 'logic').map((u) => `${u.name} ${u.status}`)).toEqual(['words repaired', 'kebabCase generated']);
  });

  test("lints a workflow's file as a workflow, and every other function's as logic", async () => {
    const feature = {
      file: 'features/notes.feature',
      source: 'Feature: Notes\n',
      name: 'Notes',
      tags: [],
      background: [],
      rules: [
        { name: 'A title is the first heading', line: 3, tags: [{ name: '@id:title', line: 2 }], description: '', scenarios: [{ name: 'heading', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'it is the title', line: 6 }] }] },
        { name: 'Counting reads every note', line: 8, tags: [{ name: '@id:count', line: 7 }], description: '', scenarios: [{ name: 'two notes', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'it counts two', line: 11 }] }] },
      ],
      scenarios: [],
    };
    const shape = {
      ports: { files: { list: { input: { dir: 'text' }, output: 'text[]' } } },
      functions: { noteTitle: { input: { source: 'text' }, output: 'text' }, countNotes: { input: { dir: 'text' }, output: 'int', ports: ['files'], uses: ['noteTitle'] } },
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'notes', kind: 'library', build: { repairRetries: 2 } })],
      [`${ROOT}/shape.yaml`, JSON.stringify(shape)],
      [`${ROOT}/features/notes.feature`, feature.source],
    ]);
    const tree = (fn: string): string => `\`\`\`json\n{"operation": "${fn}", "pattern": null, "assumes": [], "ambiguities": []}\n\`\`\``;
    const program = {
      replies: new Map([
        ['rule-tree:title', [tree('noteTitle')]],
        ['rule-tree:count', [tree('countNotes')]],
        ['logic:noteTitle', ['```ts\nreturn source;\n```']],
        ['logic:countNotes', ['```ts\nreturn (await ports.files.list(dir)).length;\n```']],
        ['steps:features/notes.feature', [STEPS_REPLY]],
      ]),
      diagnostics: [[]],
      properties: [[{ rule: 'title', operation: 'noteTitle', status: 'passed' as const, runs: 100 }]],
      scenarios: [[
        { feature: 'features/notes.feature', scenario: 'heading', line: 5, status: 'passed' as const, reached: ['noteTitle'] },
        { feature: 'features/notes.feature', scenario: 'two notes', line: 10, status: 'passed' as const, reached: ['countNotes'] },
      ]],
    };
    const f = fakes(files, program, [feature]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(f.linted.filter((l) => !l.startsWith('steps ')).sort()).toEqual(['logic src/logic/note-title.ts', 'workflow src/logic/count-notes.ts']);
  });
});

describe('assumptions that leave no input', () => {
  test('stop the build before any gate, naming the rules, and ask for no logic', async () => {
    const program = passing();
    program.replies.set('rule-tree:percent-off', ['```json\n{"operation": "applyCoupon", "pattern": null, "assumes": [{"on": "input.percent", "min": 101}], "ambiguities": []}\n```']);
    const rules = FEATURE.rules.map((rule) => (rule.name === 'A coupon takes its percent off' ? { ...rule, description: '    Assumes: the percent is more than 100' } : rule));
    const f = fakes(projectFiles(), program, [{ ...FEATURE, rules }]);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.rounds).toBe(0);
    expect(report.problems.map((p) => [p.code, p.message])).toEqual([
      [
        'assumptions-leave-no-input',
        "Rules never-negative, percent-off assume the percent is at least 101 and at most 100, which no input can be, so applyCoupon would refuse every request. Read back each rule's assumptions, and fix its Assumes: lines.",
      ],
    ]);
    expect(f.calls.map((c) => c.purpose)).toEqual(['rule-tree', 'rule-tree']);
  });

  test("a function's rule is held to its own assumptions alone", async () => {
    const feature = {
      file: 'features/scores.feature',
      source: 'Feature: Scores\n',
      name: 'Scores',
      tags: [],
      background: [],
      rules: [
        { name: 'A score is never negative', line: 3, tags: [{ name: '@id:low', line: 2 }], description: '    Assumes: there are at least 5 hits', scenarios: [{ name: 'zero', line: 5, tags: [], steps: [{ keyword: 'Then ', text: 'it is 0', line: 6 }] }] },
        { name: 'A score is small', line: 8, tags: [{ name: '@id:high', line: 7 }], description: '    Assumes: there are at most 3 hits\n    Assumes: there are at least 4 hits', scenarios: [{ name: 'one', line: 10, tags: [], steps: [{ keyword: 'Then ', text: 'it is 1', line: 11 }] }] },
      ],
      scenarios: [],
    };
    const files = new Map([
      [`${ROOT}/pickle.json`, JSON.stringify({ schemaVersion: 1, name: 'scores', kind: 'library' })],
      [`${ROOT}/shape.yaml`, JSON.stringify({ functions: { score: { input: { hits: 'int' }, output: 'int' } } })],
      [`${ROOT}/features/scores.feature`, feature.source],
    ]);
    const tree = (assumes: string): string => `\`\`\`json\n{"operation": "score", "pattern": null, "assumes": ${assumes}, "ambiguities": []}\n\`\`\``;
    const program = { ...passing(), replies: new Map([['rule-tree:low', [tree('[{"on": "input.hits", "min": 5}]')]], ['rule-tree:high', [tree('[{"on": "input.hits", "max": 3}, {"on": "input.hits", "min": 4}]')]]]) };
    const { report } = await build(fakes(files, program, [feature]).ports, ROOT, 'dev');
    expect(report.problems.map((p) => p.message)).toEqual([
      "Rule high assumes the hits is at least 4 and at most 3, which no input can be, so no check of the rule can draw an input. Read back each rule's assumptions, and fix its Assumes: lines.",
    ]);
  });
});

describe('model calls at once', () => {
  /** The fake ports, with a model that takes a moment to answer and counts the calls it is in at once. */
  function counted(program = passing()): { readonly f: ReturnType<typeof fakes>; readonly mostAtOnce: (purposes: readonly string[]) => number; readonly ports: ReturnType<typeof fakes>['ports'] } {
    const f = fakes(projectFiles(), program);
    let running = 0;
    // For each call, its purpose and how many calls were running once it started, itself included.
    const starts: { readonly purpose: string; readonly running: number }[] = [];
    const ports = {
      ...f.ports,
      model: {
        ...f.ports.model,
        complete: async (request: Parameters<typeof f.ports.model.complete>[0]) => {
          running += 1;
          starts.push({ purpose: request.purpose, running });
          await Bun.sleep(15);
          try {
            return await f.ports.model.complete(request);
          } finally {
            running -= 1;
          }
        },
      },
    };
    const mostAtOnce = (purposes: readonly string[]): number => Math.max(0, ...starts.filter((s) => purposes.includes(s.purpose)).map((s) => s.running));
    return { f, mostAtOnce, ports };
  }

  test('the rule trees are asked for together, and so are the first drafts of the logic and the steps once the trees are in', async () => {
    const { f, mostAtOnce, ports } = counted();
    const { report } = await build(ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(mostAtOnce(['rule-tree'])).toBe(2);
    expect(mostAtOnce(['logic', 'steps'])).toBe(2);
    // The trees come before the units that read them, and every unit keeps its place in the report.
    expect(f.calls.slice(0, 2).map((c) => c.unit).sort()).toEqual(['never-negative', 'percent-off']);
    expect(f.calls.slice(2).map((c) => c.purpose).sort()).toEqual(['logic', 'steps']);
    expect(report.units.map((u) => `${u.kind} ${u.status}`)).toEqual(['rule-tree generated', 'rule-tree generated', 'logic generated', 'steps generated']);
  });

  test('a repair round rewrites its units together, after its lines are reported in order', async () => {
    const program = passing();
    program.diagnostics.unshift([
      { file: 'src/logic/apply-coupon.ts', line: 12, message: "Type 'string' is not assignable to type 'number'." },
      { file: 'test/steps/discounts.steps.ts', line: 3, message: "Cannot find name 'world'." },
    ]);
    const { f, mostAtOnce, ports } = counted(program);
    const { report } = await build(ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(report.rounds).toBe(2);
    const repairs = f.calls.slice(4);
    expect(repairs.map((c) => c.purpose).sort()).toEqual(['logic', 'steps']);
    expect(mostAtOnce(['logic', 'steps'])).toBe(2);
    const lines = f.progress.filter((line) => line.startsWith('  repair:'));
    expect(lines.map((line) => line.split(':')[1])).toEqual([' logic for applyCoupon', ' steps for features/discounts.feature']);
  });
});

describe('slots', () => {
  test('let at most the given number of calls run, and start the rest in the order they came', async () => {
    const slot = slots(2);
    let running = 0;
    let most = 0;
    const started: number[] = [];
    const results = await Promise.all([0, 1, 2, 3, 4].map((n) => slot(async () => {
      started.push(n);
      running += 1;
      most = Math.max(most, running);
      await Bun.sleep(5);
      running -= 1;
      return n * 10;
    })));
    expect(results).toEqual([0, 10, 20, 30, 40]);
    expect(most).toBe(2);
    expect(started).toEqual([0, 1, 2, 3, 4]);
  });

  test('a call that fails frees its slot for the next', async () => {
    const slot = slots(1);
    const failed = await slot(() => Promise.reject(new Error('boom'))).then(() => '', (error: unknown) => (error instanceof Error ? error.message : String(error)));
    expect(failed).toBe('boom');
    expect(await slot(() => Promise.resolve('next'))).toBe('next');
  });
});
