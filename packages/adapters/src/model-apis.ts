import type Anthropic from '@anthropic-ai/sdk';
import type { ModelAnswer, ModelProvider } from '@pickle/ports';
import type OpenAI from 'openai';
import type { ModelPrice, ModelPrices } from './model-prices.ts';
import { costMicroUsd } from './model-prices.ts';

/** How often a call is sent again after a rate limit, a server error or a lost connection, waiting longer each time. */
const RETRIES = 4;

/**
 * The most tokens one reply may hold, counting what the model thinks. Every model priced in
 * model-prices.ts can write this many; the limit only stops a reply that never ends.
 */
const REPLY_TOKENS = 64_000;

/** How hard a model can be asked to think before it answers, by the API that is asked. */
export const REASONING_LEVELS = {
  anthropic: ['low', 'medium', 'high', 'xhigh', 'max'],
  openai: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
} as const;

export interface ModelApiOptions<Api extends keyof typeof REASONING_LEVELS> {
  readonly prices: ModelPrices;
  /** The reasoning level to ask for; the provider's own default when left out. */
  readonly reasoning?: (typeof REASONING_LEVELS)[Api][number];
  /** How often a call is sent again. Tests turn it off. */
  readonly retries?: number;
}

/** Why a call was not made: a model with no known price would be reported as free. */
function unpriced(model: string, hint: string): ModelAnswer {
  return { ok: false, error: `There is no price for the model "${model}", so what it costs could not be reported. ${hint}` };
}

const PRICE_HINT = 'Set PICKLE_MODEL_PRICES, such as {"my-model": {"input": 0.5, "output": 2}} in dollars per million tokens, with 0 for a model that costs nothing.';

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The model through Anthropic's Messages API. The build's `model` setting must be a full model id,
 * such as claude-sonnet-5-6. A refusal is reported, and never handed on to another model, since a
 * cache entry names the model that wrote it.
 */
export function anthropicApi(options: ModelApiOptions<'anthropic'> & { readonly apiKey: string; readonly baseUrl?: string }): ModelProvider {
  return {
    name: 'anthropic',
    async complete(request) {
      const price = options.prices.get(request.model);
      if (price === undefined) {
        return unpriced(request.model, `The anthropic provider takes a full model id, such as claude-sonnet-5-6, as "model" and "testModel" in pickle.json. For a model pickle does not know yet: ${PRICE_HINT}`);
      }
      const { default: Api } = await import('@anthropic-ai/sdk');
      const client = new Api({ apiKey: options.apiKey, authToken: null, maxRetries: options.retries ?? RETRIES, ...(options.baseUrl === undefined ? {} : { baseURL: options.baseUrl }) });
      try {
        // Streamed, so a long reply does not outlast a connection's time limit.
        const message = await client.messages.stream({
          model: request.model,
          max_tokens: REPLY_TOKENS,
          system: request.prompt.system,
          messages: [{ role: 'user', content: request.prompt.user }],
          ...(options.reasoning === undefined ? {} : { output_config: { effort: options.reasoning } }),
        }).finalMessage();
        return anthropicAnswer(message, price);
      } catch (error) {
        if (error instanceof Api.APIConnectionError) {
          return { ok: false, error: `The model API could not be reached: ${reason(error)}` };
        }
        if (error instanceof Api.AuthenticationError) {
          return { ok: false, error: `The model API did not accept ANTHROPIC_API_KEY: ${reason(error)}` };
        }
        if (error instanceof Api.RateLimitError) {
          return { ok: false, error: `The model API limited the rate of calls: ${reason(error)} Set PICKLE_MODEL_CALLS to a lower number.` };
        }
        return { ok: false, error: `The model API failed: ${reason(error)}`.slice(0, 1000) };
      }
    },
  };
}

