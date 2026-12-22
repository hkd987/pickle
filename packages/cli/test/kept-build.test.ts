import { afterAll, describe, expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CliIo } from '../src/index.ts';
import { runCli } from '../src/index.ts';
import { buildKey, keptBuildFile } from '../src/kept-build.ts';

const HELLO = join(import.meta.dir, '..', '..', '..', 'examples', 'hello');
const KEPT = /nothing this build reads has changed since the last one/u;

const made: string[] = [];
afterAll(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A copy of examples/hello with no build folder, so its first build runs in full. */
async function hello(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'pickle-kept-'));
  made.push(dir);
  await cp(HELLO, dir, { recursive: true, filter: (source) => !source.includes(join('.pickle', 'build')) });
  return dir;
}

interface Run {
  readonly exit: number;
  readonly out: string;
  readonly err: string;
}

async function build(dir: string, env: Readonly<Record<string, string>> = {}, mode: 'release' | 'dev' = 'release'): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    argv: ['build', ...(mode === 'release' ? ['--release'] : []), '--dir', dir],
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
    cwd: dir,
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
  };
  const exit = await runCli(io);
  return { exit, out: out.join(''), err: err.join('') };
}

describe('a kept build', () => {
  test('a build whose inputs are unchanged shows the last summary and says it did not run', async () => {
    const dir = await hello();
    const first = await build(dir);
    expect(first.exit).toBe(0);
    expect(first.err).not.toMatch(KEPT);
    expect(first.err).toContain('gates: round 1');
    const second = await build(dir);
    expect(second.exit).toBe(0);
    expect(second.out).toBe(first.out);
    expect(second.err).toMatch(KEPT);
    expect(second.err).not.toContain('gates:');
  }, 120_000);

  test('runs again once a file of the project, or a file it wrote, has changed', async () => {
    const dir = await hello();
    expect((await build(dir)).exit).toBe(0);
    // Any file in the project's folder counts, even one no build reads today.
    await writeFile(join(dir, 'notes.md'), 'A note.\n', 'utf8');
    const changedInput = await build(dir);
    expect(changedInput.exit).toBe(0);
    expect(changedInput.err).not.toMatch(KEPT);
    expect((await build(dir)).err).toMatch(KEPT);
    // A file the build wrote was removed: the build runs and writes it again.
    await rm(join(dir, '.pickle', 'build', 'report.json'));
    const changedOutput = await build(dir);
    expect(changedOutput.err).not.toMatch(KEPT);
    expect(await Bun.file(join(dir, '.pickle', 'build', 'report.json')).exists()).toBe(true);
  }, 120_000);

  test('runs again with PICKLE_ALWAYS_BUILD=1, or in a dev build, or after a cache entry was added', async () => {
    const dir = await hello();
    expect((await build(dir)).exit).toBe(0);
    expect((await build(dir, { PICKLE_ALWAYS_BUILD: '1' })).err).not.toMatch(KEPT);
    expect(await buildKey(dir, false, {})).not.toBe(await buildKey(dir, true, {}));
    const before = await buildKey(dir, true, {});
    await writeFile(join(dir, '.pickle', 'cache', 'logic', 'a-new-entry.json'), '{}\n', 'utf8');
    expect(await buildKey(dir, true, {})).not.toBe(before);
  }, 120_000);

  test('a build that failed is not kept', async () => {
    const dir = await hello();
    await writeFile(join(dir, 'shape.yaml'), 'not: [a shape\n', 'utf8');
    const first = await build(dir);
    expect(first.exit).toBe(1);
    const second = await build(dir);
    expect(second.exit).toBe(1);
    expect(second.err).not.toMatch(KEPT);
  }, 120_000);

  test('a dev build that asked a model is not kept', async () => {
    const dir = await hello();
    await rm(join(dir, '.pickle', 'cache', 'logic'), { recursive: true });
    const tools = await mkdtemp(join(tmpdir(), 'pickle-kept-model-'));
    made.push(tools);
    const model = join(tools, 'no-model.sh');
    await writeFile(model, '#!/bin/sh\necho "no model here" >&2\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
    const env = { PICKLE_MODEL_PROVIDER: 'claude-cli', PICKLE_CLAUDE_COMMAND: model };
    const first = await build(dir, env, 'dev');
    expect(first.err).toContain('model: logic for greet');
    expect(first.exit).toBe(1);
    expect(await Bun.file(keptBuildFile(dir)).exists()).toBe(false);
    expect((await build(dir, env, 'dev')).err).toContain('model: logic for greet');
  }, 120_000);

  test('a record that cannot be read, or cannot be written, means the build runs', async () => {
    const dir = await hello();
    expect((await build(dir)).exit).toBe(0);
    for (const damaged of ['not json', '"a summary"', '{ "key": 1 }']) {
      await writeFile(keptBuildFile(dir), damaged, 'utf8');
      const run = await build(dir);
      expect(run.exit).toBe(0);
      expect(run.err).not.toMatch(KEPT);
    }
    expect((await build(dir)).err).toMatch(KEPT);
    // A folder where the record goes: no record can be read or written, so every build runs.
    await rm(keptBuildFile(dir));
    await mkdir(keptBuildFile(dir));
    expect((await build(dir)).exit).toBe(0);
    expect((await build(dir)).err).not.toMatch(KEPT);
  }, 120_000);

  test('a project with proofs, or a folder that does not exist, is never kept', async () => {
    const dir = await hello();
    expect(await buildKey(dir, true, {})).toBeString();
    await writeFile(join(dir, 'leadline.json'), '{}\n', 'utf8');
    expect(await buildKey(dir, true, {})).toBeUndefined();
    expect(await buildKey(join(dir, 'missing'), true, {})).toBeUndefined();
  });

  test('the key covers the variables a build reads, and only whether an API key is set', async () => {
    const dir = await hello();
    const plain = await buildKey(dir, false, {});
    expect(await buildKey(dir, false, { PICKLE_MODEL_CALLS: '2' })).not.toBe(plain);
    expect(await buildKey(dir, false, { PICKLE_DATABASE_URL: 'postgres://elsewhere' })).toBe(plain);
    for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) {
      const set = await buildKey(dir, false, Object.fromEntries([[name, 'one']]));
      expect(set).toBe(await buildKey(dir, false, Object.fromEntries([[name, 'two']])));
      expect(set).not.toBe(plain);
    }
  });

  test('a copy of a built project in another folder runs in full', async () => {
    const dir = await hello();
    expect((await build(dir)).exit).toBe(0);
    const copy = await mkdtemp(join(tmpdir(), 'pickle-kept-copy-'));
    made.push(copy);
    await cp(dir, copy, { recursive: true });
    expect((await build(copy)).err).not.toMatch(KEPT);
  }, 120_000);
});
