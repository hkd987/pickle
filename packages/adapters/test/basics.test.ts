import { describe, expect, test } from 'bun:test';
import { bunData, consoleReporter, leadlineIdentity, sha256, toCoreJson } from '../src/index.ts';
import { errorOf, valueOf } from './helpers.ts';

describe('sha256', () => {
  test('gives the standard digests as lowercase hex', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('hashes UTF-8 text, and different text gives a different digest', () => {
    expect(sha256('café')).toBe(sha256('café'));
    expect(sha256('café')).not.toBe(sha256('cafe'));
    expect(sha256('café')).toMatch(/^[0-9a-f]{64}$/u);
  });
});

describe('leadlineIdentity', () => {
  test('normalizes whitespace and trims', () => {
    expect(leadlineIdentity('  Fee   is\tnever\nnegative  ').normalized).toBe('Fee is never negative');
  });

  test('slugifies the normalized text the way Leadline does', () => {
    expect(leadlineIdentity('Fee is never negative and never exceeds the cap').slug).toBe('fee-never-negative-never-exceeds-cap');
    expect(leadlineIdentity('Café prices are rounded').slug).toBe('cafe-prices-rounded');
    expect(leadlineIdentity('!!!').slug).toBe('rule');
  });

  test('recognizes rule ids', () => {
    expect(leadlineIdentity('fee-cap').isRuleId).toBe(true);
    expect(leadlineIdentity('Fee-Cap').isRuleId).toBe(false);
    expect(leadlineIdentity('fee--cap').isRuleId).toBe(false);
    expect(leadlineIdentity('a'.repeat(65)).isRuleId).toBe(false);
  });

  test('reads the Assumes lines of a rule description', () => {
    const description = '    Assumes: the cap is   positive\n    More text\n    assumes:  totals are whole cents\n    Assumes:   ';
    expect(leadlineIdentity(description).assumes).toEqual(['the cap is positive', 'totals are whole cents']);
    expect(leadlineIdentity('').assumes).toEqual([]);
  });

  test('keeps the text it was asked about', () => {
    expect(leadlineIdentity(' a ').text).toBe(' a ');
  });
});

describe('toCoreJson', () => {
  test('keeps every JSON value as it is', () => {
    expect(toCoreJson(null)).toBeNull();
    expect(toCoreJson('text')).toBe('text');
    expect(toCoreJson(false)).toBe(false);
    expect(toCoreJson(-1.5)).toBe(-1.5);
    expect(toCoreJson({ a: [1, 'two', { b: null }], c: {} })).toEqual({ a: [1, 'two', { b: null }], c: {} });
  });

  test('refuses values JSON cannot hold', () => {
    expect(toCoreJson(Number.NaN)).toBeUndefined();
    expect(toCoreJson(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(toCoreJson(undefined)).toBeUndefined();
    expect(toCoreJson(1n)).toBeUndefined();
    expect(toCoreJson(Symbol('s'))).toBeUndefined();
    expect(toCoreJson(() => 1)).toBeUndefined();
  });

  test('refuses a container when any value inside it is refused', () => {
    expect(toCoreJson([1, Number.NaN])).toBeUndefined();
    expect(toCoreJson({ a: 1, b: undefined })).toBeUndefined();
    expect(toCoreJson({ a: [{ b: () => 1 }] })).toBeUndefined();
  });
});

describe('bunData', () => {
  test('parses YAML to JSON values', () => {
    const value = valueOf(bunData.yaml('name: shop\nversion: 1\nflags: [true, false]\nnested:\n  empty: null\n'));
    expect(value).toEqual({ name: 'shop', version: 1, flags: [true, false], nested: { empty: null } });
  });

  test('reports YAML syntax errors', () => {
    expect(errorOf(bunData.yaml('a: [1, 2\n')).length).toBeGreaterThan(0);
  });

  test('refuses YAML values JSON cannot represent', () => {
    expect(errorOf(bunData.yaml('limit: .inf\n'))).toBe('The YAML holds a value JSON cannot represent.');
  });

  test('parses JSON', () => {
    expect(valueOf(bunData.json('{"a":[1,"x",null]}'))).toEqual({ a: [1, 'x', null] });
    expect(valueOf(bunData.json('3'))).toBe(3);
  });

  test('reports JSON syntax errors with the parser message', () => {
    expect(errorOf(bunData.json('{"a":'))).toContain('JSON');
  });

  test('refuses JSON numbers that overflow to infinity', () => {
    expect(errorOf(bunData.json('[1e999]'))).toBe('The JSON holds a value JSON cannot represent.');
  });
});

describe('consoleReporter', () => {
  test('writes each progress line with a newline', () => {
    const written: string[] = [];
    const reporter = consoleReporter((text) => {
      written.push(text);
    });
    reporter.progress('Reading features');
    reporter.progress('Done');
    expect(written).toEqual(['Reading features\n', 'Done\n']);
  });
});
