import { relative } from 'node:path';
import ts from 'typescript';
import type { Diagnostic } from '@pickle/core';
import type { CodeChecker } from '@pickle/ports';

/** Globals generated logic may not reach: each is I/O, time, randomness, reflection or escape. */
const LOGIC_FORBIDDEN = [
  'Date', 'fetch', 'process', 'Bun', 'Deno', 'globalThis', 'window', 'self', 'eval', 'Function', 'console', 'require', 'module', 'exports',
  'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'crypto', 'performance', 'Intl', 'Atomics', 'SharedArrayBuffer',
  'WebAssembly', 'Worker', 'XMLHttpRequest', 'WebSocket', 'Proxy', 'navigator', 'localStorage', '__dirname', '__filename',
];

/** Globals step definitions may not reach: they test through the World only. */
const STEPS_FORBIDDEN = [
  'Date', 'fetch', 'process', 'Bun', 'Deno', 'globalThis', 'window', 'self', 'eval', 'Function', 'require', 'module', 'exports',
  'setTimeout', 'setInterval', 'setImmediate', 'crypto', 'performance', 'XMLHttpRequest', 'WebSocket', 'Proxy', 'console', '__dirname', '__filename',
];

const SUPPRESSION = /@ts-(?:ignore|expect-error|nocheck)|eslint-disable/u;

interface LintRules {
  readonly forbidden: ReadonlySet<string>;
  readonly importFrom: string;
  readonly allowThrow: boolean;
  readonly allowAsync: boolean;
  readonly allowClasses: boolean;
}

function isReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return false;
  }
  if (ts.isQualifiedName(parent) && parent.right === node) {
    return false;
  }
  if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node) {
    return false;
  }
  if (ts.isBindingElement(parent) && parent.propertyName === node) {
    return false;
  }
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    return false;
  }
  return true;
}

function isAsConst(node: ts.AsExpression): boolean {
  return ts.isTypeReferenceNode(node.type) && ts.isIdentifier(node.type.typeName) && node.type.typeName.text === 'const';
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

function lint(file: string, source: string, rules: LintRules): readonly Diagnostic[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Diagnostic[] = [];
  const report = (node: ts.Node, message: string): void => {
    found.push({ file, line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1, message });
  };
  source.split('\n').forEach((text, index) => {
    if (SUPPRESSION.test(text)) {
      found.push({ file, line: index + 1, message: 'Suppression comments are not allowed: fix the code instead.' });
    }
  });
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const from = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '';
      if (from !== rules.importFrom || node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
        report(node, `Only \`import type\` from '${rules.importFrom}' is allowed here; found an import from '${from}'.`);
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      report(node, 'Dynamic import() is not allowed.');
    } else if (node.kind === ts.SyntaxKind.AnyKeyword) {
      report(node, 'Uses `any`: give the value its real type.');
    } else if (ts.isAsExpression(node) && !isAsConst(node)) {
      report(node, 'Uses a type assertion (`as`): make the types line up instead.');
    } else if (ts.isTypeAssertionExpression(node)) {
      report(node, 'Uses a type assertion: make the types line up instead.');
    } else if (ts.isNonNullExpression(node)) {
      report(node, 'Uses a non-null assertion (`!`): handle the missing case.');
    } else if (ts.isThrowStatement(node) && !rules.allowThrow) {
      report(node, 'Throws: handle every input and return a result.');
    } else if ((ts.isClassDeclaration(node) || ts.isClassExpression(node)) && !rules.allowClasses) {
      report(node, 'Declares a class: use plain functions and objects.');
    } else if (ts.isAwaitExpression(node) && !rules.allowAsync) {
      report(node, 'Uses await: the function is synchronous.');
    } else if (hasModifier(node, ts.SyntaxKind.AsyncKeyword) && !rules.allowAsync) {
      report(node, 'Declares an async function: the function is synchronous.');
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math' && node.name.text === 'random') {
      report(node, 'Uses Math.random: results must depend only on the input.');
    } else if (ts.isIdentifier(node) && rules.forbidden.has(node.text) && isReference(node)) {
      report(node, `Uses ${node.text}, which is outside what this code may touch.`);
    } else if (node.kind === ts.SyntaxKind.DebuggerStatement || ts.isWithStatement(node)) {
      report(node, 'Uses a statement that is not allowed.');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** The type gate and the lints, on the TypeScript compiler API. */
export function typescriptChecker(options: { readonly typeRoots: readonly string[] }): CodeChecker {
  return {
    typeCheck(appDir: string): Promise<readonly Diagnostic[]> {
      const configPath = `${appDir}/tsconfig.json`;
      const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
      if (read.error !== undefined) {
        return Promise.resolve([{ file: 'tsconfig.json', line: 1, message: ts.flattenDiagnosticMessageText(read.error.messageText, '\n') }]);
      }
      const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, appDir, { typeRoots: [...options.typeRoots] });
      const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
      const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
      return Promise.resolve(
        diagnostics.map((d) => {
          const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
          if (d.file === undefined) {
            return { file: '(project)', line: 0, message };
          }
          const line = d.start === undefined ? 0 : d.file.getLineAndCharacterOfPosition(d.start).line + 1;
          return { file: relative(appDir, d.file.fileName).split('\\').join('/'), line, message };
        }),
      );
    },
    lintLogic(file, source) {
      return lint(file, source, { forbidden: new Set(LOGIC_FORBIDDEN), importFrom: '../types/index.ts', allowThrow: false, allowAsync: false, allowClasses: false });
    },
    lintSteps(file, source) {
      return lint(file, source, { forbidden: new Set(STEPS_FORBIDDEN), importFrom: '@pickle/runtime', allowThrow: true, allowAsync: true, allowClasses: false });
    },
  };
}
