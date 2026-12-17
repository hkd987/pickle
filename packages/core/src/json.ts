/** JSON values as the core reads and writes them. */
export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: Json;
}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `Array.isArray` without widening a JSON array to `any[]`. */
export function isJsonArray(value: Json | undefined): value is readonly Json[] {
  return Array.isArray(value);
}

export function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/**
 * Canonical JSON: object keys sorted, no whitespace. Two values that are equal as JSON give the same
 * text, so hashes over it are stable across machines and key orders.
 */
export function canonicalJson(value: Json): string {
  if (isJsonArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k] ?? null)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Pretty JSON for files people review and diff: two spaces of indentation per level, object keys in
 * the same sorted order as canonicalJson (JSON.stringify would put integer-like keys first), and a
 * trailing newline.
 */
export function prettyJson(value: Json): string {
  return `${pretty(value, '')}\n`;
}

function pretty(value: Json, indent: string): string {
  const inner = `${indent}  `;
  if (isJsonArray(value)) {
    return value.length === 0 ? '[]' : `[\n${value.map((v) => `${inner}${pretty(v, inner)}`).join(',\n')}\n${indent}]`;
  }
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    return keys.length === 0 ? '{}' : `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${pretty(value[k] ?? null, inner)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}
