// How each framework writes a route, a mount or a handler.
import ts from 'typescript';
import type { Imported } from './types.ts';
import { CALLED, METHODS, joined, propertyName, propertyOf, textOf, textsOf, unwrap, type FunctionNode } from './syntax.ts';

/** The router or app a call is made on: app in app.get(...), router in this.router.get(...) and in router.route('/x').get(...). */
export function receiverOf(node: ts.Expression): string | undefined {
  const at = unwrap(node);
  if (ts.isIdentifier(at)) {
    return at.text;
  }
  if (ts.isPropertyAccessExpression(at)) {
    return at.name.text;
  }
  return ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) ? receiverOf(at.expression.expression) : undefined;
}

/** The path of Express's router.route('/x'), when a chain of method calls such as .get(a).post(b) is made on it. */
export function chainedPath(node: ts.Expression): { readonly path: string; readonly on: string | undefined } | undefined {
  const at = unwrap(node);
  if (!ts.isCallExpression(at) || !ts.isPropertyAccessExpression(at.expression)) {
    return undefined;
  }
  const name = at.expression.name.text;
  const [first] = at.arguments;
  if (name === 'route' && at.arguments.length === 1 && first !== undefined) {
    const path = textOf(first);
    return path?.startsWith('/') === true ? { path, on: receiverOf(at.expression.expression) } : undefined;
  }
  return CALLED.has(name) ? chainedPath(at.expression.expression) : undefined;
}

/** The module a call imports or requires itself: import('./x') or require('./x'). */
export function calledModule(node: ts.Expression): string | undefined {
  const at = unwrap(node);
  if (!ts.isCallExpression(at) || at.arguments.length !== 1 || at.arguments[0] === undefined) {
    return undefined;
  }
  const importing = at.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(at.expression) && at.expression.text === 'require');
  return importing ? textOf(at.arguments[0]) : undefined;
}

/** The names a file imports from other modules, each with the module's specifier, by import or require. */
export function importsOf(file: ts.SourceFile): ReadonlyMap<string, Imported> {
  const found = new Map<string, Imported>();
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause !== undefined) {
      const from = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (clause.name !== undefined) {
        found.set(clause.name.text, { from, name: 'default' });
      }
      const bindings = clause.namedBindings;
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
        found.set(bindings.name.text, { from, name: '*' });
      }
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          found.set(element.name.text, { from, name: propertyName(element.propertyName ?? element.name) ?? element.name.text });
        }
      }
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const from = declaration.initializer === undefined ? undefined : calledModule(declaration.initializer);
        if (from === undefined) {
          continue;
        }
        if (ts.isIdentifier(declaration.name)) {
          found.set(declaration.name.text, { from, name: 'default' });
        } else if (ts.isObjectBindingPattern(declaration.name)) {
          for (const element of declaration.name.elements) {
            const name = propertyName(element.name);
            if (name !== undefined) {
              found.set(name, { from, name: propertyName(element.propertyName ?? element.name) ?? name });
            }
          }
        }
      }
    }
  }
  return found;
}

/**
 * The route a Next.js file answers at: a route.ts under an app folder, its path the folders after
 * app, or a file under pages/api, its path its own; [id] is :id, a catch-all is *, a (group) and
 * an @slot add nothing, and a folder whose name starts with _ is not routed.
 */
export function nextRoute(fileName: string): { readonly path: string; readonly pages: boolean } | undefined {
  const parts = fileName.split('/');
  const base = parts.at(-1) ?? '';
  const pagesAt = parts.findIndex((part, i) => part === 'pages' && parts[i + 1] === 'api');
  const appAt = parts.lastIndexOf('app');
  let folders: readonly string[];
  let pages = false;
  if (/^route\.[cm]?[jt]sx?$/u.test(base) && appAt >= 0) {
    folders = parts.slice(appAt + 1, -1);
  } else if (pagesAt >= 0 && /\.[cm]?[jt]sx?$/u.test(base)) {
    const name = base.replace(/\.[cm]?[jt]sx?$/u, '');
    folders = [...parts.slice(pagesAt + 1, -1), ...(name === 'index' ? [] : [name])];
    pages = true;
  } else {
    return undefined;
  }
  const segments: string[] = [];
  for (const folder of folders) {
    if (folder.startsWith('_')) {
      return undefined;
    }
    if (!(folder.startsWith('(') && folder.endsWith(')')) && !folder.startsWith('@')) {
      const dynamic = /^\[\[?(\.\.\.)?([^\]]+)\]\]?$/u.exec(folder);
      segments.push(dynamic === null ? folder : dynamic[1] === undefined ? `:${dynamic[2] ?? ''}` : '*');
    }
  }
  return { path: joined(...segments), pages };
}

export const isExported = (node: ts.Node): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
export const isDefault = (node: ts.Node): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);

/** The handlers a Next.js file exports: each of GET, POST, PUT, PATCH and DELETE, or, under pages/api, its default export for every method. */
export function nextHandlers(file: ts.SourceFile, pages: boolean): readonly { readonly method: string; readonly at: ts.Node; readonly handler: ts.Expression | FunctionNode }[] {
  const found: { method: string; at: ts.Node; handler: ts.Expression | FunctionNode }[] = [];
  const named = (name: string): string | undefined => (pages ? undefined : METHODS.includes(name) ? name : undefined);
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && isExported(statement)) {
      const method = pages && isDefault(statement) ? 'ANY' : statement.name === undefined ? undefined : named(statement.name.text);
      if (method !== undefined) {
        found.push({ method, at: statement, handler: statement });
      }
    }
    if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const method = ts.isIdentifier(declaration.name) ? named(declaration.name.text) : undefined;
        if (method !== undefined && declaration.initializer !== undefined) {
          found.push({ method, at: declaration, handler: declaration.initializer });
        }
      }
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier === undefined && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        const exported = propertyName(element.name);
        const method = exported === undefined ? undefined : named(exported);
        const local = element.propertyName ?? element.name;
        if (method !== undefined && ts.isIdentifier(local)) {
          found.push({ method, at: element, handler: local });
        }
      }
    }
    if (pages && ts.isExportAssignment(statement) && !statement.isExportEquals) {
      found.push({ method: 'ANY', at: statement, handler: statement.expression });
    }
  }
  return found;
}

/** The path a NestJS decorator names: a text, the first of a list, or the path of an object such as { path: 'x' }. */
export function nestPath(node: ts.Expression | undefined): string {
  if (node === undefined) {
    return '';
  }
  const at = unwrap(node);
  if (ts.isObjectLiteralExpression(at)) {
    const path = propertyOf(at, 'path');
    return path === undefined || ts.isMethodDeclaration(path) ? '' : nestPath(path);
  }
  return textsOf(at)[0] ?? '';
}

/** The name and arguments of a decorator such as @Get(':id') or @Body(). */
export function decoration(decorator: ts.Decorator): { readonly name: string; readonly args: readonly ts.Expression[] } | undefined {
  const at = decorator.expression;
  if (ts.isCallExpression(at) && ts.isIdentifier(at.expression)) {
    return { name: at.expression.text, args: at.arguments };
  }
  return ts.isIdentifier(at) ? { name: at.text, args: [] } : undefined;
}

export const decorationsOf = (node: ts.Node): readonly { readonly name: string; readonly args: readonly ts.Expression[] }[] =>
  (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).flatMap((decorator) => decoration(decorator) ?? []);

/** The name of a type annotation that names a class, such as CreateUserDto. */
export function typeName(node: ts.TypeNode | undefined): string | undefined {
  return node !== undefined && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) ? node.typeName.text : undefined;
}
