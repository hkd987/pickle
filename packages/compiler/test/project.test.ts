import { describe, expect, test } from 'bun:test';
import { build, loadProject } from '../src/index.ts';
import { fakes, FEATURE, passing, projectFiles, ROOT, sealed, SHAPE } from './fakes.ts';

const problemCodes = async (files: Map<string, string>): Promise<readonly string[]> => (await loadProject(ROOT, fakes(files).ports)).problems.map((p) => p.code);

describe('loading a project', () => {
  test('loads the pilot', async () => {
    const loaded = await loadProject(ROOT, fakes().ports);
    expect(loaded.problems).toEqual([]);
    expect(loaded.project?.rules.map((r) => r.id)).toEqual(['never-negative', 'percent-off']);
    expect(loaded.project?.shapeSource).toBe(SHAPE);
  });

  test('explains what is missing or malformed', async () => {
    expect(await problemCodes(new Map())).toEqual(['no-config']);
    const files = (change: (m: Map<string, string>) => void): Map<string, string> => {
      const m = projectFiles();
      change(m);
      return m;
    };
    expect(await problemCodes(files((m) => m.set(`${ROOT}/pickle.json`, '{oops')))).toEqual(['bad-config']);
    expect(await problemCodes(files((m) => m.set(`${ROOT}/pickle.json`, '{"schemaVersion": 3}')))).toContain('bad-config');
    expect(await problemCodes(files((m) => m.delete(`${ROOT}/shape.yaml`)))).toContain('no-shape');
    expect(await problemCodes(files((m) => m.set(`${ROOT}/shape.yaml`, '{bad yaml')))).toContain('bad-shape');
    expect(await problemCodes(files((m) => m.set(`${ROOT}/shape.yaml`, '{"entities": {"cart": {"total": "money"}}}')))).toContain('bad-name');
    expect(await problemCodes(files((m) => m.delete(`${ROOT}/features/discounts.feature`)))).toContain('no-features');
    expect(await problemCodes(files((m) => m.set(`${ROOT}/features/discounts.feature`, 'SYNTAX ERROR')))).toContain('gherkin-syntax');
  });

  test("a rule's step whose white space the model would not see is a warning", async () => {
    const rule = FEATURE.rules[0];
    if (rule === undefined) {
      throw new Error('fixture');
    }
    const steps = [
      { keyword: 'When ', text: 'the cells [] are written as a row', line: 8 },
      { keyword: 'Then ', text: 'the row is "|  |"', line: 9 },
    ];
    const loose = { name: 'outside the rules', line: 20, tags: [], steps: [{ keyword: 'Then ', text: 'a  loose step', line: 21 }] };
    const feature = { ...FEATURE, rules: [{ ...rule, scenarios: [{ name: 'no cells', line: 7, tags: [], steps }] }], scenarios: [loose] };
    const loaded = await loadProject(ROOT, fakes(projectFiles(), passing(), [feature]).ports);
    expect(loaded.problems.filter((p) => p.code === 'folded-step')).toEqual([
      {
        severity: 'warning',
        code: 'folded-step',
        message: 'Step "the row is "|  |"" is shown to the model as "the row is "| |"", with its white space folded. Write a value whose white space matters in a doc string.',
        location: { file: 'features/discounts.feature', line: 9 },
      },
    ]);
  });

  test('a build that cannot load reports why and builds nothing', async () => {
    const { report, files } = await build(fakes(new Map()).ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.problems.map((p) => p.code)).toEqual(['no-config']);
    expect(files).toEqual([]);
  });
});

describe('profiles', () => {
  test('an unknown built-in profile stops the build', async () => {
    const f = fakes(projectFiles({ schemaVersion: 1, name: 'cart-discounts', profile: { source: 'builtin:lambda' } }));
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems.map((p) => p.message)).toContain('There is no built-in profile named "lambda".');
  });

  test('a profile folder in the repository is copied into the build', async () => {
    const files = projectFiles({ schemaVersion: 1, name: 'cart-discounts', profile: { source: 'path:profiles/acme' } });
    files.set(`${ROOT}/profiles/acme/index.ts`, 'export const acme = 1;\n');
    files.set(`${ROOT}/profiles/acme/index.test.ts`, 'test\n');
    const f = fakes(files);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(f.files.get(`${ROOT}/.pickle/build/app/lib/profile/index.ts`)).toBe('export const acme = 1;\n');
    expect(f.files.has(`${ROOT}/.pickle/build/app/lib/profile/index.test.ts`)).toBe(false);
  });

  test('an empty profile folder stops the build', async () => {
    const f = fakes(projectFiles({ schemaVersion: 1, name: 'cart-discounts', profile: { source: 'path:profiles/none' } }));
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.problems.map((p) => p.code)).toContain('no-profile');
  });
});

