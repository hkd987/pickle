// Reads what a route's handler does with the request.
import ts from 'typescript';
import type { Names, Parsed, Reached } from './types.ts';
import { CHECKERS, PARSERS, firstParam, isFunction, lineOf, propertyName, propertyOf, rootedAt, textOf, unwrap, type FunctionNode } from './syntax.ts';
import { schemaFields } from './schemas.ts';

/** Reads what a route's handler does: the fields of the body and query it reads, and the functions it reaches. */
export class Reader {
  readonly body: string[] = [];
  readonly query: string[] = [];
  readonly reaches: Reached[] = [];
  private readonly queue: { fn: FunctionNode; request: string | undefined }[] = [];
  private readonly seen = new Set<FunctionNode>();
  private readonly file: ts.SourceFile;
  private readonly path: string;
  private readonly functions: ReadonlyMap<string, FunctionNode>;
  private readonly names: Names;
  /** Where a schema the request is checked against puts its fields: the query, for a GET or DELETE, else the body. */
  private readonly checked: 'body' | 'query';

  constructor(path: string, parsed: Parsed, names: Names, method: string) {
    this.file = parsed.tree;
    this.path = path;
    this.functions = parsed.functions;
    this.names = names;
    this.checked = method === 'GET' || method === 'DELETE' ? 'query' : 'body';
  }

  /** Starts from a handler: a function, the name of one, or a call that wraps one. */
  start(handler: ts.Expression | FunctionNode): void {
    if (isFunction(handler)) {
      this.enqueue(handler, firstParam(handler));
      return;
    }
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

  /** Adds fields to the body or the query, each once. */
  addFields(list: 'body' | 'query', fields: readonly string[]): void {
    for (const field of fields) {
      this.add(list === 'body' ? this.body : this.query, field);
    }
  }

  /** Adds the fields a schema declares, when it is one the file writes. */
  addSchema(list: 'body' | 'query', schema: ts.Expression | undefined): void {
    this.addFields(list, schemaFields(schema, this.path, this.names) ?? []);
  }

  /**
   * Reads what runs before a route's handler: a check of its body or query, such as Hono's
   * zValidator('json', schema) or Express's validate(schema), and Fastify's { schema: { body } }.
   */
  before(step: ts.Expression): void {
    const at = unwrap(step);
    if (ts.isObjectLiteralExpression(at)) {
      this.schemaOptions(propertyOf(at, 'schema'));
      return;
    }
    if (!ts.isCallExpression(at)) {
      return;
    }
    const [first, second] = at.arguments;
    const target = first === undefined ? undefined : textOf(first);
    if (target === 'query') {
      this.addSchema('query', second);
    } else if (target === 'json' || target === 'form' || target === 'body') {
      this.addSchema('body', second);
    } else if (target === undefined) {
      for (const argument of at.arguments) {
        this.addSchema('body', argument);
      }
    }
  }

  /** Fastify's route schema: the fields of its body and of its querystring. */
  schemaOptions(given: ts.Expression | ts.MethodDeclaration | undefined): void {
    const schema = given === undefined || ts.isMethodDeclaration(given) ? undefined : unwrap(given);
    if (schema === undefined || !ts.isObjectLiteralExpression(schema)) {
      return;
    }
    const body = propertyOf(schema, 'body');
    const query = propertyOf(schema, 'querystring') ?? propertyOf(schema, 'query');
    this.addSchema('body', body === undefined || ts.isMethodDeclaration(body) ? undefined : body);
    this.addSchema('query', query === undefined || ts.isMethodDeclaration(query) ? undefined : query);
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
      this.reaches.push({ name, line: lineOf(this.file, fn) });
    }
    this.enqueue(fn, request);
  }

  private add(list: string[], field: string | undefined): void {
    if (field !== undefined && !list.includes(field)) {
      list.push(field);
    }
  }

  /** Whether a function reads its first parameter's JSON body: it calls .json() on something read from it. */
  private readsBody(fn: FunctionNode): boolean {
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

  /**
   * Whether an expression gives the request's body: its JSON, request.body, a function of the file
   * that reads it, or a schema's parse of any of these.
   */
  private isBody(node: ts.Expression, request: string | undefined, bodies: ReadonlySet<string>): boolean {
    const at = unwrap(node);
    if (ts.isIdentifier(at)) {
      return bodies.has(at.text);
    }
    if (request === undefined) {
      return false;
    }
    if (ts.isPropertyAccessExpression(at) && at.name.text === 'body' && rootedAt(at.expression, request)) {
      return true;
    }
    if (!ts.isCallExpression(at)) {
      return false;
    }
    if (ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'json' && rootedAt(at.expression.expression, request)) {
      return true;
    }
    if (ts.isPropertyAccessExpression(at.expression) && PARSERS.has(at.expression.name.text)) {
      return at.arguments.some((argument) => this.isBody(argument, request, bodies));
    }
    const named = ts.isIdentifier(at.expression) ? this.functions.get(at.expression.text) : undefined;
    return named !== undefined && at.arguments.some((a) => ts.isIdentifier(a) && a.text === request) && this.readsBody(named);
  }

  private walk(node: ts.Node, request: string | undefined, bodies: Set<string>): void {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined && this.isBody(node.initializer, request, bodies)) {
      if (ts.isIdentifier(node.name)) {
        bodies.add(node.name.text);
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          this.add(this.body, propertyName(element.propertyName ?? element.name));
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const field = ts.isPropertyAccessExpression(node) ? node.name.text : textOf(node.argumentExpression);
      const owner = node.expression;
      if (!(ts.isIdentifier(owner) && !bodies.has(owner.text)) && this.isBody(owner, request, bodies)) {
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
      // schema.parse(body), and the like: the body has the fields the schema declares.
      if (CHECKERS.has(callee.name.text) && node.arguments.some((argument) => this.isBody(argument, request, bodies))) {
        this.addSchema('body', owner);
      }
    }
    // A helper given the request, or its body, and a schema, such as parseRequest(request, schema):
    // the request is checked against the schema.
    const given = node.arguments.some((a) => (ts.isIdentifier(a) && a.text === request) || this.isBody(a, request, bodies));
    for (const argument of given ? node.arguments : []) {
      this.addSchema(this.checked, argument);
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
