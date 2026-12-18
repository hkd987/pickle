import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { folderLibrary } from '../src/index.ts';
import { REPO, tempDirs } from './helpers.ts';

const temp = tempDirs();
let root = '';

async function tree(dir: string, files: Readonly<Record<string, string>>): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content, 'utf8');
  }
  return dir;
}

beforeAll(async () => {
  root = await temp.make();
});

afterAll(() => temp.cleanup());

describe('folderLibrary', () => {
  test('reads every TypeScript source of the runtime, sorted, without tests or other files', async () => {
    const runtimeDir = await tree(join(root, 'runtime'), {
      'json.ts': 'export const json = 1;\n',
      'index.ts': "export * from './json.ts';\n",
      'http/routes.ts': 'export const routes = [];\n',
      'json.test.ts': 'test file\n',
      'README.md': '# runtime\n',
    });
    const runtime = await folderLibrary({ runtimeDir, profiles: {}, uiDir: join(root, 'no-ui') }).runtime();
    expect([...runtime.keys()]).toEqual(['http/routes.ts', 'index.ts', 'json.ts']);
    expect(runtime.get('index.ts')).toBe("export * from './json.ts';\n");
    expect(runtime.get('http/routes.ts')).toBe('export const routes = [];\n');
  });

  test('gives an empty runtime when its folder is missing', async () => {
    const runtime = await folderLibrary({ runtimeDir: join(root, 'no-runtime'), profiles: {}, uiDir: join(root, 'no-ui') }).runtime();
    expect(runtime.size).toBe(0);
  });

  test('reads a named profile, and nothing for an unknown name or a missing folder', async () => {
    const profileDir = await tree(join(root, 'profile'), { 'index.ts': 'export const profile = 1;\n', 'store.ts': 'export {};\n' });
    const library = folderLibrary({ runtimeDir: join(root, 'runtime'), profiles: { 'bun-service': profileDir, gone: join(root, 'gone') }, uiDir: join(root, 'no-ui') });
    const profile = await library.profile('bun-service');
    expect(profile === undefined ? [] : [...profile.keys()]).toEqual(['index.ts', 'store.ts']);
    expect(profile?.get('index.ts')).toBe('export const profile = 1;\n');
    expect(await library.profile('lambda')).toBeUndefined();
    expect(await library.profile('gone')).toBeUndefined();
  });

  test('reads the real runtime and default profile of this repository', async () => {
    const library = folderLibrary({
      runtimeDir: join(REPO, 'packages', 'runtime', 'src'),
      profiles: { 'bun-service': join(REPO, 'packages', 'profile-bun-service', 'src') },
      uiDir: join(REPO, 'packages', 'ui', 'src'),
    });
    const runtime = await library.runtime();
    expect(runtime.has('index.ts')).toBe(true);
    expect(runtime.has('testing.ts')).toBe(true);
    expect([...runtime.keys()].some((name) => name.endsWith('.test.ts'))).toBe(false);
    expect((await library.profile('bun-service'))?.has('index.ts')).toBe(true);
    const ui = await library.ui();
    expect(ui.has('index.ts')).toBe(true);
    expect(ui.has('plain.ts')).toBe(true);
    expect([...ui.keys()].some((name) => name.endsWith('.test.ts'))).toBe(false);
  });

  test('reads the UI library a service draws its screens with, and gives none when its folder is missing', async () => {
    const uiDir = await tree(join(root, 'ui'), { 'index.ts': "export * from './plain.ts';\n", 'plain.ts': 'export const plain = 1;\n', 'plain.test.ts': 'test file\n' });
    const ui = await folderLibrary({ runtimeDir: join(root, 'no-runtime'), profiles: {}, uiDir }).ui();
    expect([...ui.keys()]).toEqual(['index.ts', 'plain.ts']);
    expect(ui.get('plain.ts')).toBe('export const plain = 1;\n');
    expect((await folderLibrary({ runtimeDir: join(root, 'no-runtime'), profiles: {}, uiDir: join(root, 'no-ui') }).ui()).size).toBe(0);
  });
});
