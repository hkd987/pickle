// Small breaks in a generated body, each the kind of slip a person or a model makes: a comparison
// turned round, a number one off, a check left out. tools/plant-bugs.ts plants them, to see which the
// gates miss (docs/planted-bugs.md).
import { join } from 'node:path';
import ts from 'typescript';

export interface Break {
  /** 1-based line of the file the break is on. */
  readonly line: number;
  readonly before: string;
  readonly after: string;
  /** The whole file with the break in it. */
  readonly source: string;
}

const START = '// --- body:';
const END = '// --- end of body ---';

const OPERATORS: ReadonlyMap<ts.SyntaxKind, string> = new Map([
  [ts.SyntaxKind.EqualsEqualsEqualsToken, '!=='],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, '==='],
  [ts.SyntaxKind.LessThanToken, '<='],
  [ts.SyntaxKind.LessThanEqualsToken, '<'],
  [ts.SyntaxKind.GreaterThanToken, '>='],
  [ts.SyntaxKind.GreaterThanEqualsToken, '>'],
  [ts.SyntaxKind.AmpersandAmpersandToken, '||'],
  [ts.SyntaxKind.BarBarToken, '&&'],
  [ts.SyntaxKind.PlusToken, '-'],
  [ts.SyntaxKind.MinusToken, '+'],
  [ts.SyntaxKind.AsteriskToken, '/'],
  [ts.SyntaxKind.SlashToken, '*'],
  [ts.SyntaxKind.PlusEqualsToken, '-='],
  [ts.SyntaxKind.MinusEqualsToken, '+='],
]);

/** Methods and what each is swapped for. */
const SWAPS: ReadonlyMap<string, string> = new Map([
  ['max', 'min'],
  ['min', 'max'],
  ['floor', 'ceil'],
  ['ceil', 'floor'],
  ['round', 'floor'],
  ['trunc', 'ceil'],
  ['some', 'every'],
  ['every', 'some'],
  ['startsWith', 'endsWith'],
  ['endsWith', 'startsWith'],
]);

/** Methods whose call can be left out, so what they were called on is used as it was. */
const LEFT_OUT: ReadonlySet<string> = new Set(['trim', 'trimStart', 'trimEnd', 'toLowerCase', 'toUpperCase', 'sort', 'toSorted', 'reverse', 'filter', 'slice']);

/** Every break of a logic file's generated body, in order. */
export function breaksOf(file: string, source: string): readonly Break[] {
  const from = source.indexOf(START);
  const to = source.indexOf(END);
  if (from < 0 || to < 0) {
    throw new Error(`${file} has no generated body.`);
  }
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const breaks = new Map<string, Break>();
  const put = (node: ts.Node, after: string, shown: ts.Node = node): void => {
    const [start, end] = [node.getStart(parsed), node.getEnd()];
    const broken = source.slice(0, start) + after + source.slice(end);
    const [a, b] = [shown.getStart(parsed), shown.getEnd()];
    breaks.set(broken, {
      line: parsed.getLineAndCharacterOfPosition(start).line + 1,
      before: oneLine(source.slice(a, b)),
      after: oneLine(source.slice(a, start) + after + source.slice(end, b)),
      source: broken,
    });
  };
  const visit = (node: ts.Node): void => {
    if (node.getEnd() > from && node.getStart(parsed) < to) {
      if (node.getStart(parsed) >= from && node.getEnd() <= to) {
        breakNode(node, put);
      }
      ts.forEachChild(node, visit);
    }
  };
  visit(parsed);
  return [...breaks.values()].filter((each) => each.source !== source).sort((a, b) => a.line - b.line);
}

function breakNode(node: ts.Node, put: (node: ts.Node, after: string, shown?: ts.Node) => void): void {
  if (ts.isBinaryExpression(node)) {
    const other = OPERATORS.get(node.operatorToken.kind);
    if (other !== undefined) {
      put(node.operatorToken, other, node);
    }
  } else if (ts.isIfStatement(node)) {
    put(node.expression, 'false');
    put(node.expression, 'true');
  } else if (ts.isConditionalExpression(node)) {
    put(node, node.whenTrue.getText());
    put(node, node.whenFalse.getText());
  } else if (ts.isNumericLiteral(node)) {
    const value = Number(node.text);
    put(node, String(value + 1), node.parent);
    put(node, value === 0 ? '(-1)' : String(value - 1), node.parent);
  } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    put(node, JSON.stringify(`${node.text}~`), node.parent);
  } else if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    put(node, node.kind === ts.SyntaxKind.TrueKeyword ? 'false' : 'true', node.parent);
  } else if (ts.isPrefixUnaryExpression(node)) {
    put(node, node.operand.getText());
  } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { name, expression } = node.expression;
    const other = SWAPS.get(name.text);
    if (other !== undefined) {
      put(name, other, node);
    }
    if (LEFT_OUT.has(name.text)) {
      put(node, expression.getText());
    }
  } else if (ts.isExpressionStatement(node) || ts.isContinueStatement(node) || ts.isBreakStatement(node)) {
    put(node, ';');
  }
}

/** Code on one line, short enough to read in a list. */
function oneLine(code: string): string {
  const text = code.replaceAll(/\s+/gu, ' ').trim();
  return text === ';' ? '(left out)' : text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

/**
 * Says whether a built app still passes the type check with other text in one of its files. Only
 * that file is checked, so a break in a body whose signature has not changed takes milliseconds.
 */
export function fileTypeCheck(app: string, typeRoots: readonly string[]): (file: string, source: string) => boolean {
  const config = ts.readConfigFile(join(app, 'tsconfig.json'), (path) => ts.sys.readFile(path));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, app);
  const options: ts.CompilerOptions = { ...parsed.options, typeRoots: [...typeRoots] };
  let changed = { path: '', source: '', version: 0 };
  const service = ts.createLanguageService({
    getCompilationSettings: () => options,
    getScriptFileNames: () => parsed.fileNames,
    getScriptVersion: (path) => (path === changed.path ? String(changed.version) : '0'),
    getScriptSnapshot: (path) => {
      const text = path === changed.path ? changed.source : ts.sys.readFile(path);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => app,
    getDefaultLibFileName: (of) => ts.getDefaultLibFilePath(of),
    fileExists: (path) => ts.sys.fileExists(path),
    readFile: (path) => ts.sys.readFile(path),
    readDirectory: (path, extensions, exclude, include, depth) => ts.sys.readDirectory(path, extensions, exclude, include, depth),
    directoryExists: (path) => ts.sys.directoryExists(path),
    getDirectories: (path) => ts.sys.getDirectories(path),
  });
  return (file, source) => {
    const path = join(app, file);
    changed = { path, source, version: changed.version + 1 };
    return service.getSyntacticDiagnostics(path).length === 0 && service.getSemanticDiagnostics(path).length === 0;
  };
}
