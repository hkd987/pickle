// The model of a dev build: which API it comes from, what it cost, and that changing it does not
// throw accepted code away. The APIs here are a local server that answers with hello's own committed
// pieces, so nothing leaves the machine and the build is the same each time.
import { afterAll, describe, expect, test } from 'bun:test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO, checkout, pickle, scratch, tree, treeDifferences } from '../src/index.ts';

const HELLO = join(REPO, 'examples', 'hello');
const TODO = join(REPO, 'examples', 'todo');

const root = await scratch();
afterAll(() => root.cleanup());

async function entry(piece: string): Promise<Readonly<Record<string, unknown>>> {
  return JSON.parse(await readFile(join(HELLO, '.pickle', 'cache', `${piece}.json`), 'utf8')) as Record<string, unknown>;
}

/** The report's fields a person reads to see what a build asked and paid. */
async function report(dir: string): Promise<{ readonly ok: boolean; readonly modelCalls: number; readonly costMicroUsd: number }> {
  return JSON.parse(await readFile(join(dir, '.pickle', 'build', 'report.json'), 'utf8')) as Awaited<ReturnType<typeof report>>;
}

/** Sets the model a project's builds name. */
async function useModel(dir: string, model: string): Promise<void> {
  const path = join(dir, 'pickle.json');
  const settings = JSON.parse(await readFile(path, 'utf8')) as { readonly build?: object };
  await writeFile(path, JSON.stringify({ ...settings, build: { ...settings.build, model, testModel: model } }));
}

const usage = { prompt_tokens: 10_000, completion_tokens: 1_000, total_tokens: 11_000, prompt_tokens_details: { cached_tokens: 4_000 } };

test('hello builds from an empty cache through an OpenAI-style API, and the report says what it cost', async () => {
  const [greeting, logic, steps] = await Promise.all([entry('rule-trees/greeting-names-the-visitor'), entry('logic/greet'), entry('steps/greetings')]);
  const answers = [
    { asks: /restate|claim/iu, text: `\`\`\`json\n${JSON.stringify(greeting['tree'])}\n\`\`\`` },
    { asks: /You write the body/u, text: `\`\`\`ts\nexport function greet(input: GreetInput): GreetOutput {\n  ${String(logic['body'])}\n}\n\`\`\`` },
    { asks: /step/iu, text: `\`\`\`ts\n${String(steps['source'])}\n\`\`\`` },
  ];
  const asked: string[] = [];
  using api = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { readonly model: string; readonly messages: readonly { readonly content: string }[] };
      const system = body.messages[0]?.content ?? '';
      const answer = answers.find((each) => each.asks.test(system));
      asked.push(`${body.model} ${String(request.headers.get('authorization'))}`);
      const chunk = (fields: object): string => `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: body.model, ...fields })}\n\n`;
      return new Response(
        chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: answer?.text ?? '' }, finish_reason: 'stop' }] }) + chunk({ choices: [], usage }) + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  const dir = await checkout(HELLO, join(root.dir, 'hello'));
  await rm(join(dir, '.pickle', 'cache'), { recursive: true });
  await useModel(dir, 'glimmer');
  const env = { PICKLE_MODEL_PROVIDER: 'openai', OPENAI_BASE_URL: `${api.url.origin}/v1`, OPENAI_API_KEY: 'a-key', PICKLE_MODEL_PRICES: '{"glimmer": {"input": 0.5, "cachedInput": 0.05, "output": 2}}' };
  const built = await pickle(['build', '--dir', dir], env);
  expect(`${built.out}${built.err}`).toContain('build verified');
  expect(asked).toEqual(Array.from({ length: 3 }, () => 'glimmer Bearer a-key'));
  // Each call: 6,000 tokens at $0.50 a million, 4,000 at $0.05 and 1,000 at $2, so $0.0052.
  expect(await report(dir)).toMatchObject({ ok: true, modelCalls: 3, costMicroUsd: 15_600 });
  expect(built.out).toContain('model calls 3 ($0.0156)');
  const release = await pickle(['build', '--release', '--dir', dir], { PICKLE_MODEL_PROVIDER: 'none' });
  expect(release.out).toContain('build verified');
}, 180_000);

describe('changing the model of a project that has been built', () => {
  // The model was part of every key, so naming another one asked it to write the whole app again.
  test('asks no model, and writes the same app', async () => {
    const [kept, moved] = await Promise.all([checkout(TODO, join(root.dir, 'kept')), checkout(TODO, join(root.dir, 'moved'))]);
    await useModel(moved, 'glimmer');
    const builds = await Promise.all([kept, moved].map((dir) => pickle(['build', '--dir', dir], { PICKLE_MODEL_PROVIDER: 'none' })));
    expect(builds.map((built) => built.out.trim().split('\n').at(-1))).toEqual(['build verified', 'build verified']);
    expect(await report(moved)).toMatchObject({ ok: true, modelCalls: 0 });
    const [before, after] = await Promise.all([kept, moved].map((dir) => tree(join(dir, '.pickle', 'build', 'app'))));
    expect(before?.size).toBeGreaterThan(20);
    expect(treeDifferences(after ?? new Map(), before ?? new Map())).toEqual([]);
  }, 180_000);
});
