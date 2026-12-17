/** JSON values as requests, replies and stored rows carry them. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | JsonFields;
export interface JsonFields {
  readonly [key: string]: JsonValue;
}

export function isFields(value: JsonValue | undefined): value is JsonFields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `Array.isArray` without widening a JSON array to `any[]`. */
export function isJsonList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}
