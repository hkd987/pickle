import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  anthropicApi,
  bunData,
  bunTestRunner,
  claudeCli,
  consoleReporter,
  cucumberGherkin,
  folderLibrary,
  leadlineIdentity,
  leadlineProver,
  localFiles,
  noModel,
  sha256,
  typescriptChecker,
} from '@pickle/adapters';
import type { BuildMode } from '@pickle/core';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';

/** The pickle checkout this CLI runs from: packages/cli/src is two levels below packages/. */
export const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REPO = join(PACKAGES, '..');

export type Env = Readonly<Record<string, string | undefined>>;

/** The model provider for a dev build: the Claude CLI by default, or the API with a key. */
export function modelProvider(mode: BuildMode, env: Env): ModelProvider | string {
  if (mode === 'release') {
    return noModel;
  }
  const name = env['PICKLE_MODEL_PROVIDER'] ?? 'claude-cli';
  switch (name) {
    case 'claude-cli':
      return claudeCli({ ...(env['PICKLE_CLAUDE_COMMAND'] === undefined ? {} : { command: env['PICKLE_CLAUDE_COMMAND'] }) });
    case 'anthropic': {
      const apiKey = env['ANTHROPIC_API_KEY'];
      return apiKey === undefined ? 'PICKLE_MODEL_PROVIDER=anthropic needs ANTHROPIC_API_KEY.' : anthropicApi({ apiKey });
    }
    case 'none':
      return noModel;
    default:
      return `Unknown PICKLE_MODEL_PROVIDER "${name}": use claude-cli, anthropic or none.`;
  }
}

/**
 * Every port bound to its real adapter. Given the project's folder, the code checker keeps the
 * lints that passed in its build folder, beside the other gates' kept passes.
 */
export function realPorts(model: ModelProvider, progress: (text: string) => void, project?: string): CompilerPorts {
  return {
    fs: localFiles(),
    gherkin: cucumberGherkin(),
    data: bunData,
    hash: sha256,
    identity: leadlineIdentity,
    model,
    code: typescriptChecker({ typeRoots: [join(REPO, 'node_modules', '@types')], ...(project === undefined ? {} : { lintMemo: join(project, '.pickle', 'build', 'gates', 'lint.json') }) }),
    tests: bunTestRunner({ testkit: join(PACKAGES, 'testkit', 'src', 'index.ts') }),
    library: folderLibrary({
      runtimeDir: join(PACKAGES, 'runtime', 'src'),
      profiles: { 'bun-service': join(PACKAGES, 'profile-bun-service', 'src') },
      uiDir: join(PACKAGES, 'ui', 'src'),
    }),
    // Leadline re-checks the proofs a project commits and never asks a model, so a release binds it too.
    prover: leadlineProver({
      command: [process.execPath, join(REPO, '.deps', 'leadline', 'packages', 'cli', 'src', 'bin.ts')],
      codeProof: join(REPO, '.deps', 'code-proof'),
    }),
    reporter: consoleReporter(progress),
  };
}
