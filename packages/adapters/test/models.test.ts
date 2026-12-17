import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { claudeCli, noModel, scriptedModel } from '../src/index.ts';
import { errorOf, fakeCommand, modelRequest, tempDirs, valueOf } from './helpers.ts';

const temp = tempDirs();
let dir = '';

beforeAll(async () => {
  dir = await temp.make();
});

afterAll(() => temp.cleanup());

/** A fake `claude` that prints one JSON reply. */
const printing = (reply: unknown): string => `console.log(${JSON.stringify(JSON.stringify(reply))});`;

describe('claudeCli', () => {
  test('passes the prompt on standard input and locks the CLI down', async () => {
    const command = await fakeCommand(
      dir,
      'echo-claude',
      [
        'const stdin = await Bun.stdin.text();',
        'console.log(JSON.stringify({ type: "result", is_error: false, result: JSON.stringify({ argv: process.argv.slice(2), stdin }), total_cost_usd: 0.25 }));',
      ].join('\n'),
    );
    const reply = valueOf(await claudeCli({ command }).complete(modelRequest()));
    expect(reply.costMicroUsd).toBe(250_000);
    const echoed: unknown = JSON.parse(reply.text);
    expect(echoed).toEqual({
      argv: [
        '-p',
        '--output-format',
        'json',
        '--model',
        'claude-test',
        '--tools',
        '',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--disable-slash-commands',
        '--setting-sources',
        '',
        '--system-prompt',
        'SYSTEM PROMPT',
      ],
      stdin: 'USER PROMPT',
    });
  });

  test('reports the provider name', () => {
    expect(claudeCli().name).toBe('claude-cli');
  });

  test('counts a missing or non-numeric cost as zero', async () => {
    const plain = await fakeCommand(dir, 'no-cost', printing({ result: 'plain' }));
    expect(valueOf(await claudeCli({ command: plain }).complete(modelRequest()))).toEqual({ text: 'plain', costMicroUsd: 0 });
    const odd = await fakeCommand(dir, 'odd-cost', printing({ result: 'odd', total_cost_usd: 'a lot' }));
    expect(valueOf(await claudeCli({ command: odd }).complete(modelRequest()))).toEqual({ text: 'odd', costMicroUsd: 0 });
  });

  test('turns is_error into an error carrying the result text', async () => {
    const command = await fakeCommand(dir, 'is-error', `${printing({ is_error: true, result: 'Credit balance is too low' })}\nprocess.exit(1);`);
    expect(errorOf(await claudeCli({ command }).complete(modelRequest()))).toBe('The model returned an error: Credit balance is too low');
  });

  test('turns a reply without a result into an error showing the reply', async () => {
    const command = await fakeCommand(dir, 'no-result', printing({ is_error: false, subtype: 'error_max_turns' }));
    expect(errorOf(await claudeCli({ command }).complete(modelRequest()))).toBe('The model returned an error: {"is_error":false,"subtype":"error_max_turns"}');
  });

  test('refuses JSON that is not an object', async () => {
    const command = await fakeCommand(dir, 'array', printing(['not', 'an', 'object']));
    expect(errorOf(await claudeCli({ command }).complete(modelRequest()))).toBe('The model command returned an unexpected reply.');
  });

  test('reports malformed output with the exit code and standard error', async () => {
    const command = await fakeCommand(dir, 'crash', 'console.log("Loading...");\nconsole.error("  boom: not logged in  ");\nprocess.exit(3);');
    expect(errorOf(await claudeCli({ command }).complete(modelRequest()))).toBe('The model command failed (exit 3): boom: not logged in');
  });

  test('falls back to standard output when standard error is empty, and caps the message', async () => {
    const short = await fakeCommand(dir, 'not-json', 'console.log("this is not json");');
    expect(errorOf(await claudeCli({ command: short }).complete(modelRequest()))).toBe('The model command failed (exit 0): this is not json');
    const long = await fakeCommand(dir, 'long', 'console.log("x".repeat(5000));');
    const error = errorOf(await claudeCli({ command: long }).complete(modelRequest()));
    expect(error.length).toBe(2000);
    expect(error.startsWith('The model command failed (exit 0): xxx')).toBe(true);
  });

  test('reports a command that does not exist', async () => {
    const command = join(dir, 'no-such-claude');
    const error = errorOf(await claudeCli({ command }).complete(modelRequest()));
    expect(error).toStartWith('The model command could not run: ');
    expect(error).toContain('no-such-claude');
  });

  test('stops a command that runs past the timeout', async () => {
    const command = await fakeCommand(dir, 'slow', 'await Bun.sleep(20_000);\nconsole.log("{}");');
    const started = performance.now();
    const error = errorOf(await claudeCli({ command, timeoutMs: 300 }).complete(modelRequest()));
    expect(performance.now() - started).toBeLessThan(10_000);
    // A timeout names the signal and the limit, not a bare exit code.
    expect(error).toBe('The model command was stopped by SIGTERM; it may have run past the 300 ms limit.');
  }, 15_000);
});

describe('noModel', () => {
  test('fails every request, naming what was missing from the cache', async () => {
    expect(noModel.name).toBe('none');
    const error = errorOf(await noModel.complete(modelRequest('steps', 'features/cart.feature')));
    expect(error).toBe('A release build calls no model, and steps for features/cart.feature is not in the cache. Run a dev build and commit .pickle/cache.');
  });
});

describe('scriptedModel', () => {
  test('answers each key with its replies in turn, repeating the last', async () => {
    const model = scriptedModel(new Map([['logic:checkout', ['first', 'second']]]));
    expect(model.name).toBe('scripted');
    const texts: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      texts.push(valueOf(await model.complete(modelRequest('logic', 'checkout'))).text);
    }
    expect(texts).toEqual(['first', 'second', 'second']);
    expect(valueOf(await model.complete(modelRequest('logic', 'checkout'))).costMicroUsd).toBe(0);
  });

  test('records every request, answered or not', async () => {
    const model = scriptedModel(new Map([['rule-tree:fee-cap', ['tree']]]));
    await model.complete(modelRequest('rule-tree', 'fee-cap'));
    await model.complete(modelRequest('steps', 'missing'));
    expect(model.calls.map((c) => `${c.purpose}:${c.unit}`)).toEqual(['rule-tree:fee-cap', 'steps:missing']);
  });

  test('fails a key with no script or an empty one', async () => {
    const model = scriptedModel(new Map([['logic:empty', []]]));
    expect(errorOf(await model.complete(modelRequest('logic', 'unknown')))).toBe('No scripted reply for logic:unknown.');
    expect(errorOf(await model.complete(modelRequest('logic', 'empty')))).toBe('No scripted reply for logic:empty.');
  });
});
