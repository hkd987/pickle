// The two APIs, against a local server that answers as each documents: what is asked, what comes
// back, what it cost, and what a person is told when a call fails.
import { afterEach, describe, expect, test } from 'bun:test';
import type { ModelAnswer } from '@pickle/ports';
import { ANTHROPIC_PRICES, anthropicApi, openAiApi, readModelPrices } from '../src/index.ts';
import { costMicroUsd } from '../src/model-prices.ts';
import { errorOf, modelRequest, valueOf } from './helpers.ts';

interface Asked {
  readonly path: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

const servers: { stop(force: boolean): unknown }[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.stop(true);
  }
});

/** A server that gives its answers in turn, repeating the last, and keeps what it was asked. */
function api(...answers: readonly (() => Response)[]): { readonly url: string; readonly asked: Asked[] } {
  const asked: Asked[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      asked.push({ path: new URL(request.url).pathname, headers: request.headers, body: (await request.json()) as Record<string, unknown> });
      const answer = answers[Math.min(asked.length, answers.length) - 1];
      return answer === undefined ? new Response('no answer', { status: 500 }) : answer();
    },
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${String(server.port)}`, asked };
}

const events = (lines: readonly string[]): Response => new Response(lines.map((line) => `${line}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const refused = (status: number, message: string) => (): Response => Response.json({ type: 'error', error: { type: 'api_error', message } }, { status });

/** A Messages API reply of these texts, after a thinking block. */
const message = (texts: readonly string[], options: { readonly stop?: string; readonly input?: number; readonly output?: number; readonly details?: object } = {}) => (): Response => {
  const send = (event: { readonly type: string } & Record<string, unknown>): string => `event: ${event.type}\ndata: ${JSON.stringify(event)}`;
  const blocks = [{ type: 'thinking', thinking: '', signature: 's' }, ...texts.map((text) => ({ type: 'text', text }))];
  return events([
    send({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: options.input ?? 1000, output_tokens: 1 } } }),
    ...blocks.flatMap((block, index) => [
      send({ type: 'content_block_start', index, content_block: block.type === 'text' ? { type: 'text', text: '' } : block }),
      ...('text' in block ? [send({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } })] : []),
      send({ type: 'content_block_stop', index }),
    ]),
    send({ type: 'message_delta', delta: { stop_reason: options.stop ?? 'end_turn', stop_sequence: null, ...(options.details === undefined ? {} : { stop_details: options.details }) }, usage: { output_tokens: options.output ?? 200 } }),
    send({ type: 'message_stop' }),
  ]);
};

/** A chat completions reply of these texts; `usage` null leaves it out, as a server that ignores include_usage does. */
const completion = (texts: readonly string[], options: { readonly finish?: string; readonly usage?: object | null } = {}) => (): Response => {
  const chunk = (fields: object): string => `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'glimmer', ...fields })}`;
  const usage = options.usage === undefined ? { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 } : options.usage;
  return events([
    chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: '', reasoning_content: 'thinking aloud' }, finish_reason: null }] }),
    ...texts.map((content) => chunk({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })),
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: options.finish ?? 'stop' }] }),
    ...(usage === null ? [] : [chunk({ choices: [], usage })]),
    'data: [DONE]',
  ]);
};

const request = (model: string) => ({ ...modelRequest(), model });
const costOf = (answer: ModelAnswer): number | undefined => (answer.ok ? answer.value.costMicroUsd : answer.costMicroUsd);

