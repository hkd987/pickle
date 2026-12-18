import type { UiCall, UiContract, UiField, UiRecord, UiType } from './contract.ts';
import type { Design } from './design.ts';
import type { Reply } from './reply.ts';
import { fieldOf, labelOf, listOf } from './words.ts';

/** How many records a list screen shows at a time. */
export const PAGE = 20;
/** How many linked records a record's screen shows of each kind. */
export const RELATED = 5;

export type Fields = Readonly<Record<string, unknown>>;

/** A group of calls: one entity's, or the operations on their own. */
export interface Group {
  readonly name: string;
  readonly label: string;
  readonly record: UiRecord | undefined;
  readonly calls: readonly UiCall[];
}

/** What every screen shares: the contract, the design, and the ways to call the service and move between screens. */
export interface Ui {
  readonly contract: UiContract;
  readonly design: Design;
  /** The groups that are one entity's calls. */
  readonly entities: readonly Group[];
  readonly groupOf: (entity: string) => Group | undefined;
  /** Makes a call through the typed client; a call that throws gives an unreachable reply. */
  readonly invoke: (c: UiCall, id: number | undefined, query: Fields | undefined, input: Fields | undefined) => Promise<Reply>;
  /** Shows a field's value. */
  readonly valueOf: (type: UiType, value: unknown) => HTMLElement;
  /** Opens the screen at a hash, and draws it again when it is the one open. */
  readonly go: (hash: string) => void;
  /** Keeps a notice for the next record screen drawn. */
  readonly keep: (notice: HTMLElement) => void;
  /** The notice kept for this screen, taken once. */
  readonly take: () => HTMLElement | undefined;
  /** Draws the open screen again. */
  readonly redraw: () => void;
}

export function groupsOf(contract: UiContract): readonly Group[] {
  const names = [...new Set(contract.calls.map((c) => c.group))];
  return names.map((name) => {
    const calls = contract.calls.filter((c) => c.group === name);
    const entity = calls.map((c) => (c.reply.kind === 'fields' ? undefined : c.reply.entity)).find((e) => e !== undefined);
    return { name, label: labelOf(name), record: contract.records.find((r) => r.name === entity), calls };
  });
}

export const callOf = (group: Group, name: string): UiCall | undefined => group.calls.find((c) => c.name === name);
export const isMove = (c: UiCall): boolean => c.moves !== undefined || (c.name.startsWith('move') && c.input.length === 1 && c.input[0]?.name === 'to' && c.input[0].type.kind === 'state');
export const onOne = (c: UiCall): boolean => c.path.includes('/:id');
export const isOperation = (c: UiCall): boolean => c.reply.kind === 'fields';
export const required = (f: UiField): boolean => f.optional !== true && f.nullable !== true;

/** Who may make a call, when not everyone signed in may. */
export function rolesNote(c: UiCall): string | undefined {
  return c.roles === undefined || c.roles.length === 0 ? undefined : `${c.roles.join(' or ')} only`;
}

/** The text that names a record: its first text field that is not blank, else its entity and id. */
export function nameOf(record: UiRecord, value: unknown): string {
  const text = record.fields.find((f) => f.type.kind === 'scalar' && f.type.scalar === 'text');
  const shown = text === undefined ? undefined : fieldOf(value, text.name);
  return typeof shown === 'string' && shown.trim().length > 0 ? shown : `${record.name} ${String(fieldOf(value, 'id'))}`;
}

/** The items of a page a list call gave, and the after of the next page. */
export function pageOf(value: unknown): { readonly items: readonly unknown[]; readonly next: number | null } {
  const next = fieldOf(value, 'next');
  return { items: listOf(fieldOf(value, 'items')), next: typeof next === 'number' ? next : null };
}
