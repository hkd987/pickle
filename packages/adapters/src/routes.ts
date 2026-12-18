import ts from 'typescript';
import type { Json, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';

/** An existing service's code: the routes a file of it declares, as the JSON routes are read from (spec/pickle/features/routes.feature). */
export interface Codebase {
  routes(path: string): Promise<Result<Json, string>>;
}

/** A function of the file a route's handler reaches, and the line it starts on. */
interface Reached {
  readonly name: string;
  readonly line: number;
}

interface FoundRoute {
  readonly method: string;
  readonly path: string;
  readonly line: number;
  readonly body: readonly string[];
  readonly query: readonly string[];
  readonly reaches: readonly Reached[];
}

/** The methods a route may name; a call of `all`, as Express and Hono write it, takes every method. */
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const CALLED = new Map([...METHODS.map((m): [string, string] => [m.toLowerCase(), m]), ['all', 'ANY']]);

type FunctionNode = ts.FunctionLikeDeclaration;

const isFunction = (node: ts.Node): node is FunctionNode => ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node);

const textOf = (node: ts.Node): string | undefined => (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined);

/** The name a property is declared with, when it is an identifier or a string. */
function propertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

/** Every named function of the file, the first of each name, whatever it is nested in. */
function namedFunctions(file: ts.SourceFile): ReadonlyMap<string, FunctionNode> {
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

/** Whether an expression is the request, or something read from it, such as request.body or c.req. */
function rootedAt(node: ts.Expression, request: string): boolean {
  let at: ts.Expression = node;
  while (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at) || ts.isCallExpression(at) || ts.isAwaitExpression(at) || ts.isParenthesizedExpression(at)) {
    at = ts.isCallExpression(at) ? at.expression : at.expression;
  }
  return ts.isIdentifier(at) && at.text === request;
}

const unwrap = (node: ts.Expression): ts.Expression => (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node);

/** Whether an expression can be a route's handler: a function, a name, or a call that makes one. */
function handles(node: ts.Expression): boolean {
  const at = unwrap(node);
  return isFunction(at) || ts.isIdentifier(at) || ts.isCallExpression(at);
}

const firstParam = (fn: FunctionNode): string | undefined => {
  const first = fn.parameters[0];
  return first !== undefined && ts.isIdentifier(first.name) ? first.name.text : undefined;
};

/** Whether a function reads its first parameter's JSON body: it calls .json() on something read from it. */
function readsBody(fn: FunctionNode): boolean {
  const request = firstParam(fn);
  let reads = false;
  const visit = (node: ts.Node): void => {
    if (request !== undefined && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'json' && rootedAt(node.expression.expression, request)) {
      reads = true;
    }
    ts.forEachChild(node, visit);
  };
  if (fn.body !== undefined) {
    visit(fn.body);
  }
  return reads;
}

/** Reads what a route's handler does: the fields of the body and query it reads, and the functions it reaches. */
class Reader {
  readonly body: string[] = [];
  readonly query: string[] = [];
  readonly reaches: Reached[] = [];
  private readonly queue: { fn: FunctionNode; request: string | undefined }[] = [];
  private readonly seen = new Set<FunctionNode>();
  private readonly file: ts.SourceFile;
  private readonly functions: ReadonlyMap<string, FunctionNode>;

  constructor(file: ts.SourceFile, functions: ReadonlyMap<string, FunctionNode>) {
    this.file = file;
    this.functions = functions;
  }

  /** Starts from a handler: a function, the name of one, or a call that wraps one. */
  start(handler: ts.Expression): void {
    const at = unwrap(handler);
    if (isFunction(at)) {
      this.enqueue(at, firstParam(at));
    } else if (ts.isIdentifier(at)) {
      const named = this.functions.get(at.text);
      if (named !== undefined) {
        this.reach(at.text, named, firstParam(named));
      }
    } else if (ts.isCallExpression(at)) {
      for (const argument of at.arguments) {
        this.start(argument);
      }
      // A wrapper such as handle(work): the request passes through it, so it is reached too, after
      // the handler it wraps.
      const wrapper = ts.isIdentifier(at.expression) ? this.functions.get(at.expression.text) : undefined;
      if (wrapper !== undefined && ts.isIdentifier(at.expression)) {
        this.reach(at.expression.text, wrapper, undefined);
      }
    }
  }

  run(): void {
    for (let next = this.queue.shift(); next !== undefined; next = this.queue.shift()) {
      if (next.fn.body !== undefined) {
        this.walk(next.fn.body, next.request, new Set());
      }
    }
  }

  private enqueue(fn: FunctionNode, request: string | undefined): void {
    if (!this.seen.has(fn)) {
      this.seen.add(fn);
      this.queue.push({ fn, request });
    }
  }

  private reach(name: string, fn: FunctionNode, request: string | undefined): void {
    if (!this.seen.has(fn)) {
      this.reaches.push({ name, line: this.file.getLineAndCharacterOfPosition(fn.getStart(this.file)).line + 1 });
    }
    this.enqueue(fn, request);
  }

  private add(list: string[], field: string | undefined): void {
    if (field !== undefined && !list.includes(field)) {
      list.push(field);
    }
  }

