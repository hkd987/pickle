import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localFiles } from '../src/index.ts';
import { rejection, tempDirs } from './helpers.ts';

const temp = tempDirs();
const fs = localFiles();
let root = '';

beforeAll(async () => {
  root = await temp.make();
});

afterAll(() => temp.cleanup());

describe('localFiles reading and writing', () => {
  test('reads nothing from a missing file or a folder', async () => {
    expect(await fs.readText(join(root, 'missing.txt'))).toBeUndefined();
    expect(await fs.readText(root)).toBeUndefined();
  });

  test('writes text, creating the folders on the way, and reads it back', async () => {
    const path = join(root, 'deep', 'er', 'note.txt');
    await fs.writeText(path, 'héllo\n');
    expect(await fs.readText(path)).toBe('héllo\n');
    expect(await readFile(path, 'utf8')).toBe('héllo\n');
    await fs.writeText(path, 'replaced');
    expect(await fs.readText(path)).toBe('replaced');
  });

  test('tells whether a file or folder exists', async () => {
    await fs.writeText(join(root, 'here.txt'), 'x');
    expect(await fs.exists(join(root, 'here.txt'))).toBe(true);
    expect(await fs.exists(root)).toBe(true);
    expect(await fs.exists(join(root, 'not-here.txt'))).toBe(false);
  });
});

describe('localFiles.glob', () => {
  test('lists matching files relative to the folder, sorted, with forward slashes', async () => {
    const dir = join(root, 'project');
    await fs.writeText(join(dir, 'features', 'z.feature'), '');
    await fs.writeText(join(dir, 'features', 'a.feature'), '');
    await fs.writeText(join(dir, 'features', 'sub', 'b.feature'), '');
    await fs.writeText(join(dir, 'features', 'notes.txt'), '');
    await mkdir(join(dir, 'features', 'empty.feature'), { recursive: true });
    expect(await fs.glob(dir, 'features/**/*.feature')).toEqual(['features/a.feature', 'features/sub/b.feature', 'features/z.feature']);
    expect(await fs.glob(dir, '**/*.yaml')).toEqual([]);
  });

  test('finds nothing under a missing folder or a file', async () => {
    expect(await fs.glob(join(root, 'nowhere'), '**/*')).toEqual([]);
    await fs.writeText(join(root, 'plain.txt'), 'x');
    expect(await fs.glob(join(root, 'plain.txt'), '**/*')).toEqual([]);
  });
});

describe('localFiles.removeOwned', () => {
  test('refuses anything that is not strictly inside a .pickle folder', async () => {
    const outside = join(root, 'keep');
    await mkdir(outside, { recursive: true });
    expect(await rejection(fs.removeOwned(outside))).toContain('Refusing to remove');
    expect(await fs.exists(outside)).toBe(true);
    expect(await rejection(fs.removeOwned('/tmp/x'))).toBe('Refusing to remove /tmp/x: the compiler only removes its build folders inside .pickle.');
  });

  test('refuses the .pickle folder itself', async () => {
    const pickle = join(root, 'proj-a', '.pickle');
    await mkdir(pickle, { recursive: true });
    expect(await rejection(fs.removeOwned(pickle))).toContain('Refusing to remove');
    expect(await rejection(fs.removeOwned(`${pickle}/`))).toContain('Refusing to remove');
    expect(await fs.exists(pickle)).toBe(true);
  });

  test('refuses the model cache and anything in it, however the path is spelled', async () => {
    const cache = join(root, 'proj-b', '.pickle', 'cache');
    await fs.writeText(join(cache, 'logic', 'entry.json'), '{}');
    expect(await rejection(fs.removeOwned(cache))).toContain('Refusing to remove');
    expect(await rejection(fs.removeOwned(join(cache, 'logic')))).toContain('Refusing to remove');
    expect(await rejection(fs.removeOwned(`${root}/proj-b/.pickle/build/../cache`))).toContain(`Refusing to remove ${cache}:`);
    expect(await fs.exists(join(cache, 'logic', 'entry.json'))).toBe(true);
  });

  test('removes a build folder inside .pickle and leaves its siblings', async () => {
    const pickle = join(root, 'proj-c', '.pickle');
    await fs.writeText(join(pickle, 'build', 'app', 'src', 'main.ts'), 'export {};\n');
    await fs.writeText(join(pickle, 'cache', 'kept.json'), '{}');
    await writeFile(join(pickle, 'state.json'), '{}');
    await fs.removeOwned(join(pickle, 'build'));
    expect(await fs.exists(join(pickle, 'build'))).toBe(false);
    expect(await fs.exists(join(pickle, 'cache', 'kept.json'))).toBe(true);
    expect(await fs.exists(join(pickle, 'state.json'))).toBe(true);
  });

  test('accepts a build folder that does not exist yet', async () => {
    const missing = join(root, 'proj-d', '.pickle', 'build');
    await fs.removeOwned(missing);
    expect(await fs.exists(missing)).toBe(false);
  });
});
