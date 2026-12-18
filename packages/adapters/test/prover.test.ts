import { describe, expect, test } from 'bun:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonObject } from '@pickle/core';
import { codeProofArgs, leadlineEnv, leadlineProver, leadlineVerdict, noProver, verifyResults } from '../src/prover.ts';

const LEADLINE = [process.execPath, join(import.meta.dir, '..', '..', '..', '.deps', 'leadline', 'packages', 'cli', 'src', 'bin.ts')];
const TARGET = { rule: 'discount-never-negative', operation: 'applyCoupon' };

/** One result of `leadline verify --json`, as Leadline writes it. */
function result(state: string, extra: JsonObject = {}): JsonObject {
  return { key: 'applyCoupon#discount-never-negative', state, reasons: [], rule: { symbol: 'applyCoupon', ruleId: 'discount-never-negative' }, verdict: 'fail', notes: [], ...extra };
}

describe('leadlineVerdict', () => {
  test('a rule Leadline proved is proved on its model, never on the code', () => {
    const proved = result('proved', { evidencePath: '.leadline/evidence/applyCoupon/discount-never-negative', outcome: 'no bug found in the encoding', verdict: 'pass' });
    expect(leadlineVerdict(TARGET, proved)).toEqual({
      rule: 'discount-never-negative',
      outcome: 'proved-on-model',
      reason: 'Leadline re-checked the proof on its model of applyCoupon in .leadline/evidence/applyCoupon/discount-never-negative: no bug found in the encoding',
    });
  });

  test('a refuted rule is refuted, with what Leadline found', () => {
    const refuted = result('refuted', { evidencePath: '.leadline/evidence/applyCoupon/discount-never-negative', outcome: 'counterexample: total 1, percent 101' });
    expect(leadlineVerdict(TARGET, refuted)).toEqual({
      rule: 'discount-never-negative',
      outcome: 'refuted',
      reason: "Leadline's proof attempt on its model of applyCoupon found a counterexample, in .leadline/evidence/applyCoupon/discount-never-negative: counterexample: total 1, percent 101",
    });
  });

  test('every other state is not proved, with its reason', () => {
    const reason = (state: string, extra: JsonObject = {}): string => leadlineVerdict(TARGET, result(state, extra)).reason;
    expect(leadlineVerdict(TARGET, result('missing')).outcome).toBe('not-proved');
    expect(reason('missing')).toBe("Leadline holds no proof of it: run Leadline's proof lane for applyCoupon#discount-never-negative and commit what it records");
    expect(reason('stale', { reasons: ['the function or a function it calls changed', 'the rule or its Assumes: lines changed'] })).toBe(
      "Leadline's proof is of an older version: the function or a function it calls changed; the rule or its Assumes: lines changed; run Leadline's proof lane for applyCoupon#discount-never-negative again",
    );
    expect(reason('inconclusive', { evidencePath: 'e', outcome: 'out of time' })).toBe("Leadline's proof attempt was inconclusive, in e: out of time");
    expect(reason('recheck-failed', { evidencePath: 'e', notes: ['lean: error'] })).toBe('Leadline could not re-check the proof in e: lean: error');
    expect(reason('recheck-failed', { evidencePath: 'e' })).toBe('Leadline could not re-check the proof in e');
    expect(reason('unresolved')).toBe('Leadline cannot find the function applyCoupon: check that the domain globs in leadline.json include .pickle/build/app/src/logic/**/*.ts');
    expect(reason('orphaned')).toBe('Leadline reports it as orphaned');
    for (const state of ['missing', 'stale', 'inconclusive', 'recheck-failed', 'unresolved', 'orphaned']) {
      expect(leadlineVerdict(TARGET, result(state)).outcome).toBe('not-proved');
    }
  });

  test('a rule Leadline does not list is not proved', () => {
    expect(leadlineVerdict(TARGET, undefined)).toEqual({
      rule: 'discount-never-negative',
      outcome: 'not-proved',
      reason: 'Leadline does not list applyCoupon#discount-never-negative: check that the features in leadline.json include .pickle/build/app/features/**/*.feature',
    });
  });
});

describe('verifyResults', () => {
  test("reads verify's results by key, and nothing from text that is not its report", () => {
    const text = JSON.stringify({ schemaVersion: 1, verdict: 'fail', results: [result('missing'), { key: 7 }, 'odd'], problems: [] });
    expect([...(verifyResults(text)?.keys() ?? [])]).toEqual(['applyCoupon#discount-never-negative']);
    expect(verifyResults('Cannot read leadline.json')).toBeUndefined();
    expect(verifyResults('{"results": {}}')).toBeUndefined();
    expect(verifyResults('[]')).toBeUndefined();
  });
});

