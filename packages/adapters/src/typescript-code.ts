import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import ts from 'typescript';
import type { Diagnostic } from '@pickle/core';

/** Globals generated logic may not reach: each is I/O, time, randomness, reflection or escape. */
const LOGIC_FORBIDDEN = [
  'Date', 'fetch', 'process', 'Bun', 'Deno', 'globalThis', 'window', 'self', 'eval', 'Function', 'console', 'require', 'module', 'exports',
  'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'crypto', 'performance', 'Intl', 'Atomics', 'SharedArrayBuffer',
  'WebAssembly', 'Worker', 'XMLHttpRequest', 'WebSocket', 'Proxy', 'Reflect', 'navigator', 'localStorage', '__dirname', '__filename',
];

/** Property names that lead from any value to the Function constructor or a prototype. */
const ESCAPE_PROPERTIES = new Set(['constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);

/** Globals step definitions may not reach: they test through the World only. */
const STEPS_FORBIDDEN = [
  'Date', 'fetch', 'process', 'Bun', 'Deno', 'globalThis', 'window', 'self', 'eval', 'Function', 'require', 'module', 'exports',
  'setTimeout', 'setInterval', 'setImmediate', 'crypto', 'performance', 'XMLHttpRequest', 'WebSocket', 'Proxy', 'console', '__dirname', '__filename',
];

const SUPPRESSION = /@ts-(?:ignore|expect-error|nocheck)|eslint-disable/u;

/** A sibling logic module: generated functions import the functions they use from `./<name>.ts`. */
const SIBLING = /^\.\/[a-z0-9]+(?:-[a-z0-9]+)*\.ts$/u;

interface LintRules {
  readonly forbidden: ReadonlySet<string>;
  /** The one module that may be imported, types only. */
  readonly importFrom: string;
  /** Whether value imports from sibling modules are allowed (functions using other functions). */
  readonly allowSiblings: boolean;
  /** Whether `import * as T` from `importFrom` is allowed: how a library's function reaches its types module. */
  readonly allowTypesNamespace: boolean;
  readonly allowThrow: boolean;
  /** Whether try statements are allowed: a pure body has nothing to recover from, and a catch there hid a failure. */
  readonly allowCatch: boolean;
  readonly allowAsync: boolean;
  readonly allowClasses: boolean;
  /** Whether `x[k] = v` is allowed. With a key from data, "__proto__" replaces the prototype instead of becoming a field. */
  readonly allowComputedKeys: boolean;
}

/** An assignment, plain or compound, to `x[k]` where k is not a literal. */
function isComputedKeyAssignment(node: ts.Node): boolean {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind < ts.SyntaxKind.FirstAssignment || node.operatorToken.kind > ts.SyntaxKind.LastAssignment) {
    return false;
  }
  const target = node.left;
  return ts.isElementAccessExpression(target) && !ts.isStringLiteral(target.argumentExpression) && !ts.isNumericLiteral(target.argumentExpression);
}

function isReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return false;
  }
  if (ts.isQualifiedName(parent) && parent.right === node) {
    return false;
  }
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) {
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

/** The property a member access names, when it is written as a name or a string literal. */
function accessedName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/** `Math` may be used only as `Math.<name>`, so its members cannot be reached in a way the lint cannot see. */
function isPlainMathUse(node: ts.Identifier): boolean {
  return ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node && node.parent.name.text !== 'random';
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
    const property = accessedName(node);
    if (ts.isImportDeclaration(node)) {
      const from = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '';
      const typeOnly = from === rules.importFrom && node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
      const sibling = rules.allowSiblings && SIBLING.test(from) && node.importClause !== undefined;
      const bindings = node.importClause?.namedBindings;
      const namespace =
        rules.allowTypesNamespace &&
        from === rules.importFrom &&
        node.importClause?.name === undefined &&
        bindings !== undefined &&
        ts.isNamespaceImport(bindings) &&
        bindings.name.text === 'T';
      if (!typeOnly && !sibling && !namespace) {
        const allowed = [`\`import type\` from '${rules.importFrom}'`, ...(rules.allowTypesNamespace ? [`\`import * as T\` from '${rules.importFrom}'`] : []), ...(rules.allowSiblings ? ['imports of sibling functions'] : [])];
        const listed = allowed.length > 1 ? `${allowed.slice(0, -1).join(', ')} and ${allowed.at(-1) ?? ''}` : allowed.join('');
        report(node, `Only ${listed} ${allowed.length > 1 ? 'are' : 'is'} allowed here; found an import from '${from}'.`);
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      const from = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '';
      report(node, `Only \`import type\` from '${rules.importFrom}' is allowed here; found an export from '${from}'.`);
    } else if (property !== undefined && ESCAPE_PROPERTIES.has(property)) {
      report(node, `Uses .${property}, which reaches outside what this code may touch.`);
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
    } else if (ts.isTryStatement(node) && !rules.allowCatch) {
      report(node, 'Catches an exception: a pure function has nothing to recover from, and a catch hides the failure the checks must see. Fix what throws instead.');
    } else if ((ts.isClassDeclaration(node) || ts.isClassExpression(node)) && !rules.allowClasses) {
      report(node, 'Declares a class: use plain functions and objects.');
    } else if (ts.isAwaitExpression(node) && !rules.allowAsync) {
      report(node, 'Uses await: the function is synchronous.');
    } else if (hasModifier(node, ts.SyntaxKind.AsyncKeyword) && !rules.allowAsync) {
      report(node, 'Declares an async function: the function is synchronous.');
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math' && node.name.text === 'random') {
      report(node, 'Uses Math.random: results must depend only on the input.');
    } else if (ts.isIdentifier(node) && node.text === 'Math' && isReference(node) && !isPlainMathUse(node) && !ts.isPropertyAccessExpression(node.parent)) {
      report(node, 'Uses Math other than as Math.<function>, which hides what it calls: write Math.<function>(...).');
    } else if (ts.isIdentifier(node) && rules.forbidden.has(node.text) && isReference(node)) {
      report(node, `Uses ${node.text}, which is outside what this code may touch.`);
    } else if (!rules.allowComputedKeys && isComputedKeyAssignment(node)) {
      report(node, 'Assigns with a computed key: with a key from data, "__proto__" replaces the prototype instead of becoming a field. Build objects with Object.fromEntries, lists with map or a spread.');
    } else if (node.kind === ts.SyntaxKind.DebuggerStatement || ts.isWithStatement(node)) {
      report(node, 'Uses a statement that is not allowed.');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** The type gate: every diagnostic of the app's own program, and every file the program read. */
interface Checked {
  readonly diagnostics: readonly Diagnostic[];
  readonly read: readonly string[];
}

/**
 * Type-checks an app. Given a build-info file, the check is incremental: TypeScript keeps each
 * file's version and diagnostics there, and checks again only the files that changed and the
 * files a change can reach, as `tsc --incremental` does. The file is written after the check.
 */
export function typeCheckApp(appDir: string, typeRoots: readonly string[], buildInfo?: string): Checked {
  const configPath = `${appDir}/tsconfig.json`;
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error !== undefined) {
    return { diagnostics: [{ file: 'tsconfig.json', line: 1, message: ts.flattenDiagnosticMessageText(read.error.messageText, '\n') }], read: [] };
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, appDir, { typeRoots: [...typeRoots] });
  if (buildInfo === undefined) {
    const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
    return checked(appDir, [...parsed.errors, ...ts.getPreEmitDiagnostics(program)], program);
  }
  const options: ts.CompilerOptions = { ...parsed.options, incremental: true, tsBuildInfoFile: buildInfo };
  const host = keptFilesHost(options);
  const program = ts.createProgram({ rootNames: parsed.fileNames, options, host });
  const builder = builderFrom(program, host, options);
  const diagnostics = ts.sortAndDeduplicateDiagnostics([
    ...builder.getConfigFileParsingDiagnostics(),
    ...builder.getOptionsDiagnostics(),
    ...builder.getSyntacticDiagnostics(),
    ...builder.getGlobalDiagnostics(),
    ...builder.getSemanticDiagnostics(),
  ]);
  builder.emit(undefined, (fileName, text) => {
    writeAtomically(fileName, text);
  });
  return checked(appDir, [...parsed.errors, ...diagnostics], program);
}

function checked(appDir: string, diagnostics: readonly ts.Diagnostic[], program: ts.Program): Checked {
  return {
    diagnostics: diagnostics.map((d) => {
      const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      if (d.file === undefined) {
        return { file: '(project)', line: 0, message };
      }
      const line = d.start === undefined ? 0 : d.file.getLineAndCharacterOfPosition(d.start).line + 1;
      return { file: relative(appDir, d.file.fileName).split('\\').join('/'), line, message };
    }),
    read: program.getSourceFiles().map((file) => file.fileName),
  };
}

/**
 * The builder for a program, with the state the last check left in the build-info file. A file
 * that cannot be read as that state, damaged or from another TypeScript, means a full check.
 */
function builderFrom(program: ts.Program, host: ts.CompilerHost, options: ts.CompilerOptions): ts.EmitAndSemanticDiagnosticsBuilderProgram {
  try {
    return ts.createEmitAndSemanticDiagnosticsBuilderProgram(program, host, ts.readBuilderProgram(options, host));
  } catch (error) {
    process.stderr.write(`pickle: could not read the last type check's state, so every file is checked: ${error instanceof Error ? error.message : String(error)}\n`);
    return ts.createEmitAndSemanticDiagnosticsBuilderProgram(program, host);
  }
}

function writeAtomically(fileName: string, text: string): void {
  mkdirSync(dirname(fileName), { recursive: true });
  const temporary = `${fileName}.${process.pid}.tmp`;
  writeFileSync(temporary, text, 'utf8');
  renameSync(temporary, fileName);
}

interface KeptFile {
  readonly form: string;
  readonly file: ts.SourceFile;
}

/** The files the last incremental check in this process parsed, for one set of compiler options. */
let keptFiles: { readonly options: string; readonly files: ReadonlyMap<string, KeptFile> } | undefined;

/**
 * A compiler host that hands back a file the last check parsed when its text and the way it is
 * parsed are unchanged, as TypeScript's watch mode does. A repair round then parses only what it
 * rewrote. Only the files this check reads are kept for the next.
 */
function keptFilesHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createIncrementalCompilerHost(options);
  const parse = host.getSourceFile.bind(host);
  const key = JSON.stringify([ts.version, options]);
  const before = keptFiles?.options === key ? keptFiles.files : new Map<string, KeptFile>();
  const files = new Map<string, KeptFile>();
  keptFiles = { options: key, files };
  host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile) => {
    const form = typeof languageVersionOrOptions === 'object'
      ? JSON.stringify([languageVersionOrOptions.languageVersion, languageVersionOrOptions.impliedNodeFormat ?? null, languageVersionOrOptions.jsDocParsingMode ?? null])
      : String(languageVersionOrOptions);
    const kept = before.get(fileName);
    if (kept?.form === form && shouldCreateNewSourceFile !== true && ts.sys.readFile(fileName) === kept.file.text) {
      files.set(fileName, kept);
      return kept.file;
    }
    const file = parse(fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile);
    if (file !== undefined) {
      files.set(fileName, { form, file });
    }
    return file;
  };
  return host;
}

export function lintLogic(file: string, source: string): readonly Diagnostic[] {
  return lint(file, source, { forbidden: new Set(LOGIC_FORBIDDEN), importFrom: '../types/index.ts', allowSiblings: true, allowTypesNamespace: true, allowThrow: false, allowCatch: false, allowAsync: false, allowClasses: false, allowComputedKeys: false });
}

export function lintWorkflow(file: string, source: string): readonly Diagnostic[] {
  return lint(file, source, { forbidden: new Set(LOGIC_FORBIDDEN), importFrom: '../types/index.ts', allowSiblings: true, allowTypesNamespace: true, allowThrow: false, allowCatch: false, allowAsync: true, allowClasses: false, allowComputedKeys: false });
}

export function lintSteps(file: string, source: string): readonly Diagnostic[] {
  return lint(file, source, { forbidden: new Set(STEPS_FORBIDDEN), importFrom: '@pickle/runtime', allowSiblings: false, allowTypesNamespace: false, allowThrow: true, allowCatch: true, allowAsync: true, allowClasses: false, allowComputedKeys: true });
}
