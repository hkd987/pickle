/** Naming conventions that turn shape-file and rule names into code and URL names. */

function words(name: string): readonly string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2')
    .split(/[^A-Za-z0-9]+/u)
    .filter((w) => w.length > 0)
    .map((w) => w.toLowerCase());
}

/** `apply-coupon`, `discount_never_negative` or `ApplyCoupon` to `applyCoupon`. */
export function camelCase(name: string): string {
  const [first = '', ...rest] = words(name);
  return first + rest.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

/** `applyCoupon` to `ApplyCoupon`. */
export function pascalCase(name: string): string {
  return words(name)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

/** `applyCoupon` or `CartItem` to `apply-coupon`, `cart-item`. */
export function kebabCase(name: string): string {
  return words(name).join('-');
}

/** `CartItem` to `cart_item`, for table and column names. */
export function snakeCase(name: string): string {
  return words(name).join('_');
}

/** English plural for URL collections: `cart` to `carts`, `box` to `boxes`, `category` to `categories`. */
export function plural(word: string): string {
  if (/[^aeiou]y$/u.test(word)) {
    return `${word.slice(0, -1)}ies`;
  }
  if (/(s|x|z|ch|sh)$/u.test(word)) {
    return `${word}es`;
  }
  return `${word}s`;
}

/** The URL collection for an entity: `CartItem` to `cart-items`. */
export function collectionPath(entity: string): string {
  const parts = words(entity);
  const last = parts.at(-1) ?? 'item';
  return [...parts.slice(0, -1), plural(last)].join('-');
}

export const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/u;
export const PASCAL = /^[A-Z][A-Za-z0-9]*$/u;
export const CAMEL = /^[a-z][A-Za-z0-9]*$/u;
export const STATE = /^[a-z][a-z0-9_]*$/u;

/** Words a field, entity or operation may not be named, because generated code uses them. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'id', 'input', 'output', 'result', 'error', 'type', 'class', 'function', 'return', 'default', 'new', 'delete',
  'import', 'export', 'const', 'let', 'var', 'this', 'null', 'undefined', 'true', 'false', 'void', 'typeof',
  // Local names in generated request handlers and decoders.
  'problems', 'source', 'row', 'rows', 'body', 'fields', 'record', 'request', 'raw', 'ports', 'tx', 'unmet', 'broken', 'updated', 'items',
]);
