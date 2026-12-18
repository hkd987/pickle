import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Json, JsonObject, ProofTarget, ProofVerdict } from '@pickle/core';
import { isJsonArray, isObject } from '@pickle/core';
import type { Prover } from '@pickle/ports';
import { toCoreJson } from './basics.ts';

/** Where nothing proves: every rule asked about is not proved, and says so. */
export const noProver: Prover = {
  prove: (_project, rules) => Promise.resolve(rules.map((target) => notProved(target, 'No prover is bound, so nothing proves the rules tagged @prove.'))),
};

export interface LeadlineOptions {
  /** The command that runs Leadline's command line, such as bun and Leadline's bin.ts. */
  readonly command: readonly string[];
  /**
   * A checkout of code-proof for Leadline to re-check proofs with, used when the project has no copy
   * of its own (.leadline/code-proof) and LEADLINE_CODE_PROOF names none.
   */
  readonly codeProof?: string;
}

/**
 * Leadline as the prover (docs/adr/0018-proofs-on-the-model.md). In a project with a leadline.json,
 * it runs `leadline verify --json` in the project's folder: Leadline re-checks each proof committed
 * under .leadline/evidence against the app the gate loop wrote, and never asks a model. A rule
 * Leadline proved is proved on its model of the function, never on the code.
 */
export function leadlineProver(options: LeadlineOptions): Prover {
  return {
    async prove(project, rules) {
      if (rules.length === 0) {
        return [];
      }
      if (!(await Bun.file(join(project, 'leadline.json')).exists())) {
        return rules.map((target) => notProved(target, 'The project has no leadline.json, so nothing proves its rules tagged @prove.'));
      }
      const env = leadlineEnv(process.env);
      const args = ['verify', '--json', ...codeProofArgs(project, env, options.codeProof)];
      const child = Bun.spawn([...options.command, ...args], { cwd: project, stdout: 'pipe', stderr: 'pipe', env });
      const [out, errText] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      const results = verifyResults(out);
      if (results === undefined) {
        const why = errText.trim().split('\n')[0] ?? '';
        return rules.map((target) => notProved(target, `Leadline could not verify the proofs: ${why === '' ? 'it gave no report' : why}`));
      }
      return rules.map((target) => leadlineVerdict(target, results.get(`${target.operation}#${target.rule}`)));
    },
  };
}

/**
 * The variables Leadline and Lean read, and no others: a spawned command inherits the whole
 * environment unless given one. PATH ends with elan's folder under HOME, where Leadline's
 * install-lean.sh puts lake and lean, when it does not hold it already.
 */
export function leadlineEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const kept: Record<string, string> = Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => (value !== undefined && (name === 'PATH' || name === 'HOME' || name.startsWith('LEADLINE_') || name.startsWith('ELAN')) ? [[name, value]] : [])),
  );
  const home = kept['HOME'];
  if (home === undefined) {
    return kept;
  }
  const elan = join(home, '.elan', 'bin');
  const path = kept['PATH'];
  return { ...kept, PATH: path === undefined || path === '' ? elan : path.split(':').includes(elan) ? path : `${path}:${elan}` };
}

/**
 * The arguments that point Leadline at a code-proof checkout: none when the project has its own copy
 * in .leadline/code-proof or LEADLINE_CODE_PROOF names one, which Leadline then finds itself, and
 * none without a fallback.
 */
export function codeProofArgs(project: string, env: Readonly<Record<string, string>>, fallback: string | undefined): readonly string[] {
  if (fallback === undefined || env['LEADLINE_CODE_PROOF'] !== undefined || existsSync(join(project, '.leadline', 'code-proof'))) {
    return [];
  }
  return ['--code-proof', fallback];
}

/** The results of `leadline verify --json`, by their key, symbol#ruleId; nothing when the text is not its report. */
export function verifyResults(text: string): ReadonlyMap<string, JsonObject> | undefined {
  let value: Json | undefined;
  try {
    value = toCoreJson(JSON.parse(text));
  } catch {
    return undefined;
  }
  if (!isObject(value) || !isJsonArray(value['results'])) {
    return undefined;
  }
  return new Map(value['results'].filter(isObject).flatMap((result) => (typeof result['key'] === 'string' ? [[result['key'], result] as const] : [])));
}

/** Pickle's verdict on a rule from what Leadline's verify said of it. */
export function leadlineVerdict(target: ProofTarget, result: JsonObject | undefined): ProofVerdict {
  const key = `${target.operation}#${target.rule}`;
  if (result === undefined) {
    return notProved(target, `Leadline does not list ${key}: check that the features in leadline.json include .pickle/build/app/features/**/*.feature`);
  }
  const text = (field: string): string => (typeof result[field] === 'string' ? result[field] : '');
  const list = (field: string): readonly string[] => {
    const value = result[field];
    return isJsonArray(value) ? value.filter((item) => typeof item === 'string') : [];
  };
  const evidence = text('evidencePath');
  switch (text('state')) {
    case 'proved':
      return { rule: target.rule, outcome: 'proved-on-model', reason: `Leadline re-checked the proof on its model of ${target.operation} in ${evidence}: ${text('outcome')}` };
    case 'refuted':
      return { rule: target.rule, outcome: 'refuted', reason: `Leadline's proof attempt on its model of ${target.operation} found a counterexample, in ${evidence}: ${text('outcome')}` };
    case 'missing':
      return notProved(target, `Leadline holds no proof of it: run Leadline's proof lane for ${key} and commit what it records`);
    case 'stale':
      return notProved(target, `Leadline's proof is of an older version: ${list('reasons').join('; ')}; run Leadline's proof lane for ${key} again`);
    case 'inconclusive':
      return notProved(target, `Leadline's proof attempt was inconclusive, in ${evidence}: ${text('outcome')}`);
    case 'recheck-failed':
      return notProved(target, `Leadline could not re-check the proof in ${evidence}${list('notes').length > 0 ? `: ${list('notes').join('; ')}` : ''}`);
    case 'unresolved':
      return notProved(target, `Leadline cannot find the function ${target.operation}: check that the domain globs in leadline.json include .pickle/build/app/src/logic/**/*.ts`);
    default:
      return notProved(target, `Leadline reports it as ${text('state') === '' ? 'unknown' : text('state')}`);
  }
}

function notProved(target: ProofTarget, reason: string): ProofVerdict {
  return { rule: target.rule, outcome: 'not-proved', reason };
}
