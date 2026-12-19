// The words the route reader looks for, and small readers of TypeScript's syntax tree.
import ts from 'typescript';

/** The methods a route may name; a call of `all`, as Express and Hono write it, takes every method. */
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const CALLED = new Map([...METHODS.map((m): [string, string] => [m.toLowerCase(), m]), ['all', 'ANY']]);
/** NestJS's method decorators. */
export const NEST = new Map([...METHODS.map((m): [string, string] => [m.charAt(0) + m.slice(1).toLowerCase(), m]), ['All', 'ANY']]);
/** The calls that check a value against a schema and give it back: zod's parse, and the like. */
export const PARSERS = new Set(['parse', 'parseAsync']);
/** The calls that check a value against a schema, whatever they give back. */
export const CHECKERS = new Set([...PARSERS, 'safeParse', 'safeParseAsync', 'validate', 'validateSync', 'validateAsync', 'cast', 'assert']);
/** The calls that make an object schema from an object of fields: zod, valibot and yup's object, TypeBox's Type.Object, Joi's object. */
export const OBJECT_SCHEMAS = new Set(['object', 'Object', 'strictObject', 'looseObject']);
/** Calls on a schema that add the fields of their object to it. */
export const ADDING = new Set(['extend', 'keys', 'shape', 'append']);
/** Calls on a schema that give one with the same fields. */
export const SAME_FIELDS = new Set(['strict', 'passthrough', 'strip', 'partial', 'deepPartial', 'required', 'optional', 'nullable', 'nullish', 'describe', 'refine', 'superRefine', 'transform', 'default', 'openapi', 'meta', 'unknown', 'noUnknown']);
/** NestJS's mapped types, which make a DTO class from others. */
export const MAPPED = new Set(['PartialType', 'PickType', 'OmitType', 'IntersectionType']);

export type FunctionNode = ts.FunctionLikeDeclaration;

export const isFunction = (node: ts.Node): node is FunctionNode => ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node);

export const textOf = (node: ts.Node): string | undefined => (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined);

/** The name a property is declared with, when it is an identifier or a string. */
export function propertyName(name: ts.PropertyName | ts.BindingName | ts.ModuleExportName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

/** A path made of parts, each split at "/", joined with one "/" between parts and one in front. */
export function joined(...parts: readonly string[]): string {
  return `/${parts
    .flatMap((part) => part.split('/'))
    .filter((segment) => segment.length > 0)
    .join('/')}`;
}

export const lineOf = (file: ts.SourceFile, node: ts.Node): number => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;

/** Every named function of the file, the first of each name, whatever it is nested in. */
export function namedFunctions(file: ts.SourceFile): ReadonlyMap<string, FunctionNode> {
  const found = new Map<string, FunctionNode>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && !found.has(node.name.text)) {
      found.set(node.name.text, node);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && isFunction(node.initializer) && !found.has(node.name.text)) {
      found.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The value each name of the file is declared with, as `const name = value`, the first of each name. */
export function namedValues(file: ts.SourceFile): ReadonlyMap<string, ts.Expression> {
  const found = new Map<string, ts.Expression>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && !found.has(node.name.text)) {
      found.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Whether an expression is the request, or something read from it, such as request.body or c.req. */
export function rootedAt(node: ts.Expression, request: string): boolean {
  let at: ts.Expression = node;
  while (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at) || ts.isCallExpression(at) || ts.isAwaitExpression(at) || ts.isParenthesizedExpression(at)) {
    at = at.expression;
  }
  return ts.isIdentifier(at) && at.text === request;
}

export const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) ? unwrap(node.expression) : node;

/** Whether an expression can be a route's handler: a function, a name, or a call that makes one. */
export function handles(node: ts.Expression): boolean {
  const at = unwrap(node);
  return isFunction(at) || ts.isIdentifier(at) || ts.isCallExpression(at);
}

export const firstParam = (fn: FunctionNode): string | undefined => {
  const first = fn.parameters[0];
  return first !== undefined && ts.isIdentifier(first.name) ? first.name.text : undefined;
};

/** The texts an expression lists: one text, or an array of texts. */
export function textsOf(node: ts.Expression | undefined): readonly string[] {
  if (node === undefined) {
    return [];
  }
  const at = unwrap(node);
  const one = textOf(at);
  if (one !== undefined) {
    return [one];
  }
  return ts.isArrayLiteralExpression(at) ? at.elements.flatMap((element) => textsOf(element)) : [];
}

/** The keys of an object literal, in order, those written as names or texts. */
export const keysOf = (node: ts.ObjectLiteralExpression): readonly string[] =>
  node.properties.flatMap((property) => {
    const name = property.name === undefined ? undefined : propertyName(property.name);
    return name === undefined ? [] : [name];
  });

/** The value of an object literal's property by name: an assignment's value, a method, or a shorthand's name. */
export function propertyOf(node: ts.ObjectLiteralExpression, key: string): ts.Expression | ts.MethodDeclaration | undefined {
  for (const property of node.properties) {
    if (property.name === undefined || propertyName(property.name) !== key) {
      continue;
    }
    if (ts.isPropertyAssignment(property)) {
      return property.initializer;
    }
    if (ts.isMethodDeclaration(property)) {
      return property;
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      return property.name;
    }
  }
  return undefined;
}
