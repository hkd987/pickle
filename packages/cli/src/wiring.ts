import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModelApiOptions } from '@pickle/adapters';
import {
  ANTHROPIC_PRICES,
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
  openAiApi,
  readModelPrices,
  REASONING_LEVELS,
  sha256,
  typescriptChecker,
} from '@pickle/adapters';
import type { BuildMode } from '@pickle/core';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';

/** The pickle checkout this CLI runs from: packages/cli/src is two levels below packages/. */
export const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REPO = join(PACKAGES, '..');

export type Env = Readonly<Record<string, string | undefined>>;

/** The model provider for a dev build: the Claude CLI by default, Anthropic's API, or any OpenAI-style API. */
export function modelProvider(mode: BuildMode, env: Env): ModelProvider | string {
  if (mode === 'release') {
    return noModel;
  }
  const name = env['PICKLE_MODEL_PROVIDER'] ?? 'claude-cli';
  switch (name) {
    case 'claude-cli':
      return claudeCli({ ...(env['PICKLE_CLAUDE_COMMAND'] === undefined ? {} : { command: env['PICKLE_CLAUDE_COMMAND'] }) });
    case 'anthropic': {
      const apiKey = set(env, 'ANTHROPIC_API_KEY');
      const baseUrl = set(env, 'ANTHROPIC_BASE_URL');
      const settings = apiSettings(env, 'anthropic');
      if (apiKey === undefined) {
        return 'PICKLE_MODEL_PROVIDER=anthropic needs ANTHROPIC_API_KEY.';
      }
      return typeof settings === 'string' ? settings : anthropicApi({ ...settings, apiKey, ...(baseUrl === undefined ? {} : { baseUrl }), prices: new Map([...ANTHROPIC_PRICES, ...settings.prices]) });
    }
    case 'openai': {
      const baseUrl = set(env, 'OPENAI_BASE_URL');
      const apiKey = set(env, 'OPENAI_API_KEY');
      const settings = apiSettings(env, 'openai');
      if (baseUrl === undefined) {
        return 'PICKLE_MODEL_PROVIDER=openai needs OPENAI_BASE_URL, the address of the API up to /chat/completions, such as https://api.example.com/v1.';
      }
      return typeof settings === 'string' ? settings : openAiApi({ ...settings, baseUrl, ...(apiKey === undefined ? {} : { apiKey }) });
    }
    case 'none':
      return noModel;
    default:
      return `Unknown PICKLE_MODEL_PROVIDER "${name}": use claude-cli, anthropic, openai or none.`;
  }
}

/** A variable's text, with an empty one read as not set. */
function set(env: Env, name: string): string | undefined {
  const text = env[name];
  return text === '' ? undefined : text;
}

/** What an API takes from PICKLE_REASONING and PICKLE_MODEL_PRICES, or what is wrong with one of them. */
function apiSettings<Api extends keyof typeof REASONING_LEVELS>(env: Env, api: Api): ModelApiOptions<Api> | string {
  const level = set(env, 'PICKLE_REASONING');
  const levels: readonly (typeof REASONING_LEVELS)[Api][number][] = REASONING_LEVELS[api];
  const reasoning = levels.find((known) => known === level);
  if (level !== undefined && reasoning === undefined) {
    return `PICKLE_REASONING must be one of ${levels.join(', ')} for PICKLE_MODEL_PROVIDER=${api}, not "${level}".`;
  }
  const prices = readModelPrices(set(env, 'PICKLE_MODEL_PRICES') ?? '{}');
  return prices.ok ? { prices: prices.value, ...(reasoning === undefined ? {} : { reasoning }) } : prices.error;
}

/** How many model calls a dev build runs at once: PICKLE_MODEL_CALLS, or the default when it is not set. */
export function modelCalls(env: Env, fallback: number): number | string {
  const text = env['PICKLE_MODEL_CALLS'];
  if (text === undefined || text === '') {
    return fallback;
  }
  return /^[1-9][0-9]{0,2}$/.test(text) ? Number(text) : `PICKLE_MODEL_CALLS must be a whole number from 1 to 999, not "${text}".`;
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