  /** Whether an expression gives the request's body: its JSON, request.body, or a function of the file that reads it. */
  private isBody(node: ts.Expression, request: string | undefined): boolean {
    if (request === undefined) {
      return false;
    }
    const at = unwrap(node);
    if (ts.isPropertyAccessExpression(at) && at.name.text === 'body' && rootedAt(at.expression, request)) {
      return true;
    }
    if (!ts.isCallExpression(at)) {
      return false;
    }
    if (ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'json' && rootedAt(at.expression.expression, request)) {
      return true;
    }
    const named = ts.isIdentifier(at.expression) ? this.functions.get(at.expression.text) : undefined;
    return named !== undefined && at.arguments.some((a) => ts.isIdentifier(a) && a.text === request) && readsBody(named);
  }

  private walk(node: ts.Node, request: string | undefined, bodies: Set<string>): void {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined && this.isBody(node.initializer, request)) {
      if (ts.isIdentifier(node.name)) {
        bodies.add(node.name.text);
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const name = element.propertyName ?? element.name;
          this.add(this.body, ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined);
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const field = ts.isPropertyAccessExpression(node) ? node.name.text : textOf(node.argumentExpression);
      const owner = node.expression;
      if ((ts.isIdentifier(owner) && bodies.has(owner.text)) || this.isBody(owner, request)) {
        this.add(this.body, field);
      }
      if (request !== undefined && ts.isPropertyAccessExpression(owner) && owner.name.text === 'query' && rootedAt(owner.expression, request)) {
        this.add(this.query, field);
      }
    }
    if (ts.isCallExpression(node)) {
      this.call(node, request, bodies);
    }
    ts.forEachChild(node, (child) => {
      this.walk(child, request, bodies);
    });
  }

  private call(node: ts.CallExpression, request: string | undefined, bodies: Set<string>): void {
    const [first, second] = node.arguments;
    const callee = node.expression;
    // f(body, 'field'): a helper that reads one field of the body.
    if (first !== undefined && second !== undefined && ts.isIdentifier(first) && bodies.has(first.text)) {
      this.add(this.body, textOf(second));
    }
    if (ts.isPropertyAccessExpression(callee) && first !== undefined) {
      const owner = callee.expression;
      // url.searchParams.get('field'), and c.req.query('field').
      if ((callee.name.text === 'get' || callee.name.text === 'getAll') && ts.isPropertyAccessExpression(owner) && owner.name.text === 'searchParams') {
        this.add(this.query, textOf(first));
      }
      if (callee.name.text === 'query' && request !== undefined && rootedAt(owner, request)) {
        this.add(this.query, textOf(first));
      }
    }
    if (ts.isIdentifier(callee)) {
      const named = this.functions.get(callee.text);
      if (named !== undefined) {
        const at = request === undefined ? -1 : node.arguments.findIndex((a) => ts.isIdentifier(a) && a.text === request);
        const parameter = at < 0 ? undefined : named.parameters[at];
        this.reach(callee.text, named, parameter !== undefined && ts.isIdentifier(parameter.name) ? parameter.name.text : undefined);
      }
    }
  }
}

/**
 * The routes a TypeScript file declares, in the order it declares them: calls such as
 * app.post('/members', handler), as Express, Hono and Fastify write them, and the routes object
 * Bun.serve takes, { '/members/:id': { GET: handler } }. A call of all, and a path given one
 * function for every method, have the method ANY. A handler is followed into the functions
 * of the same file it calls, to find the fields it reads from the body and the query.
 */
export function routesIn(fileName: string, source: string): readonly FoundRoute[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const functions = namedFunctions(file);
  const routes: FoundRoute[] = [];
  const found = (method: string, path: string, at: ts.Node, handler: ts.Expression): void => {
    const reader = new Reader(file, functions);
    reader.start(handler);
    reader.run();
    const line = file.getLineAndCharacterOfPosition(at.getStart(file)).line + 1;
    routes.push({ method, path, line, body: reader.body, query: reader.query, reaches: reader.reaches });
  };
  const visit = (node: ts.Node): void => {
    const called = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) ? CALLED.get(node.expression.name.text) : undefined;
    if (called !== undefined && ts.isCallExpression(node)) {
      const path = node.arguments[0] === undefined ? undefined : textOf(node.arguments[0]);
      const handler = node.arguments[node.arguments.length - 1];
      if (path?.startsWith('/') === true && handler !== undefined && node.arguments.length > 1 && handles(handler)) {
        found(called, path, node, handler);
      }
    }
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && node.name.text.startsWith('/')) {
      const path = node.name.text;
      const value = unwrap(node.initializer);
      if (ts.isObjectLiteralExpression(value)) {
        for (const property of value.properties) {
          const method = ts.isPropertyAssignment(property) ? propertyName(property.name) : undefined;
          if (ts.isPropertyAssignment(property) && method !== undefined && METHODS.includes(method) && handles(property.initializer)) {
            found(method, path, property, property.initializer);
          }
        }
      } else if (handles(value)) {
        found('ANY', path, node, value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return routes;
}

const reachedJson = (reached: Reached): Json => ({ name: reached.name, line: reached.line });

/** Reads the routes of a TypeScript file on disk. It only parses the file: nothing in it runs. */
export function typescriptRoutes(): Codebase {
  return {
    async routes(path) {
      const source = Bun.file(path);
      if (!(await source.exists())) {
        return err(`there is no file ${path}`);
      }
      try {
        const routes = routesIn(path, await source.text()).map((r): Json => ({ method: r.method, path: r.path, line: r.line, body: [...r.body], query: [...r.query], reaches: r.reaches.map(reachedJson) }));
        return ok({ routes });
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
