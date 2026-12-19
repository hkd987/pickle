// Every example passes `pickle check` with nothing to warn about. A warning that stays in an example
// is one every reader copies: team-tracker kept two rule trees in its cache for rules it had
// renamed, and only a check of the cache's leftovers found them.
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pickle, REPO } from '../src/index.ts';

// Each folder of examples with a pickle.json; legacy-lending is the hand-written old service.
const examples = (await readdir(join(REPO, 'examples'), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && existsSync(join(REPO, 'examples', entry.name, 'pickle.json')))
  .map((entry) => entry.name)
  .sort();

describe('pickle check on every example', () => {
  test('finds the examples', () => {
    expect(examples).toContain('pilot');
    expect(examples).toContain('team-tracker');
  });

  for (const name of examples) {
    test(`${name} checks with no problem and no warning`, async () => {
      const run = await pickle(['check', '--dir', join(REPO, 'examples', name)]);
      expect({ code: run.code, err: run.err, warnings: run.out.split('\n').filter((line) => line.startsWith('warning:')) }).toEqual({ code: 0, err: '', warnings: [] });
      expect(run.out).toContain('check passed');
    }, 30_000);
  }
});