describe('anthropicApi', () => {
  const claude = (url: string, more: Partial<Parameters<typeof anthropicApi>[0]> = {}) => anthropicApi({ apiKey: 'key-1', baseUrl: url, prices: ANTHROPIC_PRICES, retries: 0, ...more });

  test('sends the prompt, and gives the reply\'s text and what it cost', async () => {
    const { url, asked } = api(message(['Hello', ', Ada'], { input: 1500, output: 300 }));
    const answer = await claude(url).complete(request('claude-sonnet-5-6'));
    // 1500 tokens at $2 a million and 300 at $10 a million.
    expect(valueOf(answer)).toEqual({ text: 'Hello, Ada', costMicroUsd: 6000 });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.path).toBe('/v1/messages');
    expect(asked[0]?.headers.get('authorization')).toBe('Bearer key-1');
    expect(asked[0]?.body).toMatchObject({ model: 'claude-sonnet-5-6', system: 'SYSTEM PROMPT', messages: [{ role: 'user', content: 'USER PROMPT' }], stream: true });
    expect(asked[0]?.body['output_config']).toBeUndefined();
  });

  test('asks for the reasoning level it is given', async () => {
    const { url, asked } = api(message(['ok']));
    await claude(url, { reasoning: 'high' }).complete(request('claude-opus-5-6'));
    expect(asked[0]?.body['output_config']).toEqual({ effort: 'high' });
  });

  test('a reply cut off, or refused, is an error that still says what it cost', async () => {
    const cut = await claude(api(message(['return n *'], { stop: 'max_tokens' })).url).complete(request('claude-sonnet-5-6'));
    expect(errorOf(cut)).toBe('The reply was cut off at the most tokens one reply may hold. A lower PICKLE_REASONING leaves more of them for the answer.');
    expect(costOf(cut)).toBe(4000);
    const declined = await claude(api(message([], { stop: 'refusal', details: { type: 'refusal', category: 'cyber', explanation: 'Not this.' } })).url).complete(request('claude-sonnet-5-6'));
    expect(errorOf(declined)).toBe('The model refused the request: Not this.');
    expect(costOf(declined)).toBe(4000);
  });

  test('a model with no known price is refused before it is asked', async () => {
    const { url, asked } = api(message(['ok']));
    expect(errorOf(await claude(url).complete(request('sonnet')))).toStartWith('There is no price for the model "sonnet", so what it costs could not be reported. The anthropic provider takes a full model id, such as claude-sonnet-5-6,');
    expect(asked).toEqual([]);
  });

  test('says what is wrong when a call fails', async () => {
    expect(errorOf(await claude(api(refused(401, 'invalid x-api-key')).url).complete(request('claude-sonnet-5-6')))).toStartWith('The model API did not accept ANTHROPIC_API_KEY: 401');
    expect(errorOf(await claude(api(refused(429, 'slow down')).url).complete(request('claude-sonnet-5-6')))).toEndWith('Set PICKLE_MODEL_CALLS to a lower number.');
    expect(errorOf(await claude(api(refused(400, 'bad request')).url).complete(request('claude-sonnet-5-6')))).toStartWith('The model API failed: 400');
    const gateway = (): Response => new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } });
    expect(errorOf(await claude(api(gateway).url).complete(request('claude-sonnet-5-6')))).toStartWith('The model API failed: 502');
    expect(errorOf(await claude('http://127.0.0.1:1').complete(request('claude-sonnet-5-6')))).toStartWith('The model API could not be reached: ');
  });

  test('sends a call again after a server error', async () => {
    const { url, asked } = api(refused(529, 'overloaded'), message(['ok']));
    expect(valueOf(await claude(url, { retries: 1 }).complete(request('claude-sonnet-5-6'))).text).toBe('ok');
    expect(asked).toHaveLength(2);
  }, 15_000);
});

