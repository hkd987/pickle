import { describe, expect, test } from 'bun:test';
import * as runtime from '../src/index.ts';
import { isJsonValue } from '../src/index.ts';

describe('package entry point', () => {
  test('exports the port contract version 4', () => {
    expect(runtime.PORT_CONTRACT_VERSION).toBe(4);
  });

  test('exports the pipeline, the entry point and the readers', () => {
    for (const name of ['buildApp', 'runMain', 'readId', 'readMoney', 'readText', 'canTransition', 'toJson', 'isFields'] as const) {
      expect(typeof runtime[name]).toBe('function');
    }
    expect(runtime.MAX_TEXT).toBe(10_000);
  });
});

describe('isJsonValue', () => {
  test('accepts JSON all the way down, and nothing else', () => {
    expect(isJsonValue({ a: [1, 'b', null, true, { c: 2.5 }] })).toBe(true);
    expect(isJsonValue(Object.assign(Object.create(null) as object, { a: 1 }))).toBe(true);
    expect(isJsonValue({ a: undefined })).toBe(false);
    expect(isJsonValue([1, Number.NaN])).toBe(false);
    expect(isJsonValue(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isJsonValue(() => 1)).toBe(false);
    expect(isJsonValue(new Date(0))).toBe(false);
    expect(isJsonValue(undefined)).toBe(false);
  });
});
