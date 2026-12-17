import type { Json } from './self/index.ts';
import { isJsonArray } from './self/index.ts';

/** Whether a JSON value is a list of text. */
export function isStringArray(value: Json | undefined): value is readonly string[] {
  return isJsonArray(value) && value.every((v) => typeof v === 'string');
}
