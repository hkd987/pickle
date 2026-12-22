// Accepted code survives a change of model, and a person can still ask for chosen pieces to be
// written again (docs/adr/0024-the-model-is-not-in-the-key.md). Each test follows on from the one before.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Greeter } from './greeter.ts';
import { greeter, SHAPE } from './greeter.ts';

const TREE = 'rule-trees/greeting-names-the-caller';
const LOGIC = 'logic/greet';
const STEPS = 'steps/greetings';
const PIECES = [TREE, LOGIC, STEPS];

let app: Greeter;
const entries = (): Promise<readonly string[]> => Promise.all(PIECES.map((piece) => app.entry(piece)));
const writers = (): Promise<readonly unknown[]> => Promise.all(PIECES.map((piece) => app.writer(piece)));
const statuses = async (): Promise<readonly string[]> => (await app.units()).map((unit) => unit.status);

beforeAll(async () => {
  app = await greeter();
  const built = await app.pickle(['build', '--dir', 'greeter']);
  expect(built.out).toContain('build verified');
}, 120_000);

afterAll(() => app.cleanup());

describe('changing the model', () => {
  test('keeps every piece the last model wrote, asks nothing, and changes no entry', async () => {
    const before = await entries();
    await app.uses('second-model');
    app.asked.length = 0;
    const dev = await app.pickle(['build', '--dir', 'greeter']);
    expect(dev.out).toContain('build verified');
    expect(app.asked).toEqual([]);
    expect(await statuses()).toEqual(['reused', 'reused', 'reused']);
    expect(await entries()).toEqual(before);
    expect((await app.pickle(['build', '--release', '--dir', 'greeter'])).exit).toBe(0);
  }, 120_000);

  // A carried entry once named the model the settings named, whoever wrote the body. With the model
  // out of the key that would call one model's code another's.
  test('a body carried forward still names the model that wrote it', async () => {
    await writeFile(join(app.project, 'shape.yaml'), `${SHAPE}\npublic: [greet]\n`);
    expect((await app.pickle(['build', '--dir', 'greeter'])).out).toContain('build verified');
    expect(app.asked).toEqual([]);
    expect(await statuses()).toEqual(['reused', 'carried', 'carried']);
    expect(await writers()).toEqual(['first-model', 'first-model', 'first-model']);
  }, 120_000);
});

describe('pickle build --rewrite', () => {
  test('asks the current model for the pieces it names, and for nothing else', async () => {
    app.asked.length = 0;
    const [tree, , steps] = await entries();
    const built = await app.pickle(['build', '--rewrite', LOGIC, '--dir', 'greeter']);
    expect(built.out).toContain('build verified');
    expect(app.asked).toEqual(['second-model: logic greet']);
    expect(await statuses()).toEqual(['reused', 'generated', 'reused']);
    expect(await writers()).toEqual(['first-model', 'second-model', 'first-model']);
    expect([await app.entry(TREE), await app.entry(STEPS)]).toEqual([tree ?? '', steps ?? '']);
    expect((await app.pickle(['build', '--release', '--dir', 'greeter'])).exit).toBe(0);
  }, 120_000);

  test('keeps the old entry when the new piece fails the gates, so a release still builds', async () => {
    const before = await entries();
    app.answers.set('logic', '```ts\nexport function greet(input: GreetInput): GreetOutput {\n  return { message: "Bye, " + input.name };\n}\n```\n');
    const failed = await app.pickle(['build', '--rewrite', LOGIC, '--dir', 'greeter']);
    expect(failed.exit).toBe(1);
    expect(await entries()).toEqual(before);
    app.answers.clear();
    expect((await app.pickle(['build', '--release', '--dir', 'greeter'])).exit).toBe(0);
  }, 120_000);

  test('refuses a piece the cache does not hold, and a release build, before asking anything', async () => {
    app.asked.length = 0;
    const unknown = await app.pickle(['build', '--rewrite', 'logic/greeting', '--dir', 'greeter']);
    expect(unknown).toEqual({ exit: 2, out: 'pickle build: the cache holds no "logic/greeting" to rewrite: name a piece by its file in .pickle/cache, such as logic/double\n' });
    const release = await app.pickle(['build', '--release', '--rewrite', LOGIC, '--dir', 'greeter']);
    expect(release).toEqual({ exit: 2, out: 'pickle build: a release build asks no model, so it cannot rewrite anything\n' });
    expect(app.asked).toEqual([]);
  }, 120_000);
});
