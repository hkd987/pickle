import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Json, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';

/** An existing service's code: the routes a file or folder of it declares, as the JSON routes are read from (spec/pickle/features/routes.feature). */
export interface Codebase {
  routes(path: string): Promise<Result<Json, string>>;
}

/** The source files a folder holds: TypeScript and JavaScript, but no declarations, tests or installed packages. */
const SOURCE = /\.[cm]?[jt]sx?$/u;
const NOT_SOURCE = /\.d\.[cm]?ts$|[.-](?:test|spec)\.[cm]?[jt]sx?$/u;
const SKIPPED = new Set(['node_modules', '__tests__', '__mocks__', 'dist', 'build', 'coverage']);

/** The source files under a folder, as paths from it, in order. A folder whose name starts with a dot is skipped. */
async function sourcesUnder(root: string): Promise<readonly string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && SOURCE.test(entry.name) && !NOT_SOURCE.test(entry.name))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .filter((path) => !path.split('/').some((part, i, parts) => i < parts.length - 1 && (part.startsWith('.') || SKIPPED.has(part))))
    .sort();
}

/**
 * Reads the routes of a TypeScript or JavaScript file on disk, or of every source file under a
 * folder, each route then with its file. It only parses them: nothing in them runs. The TypeScript
 * compiler it parses with is loaded on the first read, so no other command pays for it.
 */
export function typescriptRoutes(): Codebase {
  return {
    async routes(path) {
      const found = await stat(path).catch(() => undefined);
      if (found === undefined) {
        return err(`there is no file ${path}`);
      }
      try {
        const { folderRoutesJson, routesJson } = await import('./typescript-routes.ts');
        if (!found.isDirectory()) {
          return ok(routesJson(path, await Bun.file(path).text()));
        }
        const files = await Promise.all((await sourcesUnder(path)).map(async (file) => ({ path: file, source: await Bun.file(join(path, file)).text() })));
        return ok(folderRoutesJson(path, files));
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