describe('what the compiler cannot decide alone', () => {
  test('an ambiguous rule becomes a question and nothing is generated for it', async () => {
    const program = passing();
    program.replies.set('rule-tree:percent-off', ['```json\n{"operation": "applyCoupon", "assumes": [], "ambiguities": ["Is the new total rounded up or down?"]}\n```']);
    const f = fakes(projectFiles(), program);
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.questions).toEqual([{ rule: 'percent-off', question: 'Is the new total rounded up or down?' }]);
    expect(f.calls.map((c) => c.purpose)).toEqual(['rule-tree', 'rule-tree']);
  });

  test('an operation no rule talks about is a gap in the spec', async () => {
    const files = projectFiles();
    files.set(
      `${ROOT}/shape.yaml`,
      JSON.stringify({ ...(JSON.parse(SHAPE) as object), operations: { applyCoupon: { on: 'Cart', input: { percent: 'int' }, changes: ['total'] }, refund: { on: 'Cart', changes: ['total'] } } }),
    );
    const { report } = await build(fakes(files).ports, ROOT, 'dev');
    expect(report.problems.map((p) => p.code)).toEqual(['operation-without-rule']);
    expect(report.problems[0]?.message).toContain('Operation refund has no rule');
  });

  test('a model that cannot be reached fails the units that need it', async () => {
    const program = passing();
    program.replies.delete('logic:applyCoupon');
    program.replies.delete('steps:features/discounts.feature');
    const { report } = await build(fakes(projectFiles(), program).ports, ROOT, 'dev');
    expect(report.ok).toBe(false);
    expect(report.failures.some((f) => f.includes('logic applyCoupon'))).toBe(true);
  });

  test('stored counterexamples are dropped when the operation changes', async () => {
    const files = projectFiles();
    files.set(`${ROOT}/.pickle/cache/examples/never-negative.json`, sealed({ rule: 'never-negative', signature: 'old', examples: [{ percent: 1 }] }));
    const f = fakes(files);
    await build(f.ports, ROOT, 'dev');
    expect(f.files.get(`${ROOT}/.pickle/build/app/test/checks/never-negative.check.ts`)).toContain('examples: [],');
  });

  test('a feature without scenarios needs no steps', async () => {
    const quiet = { ...FEATURE, rules: FEATURE.rules.map((r) => ({ ...r, scenarios: [] })) };
    const f = fakes(projectFiles(), passing(), [quiet]);
    await build(f.ports, ROOT, 'dev');
    expect(f.calls.some((c) => c.purpose === 'steps')).toBe(false);
  });
});

describe("a project's own adapters (docs/adr/0008-adapters-a-project-plugs-in.md)", () => {
  const LOGGER = "export function logger() {\n  return { info: () => {}, warn: () => {}, error: () => {} };\n}\n";

  function withAdapters(adapters: readonly string[] | undefined, modules: Readonly<Record<string, string>>): Map<string, string> {
    const files = projectFiles({ schemaVersion: 1, name: 'cart-discounts', build: { repairRetries: 2 }, ...(adapters === undefined ? {} : { adapters: [...adapters] }) });
    for (const [path, content] of Object.entries(modules)) {
      files.set(`${ROOT}/adapters/${path}`, content);
    }
    return files;
  }

  test('pickle.json naming a port loads every file of the adapters folder, by its path in it', async () => {
    const loaded = await loadProject(ROOT, fakes(withAdapters(['logger'], { 'logger.ts': LOGGER, 'lib/fields.ts': 'export const service = "shop";\n' })).ports);
    expect(loaded.problems).toEqual([]);
    expect(loaded.project?.adapters).toEqual([
      { path: 'lib/fields.ts', content: 'export const service = "shop";\n' },
      { path: 'logger.ts', content: LOGGER },
    ]);
  });

  test('a port named without its module is refused, each one', async () => {
    const loaded = await loadProject(ROOT, fakes(withAdapters(['logger', 'auth', 'secrets'], { 'logger.ts': LOGGER })).ports);
    expect(loaded.project).toBeUndefined();
    expect(loaded.problems.map((p) => [p.code, p.message])).toEqual([
      ['no-adapter', 'pickle.json says the project binds auth itself, but adapters/auth.ts is missing.'],
      ['no-adapter', 'pickle.json says the project binds secrets itself, but adapters/secrets.ts is missing.'],
    ]);
  });

  test('without adapters in pickle.json, the folder is neither read nor copied', async () => {
    for (const adapters of [undefined, []]) {
      const loaded = await loadProject(ROOT, fakes(withAdapters(adapters, { 'logger.ts': LOGGER })).ports);
      expect(loaded.problems).toEqual([]);
      expect(loaded.project?.adapters).toEqual([]);
    }
  });

  test("the build copies the folder into the app's src/adapters, and its main file hands the port to the profile", async () => {
    const f = fakes(withAdapters(['logger'], { 'logger.ts': LOGGER, 'lib/fields.ts': 'x\n' }));
    const { report } = await build(f.ports, ROOT, 'dev');
    expect(report.ok).toBe(true);
    expect(f.files.get(`${ROOT}/.pickle/build/app/src/adapters/logger.ts`)).toBe(LOGGER);
    expect(f.files.get(`${ROOT}/.pickle/build/app/src/adapters/lib/fields.ts`)).toBe('x\n');
    const main = f.files.get(`${ROOT}/.pickle/build/app/src/main.ts`) ?? '';
    expect(main).toContain("import { logger } from './adapters/logger.ts';");
    expect(main).toContain('  own: { logger },');
  });
});
