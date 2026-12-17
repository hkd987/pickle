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
    const allowed = ['\\.', '@pickle/', 'node:', 'bun:', 'bun$', ...(tests ? ['fast-check'] : [])];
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
      'no-restricted-syntax': [
        'error',
        { selector: 'ThrowStatement', message: 'A pure module returns results and does not throw.' },
        { selector: 'ClassDeclaration', message: 'A pure module is plain functions; no classes.' },
        { selector: 'ClassExpression', message: 'A pure module is plain functions; no classes.' },
        { selector: 'AwaitExpression', message: 'A pure module is synchronous.' },
        { selector: 'FunctionDeclaration[async=true]', message: 'A pure module is synchronous.' },
        { selector: 'ArrowFunctionExpression[async=true]', message: 'A pure module is synchronous.' },
      ],
    },
  }));

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'examples/**', '**/.pickle/**', '.deps/**', '**/fixtures/**'] },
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
  ...pureConfigs,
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