function anthropicAnswer(message: Anthropic.Message, price: ModelPrice): ModelAnswer {
  // pickle asks for no prompt caching, so a prompt's tokens are all input tokens.
  const cost = costMicroUsd(price, { input: message.usage.input_tokens, cachedInput: 0, output: message.usage.output_tokens });
  if (message.stop_reason === 'max_tokens') {
    return cutShort(cost);
  }
  if (message.stop_reason === 'refusal') {
    return { ok: false, error: `The model refused the request${message.stop_details?.explanation ? `: ${message.stop_details.explanation}` : '.'}`, costMicroUsd: cost };
  }
  return { ok: true, value: { text: message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(''), costMicroUsd: cost } };
}

/**
 * The model through an OpenAI-style chat completions API: a hosted one, or your own server such as
 * vLLM. The base URL is the part before /chat/completions, usually ending in /v1.
 */
export function openAiApi(options: ModelApiOptions<'openai'> & { readonly baseUrl: string; readonly apiKey?: string }): ModelProvider {
  return {
    name: 'openai',
    async complete(request) {
      const price = options.prices.get(request.model);
      if (price === undefined) {
        return unpriced(request.model, PRICE_HINT);
      }
      const { default: Api } = await import('openai');
      const client = new Api({ apiKey: options.apiKey ?? 'none', baseURL: options.baseUrl, organization: null, project: null, maxRetries: options.retries ?? RETRIES });
      try {
        const chunks = await client.chat.completions.create({
          model: request.model,
          messages: [{ role: 'system', content: request.prompt.system }, { role: 'user', content: request.prompt.user }],
          // Streamed, so a long reply does not outlast a connection's time limit; usage comes last, when asked for.
          stream: true,
          stream_options: { include_usage: true },
          ...(options.reasoning === undefined ? {} : { reasoning_effort: options.reasoning }),
        });
        return await openAiAnswer(chunks, price);
      } catch (error) {
        if (error instanceof Api.APIConnectionError) {
          return { ok: false, error: `The model API at ${options.baseUrl} could not be reached: ${reason(error)}` };
        }
        if (error instanceof Api.AuthenticationError) {
          return { ok: false, error: `The model API at ${options.baseUrl} did not accept OPENAI_API_KEY${options.apiKey === undefined ? ', which is not set' : ''}: ${reason(error)}` };
        }
        if (error instanceof Api.RateLimitError) {
          return { ok: false, error: `The model API limited the rate of calls: ${reason(error)} Set PICKLE_MODEL_CALLS to a lower number.` };
        }
        return { ok: false, error: `The model API at ${options.baseUrl} failed: ${reason(error)}`.slice(0, 1000) };
      }
    },
  };
}

async function openAiAnswer(chunks: AsyncIterable<OpenAI.ChatCompletionChunk>, price: ModelPrice): Promise<ModelAnswer> {
  let text = '';
  let finish: string | null = null;
  let usage: OpenAI.CompletionUsage | undefined;
  for await (const chunk of chunks) {
    // The chunk that carries the usage has no choices, and some servers send neither.
    const choice = chunk.choices.at(0);
    text += choice?.delta.content ?? '';
    finish = choice?.finish_reason ?? finish;
    usage = chunk.usage ?? usage;
  }
  if (usage === undefined) {
    return { ok: false, error: 'The model API did not say how many tokens the call used, so its cost is not known. It must support stream_options.include_usage.' };
  }
  const cachedInput = usage.prompt_tokens_details?.cached_tokens ?? 0;
  const cost = costMicroUsd(price, { input: usage.prompt_tokens - cachedInput, cachedInput, output: usage.completion_tokens });
  if (finish === 'length') {
    return cutShort(cost);
  }
  if (finish === 'content_filter') {
    return { ok: false, error: 'The model API filtered the reply out.', costMicroUsd: cost };
  }
  return { ok: true, value: { text, costMicroUsd: cost } };
}

/** A reply that reached a token limit is not used: a body cut off in the middle can still parse. */
function cutShort(cost: number): ModelAnswer {
  return { ok: false, error: 'The reply was cut off at the most tokens one reply may hold. A lower PICKLE_REASONING leaves more of them for the answer.', costMicroUsd: cost };
}
