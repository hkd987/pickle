/**
 * A design library, as pickle's UI uses it. The UI decides what a screen shows and what each
 * control does; the design decides how it looks. Each part takes what to show and gives back a DOM
 * element, so a design can be plain HTML and CSS, an organization's own classes, or web components.
 */
export interface Design {
  /** The design's name, shown nowhere but useful in a log. */
  readonly name: string;
  /** The CSS the design needs, added to the page once. */
  readonly styles: string;
  /** The frame every screen sits in: the service's name, the places to go, who is signed in, and the screen. */
  frame(parts: FrameParts): HTMLElement;
  /** One screen: its title, what may be done from it, and what it shows. */
  screen(parts: ScreenParts): HTMLElement;
  /** A part of a screen with a title of its own. */
  section(parts: SectionParts): HTMLElement;
  /** Records in rows. */
  table(parts: TableParts): HTMLElement;
  /** Parts side by side, wrapping when there is no room: buttons, or the fields of a filter. */
  row(parts: { readonly items: readonly HTMLElement[] }): HTMLElement;
  /** One record's fields, a label beside each value. */
  facts(parts: { readonly facts: readonly Fact[] }): HTMLElement;
  /** A form: its fields, the button that sends it, and what came of the last send. */
  form(parts: FormParts): HTMLElement;
  /** One field of a form: its label, a hint, an error, and its control. */
  field(parts: FieldParts): HTMLElement;
  text(parts: TextParts): Control<string>;
  number(parts: NumberParts): Control<string>;
  choice(parts: ChoiceParts): Control<string>;
  toggle(parts: ToggleParts): Control<boolean>;
  button(parts: ButtonParts): HTMLElement;
  link(parts: { readonly label: string; readonly href: string }): HTMLElement;
  /** A state of a machine field: its position among the machine's states lets a design colour it. */
  badge(parts: { readonly text: string; readonly position: number; readonly of: number }): HTMLElement;
  /** What came of something: an error with its lines, a success, or a note. */
  notice(parts: NoticeParts): HTMLElement;
  /** Moving through a list a page at a time. */
  pager(parts: PagerParts): HTMLElement;
  /** A value that is not there: null, or a record that could not be read. */
  none(parts: { readonly text: string }): HTMLElement;
}

export interface Control<T> {
  readonly element: HTMLElement;
  read(): T;
}

export interface Place {
  readonly label: string;
  readonly href: string;
  readonly current: boolean;
}

export interface FrameParts {
  readonly title: string;
  readonly places: readonly Place[];
  /** Sign-in, or who is signed in; empty for a service whose calls are all public. */
  readonly account: readonly HTMLElement[];
  readonly body: HTMLElement;
}

export interface ScreenParts {
  readonly title: string;
  /** A line under the title. */
  readonly lead?: string;
  readonly actions: readonly HTMLElement[];
  readonly body: readonly HTMLElement[];
}

export interface SectionParts {
  readonly title: string;
  readonly lead?: string;
  readonly body: readonly HTMLElement[];
}

export interface Column {
  readonly label: string;
  /** Numbers and money line up on the right. */
  readonly numeric: boolean;
}

export interface TableParts {
  readonly columns: readonly Column[];
  readonly rows: readonly Row[];
  /** What the table says when it has no rows. */
  readonly empty: string;
}

export interface Row {
  readonly cells: readonly HTMLElement[];
  /** Where choosing the row goes. */
  readonly href?: string;
}

export interface Fact {
  readonly label: string;
  readonly value: HTMLElement;
}

export interface FormParts {
  readonly title?: string;
  readonly fields: readonly HTMLElement[];
  readonly submit: string;
  readonly onSubmit: () => void;
  readonly busy: boolean;
  readonly notice?: HTMLElement;
}

export interface FieldParts {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required: boolean;
  readonly control: Control<unknown>;
}

export interface TextParts {
  readonly name: string;
  readonly value: string;
  /** The most characters it takes. */
  readonly longest: number;
  readonly required: boolean;
  readonly long: boolean;
}

export interface NumberParts {
  readonly name: string;
  readonly value: string;
  /** For money, the amount is in whole units with two decimals, as 12.50. */
  readonly money: boolean;
  readonly atLeast?: number;
  readonly atMost?: number;
  readonly required: boolean;
}

export interface Choice {
  readonly value: string;
  readonly label: string;
}

export interface ChoiceParts {
  readonly name: string;
  readonly value: string;
  readonly choices: readonly Choice[];
  readonly required: boolean;
}

export interface ToggleParts {
  readonly name: string;
  readonly value: boolean;
}

export type ButtonTone = 'primary' | 'secondary' | 'danger';

export interface ButtonParts {
  readonly label: string;
  readonly tone: ButtonTone;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  /** Who may press it, when not everyone signed in may. */
  readonly note?: string | undefined;
}

export type NoticeTone = 'error' | 'success' | 'info';

export interface NoticeParts {
  readonly tone: NoticeTone;
  readonly title: string;
  readonly lines: readonly string[];
}

export interface PagerParts {
  readonly label: string;
  readonly onFirst?: () => void;
  readonly onNext?: () => void;
}
