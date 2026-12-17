/** The compiler's domain model: what feature files and the shape file say, and what the compiler derives. */

export interface Location {
  readonly file: string;
  readonly line: number;
}

export type Severity = 'error' | 'warning';

/** A finding about the project, reported to the spec owner in plain words. */
export interface Problem {
  readonly severity: Severity;
  readonly code: string;
  readonly message: string;
  readonly location?: Location;
}

// ---------------------------------------------------------------------------------------------
// Shape file
// ---------------------------------------------------------------------------------------------

export const SCALAR_TYPES = ['money', 'int', 'text', 'bool'] as const;
export type ScalarType = (typeof SCALAR_TYPES)[number];

export type FieldType =
  | { readonly kind: 'scalar'; readonly scalar: ScalarType }
  | { readonly kind: 'machine'; readonly machine: string };

export interface Field {
  readonly name: string;
  readonly type: FieldType;
}

export type Access = 'authenticated' | 'public';

export interface Entity {
  readonly name: string;
  readonly fields: readonly Field[];
  readonly access: Access;
}

export interface Transition {
  readonly from: string;
  readonly to: string;
}

export interface Machine {
  readonly name: string;
  readonly states: readonly string[];
  /** The first listed state. New records start here. */
  readonly initial: string;
  readonly transitions: readonly Transition[];
  /** States that may only be reached after passing through all of the listed states (checked by TLC). */
  readonly requires: readonly { readonly state: string; readonly after: readonly string[] }[];
}

/**
 * A business operation the service exposes. Its signature comes from the shape file, so the LLM
 * fills in a body and never chooses inputs or outputs.
 */
export interface Operation {
  readonly name: string;
  /** The entity it acts on, if any. The logic receives the entity's current fields. */
  readonly on?: string;
  readonly input: readonly Field[];
  /** Entity fields the operation may change; they are its output and are saved after the call. */
  readonly changes: readonly string[];
  /** Further results returned to the caller and not stored. */
  readonly output: readonly Field[];
  readonly access: Access;
}

export interface Shape {
  readonly entities: readonly Entity[];
  readonly machines: readonly Machine[];
  readonly operations: readonly Operation[];
}

// ---------------------------------------------------------------------------------------------
// Feature files
// ---------------------------------------------------------------------------------------------

/** Leadline's rule catalog. A rule tagged for proof needs one. */
export const PATTERNS = ['bounds', 'conservation', 'round-trip', 'idempotent', 'monotonic', 'total'] as const;
export type Pattern = (typeof PATTERNS)[number];

export const ASSURANCE_LEVELS = ['standard', 'proved'] as const;
export type AssuranceLevel = (typeof ASSURANCE_LEVELS)[number];

export interface Step {
  readonly keyword: string;
  readonly text: string;
  readonly line: number;
}

export interface Scenario {
  readonly name: string;
  readonly line: number;
  readonly steps: readonly Step[];
}

/** A `Rule:` block: the unit of behavior. */
export interface SpecRule {
  readonly id: string;
  /** The rule line, normalized. */
  readonly text: string;
  readonly assumes: readonly string[];
  readonly pattern?: Pattern;
  readonly level: AssuranceLevel;
  readonly scenarios: readonly Scenario[];
  readonly feature: string;
  readonly location: Location;
}

export interface Feature {
  readonly file: string;
  readonly name: string;
  /** The file's text, exactly as committed. */
  readonly source: string;
  readonly rules: readonly SpecRule[];
  /** Scenarios outside any rule. */
  readonly scenarios: readonly Scenario[];
  /** Background steps that run before every scenario. */
  readonly background: readonly Step[];
}

// ---------------------------------------------------------------------------------------------
// Rule trees
// ---------------------------------------------------------------------------------------------

/** A path into an operation's input or output: `input.cart.total`, `input.coupon`, `output.total`. */
export type FieldPath = string;

/** A bound is a literal number or another numeric field. */
export type Bound = { readonly value: number } | { readonly ref: FieldPath };

export type PatternSpec =
  | { readonly kind: 'bounds'; readonly on: FieldPath; readonly min?: Bound; readonly max?: Bound }
  | { readonly kind: 'monotonic'; readonly in: FieldPath; readonly on: FieldPath; readonly direction: 'increasing' | 'decreasing' }
  | { readonly kind: 'idempotent' }
  | { readonly kind: 'conservation'; readonly from: readonly FieldPath[]; readonly to: readonly FieldPath[] }
  | { readonly kind: 'total' };

/** A precondition from an `Assumes:` line, over one numeric input. */
export interface Assumption {
  readonly on: FieldPath;
  readonly min?: number;
  readonly max?: number;
}

/**
 * The structured record of one rule. The LLM chooses only the operation, the pattern's parameters and
 * the assumptions; everything else is filled in from the shape file.
 */
export interface RuleTree {
  readonly rule: string;
  readonly operation: string;
  readonly pattern?: PatternSpec;
  readonly assumes: readonly Assumption[];
}
