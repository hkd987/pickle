import { err, isObject, ok } from '@pickle/core';
import type { ModelAnswer, ModelProvider, ModelRequest } from '@pickle/ports';
import { plain, toCoreJson } from './basics.ts';

function text(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The model through the Claude Code CLI, with tools, settings, MCP servers and sessions turned off. */
export function claudeCli(options: { readonly command?: string; readonly timeoutMs?: number } = {}): ModelProvider {
  return {
    name: 'claude-cli',
    async complete(request: ModelRequest): Promise<ModelAnswer> {
      const args = [
        options.command ?? 'claude',
        '-p',
        '--output-format',
        'json',
        '--model',
        request.model,
        '--tools',
        '',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--disable-slash-commands',
        '--setting-sources',
        '',
        '--system-prompt',
        request.prompt.system,
      ];
      try {
        const timeoutMs = options.timeoutMs ?? 600_000;
        const child = Bun.spawn(args, { stdin: new TextEncoder().encode(request.prompt.user), stdout: 'pipe', stderr: 'pipe', timeout: timeoutMs });
        const [out, errText, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        if (child.signalCode !== null) {
          return err(`The model command was stopped by ${child.signalCode}; it may have run past the ${timeoutMs} ms limit.`);
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(out);
        } catch {
          return err(`The model command failed (exit ${code}): ${plain(errText) || plain(out)}`.slice(0, 2000));
        }
        const value = toCoreJson(parsed);
        if (!isObject(value)) {
          return err('The model command returned an unexpected reply.');
        }
        const result = value['result'];
        const dollars = value['total_cost_usd'];
        const costMicroUsd = typeof dollars === 'number' && dollars > 0 ? Math.round(dollars * 1_000_000) : 0;
        if (value['is_error'] === true || typeof result !== 'string') {
          return { ...err(`The model returned an error: ${typeof result === 'string' ? result : JSON.stringify(value).slice(0, 500)}`), costMicroUsd };
        }
        return ok({ text: result, costMicroUsd });
      } catch (error) {
        return err(`The model command could not run: ${text(error)}`);
      }
    },
  };
}

/** A release build's provider: every request fails, so a release depends on no model. */
export const noModel: ModelProvider = {
  name: 'none',
  complete(request: ModelRequest): Promise<ModelAnswer> {
    return Promise.resolve(err(`A release build calls no model, and ${request.purpose} for ${request.unit} is not in the cache. Run a dev build and commit .pickle/cache.`));
  },
};

/** Replies from a script, keyed by `<purpose>:<unit>`; each key may hold several replies, used in turn. */
export function scriptedModel(script: ReadonlyMap<string, readonly string[]>): ModelProvider & { readonly calls: readonly ModelRequest[] } {
  const calls: ModelRequest[] = [];
  const used = new Map<string, number>();
  return {
    name: 'scripted',
    calls,
    complete(request: ModelRequest): Promise<ModelAnswer> {
      calls.push(request);
      const key = `${request.purpose}:${request.unit}`;
      const replies = script.get(key) ?? [];
      const index = used.get(key) ?? 0;
      used.set(key, index + 1);
      const reply = replies[Math.min(index, replies.length - 1)];
      return Promise.resolve(reply === undefined ? err(`No scripted reply for ${key}.`) : ok({ text: reply, costMicroUsd: 0 }));
    },
  };
}
