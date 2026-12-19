import ts from 'typescript';
import { dirname, join } from 'node:path';
import type { Json } from '@pickle/core';
import type { FileRoutes, FoundRoute, Mount, Names, Parsed, Place, Reached } from './typescript-routes/types.ts';
import { joined, namedFunctions, namedValues } from './typescript-routes/syntax.ts';
import { importsOf } from './typescript-routes/frameworks.ts';
import { readFile } from './typescript-routes/file.ts';

/** At most this many prefixes are kept for one route, so a router mounted in many places cannot multiply without end. */
const MOST_PREFIXES = 16;

/** The extensions a module specifier may leave out, in the order a file is looked for. */
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];

/** The file of the folder a relative module specifier names from a file, trying the extensions and index files a bundler would. */
function resolved(from: string, specifier: string, files: ReadonlySet<string>): string | undefined {
  if (!specifier.startsWith('.')) {
    return undefined;
  }
  const base = join(dirname(from), specifier);
  const bare = base.replace(/\.[cm]?js$/u, '');
  const candidates = [base, ...EXTENSIONS.map((extension) => `${bare}${extension}`), ...EXTENSIONS.map((extension) => join(base, `index${extension}`))];
  return candidates.find((candidate) => files.has(candidate));
}

interface Located extends FoundRoute {
  readonly file: string;
}

/**
 * The routes of a folder's source files, each with its file: every file is read as one is, and a
 * route's path is put under the prefixes its router is mounted at, in its own file or in another
 * that imports it. Files are read in the order given; paths are relative to the folder, whose own
 * path is the root. A Next.js route file's path is found from where it is under the root.
 */
export function routesInFiles(files: readonly { readonly path: string; readonly source: string }[], root = ''): readonly Located[] {
  const parsed = new Map(
    files.map(({ path, source }): [string, Parsed] => {
      const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      return [path, { tree, functions: namedFunctions(tree), values: namedValues(tree), imports: importsOf(tree) }];
    }),
  );
  const known = new Set(parsed.keys());
  const classes = new Map<string, { readonly node: ts.ClassDeclaration; readonly file: string }>();
  for (const [file, { tree }] of parsed) {
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) && node.name !== undefined && !classes.has(node.name.text)) {
        classes.set(node.name.text, { node, file });
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  const names: Names = {
    classes,
    valueOf(file, name) {
      const here = parsed.get(file);
      const value = here?.values.get(name);
      if (value !== undefined) {
        return { value, file };
      }
      const imported = here?.imports.get(name);
      const from = imported === undefined ? undefined : resolved(file, imported.from, known);
      const there = from === undefined || imported === undefined ? undefined : parsed.get(from)?.values.get(imported.name);
      return there === undefined || from === undefined ? undefined : { value: there, file: from };
    },
  };
  const read = new Map([...parsed].map(([path, file]): [string, FileRoutes] => [path, readFile(path, file, names, join(root, path))]));
  /** The mounts in other files that mount a file: those whose target is imported from it, or which import it themselves. */
  const mountsOf = new Map<string, { readonly from: string; readonly mount: Mount }[]>();
  for (const [from, routes] of read) {
    for (const mount of routes.mounts) {
      const specifier = mount.module ?? parsed.get(from)?.imports.get(mount.target)?.from;
      const target = specifier === undefined ? undefined : resolved(from, specifier, known);
      if (target !== undefined) {
        mountsOf.set(target, [...(mountsOf.get(target) ?? []), { from, mount }]);
      }
    }
  }
  const isLocal = (file: string, mount: Mount): boolean => mount.module === undefined && parsed.get(file)?.imports.has(mount.target) !== true;
  const filePrefixes = (file: string, seen: ReadonlySet<string>): readonly string[] => {
    const by = (mountsOf.get(file) ?? []).filter(({ from }) => !seen.has(from));
    if (by.length === 0) {
      return [''];
    }
    return [...new Set(by.flatMap(({ from, mount }) => placePrefixes(from, mount, new Set([...seen, file])).map((prefix) => joined(prefix, read.get(from)?.bases.get(mount.on ?? '') ?? '', mount.prefix))))].slice(0, MOST_PREFIXES);
  };
  /** The prefixes a declaration of a file is under: those of the local mounts of its router or the functions around it, else the file's own. */
  const placePrefixes = (file: string, place: Place, seen: ReadonlySet<string>, local: ReadonlySet<Mount> = new Set()): readonly string[] => {
    const routes = read.get(file);
    const via = (routes?.mounts ?? []).filter((mount) => isLocal(file, mount) && !local.has(mount) && (mount.target === place.on || place.inside.includes(mount.target)));
    if (via.length === 0) {
      return filePrefixes(file, seen);
    }
    return [...new Set(via.flatMap((mount) => placePrefixes(file, mount, seen, new Set([...local, mount])).map((prefix) => joined(prefix, routes?.bases.get(mount.on ?? '') ?? '', mount.prefix))))].slice(0, MOST_PREFIXES);
  };
  return files.flatMap(({ path }) =>
    (read.get(path)?.routes ?? []).flatMap((route) =>
      placePrefixes(path, route, new Set()).map(
        (prefix): Located => ({
          method: route.method,
          path: joined(prefix, read.get(path)?.bases.get(route.on ?? '') ?? '', route.path),
          line: route.line,
          body: route.body,
          query: route.query,
          reaches: route.reaches,
          file: path,
        }),
      ),
    ),
  );
}

/** The routes one TypeScript file declares, in the order it declares them, under the prefixes it mounts its own routers at. */
export function routesIn(fileName: string, source: string): readonly FoundRoute[] {
  return routesInFiles([{ path: fileName, source }]).map(({ file: _file, ...route }) => route);
}

const reachedJson = (reached: Reached): Json => ({ name: reached.name, line: reached.line });

const routeJson = (r: FoundRoute): Json => ({ method: r.method, path: r.path, line: r.line, body: [...r.body], query: [...r.query], reaches: r.reaches.map(reachedJson) });

/** The routes a file declares, as the JSON routes are read from. It only parses the file: nothing in it runs. */
export function routesJson(fileName: string, source: string): Json {
  return { routes: routesIn(fileName, source).map(routeJson) };
}

/** The routes a folder's files declare, each with its file, as the JSON routes are read from. It only parses the files. */
export function folderRoutesJson(root: string, files: readonly { readonly path: string; readonly source: string }[]): Json {
  return { files: files.length, routes: routesInFiles(files, root).map((route): Json => ({ ...(routeJson(route) as Record<string, Json>), file: route.file })) };
}
