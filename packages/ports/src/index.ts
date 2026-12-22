import type { AppKind, Diagnostic, Json, ParsedFeature, Problem, Prompt, PropertyResult, Prover, Result, ScenarioResult, Wording } from '@pickle/core';

/**
 * What proves the rules tagged @prove once the gates pass (spec/pickle/features/proofs.feature). Its
 * type is pickle's own port, built from spec/pickle.
 */
export type { Prover } from '@pickle/core';

/** A content hash of a text, as lowercase hex. Supplied by an adapter, so the core stays free of crypto. */
export type Hasher = (text: string) => string;

/**
 * Leadline's wording of one text of a feature file. Leadline owns these functions; the compiler
 * receives them from its public library through an adapter, so rule ids match Leadline's exactly.
 */
export type RuleIdentity = (text: string) => Wording;

/** Files, by absolute path. Writes create missing folders. */
export interface FileSystem {
  readText(path: string): Promise<string | undefined>;
  writeText(path: string, content: string): Promise<void>;
  /** Files under `dir` matching a glob such as `features/**\/*.feature`, relative to `dir`, sorted. */
  glob(dir: string, pattern: string): Promise<readonly string[]>;
  exists(path: string): Promise<boolean>;
  /** Removes a folder the compiler owns: only paths inside a `.pickle` folder are accepted. */
  removeOwned(path: string): Promise<void>;
}

export interface GherkinParser {
  parse(file: string, source: string): Result<ParsedFeature, Problem>;
}

/** YAML and JSON text to JSON values. */
export interface DataParser {
  yaml(source: string): Result<Json, string>;
  json(source: string): Result<Json, string>;
}

export type ModelPurpose = 'rule-tree' | 'logic' | 'steps';

export interface ModelRequest {
  readonly purpose: ModelPurpose;
  /** The unit the answer is for: a rule id, an operation or a feature file. */
  readonly unit: string;
  readonly model: string;
  readonly prompt: Prompt;
}

export interface ModelReply {
  readonly text: string;
  /** What the call cost, in whole millionths of a dollar. */
  readonly costMicroUsd: number;
}

/** What came of a call: a reply, or why there is none and, when it is known, what the call cost all the same. */
export type ModelAnswer = { readonly ok: true; readonly value: ModelReply } | { readonly ok: false; readonly error: string; readonly costMicroUsd?: number };

/**
 * Where generated text comes from. A release build binds the `none` provider: any request is a
 * failure, so a release can never depend on a model.
 */
export interface ModelProvider {
  readonly name: string;
  complete(request: ModelRequest): Promise<ModelAnswer>;
}

/** The type gate and the lints over generated TypeScript. */
export interface CodeChecker {
  /** Type-checks the whole app with its own tsconfig. */
  typeCheck(appDir: string): Promise<readonly Diagnostic[]>;
  /** Purity and safety lint of one logic file: no imports but the types module, no I/O, no escapes. */
  lintLogic(file: string, source: string): readonly Diagnostic[];
  /** The logic lint of one workflow's file, which may also await the ports it is given. */
  lintWorkflow(file: string, source: string): readonly Diagnostic[];
  /** Lint of one step definitions module: type-only runtime imports, no I/O, no escapes. */
  lintSteps(file: string, source: string): readonly Diagnostic[];
}

/** Runs generated checks in a separate process, so generated code can never touch the compiler. */
export interface TestRunner {
  properties(appDir: string, checks: readonly string[]): Promise<Result<readonly PropertyResult[], string>>;
  /** Runs scenarios against a fresh app each: a service over HTTP, or a library through its functions. */
  scenarios(appDir: string, features: readonly { readonly feature: string; readonly steps: string }[], kind: AppKind): Promise<Result<readonly ScenarioResult[], string>>;
}

/** The hand-written library copied into every build. */
export interface Library {
  /** Every file of the runtime library, by path relative to its folder. */
  runtime(): Promise<ReadonlyMap<string, string>>;
  /** Every file of a built-in profile, or undefined when there is no such profile. */
  profile(name: string): Promise<ReadonlyMap<string, string> | undefined>;
  /** Every file of the UI library a service's screens are drawn with (ADR 16), by path relative to its folder. */
  ui(): Promise<ReadonlyMap<string, string>>;
}

export interface Reporter {
  /** A line of progress for the person running the build. */
  progress(text: string): void;
}

/** Everything the compiler touches outside itself. */
export interface CompilerPorts {
  readonly fs: FileSystem;
  readonly gherkin: GherkinParser;
  readonly data: DataParser;
  readonly hash: Hasher;
  readonly identity: RuleIdentity;
  readonly model: ModelProvider;
  readonly code: CodeChecker;
  readonly tests: TestRunner;
  readonly library: Library;
  readonly prover: Prover;
  readonly reporter: Reporter;
}

/** Every port the compiler needs, by name: wiring is checked against this list, so a new port cannot go unbound. */
export const PORT_NAMES = ['code', 'data', 'fs', 'gherkin', 'hash', 'identity', 'library', 'model', 'prover', 'reporter', 'tests'] as const satisfies readonly (keyof CompilerPorts)[];
