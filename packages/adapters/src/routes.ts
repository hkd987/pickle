import type { Json, Result } from '@pickle/core';
import { err, ok } from '@pickle/core';

/** An existing service's code: the routes a file of it declares, as the JSON routes are read from (spec/pickle/features/routes.feature). */
export interface Codebase {
  routes(path: string): Promise<Result<Json, string>>;
}

/**
 * Reads the routes of a TypeScript file on disk. It only parses the file: nothing in it runs. The
 * TypeScript compiler it parses with is loaded on the first read, so no other command pays for it.
 */
export function typescriptRoutes(): Codebase {
  return {
    async routes(path) {
      const source = Bun.file(path);
      if (!(await source.exists())) {
        return err(`there is no file ${path}`);
      }
      try {
        const { routesJson } = await import('./typescript-routes.ts');
        return ok(routesJson(path, await source.text()));
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
