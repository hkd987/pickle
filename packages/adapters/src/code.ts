import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { Diagnostic, Json } from '@pickle/core';
import { isJsonArray } from '@pickle/core';
import type { CodeChecker } from '@pickle/ports';
import { bunData } from './basics.ts';
import { adapterParts, digest, fileParts, folderParts, gatesFolder, importParts, readMemo, writeMemo } from './memo.ts';
import type * as TypeScriptCode from './typescript-code.ts';

const IMPLEMENTATION = join(import.meta.dir, 'typescript-code.ts');

// Loading the TypeScript compiler takes about 175 ms, most of a short command's time. So it is
// loaded only when first needed: a command that checks no code never loads it. The lints are
// synchronous, so the module is loaded with a synchronous require.
const loadModule = createRequire(import.meta.url);
let loaded: typeof TypeScriptCode | undefined;
const typescriptCode = (): typeof TypeScriptCode => (loaded ??= loadModule(IMPLEMENTATION) as typeof TypeScriptCode);

/** What a type check reads besides the app: this adapter, the compiler's version and the type roots it searches. */
async function checkerParts(typeRoots: readonly string[]): Promise<readonly string[]> {
  const compiler = await importParts([Bun.resolveSync('typescript', import.meta.dir)], import.meta.dir);
  const roots = await Promise.all(typeRoots.map(async (root) => [root, ...(await readdir(root).catch(() => ['(none)'])).sort()]));
  return [...(await adapterParts(import.meta.path, IMPLEMENTATION)), ...compiler, ...roots.flat()];
}

type Lint = (file: string, source: string) => readonly Diagnostic[];

const readSync = (file: string): string => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '(missing)';
  }
};

/**
 * Lints that passed, kept in one file between builds. A lint reads only the file it is given, so
 * its key is a hash of that file's path and content, the lint's kind, and the lint's own code and
 * compiler. The lints are synchronous, so the kept keys are read and written synchronously. The
 * file is rewritten after a lint passes that was not kept, with the keys this process used.
 */
function keptLints(memoFile: string | undefined): (kind: string, lint: Lint) => Lint {
  if (memoFile === undefined) {
    return (_kind, lint) => lint;
  }
  let own: string | undefined;
  let kept: ReadonlySet<string> | undefined;
  const used = new Set<string>();
  let writing = false;
  const write = (): void => {
    writing = false;
    try {
      mkdirSync(dirname(memoFile), { recursive: true });
      const temporary = `${memoFile}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify([...used].sort()), 'utf8');
      renameSync(temporary, memoFile);
    } catch {
      // A memo that cannot be written only means the next build lints again.
    }
  };
  const read = (): ReadonlySet<string> => {
    const parsed = bunData.json(readSync(memoFile));
    return new Set(parsed.ok && isJsonArray(parsed.value) ? parsed.value.filter((key) => typeof key === 'string') : []);
  };
  return (kind, lint) => (file, source) => {
    own ??= digest([readSync(import.meta.path), readSync(IMPLEMENTATION), readSync(Bun.resolveSync('typescript/package.json', import.meta.dir))]);
    kept ??= read();
    const key = digest([kind, file, source, own]);
    if (kept.has(key)) {
      used.add(key);
      return [];
    }
    const found = lint(file, source);
    if (found.length === 0) {
      used.add(key);
      if (!writing) {
        writing = true;
        setTimeout(write, 0);
      }
    }
    return found;
  };
}

/**
 * The type gate and the lints, on the TypeScript compiler API. A type check that passed is kept
 * with the list of files outside the app its program read. The next check of the same app is
 * skipped when the app, those files, the compiler and this adapter are byte for byte the same.
 * Otherwise the check is incremental: TypeScript's build-info file, kept beside the memo, lets it
 * check again only the files that changed and those a change can reach.
 */
export function typescriptChecker(options: {
  readonly typeRoots: readonly string[];
  /** Whether a type check reuses the last pass when nothing changed, and the last check's state when something did. Default true. */
  readonly memo?: boolean;
  /** Where lints that passed are kept between builds; left out, every lint runs. */
  readonly lintMemo?: string;
}): CodeChecker {
  const memo = options.memo ?? true;
  const kept = keptLints(options.lintMemo);
  return {
    async typeCheck(appDir: string): Promise<readonly Diagnostic[]> {
      const base = memo ? ['types', ...(await checkerParts(options.typeRoots)), ...(await folderParts(appDir))] : [];
      if (memo) {
        const kept = await readMemo(appDir, 'types');
        const outside = kept.get('outside');
        if (typeof outside === 'string' && kept.get('pass') === digest([...base, ...(await fileParts(outside === '' ? [] : outside.split('\n')))])) {
          return [];
        }
      }
      const { diagnostics, read } = typescriptCode().typeCheckApp(appDir, options.typeRoots, memo ? join(gatesFolder(appDir), 'types.tsbuildinfo') : undefined);
      if (memo && diagnostics.length === 0) {
        const outside = read.filter((file) => !file.startsWith(`${resolve(appDir)}/`)).sort();
        await writeMemo(appDir, 'types', new Map<string, Json>([['pass', digest([...base, ...(await fileParts(outside))])], ['outside', outside.join('\n')]]));
      }
      return diagnostics;
    },
    lintLogic: kept('logic', (file, source) => typescriptCode().lintLogic(file, source)),
    lintWorkflow: kept('workflow', (file, source) => typescriptCode().lintWorkflow(file, source)),
    lintSteps: kept('steps', (file, source) => typescriptCode().lintSteps(file, source)),
  };
}