describe('openAiApi', () => {
  const prices = new Map([['glimmer', { input: 0.5, cachedInput: 0.05, output: 2 }]]);
  const glimmer = (url: string, more: Partial<Parameters<typeof openAiApi>[0]> = {}) => openAiApi({ baseUrl: `${url}/v1`, apiKey: 'key-2', prices, retries: 0, ...more });

  test('sends the prompt, and gives the reply\'s text and what it cost', async () => {
    const { url, asked } = api(completion(['Hello', ', Ada'], { usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, prompt_tokens_details: { cached_tokens: 400 } } }));
    const answer = await glimmer(url).complete(request('glimmer'));
    // 600 tokens at $0.50 a million, 400 at $0.05 and 200 at $2. The reasoning is not part of the text.
    expect(valueOf(answer)).toEqual({ text: 'Hello, Ada', costMicroUsd: 720 });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.path).toBe('/v1/chat/completions');
    expect(asked[0]?.headers.get('authorization')).toBe('Bearer key-2');
    expect(asked[0]?.body).toEqual({
      model: 'glimmer',
      messages: [{ role: 'system', content: 'SYSTEM PROMPT' }, { role: 'user', content: 'USER PROMPT' }],
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  test('asks for the reasoning level it is given', async () => {
    const { url, asked } = api(completion(['ok']));
    await glimmer(url, { reasoning: 'medium' }).complete(request('glimmer'));
    expect(asked[0]?.body['reasoning_effort']).toBe('medium');
  });

  test('a reply cut off, or filtered out, is an error that still says what it cost', async () => {
    const cut = await glimmer(api(completion(['return n *'], { finish: 'length' })).url).complete(request('glimmer'));
    expect(errorOf(cut)).toStartWith('The reply was cut off');
    expect(costOf(cut)).toBe(900);
    const filtered = await glimmer(api(completion([], { finish: 'content_filter' })).url).complete(request('glimmer'));
    expect(errorOf(filtered)).toBe('The model API filtered the reply out.');
    expect(costOf(filtered)).toBe(900);
  });

  test('a server that does not say what a call used is an error, not a call that cost nothing', async () => {
    const answer = await glimmer(api(completion(['ok'], { usage: null })).url).complete(request('glimmer'));
    expect(errorOf(answer)).toBe('The model API did not say how many tokens the call used, so its cost is not known. It must support stream_options.include_usage.');
  });

  test('a model with no price is refused before it is asked, and a price of 0 is a price', async () => {
    const { url, asked } = api(completion(['ok']));
    expect(errorOf(await glimmer(url).complete(request('other')))).toStartWith('There is no price for the model "other", so what it costs could not be reported. Set PICKLE_MODEL_PRICES');
    expect(asked).toEqual([]);
    expect(valueOf(await glimmer(url, { prices: new Map([['own', { input: 0, output: 0 }]]) }).complete(request('own')))).toEqual({ text: 'ok', costMicroUsd: 0 });
  });

  test('says what is wrong when a call fails', async () => {
    const keyless = await openAiApi({ baseUrl: `${api(refused(401, 'no key')).url}/v1`, prices, retries: 0 }).complete(request('glimmer'));
    expect(errorOf(keyless)).toContain('did not accept OPENAI_API_KEY, which is not set: 401');
    expect(errorOf(await glimmer(api(refused(429, 'slow down')).url).complete(request('glimmer')))).toEndWith('Set PICKLE_MODEL_CALLS to a lower number.');
    expect(errorOf(await glimmer(api(refused(404, 'no such model')).url).complete(request('glimmer')))).toContain('/v1 failed: 404');
    expect(errorOf(await glimmer('http://127.0.0.1:1').complete(request('glimmer')))).toStartWith('The model API at http://127.0.0.1:1/v1 could not be reached: ');
  });
});

describe('prices', () => {
  test('a long prompt puts the whole call on the higher prices, where a model has them', () => {
    const haiku = ANTHROPIC_PRICES.get('claude-haiku-5-5');
    if (haiku === undefined) {
      throw new Error('the price list has no Haiku');
    }
    expect(costMicroUsd(haiku, { input: 100_000, cachedInput: 0, output: 1000 })).toBe(10_500);
    expect(costMicroUsd(haiku, { input: 100_001, cachedInput: 0, output: 1000 })).toBe(52_501);
  });

  test('cached tokens cost what other prompt tokens do unless they have a price', () => {
    expect(costMicroUsd({ input: 1, output: 1 }, { input: 10, cachedInput: 90, output: 0 })).toBe(100);
    expect(costMicroUsd({ input: 1, cachedInput: 0.1, output: 1 }, { input: 10, cachedInput: 90, output: 0 })).toBe(19);
  });

  test('reads the prices a person sets, and refuses what is not a price', () => {
    expect(valueOf(readModelPrices('{"org/glimmer": {"input": 0.5, "cachedInput": 0, "output": 2}, "own": {"input": 0, "output": 0}}'))).toEqual(
      new Map([['org/glimmer', { input: 0.5, cachedInput: 0, output: 2 }], ['own', { input: 0, output: 0 }]]),
    );
    expect(errorOf(readModelPrices('0.5'))).toStartWith('PICKLE_MODEL_PRICES must be JSON');
    expect(errorOf(readModelPrices('{glimmer}'))).toEndWith('It is not JSON.');
    for (const price of ['0.5', '{"input": 0.5}', '{"input": "0.5", "output": 2}', '{"input": -1, "output": 2}', '{"input": 1, "output": 2, "cached": 1}', '{"input": 1, "output": 2, "cachedInput": null}']) {
      expect(errorOf(readModelPrices(`{"glimmer": ${price}}`))).toContain('The prices of "glimmer" are not');
    }
  });
});
