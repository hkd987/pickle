import type { Json, Problem } from './self/index.ts';
import { isObject } from './self/index.ts';

/**
 * Helpers the shape readers that are still hand-written share. The readers of names and types
 * themselves are built by pickle from spec/pickle: see `features/types.feature`.
 */

export function problem(code: string, message: string): Problem {
  return { severity: 'error', code, message };
}

export function entries(value: Json | undefined): readonly (readonly [string, Json])[] {
  return isObject(value) ? Object.entries(value) : [];
}
