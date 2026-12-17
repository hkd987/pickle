import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { typescriptChecker } from '../src/index.ts';
import { REPO, tempDirs } from './helpers.ts';

const temp = tempDirs();
const checker = typescriptChecker({ typeRoots: [join(REPO, 'node_modules', '@types')] });
let root = '';

const TSCONFIG = {
  compilerOptions: {
    target: 'es2023',
    lib: ['es2023'],
    strict: true,
    noEmit: true,
    module: 'preserve',
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    types: [],
  },
  include: ['src/**/*.ts'],
};

/** An app folder with a tsconfig.json and the given source files. */
async function app(name: string, files: Readonly<Record<string, string>>, tsconfig: unknown = TSCONFIG): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'tsconfig.json'), JSON.stringify(tsconfig), 'utf8');
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), content, 'utf8');
  }
  return dir;
}

beforeAll(async () => {
  root = await temp.make();
});

afterAll(() => temp.cleanup());

describe('typescriptChecker.typeCheck', () => {
  test('finds nothing in a well-typed app', async () => {
    const dir = await app('clean', {
      'src/types/index.ts': 'export interface TotalInput { readonly amount: number }\nexport interface TotalOutput { readonly total: number }\n',
      'src/logic/total.ts': "import type { TotalInput, TotalOutput } from '../types/index.ts';\n\nexport function total(input: TotalInput): TotalOutput {\n  return { total: input.amount };\n}\n",
    });
    expect(await checker.typeCheck(dir)).toEqual([]);
  }, 30_000);

  test('reports a type error with the file relative to the app and its line', async () => {
    const dir = await app('broken', {
      'src/logic/total.ts': 'export const amount: number = 1;\n\nexport const label: string = amount;\n',
    });
    expect(await checker.typeCheck(dir)).toEqual([{ file: 'src/logic/total.ts', line: 3, message: "Type 'number' is not assignable to type 'string'." }]);
  }, 30_000);

  test('flattens chained messages into one text', async () => {
    const dir = await app('chained', {
      'src/a.ts': 'interface Box { readonly inner: { readonly n: number } }\nexport const box: Box = { inner: { n: "one" } };\n',
    });
    const [first] = await checker.typeCheck(dir);
    expect(first?.file).toBe('src/a.ts');
    expect(first?.line).toBe(2);
    expect(first?.message).toContain("Type 'string' is not assignable to type 'number'.");
  }, 30_000);

  test('resolves type packages from the given type roots', async () => {
    const dir = await app('with-bun', { 'src/main.ts': 'export const version: string = Bun.version;\n' }, {
      ...TSCONFIG,
      compilerOptions: { ...TSCONFIG.compilerOptions, types: ['bun'] },
    });
    expect(await checker.typeCheck(dir)).toEqual([]);
    const without = typescriptChecker({ typeRoots: [join(root, 'no-types-here')] });
    const found = await without.typeCheck(dir);
    expect(found.length).toBeGreaterThan(0);
  }, 30_000);

  test('reports a missing tsconfig.json', async () => {
    const dir = join(root, 'no-config');
    await mkdir(dir, { recursive: true });
    const [only, ...rest] = await checker.typeCheck(dir);
    expect(rest).toEqual([]);
    expect(only?.file).toBe('tsconfig.json');
    expect(only?.line).toBe(1);
    expect(only?.message).toContain('tsconfig.json');
  });

  test('reports a tsconfig.json that is not valid JSON', async () => {
    const dir = join(root, 'bad-config');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "strict": true, ', 'utf8');
    const found = await checker.typeCheck(dir);
    expect(found).toHaveLength(1);
    expect(found[0]?.file).toBe('tsconfig.json');
    expect(found[0]?.line).toBe(1);
  });

  test('reports problems that belong to no file as the project at line 0', async () => {
    const dir = await app('project-level', {}, { compilerOptions: { noEmit: true, notAnOption: true }, include: ['src/**/*.ts'] });
    const found = await checker.typeCheck(dir);
    expect(found.every((d) => d.file === '(project)' && d.line === 0)).toBe(true);
    expect(found.some((d) => d.message.includes("Unknown compiler option 'notAnOption'"))).toBe(true);
    expect(found.some((d) => d.message.includes('No inputs were found'))).toBe(true);
  });
});
