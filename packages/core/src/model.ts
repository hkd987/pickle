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

/**
 * The type of a function's parameter or result, or of a field of a declared type. Entities and
 * operations use field types only, because they are stored and sent as flat records.
 * - `list`: a list of values, written `text[]`.
 * - `json`: any JSON value.
 * - `named`: a record or enum declared under `types`.
 * - `result`: a value or the reason there is none, written `result<value, error>`.
 */
export type ValueType =
  | FieldType
  | { readonly kind: 'list'; readonly of: ValueType }
  | { readonly kind: 'json' }
  | { readonly kind: 'named'; readonly name: string }
  | { readonly kind: 'result'; readonly value: ValueType; readonly error: ValueType };

export interface RecordField {
  readonly name: string;
  readonly type: ValueType;
  /** Written `name?` in the shape file: the field may be left out. */
  readonly optional: boolean;
}

/** One case of a union: the value of its `kind` field, and the fields that come with it. */
export interface Variant {
  readonly name: string;
  readonly fields: readonly RecordField[];
}

/**
 * A type declared under `types` in the shape file: a record of named fields, an enum of text values,
 * or a union of variants told apart by their `kind` field. Declared types may use each other and
 * themselves, as long as every one has a finite value.
 */
export type TypeDecl =
  | { readonly kind: 'record'; readonly name: string; readonly fields: readonly RecordField[] }
  | { readonly kind: 'enum'; readonly name: string; readonly values: readonly string[] }
  | { readonly kind: 'union'; readonly name: string; readonly variants: readonly Variant[] };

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
  readonly kind: 'operation';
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

export interface Param {
  readonly name: string;
  readonly type: ValueType;
}

/**
 * A pure function that belongs to no entity and no route: the unit a library is built from. Its
 * signature comes from the shape file, so the LLM fills in a body and never chooses its types.
 */
export interface Fn {
  readonly kind: 'function';
  readonly name: string;
  /** Positional parameters, in the order the shape file lists them. */
  readonly params: readonly Param[];
  readonly output: ValueType;
  /** Other functions of the shape that this one may call. */
  readonly uses: readonly string[];
  /** Internal functions are not exported from the library; the other functions and the tests use them. */
  readonly internal: boolean;
}

/** What a rule constrains and the model writes a body for: an operation or a function. */
export type Callable = Operation | Fn;

export interface Shape {
  readonly entities: readonly Entity[];
  readonly machines: readonly Machine[];
  readonly operations: readonly Operation[];
  readonly functions: readonly Fn[];
  /** Records and enums that functions use; a library's only. */
  readonly types: readonly TypeDecl[];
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
  /** A doc string under the step: multi-line text, exactly as written between its delimiters. */
  readonly docString?: string;
}

/** A Scenario Outline's Examples: each row runs the scenario once, with its values in the steps. */
export interface ExamplesTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface Scenario {
  readonly name: string;
  readonly line: number;
  readonly steps: readonly Step[];
  /** For a Scenario Outline, its Examples tables; empty for a plain scenario. */
  readonly examples: readonly ExamplesTable[];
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

/**
 * A path into a callable's input or output: `input.cart.total`, `input.coupon`, `output.total`. A
 * function's parameters are `input.<name>` and its result is `output`.
 */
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
  /** The operation or function the rule constrains. */
  readonly operation: string;
  readonly pattern?: PatternSpec;
  readonly assumes: readonly Assumption[];
}
