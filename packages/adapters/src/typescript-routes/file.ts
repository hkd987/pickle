// The routes, mounts and base paths one file declares.
import ts from 'typescript';
import type { Declared, FileRoutes, Mount, Names, Parsed, Place } from './types.ts';
import { CALLED, METHODS, NEST, handles, joined, lineOf, propertyName, propertyOf, textOf, textsOf, unwrap, type FunctionNode } from './syntax.ts';
import { classFields } from './schemas.ts';
import { Reader } from './reader.ts';
import { calledModule, chainedPath, decorationsOf, nestPath, nextHandlers, nextRoute, receiverOf, typeName } from './frameworks.ts';

/**
 * Reads one file: the routes it declares, in the order it declares them, and the routers it
 * mounts. Routes are calls such as app.post('/members', handler), as Express, Hono and Fastify write
 * them; Hono's app.on(method, path, handler); Express's router.route('/x').get(handler); Fastify's
 * route({ method, url, handler }); the routes object Bun.serve takes; a NestJS controller's methods;
 * and the handlers a Next.js route file exports. A handler is followed into the functions of the
 * same file it calls, to find the fields it reads from the body and the query.
 */
export function readFile(path: string, parsed: Parsed, names: Names, where: string): FileRoutes {
  const file = parsed.tree;
  const routes: Declared[] = [];
  const mounts: Mount[] = [];
  const bases = new Map<string, string>();
  const found = (method: string, routePath: string, at: ts.Node, place: Place, handlers: readonly (ts.Expression | FunctionNode)[], steps: readonly ts.Expression[] = [], read?: (reader: Reader) => void): void => {
    const reader = new Reader(path, parsed, names, method);
    for (const step of steps) {
      reader.before(step);
    }
    read?.(reader);
    for (const handler of handlers) {
      reader.start(handler);
    }
    reader.run();
    routes.push({ method, path: joined(routePath), line: lineOf(file, at), body: reader.body, query: reader.query, reaches: reader.reaches, ...place });
  };
  const call = (node: ts.CallExpression, inside: readonly string[]): void => {
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee)) {
      return;
    }
    const name = callee.name.text;
    const args = node.arguments;
    const [first, second] = args;
    const on = receiverOf(callee.expression);
    const path = first === undefined ? undefined : textOf(first);
    const last = args[args.length - 1];
    const method = CALLED.get(name);
    if (method !== undefined && path?.startsWith('/') === true && last !== undefined && args.length > 1 && handles(last)) {
      found(method, path, node, { on, inside }, args.slice(1), args.slice(1, -1));
      return;
    }
    if (method !== undefined && path === undefined && args.length > 0 && args.every(handles)) {
      const chained = chainedPath(callee.expression);
      if (chained !== undefined) {
        found(method, chained.path, node, { on: chained.on, inside }, args, args.slice(0, -1));
      }
      return;
    }
    if (name === 'on' && second !== undefined && last !== undefined && args.length > 2) {
      const at = textOf(second);
      for (const named of at?.startsWith('/') === true ? textsOf(first) : []) {
        const upper = named.toUpperCase();
        if (METHODS.includes(upper)) {
          found(upper, at ?? '/', node, { on, inside }, args.slice(2), args.slice(2, -1));
        }
      }
      return;
    }
    const options = first === undefined ? undefined : unwrap(first);
    if (name === 'route' && args.length === 1 && options !== undefined && ts.isObjectLiteralExpression(options)) {
      const url = propertyOf(options, 'url') ?? propertyOf(options, 'path');
      const at = url === undefined || ts.isMethodDeclaration(url) ? undefined : textOf(url);
      const handler = propertyOf(options, 'handler');
      const methods = propertyOf(options, 'method');
      const schema = propertyOf(options, 'schema');
      if (at?.startsWith('/') === true && handler !== undefined && methods !== undefined && !ts.isMethodDeclaration(methods)) {
        for (const named of textsOf(methods)) {
          const upper = named.toUpperCase();
          if (METHODS.includes(upper)) {
            found(upper, at, node, { on, inside }, [handler], [], (reader) => {
              reader.schemaOptions(schema);
            });
          }
        }
      }
      return;
    }
    // A router mounted under a prefix: Express's use and Hono's route, given the path first.
    if ((name === 'use' || name === 'route') && path?.startsWith('/') === true && args.length > 1) {
      for (const argument of args.slice(1)) {
        const at = unwrap(argument);
        const module = calledModule(at);
        if (ts.isIdentifier(at) || ts.isPropertyAccessExpression(at) || module !== undefined) {
          mounts.push({ on, inside, prefix: path, target: ts.isIdentifier(at) ? at.text : ts.isPropertyAccessExpression(at) ? at.name.text : '', module });
        }
      }
      return;
    }
    // Fastify's register(plugin, { prefix: '/api' }).
    const settings = second === undefined ? undefined : unwrap(second);
    if (name === 'register' && first !== undefined && settings !== undefined && ts.isObjectLiteralExpression(settings)) {
      const prefix = propertyOf(settings, 'prefix');
      const text = prefix === undefined || ts.isMethodDeclaration(prefix) ? undefined : textOf(prefix);
      const at = unwrap(first);
      const module = calledModule(at);
      if (text !== undefined && (ts.isIdentifier(at) || module !== undefined)) {
        mounts.push({ on, inside, prefix: text, target: ts.isIdentifier(at) ? at.text : '', module });
      }
    }
  };
  const nest = (node: ts.ClassDeclaration): void => {
    const controller = decorationsOf(node).find((d) => d.name === 'Controller');
    if (controller === undefined) {
      return;
    }
    const prefix = nestPath(controller.args[0]);
    for (const member of node.members) {
      if (!ts.isMethodDeclaration(member)) {
        continue;
      }
      for (const decorated of decorationsOf(member)) {
        const method = NEST.get(decorated.name);
        if (method === undefined) {
          continue;
        }
        found(method, joined(prefix, nestPath(decorated.args[0])), member, { on: undefined, inside: [] }, [member], [], (reader) => {
          for (const parameter of member.parameters) {
            for (const given of decorationsOf(parameter)) {
              const field = given.args[0] === undefined ? undefined : textOf(given.args[0]);
              const fields = field === undefined ? classFields(typeName(parameter.type) ?? '', names) : [field];
              if (given.name === 'Body' || given.name === 'Query') {
                reader.addFields(given.name === 'Body' ? 'body' : 'query', fields);
              }
            }
          }
        });
      }
    }
  };
  const named = (node: ts.Node): string | undefined => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      return node.name.text;
    }
    return (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name) ? node.parent.name.text : undefined;
  };
  const visit = (node: ts.Node, inside: readonly string[]): void => {
    const name = named(node);
    const within = name === undefined ? inside : [name, ...inside];
    if (ts.isCallExpression(node)) {
      call(node, within);
    }
    if (ts.isClassDeclaration(node)) {
      nest(node);
    }
    // Hono's new Hono().basePath('/api'): every route on the app is under it.
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const at = unwrap(node.initializer);
      if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'basePath' && at.arguments[0] !== undefined) {
        const base = textOf(at.arguments[0]);
        if (base !== undefined) {
          bases.set(node.name.text, base);
        }
      }
    }
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && node.name.text.startsWith('/')) {
      const path = node.name.text;
      const value = unwrap(node.initializer);
      if (ts.isObjectLiteralExpression(value)) {
        for (const property of value.properties) {
          const method = ts.isPropertyAssignment(property) ? propertyName(property.name) : undefined;
          if (ts.isPropertyAssignment(property) && method !== undefined && METHODS.includes(method) && handles(property.initializer)) {
            found(method, path, property, { on: undefined, inside: within }, [property.initializer]);
          }
        }
      } else if (handles(value)) {
        found('ANY', path, node, { on: undefined, inside: within }, [value]);
      }
    }
    ts.forEachChild(node, (child) => {
      visit(child, within);
    });
  };
  visit(file, []);
  const next = nextRoute(where);
  for (const handler of next === undefined ? [] : nextHandlers(file, next.pages)) {
    found(handler.method, next?.path ?? '/', handler.at, { on: undefined, inside: [] }, [handler.handler]);
  }
  return { routes, mounts, bases };
}
