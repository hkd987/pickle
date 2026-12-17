import { describe, expect, test } from 'bun:test';
import * as runtime from '../src/index.ts';

describe('package entry point', () => {
  test('exports the port contract version 1', () => {
    expect(runtime.PORT_CONTRACT_VERSION).toBe(1);
  });

  test('exports the pipeline, the entry point and the readers', () => {
    for (const name of ['buildApp', 'runMain', 'readId', 'readMoney', 'readText', 'canTransition', 'toJson', 'isFields'] as const) {
      expect(typeof runtime[name]).toBe('function');
    }
    expect(runtime.MAX_TEXT).toBe(10_000);
  });
});
