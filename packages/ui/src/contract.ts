/**
 * The contract the screens are drawn from: a service's client contract as its build writes it into
 * contract.json, with what each input of a create call is checked against.
 */
export type UiType =
  | { readonly kind: 'scalar'; readonly scalar: 'int' | 'money' | 'text' | 'bool' }
  | { readonly kind: 'link'; readonly entity: string }
  | { readonly kind: 'state'; readonly states: readonly string[] }
  | { readonly kind: 'record'; readonly entity: string };

export interface UiField {
  readonly name: string;
  readonly type: UiType;
  readonly nullable?: boolean;
  readonly optional?: boolean;
  /** The field's own limit, in place of its type's: the most characters of a text, or how far from zero a number may be. */
  readonly limit?: number;
  /** What the field holds when a create leaves it out. */
  readonly start?: unknown;
  /** For a whole number or money: the least and the most a create may give. */
  readonly atLeast?: number;
  readonly atMost?: number;
  /** For a text: a create may not give a blank one. */
  readonly notBlank?: boolean;
}

export interface UiRecord {
  readonly name: string;
  readonly fields: readonly UiField[];
}

export type UiReply =
  | { readonly kind: 'record'; readonly entity: string }
  | { readonly kind: 'page'; readonly entity: string }
  | { readonly kind: 'fields'; readonly fields: readonly UiField[] };

export interface UiMove {
  readonly from: string;
  readonly to: string;
}

export interface UiCall {
  readonly group: string;
  readonly name: string;
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly access: 'public' | 'authenticated';
  readonly summary: string;
  readonly roles?: readonly string[];
  readonly query: readonly UiField[];
  readonly input: readonly UiField[];
  readonly status: number;
  readonly reply: UiReply;
  readonly reasons: readonly string[];
  /** For a call that moves a machine field: the moves its machine allows. */
  readonly moves?: readonly UiMove[];
}

export interface UiContract {
  readonly service: string;
  readonly records: readonly UiRecord[];
  readonly calls: readonly UiCall[];
}
