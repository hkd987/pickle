import type { Json, Result } from '@pickle/core';
import { err, isObject, ok } from '@pickle/core';

/** What a model charges, in dollars per million tokens. */
export interface ModelPrice {
  readonly input: number;
  /** Prompt tokens the provider read from its own cache; the input price when left out. */
  readonly cachedInput?: number;
  readonly output: number;
  /** The prices of a whole call whose prompt is longer than this many tokens. */
  readonly longPrompt?: { readonly above: number; readonly input: number; readonly output: number };
}

export type ModelPrices = ReadonlyMap<string, ModelPrice>;

/** Anthropic's own prices, as published in December 2026. PICKLE_MODEL_PRICES overrides or adds to them. */
export const ANTHROPIC_PRICES: ModelPrices = new Map<string, ModelPrice>([
  ['claude-fable-5-2', { input: 8, output: 40 }],
  ['claude-fable-5-1', { input: 10, output: 50 }],
  ['claude-fable-5', { input: 10, output: 50 }],
  ['claude-opus-5-6', { input: 4, output: 20 }],
  ['claude-opus-5-5', { input: 4, output: 20 }],
  ['claude-opus-5', { input: 5, output: 25 }],
  ['claude-opus-4-8', { input: 5, output: 25 }],
  ['claude-opus-4-7', { input: 5, output: 25 }],
  ['claude-opus-4-6', { input: 5, output: 25 }],
  ['claude-sonnet-5-6', { input: 2, output: 10 }],
  ['claude-sonnet-5-5', { input: 2, output: 10 }],
  ['claude-sonnet-5', { input: 2, output: 10 }],
  ['claude-sonnet-4-6', { input: 3, output: 15 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5, longPrompt: { above: 100_000, input: 0.5, output: 2.5 } }],
  ['claude-haiku-4-5', { input: 1, output: 5 }],
]);

/** The tokens one call used. A prompt's cached tokens are counted apart from the rest of it. */
export interface TokenCount {
  readonly input: number;
  readonly cachedInput: number;
  readonly output: number;
}

/** What a call cost, in whole millionths of a dollar: a dollar per million tokens is one millionth a token. */
export function costMicroUsd(price: ModelPrice, tokens: TokenCount): number {
  const long = price.longPrompt !== undefined && tokens.input + tokens.cachedInput > price.longPrompt.above ? price.longPrompt : undefined;
  const { input, output } = long ?? price;
  const cached = long === undefined ? (price.cachedInput ?? input) : input;
  return Math.round(tokens.input * input + tokens.cachedInput * cached + tokens.output * output);
}

const FORM = 'PICKLE_MODEL_PRICES must be JSON with each model\'s prices in dollars per million tokens, such as {"my-model": {"input": 0.5, "cachedInput": 0.05, "output": 2}}';

/**
 * The prices PICKLE_MODEL_PRICES gives. A price is never guessed: a build's cost is only worth
 * reporting when each call's price is known, so what cannot be read is refused.
 */
export function readModelPrices(text: string): Result<ModelPrices, string> {
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    return err(`${FORM}. It is not JSON.`);
  }
  if (!isObject(value)) {
    return err(`${FORM}.`);
  }
  const prices = new Map<string, ModelPrice>();
  for (const [model, price] of Object.entries(value)) {
    const read = isObject(price) ? readPrice(price) : undefined;
    if (read === undefined) {
      return err(`${FORM}. The prices of "${model}" are not: each needs "input" and "output", and may have "cachedInput", each a number of at least 0.`);
    }
    prices.set(model, read);
  }
  return ok(prices);
}

function readPrice(price: Readonly<Record<string, Json | undefined>>): ModelPrice | undefined {
  const { input, cachedInput, output, ...rest } = price;
  if (!isPrice(input) || !isPrice(output) || Object.keys(rest).length > 0 || (cachedInput !== undefined && !isPrice(cachedInput))) {
    return undefined;
  }
  return cachedInput === undefined ? { input, output } : { input, cachedInput, output };
}

function isPrice(value: Json | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
