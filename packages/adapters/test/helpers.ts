import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Result } from '@pickle/core';
import type { ModelPurpose, ModelRequest } from '@pickle/ports';

/** The monorepo's root folder. */
export const REPO = join(import.meta.dir, '..', '..', '..');

/** The testkit entry the test runner's harness imports. */
export const TESTKIT = join(REPO, 'packages', 'testkit', 'src', 'index.ts');

/** Temporary folders made by one test file, removed together when it ends. */
export function tempDirs(): { make(): Promise<string>; cleanup(): Promise<void> } {
  const made: string[] = [];
  return {
    async make() {
      const dir = await mkdtemp(join(tmpdir(), 'pickle-adapters-'));
      made.push(dir);
      return dir;
    },
    async cleanup() {
      await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
    },
  };
}

/** Writes an executable Bun script, for use as a fake command. */
export async function fakeCommand(dir: string, name: string, body: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, `#!${process.execPath}\n${body}\n`, 'utf8');
  await chmod(path, 0o755);
  return path;
}

export function valueOf<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected a value, got the error ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

export function errorOf<T, E>(result: Result<T, E>): E {
  if (result.ok) {
    throw new Error(`Expected an error, got the value ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

/** The message of the error a promise rejects with; fails when it resolves. */
export async function rejection(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('Expected the promise to reject, but it resolved.');
}

export function modelRequest(purpose: ModelPurpose = 'logic', unit = 'checkout'): ModelRequest {
  return { purpose, unit, model: 'claude-test', prompt: { system: 'SYSTEM PROMPT', user: 'USER PROMPT' } };
}
