import type { UiField, UiType } from './contract.ts';

/** A label from a name in camel case: lateFee is "Late fee". */
export function labelOf(name: string): string {
  const words = plainWords(name);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Words from a name in camel case: taskDone is "task done". */
export function plainWords(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').toLowerCase();
}

/** An amount of whole cents as a person reads it: 123456 is "1,234.56". */
export function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const whole = Math.abs(cents);
  return `${sign}${Math.trunc(whole / 100).toLocaleString('en-US')}.${String(whole % 100).padStart(2, '0')}`;
}

/** Whole cents from what a person typed: "12.5" is 1250 and "1,000" is 100000; undefined for anything else. */
export function cents(text: string): number | undefined {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/u.exec(text.trim().replaceAll(',', ''));
  if (match === null) {
    return undefined;
  }
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(value)) {
    return undefined;
  }
  return match[1] === '-' && value !== 0 ? -value : value;
}

/** A whole number from what a person typed, undefined for anything else. */
export function whole(text: string): number | undefined {
  const trimmed = text.trim().replaceAll(',', '');
  if (!/^-?\d+$/u.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? (Object.is(value, -0) ? 0 : value) : undefined;
}

/** The runtime's limits, as packages/runtime/src/read.ts has them: a field's own limit replaces its type's. */
const TEXT_LIMIT = 10_000;
const INT_LIMIT = 999_999_999_999_999;
const MONEY_LIMIT = 9_999_999_999_999;

/** The most characters a text field takes, or how far from zero a number field may be. */
export function limitOf(field: UiField): number {
  if (field.limit !== undefined) {
    return field.limit;
  }
  return field.type.kind === 'scalar' && field.type.scalar === 'money' ? MONEY_LIMIT : field.type.kind === 'scalar' && field.type.scalar === 'text' ? TEXT_LIMIT : INT_LIMIT;
}

/**
 * Whether a text field holds prose, and so is drawn as several lines. Its name decides, not its
 * limit: a limit says how much the service accepts, and a name may be allowed a billion characters
 * and still be one line.
 */
export function isProse(name: string): boolean {
  return /note|description|body|message|comment|summary|details/iu.test(name);
}

/** Whether a type is shown as a number, lined up on the right. */
export function isNumeric(type: UiType): boolean {
  return type.kind === 'scalar' && (type.scalar === 'int' || type.scalar === 'money');
}

/** A value read from JSON, as a list when it is one. */
export function listOf(value: unknown): readonly unknown[] {
  return value instanceof Array ? value.map((item: unknown) => item) : [];
}

/** A value read from JSON as text to show: a text as it is, a number or true or false in words, and anything else as JSON. */
export function textOf(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return value === undefined ? '' : JSON.stringify(value);
}

/** A value's own field, read without reaching its prototype. */
export function fieldOf(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const own: unknown = Object.getOwnPropertyDescriptor(value, name)?.value;
  return own;
}
