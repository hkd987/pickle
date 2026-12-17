import { describe, expect, test } from 'bun:test';
import { bodyBlock, canonicalJson, decodePropertyResults, decodeScenarioResults, prettyJson } from '../src/index.ts';

describe('regressions', () => {
  // prettyJson used to print with JSON.stringify, which puts integer-like keys first in numeric order,
  // so its key order disagreed with canonicalJson for keys such as "10" and "9".
  test('prettyJson sorts every key as text, the same order as canonicalJson', () => {
    const value = { b: 1, '10': 2, '9': 3, A: 4 };
    expect(prettyJson(value)).toBe('{\n  "10": 2,\n  "9": 3,\n  "A": 4,\n  "b": 1\n}\n');
    expect(canonicalJson(value)).toBe('{"10":2,"9":3,"A":4,"b":1}');
  });

  // The report decoders used to accept any number of runs and any line, so a fraction passed through
  // into results whose types say whole numbers.
  test('the report decoders accept only whole numbers of runs and lines', () => {
    const property = { rule: 'r', operation: 'f', status: 'passed', runs: 1.5 };
    expect(decodePropertyResults([property])).toEqual({ ok: false, error: `A property result is malformed: ${JSON.stringify(property)}` });
    const scenario = { feature: 'f', scenario: 's', line: 2.5, status: 'passed' };
    expect(decodeScenarioResults([scenario])).toEqual({ ok: false, error: `A scenario result is malformed: ${JSON.stringify(scenario)}` });
    expect(decodeScenarioResults([{ feature: 'f', scenario: 's', line: 2, status: 'failed', example: 3.5, step: { keyword: 'When', text: 't', line: 1.5 } }])).toEqual({
      ok: true,
      value: [{ feature: 'f', scenario: 's', line: 2, status: 'failed' }],
    });
  });

  // bodyBlock used to build a pattern from the function name unescaped, so a name with pattern
  // characters threw (an invalid pattern) or matched other names.
  test('bodyBlock matches the function name literally', () => {
    expect(bodyBlock('```ts\nreturn 1;\n```', '(')).toEqual({ ok: true, value: 'return 1;' });
    expect(bodyBlock('```ts\nfunction aXb(): number {\n  return 1;\n}\n```', 'a.b')).toEqual({ ok: true, value: 'function aXb(): number {\n  return 1;\n}' });
    expect(bodyBlock('```ts\nfunction a.b(): number {\n  return 1;\n}\n```', 'a.b')).toEqual({ ok: true, value: 'return 1;' });
  });
});
