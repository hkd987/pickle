// A dev build carries a body forward when only what it reads changed, and a release build never
// does (docs/adr/0011-carrying-bodies-forward.md). The model here is a script: it answers once, and
// after the shape changes it refuses every request.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Greeter } from './greeter.ts';
import { greeter, SHAPE } from './greeter.ts';

let app: Greeter;

beforeAll(async () => {
  app = await greeter();
});

afterAll(() => app.cleanup());

describe('carrying a body forward', () => {
  test('a dev build asks the model for each unit once, and a release build then reuses them', async () => {
    const dev = await app.pickle(['build', '--dir', 'greeter']);
    expect(dev.out).toContain('build verified');
    expect(app.asked).toEqual(['first-model: rule-tree greeting-names-the-caller', 'first-model: logic greet', 'first-model: steps features/greetings.feature']);
    expect(await app.units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'generated' },
      { kind: 'logic', name: 'greet', status: 'generated' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'generated' },
    ]);
    expect((await app.pickle(['build', '--release', '--dir', 'greeter'])).exit).toBe(0);
  }, 120_000);

  test('after a change to what greet reads, a release build fails, since the cache has nothing under the new key', async () => {
    await writeFile(join(app.project, 'shape.yaml'), `${SHAPE}\npublic: [greet]\n`);
    app.on = false;
    app.asked.length = 0;
    const release = await app.pickle(['build', '--release', '--dir', 'greeter']);
    expect(release.exit).toBe(1);
    expect(app.asked).toEqual([]);
    expect((await app.units()).find((unit) => unit.kind === 'logic')?.status).toBe('failed');
  }, 120_000);

  test('a dev build carries the body forward, asks the model nothing, and saves it under the new key', async () => {
    const dev = await app.pickle(['build', '--dir', 'greeter']);
    expect(dev.out).toContain('build verified');
    expect(app.asked).toEqual([]);
    expect(await app.units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'reused' },
      { kind: 'logic', name: 'greet', status: 'carried' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'carried' },
    ]);
    const release = await app.pickle(['build', '--release', '--dir', 'greeter']);
    expect(release.exit).toBe(0);
    expect(await app.units()).toEqual([
      { kind: 'rule-tree', name: 'greeting-names-the-caller', status: 'reused' },
      { kind: 'logic', name: 'greet', status: 'reused' },
      { kind: 'steps', name: 'features/greetings.feature', status: 'reused' },
    ]);
  }, 120_000);
});
