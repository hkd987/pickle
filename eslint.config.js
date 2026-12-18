// ESLint flat config. Import rules are generated from architecture.json, the single source of truth
// for module layering; pure modules also get the determinism rules below.
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const architecture = JSON.parse(readFileSync(new URL('./architecture.json', import.meta.url), 'utf8'));
const modules = architecture.modules;
const builtins = [...builtinModules.filter((m) => !m.startsWith('_')), ...builtinModules.map((m) => `node:${m}`)];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * The third-party packages architecture.json's vendors let a module's tests import: those whose
 * allowedIn names every package's tests, or this module's own. A pattern such as "@cucumber/*"
 * covers every package under that scope.
 */
function testVendors(module) {
  const own = `${module.path.replace(/\/src$/, '')}/test/**`;
  return (architecture.vendors ?? [])
    .filter((v) => v.allowedIn.some((glob) => glob === 'packages/*/test/**' || glob === own))
    .flatMap((v) => v.packages.map((name) => `${name.split('*').map(escape).join('[^/]+')}$`));
}

/** no-restricted-imports options for one module's source (or test) files. */
function restrictedImports(module, { tests }) {
  const forbidden = modules.filter((m) => m.name !== module.name && !module.dependsOn.includes(m.name)).map((m) => `@pickle/${m.name}`);
  const patterns = [];
  if (forbidden.length > 0) {
    patterns.push({
      regex: `^(${forbidden.map(escape).join('|')})(/.*)?$`,
      message: `architecture.json: module "${module.name}" may import only [${module.dependsOn.join(', ')}].`,
    });
  }
  if (!module.thirdParty) {
    const allowed = ['\\.', '@pickle/', 'node:', 'bun:', 'bun$', ...(tests ? testVendors(module) : [])];
    patterns.push({
      regex: `^(?!(${allowed.join('|')}))(?!(${builtinModules.map(escape).join('|')})$)`,
      message: `architecture.json: module "${module.name}" may not import third-party packages; put them behind a port in adapters.`,
    });
  }
  if (!module.builtins && !tests) {
    patterns.push({
      regex: '^(node:|bun:|bun$)',
      message: `architecture.json: module "${module.name}" may not import built-in modules; use a port.`,
    });
  }
  const paths = !module.builtins && !tests
    ? builtins.map((b) => ({ name: b, message: `architecture.json: module "${module.name}" may not import Node built-ins; use a port.` }))
    : [];
  return ['error', { paths, patterns }];
}

/**
 * Syntax banned in every source file, each a mistake made here more than twice. The message names
 * the fix, so the next occurrence costs one lint run.
 */
const SAFETY_SYNTAX = [
  {
    selector: 'AssignmentExpression > MemberExpression.left[computed=true]:not([property.type="Literal"])',
    message:
      'No computed-key assignment: with data-supplied keys, "__proto__" replaces the prototype instead of becoming a field. Build objects with Object.fromEntries, arrays with map or a spread.',
  },
];

/** Array.isArray widens a JSON array to any[]; only the guard files call it. */
const IS_ARRAY = {
  selector: 'CallExpression[callee.object.name="Array"][callee.property.name="isArray"]',
  message: 'Use isJsonArray (@pickle/core) or isJsonList (@pickle/runtime): Array.isArray widens JSON arrays to any[].',
};
const IS_ARRAY_GUARDS = ['packages/runtime/src/json.ts', 'packages/runtime/src/http.ts', 'packages/adapters/src/basics.ts'];

const PURE_SYNTAX = [
  { selector: 'ThrowStatement', message: 'A pure module returns results and does not throw.' },
  { selector: 'ClassDeclaration', message: 'A pure module is plain functions; no classes.' },
  { selector: 'ClassExpression', message: 'A pure module is plain functions; no classes.' },
  { selector: 'AwaitExpression', message: 'A pure module is synchronous.' },
  { selector: 'FunctionDeclaration[async=true]', message: 'A pure module is synchronous.' },
  { selector: 'ArrowFunctionExpression[async=true]', message: 'A pure module is synchronous.' },
];

/** The guard files may call Array.isArray; everything else about them is checked as usual. */
const guardConfigs = IS_ARRAY_GUARDS.map((file) => ({
  files: [file],
  rules: {
    'no-restricted-syntax': ['error', ...SAFETY_SYNTAX, ...(modules.some((m) => m.pure && file.startsWith(`${m.path}/`)) ? PURE_SYNTAX : [])],
  },
}));

const moduleConfigs = modules.flatMap((module) => [
  {
    files: [`${module.path}/**/*.ts`],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-imports': restrictedImports(module, { tests: false }) },
  },
  {
    files: [`${module.path}/**/*.test.ts`, `${module.path.replace(/\/src$/, '')}/test/**/*.ts`],
    rules: { 'no-restricted-imports': restrictedImports(module, { tests: true }) },
  },
]);

const pureConfigs = modules
  .filter((m) => m.pure)
  .map((module) => ({
    files: [`${module.path}/**/*.ts`],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': ['error', 'Date', 'process', 'globalThis', 'console', 'setTimeout', 'setInterval', 'fetch', 'Intl', 'Bun', 'crypto'],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'A pure module reads no randomness.' },
        { property: 'toLocaleString', message: 'A pure module reads no locale.' },
        { property: 'localeCompare', message: 'A pure module reads no locale.' },
      ],
      'no-restricted-syntax': ['error', ...SAFETY_SYNTAX, IS_ARRAY, ...PURE_SYNTAX],
    },
  }));

export default tseslint.config(
  // Generated code is checked by pickle's own gates, not by this repository's style rules: build output
  // (.pickle), and pickle's modules built by pickle from spec/pickle (src/self, kept identical to what
  // pickle generates by the e2e self-host test).
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'examples/**', '**/.pickle/**', '.deps/**', '**/fixtures/**', 'packages/*/src/self/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      eqeqeq: 'error',
      'no-console': 'error',
    },
  },
  {
    files: ['packages/*/src/**/*.ts', 'tools/**/*.ts'],
    ignores: ['**/*.test.ts', ...modules.filter((m) => m.pure).map((m) => `${m.path}/**/*.ts`)],
    rules: { 'no-restricted-syntax': ['error', ...SAFETY_SYNTAX, IS_ARRAY] },
  },
  ...pureConfigs,
  ...guardConfigs,
  {
    files: ['tools/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.test.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  ...moduleConfigs,
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { URL: 'readonly', process: 'readonly', console: 'readonly' } },
  },
);
