// What the route reader finds and passes between its parts.
import type ts from 'typescript';
import type { FunctionNode } from './syntax.ts';

/** A function of the file a route's handler reaches, and the line it starts on. */
export interface Reached {
  readonly name: string;
  readonly line: number;
}

export interface FoundRoute {
  readonly method: string;
  readonly path: string;
  readonly line: number;
  readonly body: readonly string[];
  readonly query: readonly string[];
  readonly reaches: readonly Reached[];
}

/** Where a declaration sits: the router or app it is called on, and the named functions around it, innermost first. */
export interface Place {
  readonly on: string | undefined;
  readonly inside: readonly string[];
}

/** A route as its file declares it, before the prefixes its router is mounted under are known. */
export interface Declared extends FoundRoute, Place {}

/**
 * A router, app or plugin mounted under a prefix: app.use('/api', router), app.route('/api', sub)
 * or fastify.register(plugin, { prefix: '/api' }). The target is a name of the file, or a module
 * the call imports or requires itself.
 */
export interface Mount extends Place {
  readonly prefix: string;
  readonly target: string;
  readonly module: string | undefined;
}

/** What one file declares: its routes, its mounts, the names it imports from other modules, and each router's base path. */
export interface FileRoutes {
  readonly routes: readonly Declared[];
  readonly mounts: readonly Mount[];
  readonly bases: ReadonlyMap<string, string>;
}

/** A file parsed once: its syntax tree, its named functions and values, and the names it imports. */
export interface Parsed {
  readonly tree: ts.SourceFile;
  readonly functions: ReadonlyMap<string, FunctionNode>;
  readonly values: ReadonlyMap<string, ts.Expression>;
  readonly imports: ReadonlyMap<string, Imported>;
}

/** A value a name is declared with, and the file it is declared in. */
export interface Value {
  readonly value: ts.Expression;
  readonly file: string;
}

/**
 * What names mean across the files read: the value a name of a file is declared with, in that file
 * or in the file of the folder it imports it from, and every class the files declare.
 */
export interface Names {
  valueOf(file: string, name: string): Value | undefined;
  readonly classes: ReadonlyMap<string, { readonly node: ts.ClassDeclaration; readonly file: string }>;
}

/** A name a file imports: the module's specifier, and the name the module exports it as. */
export interface Imported {
  readonly from: string;
  readonly name: string;
}