describe('leadlineEnv', () => {
  test("keeps only what Leadline and Lean read, so a caller's colours and secrets stay out", () => {
    expect(leadlineEnv({ PATH: '/bin', HOME: '/root', LEADLINE_CODE_PROOF: '/cp', ELAN_HOME: '/elan', FORCE_COLOR: '1', ANTHROPIC_API_KEY: 'k', UNSET: undefined })).toEqual({
      PATH: '/bin:/root/.elan/bin',
      HOME: '/root',
      LEADLINE_CODE_PROOF: '/cp',
      ELAN_HOME: '/elan',
    });
  });

  test("ends PATH with elan's folder, where Leadline's install-lean.sh puts Lean, once", () => {
    expect(leadlineEnv({ PATH: '/root/.elan/bin:/bin', HOME: '/root' })['PATH']).toBe('/root/.elan/bin:/bin');
    expect(leadlineEnv({ HOME: '/root' })['PATH']).toBe('/root/.elan/bin');
    expect(leadlineEnv({ PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });
});

describe('codeProofArgs', () => {
  test("points Leadline at the fallback copy of code-proof only when the project and LEADLINE_CODE_PROOF name none", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-prover-'));
    try {
      expect(codeProofArgs(dir, {}, '/deps/code-proof')).toEqual(['--code-proof', '/deps/code-proof']);
      expect(codeProofArgs(dir, {}, undefined)).toEqual([]);
      expect(codeProofArgs(dir, { LEADLINE_CODE_PROOF: '/mine' }, '/deps/code-proof')).toEqual([]);
      await mkdir(join(dir, '.leadline', 'code-proof'), { recursive: true });
      expect(codeProofArgs(dir, {}, '/deps/code-proof')).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('the provers', () => {
  test('noProver proves nothing, and says so', async () => {
    expect(await noProver.prove('/p', [TARGET])).toEqual([{ rule: 'discount-never-negative', outcome: 'not-proved', reason: 'No prover is bound, so nothing proves the rules tagged @prove.' }]);
  });

  test('Leadline is not run for a project without a leadline.json, nor when there is nothing to prove', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-prover-'));
    try {
      const prover = leadlineProver({ command: ['false'] });
      expect(await prover.prove(dir, [])).toEqual([]);
      expect(await prover.prove(dir, [TARGET])).toEqual([
        { rule: 'discount-never-negative', outcome: 'not-proved', reason: 'The project has no leadline.json, so nothing proves its rules tagged @prove.' },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a command that gives no report leaves every rule not proved, with what it said', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-prover-'));
    try {
      await writeFile(join(dir, 'leadline.json'), '{}');
      const prover = leadlineProver({ command: [process.execPath, '-e', 'console.error("Cannot read leadline.json: broken"); process.exit(2)', '--'] });
      expect(await prover.prove(dir, [TARGET])).toEqual([
        { rule: 'discount-never-negative', outcome: 'not-proved', reason: 'Leadline could not verify the proofs: Cannot read leadline.json: broken' },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('passes Leadline the fallback copy of code-proof', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-prover-'));
    try {
      await writeFile(join(dir, 'leadline.json'), '{}');
      const echo = 'console.error(process.argv.slice(process.argv.indexOf("verify")).join(" ")); process.exit(2)';
      const prover = leadlineProver({ command: [process.execPath, '-e', echo, '--'], codeProof: '/deps/code-proof' });
      expect(await prover.prove(dir, [TARGET])).toEqual([
        { rule: 'discount-never-negative', outcome: 'not-proved', reason: 'Leadline could not verify the proofs: verify --json --code-proof /deps/code-proof' },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("the real Leadline reads the app a build wrote, and finds no proof committed for the pilot's rule", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-prover-'));
    try {
      const app = join(dir, '.pickle', 'build', 'app');
      await mkdir(join(app, 'features'), { recursive: true });
      await mkdir(join(app, 'src', 'logic'), { recursive: true });
      await writeFile(
        join(dir, 'leadline.json'),
        JSON.stringify({
          schemaVersion: 1,
          features: ['.pickle/build/app/features/**/*.feature'],
          domain: { typescript: ['.pickle/build/app/src/logic/**/*.ts'] },
          codeProof: { commit: 'cfc4616452dbd273e2a14286441f40b89d174c9f' },
          policy: { mode: 'enforced', minRulesPerFunction: 1, scope: 'tagged' },
        }),
      );
      await writeFile(
        join(app, 'features', 'discounts.feature'),
        [
          'Feature: Cart discounts',
          '',
          '  @id:discount-never-negative @prove @pattern:bounds @proves:applyCoupon',
          '  Rule: A discount never makes the cart total negative',
          '    Assumes: the percent is from 0 to 100',
          '',
          '    Scenario: a full discount',
          '      Given a cart with a total of 50.00',
          '      When the shopper applies a 100 percent coupon',
          '      Then the cart total is 0.00',
          '',
        ].join('\n'),
      );
      await writeFile(join(app, 'src', 'logic', 'apply-coupon.ts'), 'export function applyCoupon(total: number, percent: number): number {\n  return Math.max(0, total - Math.floor((total * percent) / 100));\n}\n');
      const missing = await leadlineProver({ command: LEADLINE }).prove(dir, [TARGET, { rule: 'not-there', operation: 'applyCoupon' }]);
      expect(missing).toEqual([
        { rule: 'discount-never-negative', outcome: 'not-proved', reason: "Leadline holds no proof of it: run Leadline's proof lane for applyCoupon#discount-never-negative and commit what it records" },
        {
          rule: 'not-there',
          outcome: 'not-proved',
          reason: 'Leadline does not list applyCoupon#not-there: check that the features in leadline.json include .pickle/build/app/features/**/*.feature',
        },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
