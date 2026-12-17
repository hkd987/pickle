import { afterAll, describe, expect, test } from 'bun:test';
import { anthropicApi } from '../src/index.ts';
import { errorOf, modelRequest, valueOf } from './helpers.ts';

interface Received {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

const received: Received[] = [];

/** A fake Messages API: the first path segment picks the reply. */
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    received.push({ method: request.method, path, headers: Object.fromEntries(request.headers), body: await request.text() });
    switch (path.split('/')[1] ?? '') {
      case 'ok':
        return Response.json({
          id: 'msg_1',
          type: 'message',
          content: [
            { type: 'text', text: 'Hello, ' },
            { type: 'tool_use', id: 'toolu_1', name: 'x', input: {} },
            { type: 'text', text: 'world' },
            'stray',
          ],
          usage: { input_tokens: 3, output_tokens: 2 },
        });
      case 'no-content':
        return Response.json({ id: 'msg_2', type: 'message' });
      case 'list':
        return Response.json([1, 2]);
      case 'overloaded':
        return Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 500 });
      default:
        return new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } });
    }
  },
});

const base = (name: string): string => `${server.url.origin}/${name}`;

afterAll(async () => {
  await server.stop(true);
});

describe('anthropicApi', () => {
  test('posts the request to the Messages API with the key and version headers', async () => {
    received.length = 0;
    const model = anthropicApi({ apiKey: 'test-key', baseUrl: base('ok') });
    expect(model.name).toBe('anthropic');
    await model.complete(modelRequest('logic', 'checkout'));
    expect(received).toHaveLength(1);
    const [call] = received;
    expect(call?.method).toBe('POST');
    expect(call?.path).toBe('/ok/v1/messages');
    expect(call?.headers['x-api-key']).toBe('test-key');
    expect(call?.headers['anthropic-version']).toBe('2023-06-01');
    expect(call?.headers['content-type']).toBe('application/json');
    const body: unknown = JSON.parse(call?.body ?? 'null');
    expect(body).toEqual({
      model: 'claude-test',
      max_tokens: 8192,
      system: 'SYSTEM PROMPT',
      messages: [{ role: 'user', content: 'USER PROMPT' }],
    });
  });

  test('sends the configured token limit', async () => {
    received.length = 0;
    await anthropicApi({ apiKey: 'k', baseUrl: base('ok'), maxTokens: 512 }).complete(modelRequest());
    const body: unknown = JSON.parse(received[0]?.body ?? 'null');
    expect(body).toMatchObject({ max_tokens: 512 });
  });

  test('joins the text blocks of the reply and ignores other blocks', async () => {
    const reply = valueOf(await anthropicApi({ apiKey: 'k', baseUrl: base('ok') }).complete(modelRequest()));
    expect(reply).toEqual({ text: 'Hello, world', costMicroUsd: 0 });
  });

  test('reads a reply without content as empty text', async () => {
    expect(valueOf(await anthropicApi({ apiKey: 'k', baseUrl: base('no-content') }).complete(modelRequest()))).toEqual({ text: '', costMicroUsd: 0 });
  });

  test('reports an error status with the body', async () => {
    const error = errorOf(await anthropicApi({ apiKey: 'k', baseUrl: base('overloaded') }).complete(modelRequest()));
    expect(error).toStartWith('The model API answered 500: ');
    expect(error).toContain('Overloaded');
  });

  test('reports a reply that is not an object', async () => {
    expect(errorOf(await anthropicApi({ apiKey: 'k', baseUrl: base('list') }).complete(modelRequest()))).toBe('The model API answered 200: [1,2]');
  });

  test('fails, without throwing, on a reply that is not JSON', async () => {
    // The body is not JSON: the status and body are reported, not a JSON parse error.
    const result = await anthropicApi({ apiKey: 'k', baseUrl: base('gateway') }).complete(modelRequest());
    expect(errorOf(result)).toBe('The model API answered 502: <html>Bad Gateway</html>');
  });

  test('reports a server that cannot be reached', async () => {
    const closed = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') });
    const origin = closed.url.origin;
    await closed.stop(true);
    const error = errorOf(await anthropicApi({ apiKey: 'k', baseUrl: origin }).complete(modelRequest()));
    expect(error).toStartWith('The model API could not be reached: ');
  });
});
