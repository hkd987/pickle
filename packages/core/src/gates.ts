import type { Json } from './json.ts';
import { isJsonArray, isObject } from './json.ts';
import type { Feature, SpecRule } from './model.ts';
import type { Result } from './result.ts';
import { err, ok } from './result.ts';

/** A finding of the type gate or a lint, attributed to a file of the generated app. */
export interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export type CheckStatus = 'passed' | 'failed' | 'errored';

/** One rule's property check, as the testkit reports it. */
export interface PropertyResult {
  readonly rule: string;
  readonly operation: string;
  readonly status: CheckStatus;
  readonly runs: number;
  /** The smallest failing input fast-check found, as JSON. Stored and replayed on every later build. */
  readonly counterexample?: Json;
  readonly message?: string;
}

export type ScenarioStatus = 'passed' | 'failed' | 'undefined' | 'ambiguous' | 'errored';

export interface FailedStep {
  readonly keyword: string;
  readonly text: string;
  readonly line: number;
}

/** One scenario run (one example row of an outline counts as one run). */
export interface ScenarioResult {
  readonly feature: string;
  readonly scenario: string;
  /** The line of the Scenario (or Scenario Outline) the run came from: rules are found by it. */
  readonly line: number;
  /** For an outline, the line of the Examples row this run used. */
  readonly example?: number;
  readonly status: ScenarioStatus;
  readonly step?: FailedStep;
  readonly message?: string;
}

const CHECK_STATUSES: readonly string[] = ['passed', 'failed', 'errored'];
const SCENARIO_STATUSES: readonly string[] = ['passed', 'failed', 'undefined', 'ambiguous', 'errored'];

function isCheckStatus(value: Json | undefined): value is CheckStatus {
  return typeof value === 'string' && CHECK_STATUSES.includes(value);
}

function isScenarioStatus(value: Json | undefined): value is ScenarioStatus {
  return typeof value === 'string' && SCENARIO_STATUSES.includes(value);
}

/** Decodes the testkit's property report (JSON on its standard output). */
export function decodePropertyResults(value: Json): Result<readonly PropertyResult[], string> {
  if (!isJsonArray(value)) {
    return err('The property report must be a list.');
  }
  const out: PropertyResult[] = [];
  for (const item of value) {
    if (!isObject(item)) {
      return err('Each property result must be an object.');
    }
    const { rule, operation, status, runs, counterexample, message } = item;
    if (typeof rule !== 'string' || typeof operation !== 'string' || !isCheckStatus(status) || typeof runs !== 'number') {
      return err(`A property result is malformed: ${JSON.stringify(item)}`);
    }
    out.push({
      rule,
      operation,
      status,
      runs,
      ...(counterexample === undefined ? {} : { counterexample }),
      ...(typeof message === 'string' ? { message } : {}),
    });
  }
  return ok(out);
}

/** Decodes the testkit's scenario report. */
export function decodeScenarioResults(value: Json): Result<readonly ScenarioResult[], string> {
  if (!isJsonArray(value)) {
    return err('The scenario report must be a list.');
  }
  const out: ScenarioResult[] = [];
  for (const item of value) {
    if (!isObject(item)) {
      return err('Each scenario result must be an object.');
    }
    const { feature, scenario, line, example, status, step, message } = item;
    if (typeof feature !== 'string' || typeof scenario !== 'string' || typeof line !== 'number' || !isScenarioStatus(status)) {
      return err(`A scenario result is malformed: ${JSON.stringify(item)}`);
    }
    let failed: FailedStep | undefined;
    if (isObject(step) && typeof step['keyword'] === 'string' && typeof step['text'] === 'string' && typeof step['line'] === 'number') {
      failed = { keyword: step['keyword'], text: step['text'], line: step['line'] };
    }
    out.push({
      feature,
      scenario,
      line,
      ...(typeof example === 'number' ? { example } : {}),
      status,
      ...(failed === undefined ? {} : { step: failed }),
      ...(typeof message === 'string' ? { message } : {}),
    });
  }
  return ok(out);
}

/** The rule a scenario run belongs to, found by the scenario's line in its feature file. */
export function ruleOfScenario(features: readonly Feature[], result: ScenarioResult): SpecRule | undefined {
  const feature = features.find((f) => f.file === result.feature);
  return feature?.rules.find((r) => r.scenarios.some((s) => s.line === result.line));
}
