import { describe, expect, test } from 'bun:test';
import {
  camelCase,
  canonicalJson,
  codeBlock,
  collectionPath,
  decodeConfig,
  isJsonArray,
  isObject,
  isStringArray,
  kebabCase,
  moduleBlock,
  ok,
  pascalCase,
  plural,
  prettyJson,
  snakeCase,
  bodyBlock,
  TECHNOLOGY_WORDS,
} from '../src/index.ts';

describe('names', () => {
  test('case conversions', () => {
    expect(camelCase('apply-coupon')).toBe('applyCoupon');
    expect(camelCase('ApplyCoupon')).toBe('applyCoupon');
    expect(pascalCase('applyCoupon')).toBe('ApplyCoupon');
    expect(kebabCase('CartItem')).toBe('cart-item');
    expect(kebabCase('HTTPServer')).toBe('http-server');
    expect(snakeCase('CartStatus')).toBe('cart_status');
  });
  test('plurals and collection paths', () => {
    expect(plural('cart')).toBe('carts');
    expect(plural('box')).toBe('boxes');
    expect(plural('category')).toBe('categories');
    expect(plural('day')).toBe('days');
    expect(collectionPath('CartItem')).toBe('cart-items');
    expect(collectionPath('Address')).toBe('addresses');
    expect(collectionPath('--')).toBe('items');
  });
});

describe('json', () => {
  test('canonical JSON sorts keys at every depth', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: null }] })).toBe('{"a":[{"c":null,"d":2}],"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });
  test('pretty JSON sorts keys and ends with a newline', () => {
    expect(prettyJson({ b: true, a: ['x'] })).toBe('{\n  "a": [\n    "x"\n  ],\n  "b": true\n}\n');
  });
  test('guards', () => {
    expect(isObject({})).toBe(true);
    expect(isObject([])).toBe(false);
    expect(isObject(null)).toBe(false);
    expect(isJsonArray([1])).toBe(true);
    expect(isJsonArray({})).toBe(false);
    expect(isStringArray(['a', 'b'])).toBe(true);
    expect(isStringArray(['a', 1])).toBe(false);
  });
});

describe('config', () => {
  test('defaults fill in a minimal config', () => {
    const result = decodeConfig({ schemaVersion: 1, name: 'shop' }, TECHNOLOGY_WORDS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.features).toEqual(['features/**/*.feature']);
      expect(result.value.shape).toBe('shape.yaml');
      expect(result.value.profile).toEqual({ kind: 'builtin', name: 'bun-service' });
      expect(result.value.build).toEqual({ repairRetries: 3, model: 'sonnet', testModel: 'sonnet', propertyRuns: 200, targets: ['bun-linux-x64'] });
    }
  });
  test('reads every setting', () => {
    const result = decodeConfig({
      schemaVersion: 1,
      name: 'shop',
      features: ['specs/*.feature'],
      shape: 'model.yaml',
      profile: { source: 'path:profiles/acme' },
      settings: { region: 'eu' },
      subjectWords: ['json', 'status code'],
      build: { repairRetries: 1, model: 'a', testModel: 'b', propertyRuns: 50, targets: ['bun-linux-arm64'] },
    }, TECHNOLOGY_WORDS);
    expect(result).toEqual({
      ok: true,
      value: {
        schemaVersion: 1,
        name: 'shop',
        kind: 'service',
        features: ['specs/*.feature'],
        shape: 'model.yaml',
        profile: { kind: 'path', path: 'profiles/acme' },
        settings: [{ name: 'region', value: 'eu' }],
        subjectWords: ['json', 'status code'],
        build: { repairRetries: 1, model: 'a', testModel: 'b', propertyRuns: 50, targets: ['bun-linux-arm64'] },
      },
    });
  });
  test('reports every problem', () => {
    const result = decodeConfig({
      schemaVersion: 2,
      name: 'Bad Name',
      features: [],
      shape: '',
      extra: true,
      profile: { source: 'npm:acme', other: 1 },
      settings: { a: 1 },
      subjectWords: ['money'],
      build: { repairRetries: 99, model: '', targets: ['amiga'], unknown: 1 },
    }, TECHNOLOGY_WORDS);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const text = result.error.join('\n');
      for (const part of ['extra: unknown key', 'schemaVersion', 'name:', 'features:', 'shape:', 'npm: and git:', 'profile.other', 'settings.a', 'subjectWords:', 'build.repairRetries', 'build.model', 'build.targets', 'build.unknown']) {
        expect(text).toContain(part);
      }
    }
  });
  test('rejects profiles outside the repository and malformed sections', () => {
    for (const profile of [{ source: 'path:../x' }, { source: 'path:/abs' }, { source: 'other' }, { nope: 1 }, 'x']) {
      expect(decodeConfig({ schemaVersion: 1, name: 'a', profile }, TECHNOLOGY_WORDS).ok).toBe(false);
    }
    expect(decodeConfig({ schemaVersion: 1, name: 'a', build: 'fast' }, TECHNOLOGY_WORDS).ok).toBe(false);
    expect(decodeConfig({ schemaVersion: 1, name: 'a', settings: [] }, TECHNOLOGY_WORDS).ok).toBe(false);
    // Subject words must be technology words, in lower case as the list has them.
    for (const subjectWords of ['json', ['JSON'], [1]]) {
      expect(decodeConfig({ schemaVersion: 1, name: 'a', subjectWords }, TECHNOLOGY_WORDS).ok).toBe(false);
    }
    expect(decodeConfig([], TECHNOLOGY_WORDS).ok).toBe(false);
  });
});

describe('model replies', () => {
  test('exactly one code block in the language', () => {
    expect(codeBlock('text\n```ts\nconst a = 1;\n```\n', ['ts'])).toEqual(ok('const a = 1;'));
    expect(codeBlock('no block', ['ts']).ok).toBe(false);
    expect(codeBlock('```ts\na\n```\n```ts\nb\n```', ['ts']).ok).toBe(false);
    expect(codeBlock('```json\n{}\n```', ['ts']).ok).toBe(false);
  });
  test('a body block accepts a bare body or the whole function', () => {
    expect(bodyBlock('```ts\nreturn { total: 0 };\n```', 'applyCoupon')).toEqual(ok('return { total: 0 };'));
    expect(bodyBlock('```typescript\nexport function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {\n  return { total: 0 };\n}\n```', 'applyCoupon')).toEqual(
      ok('return { total: 0 };'),
    );
    expect(bodyBlock('```ts\nfunction applyCoupon(input: X): Y {\n  return 1;\n```', 'applyCoupon').ok).toBe(false);
    expect(bodyBlock('```ts\n\n```', 'applyCoupon').ok).toBe(false);
    // A function's signature can have list types, with brackets and parentheses.
    expect(bodyBlock('```ts\nexport function grid(cells: readonly (readonly number[])[]): readonly string[] {\n  return [];\n}\n```', 'grid')).toEqual(ok('return [];'));
    expect(bodyBlock('none', 'applyCoupon').ok).toBe(false);
  });
  test('module blocks end with a newline', () => {
    expect(moduleBlock('```ts\nexport const steps = [];\n```')).toEqual(ok('export const steps = [];\n'));
    expect(moduleBlock('```ts\n  \n```').ok).toBe(false);
    expect(moduleBlock('nothing').ok).toBe(false);
  });
});
