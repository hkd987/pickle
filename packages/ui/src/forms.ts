import type { UiCall, UiField, UiRecord } from './contract.ts';
import type { Control } from './design.ts';
import { el } from './dom.ts';
import type { Ui } from './groups.ts';
import { callOf, nameOf, pageOf, required } from './groups.ts';
import { failureLines, problemsByField } from './reply.ts';
import { cents, fieldOf, isProse, labelOf, limitOf, money, plainWords, textOf, whole } from './words.ts';

/** The value to send, undefined to leave the field out, or the problem with what was typed. */
type Read = { readonly value: unknown } | { readonly problem: string } | undefined;

/** A control for an input field, and what it holds as the value to send. */
export interface Input {
  readonly field: UiField;
  readonly control: Control<unknown>;
  readonly hint: string | undefined;
  readonly read: () => Read;
}

/** A control for a field, starting at a value; blank names the empty choice of a link, as "Any project". */
export async function inputFor(ui: Ui, field: UiField, start: unknown, blank: string | undefined): Promise<Input> {
  const { design } = ui;
  const empty = (): Read => (field.nullable === true ? { value: null } : field.optional === true ? undefined : { problem: 'Give a value.' });
  const type = field.type;
  if (type.kind === 'link') {
    const group = ui.groupOf(type.entity);
    const list = group === undefined ? undefined : callOf(group, 'list');
    const page = list === undefined ? undefined : await ui.invoke(list, undefined, { limit: 100 }, undefined);
    const items = page?.ok === true ? pageOf(page.value).items : [];
    const record = group?.record;
    const choices = [
      { value: '', label: blank ?? `Choose a ${plainWords(type.entity)}` },
      ...items.map((item) => ({ value: String(fieldOf(item, 'id')), label: record === undefined ? String(fieldOf(item, 'id')) : nameOf(record, item) })),
    ];
    const control = design.choice({ name: field.name, value: start === undefined || start === null ? '' : textOf(start), choices, required: required(field) });
    return { field, control, hint: undefined, read: () => (control.read() === '' ? empty() : { value: Number(control.read()) }) };
  }
  if (type.kind === 'state') {
    const control = design.choice({ name: field.name, value: typeof start === 'string' ? start : (type.states[0] ?? ''), choices: type.states.map((s) => ({ value: s, label: labelOf(s) })), required: true });
    return { field, control, hint: undefined, read: () => ({ value: control.read() }) };
  }
  if (type.kind === 'record' || type.scalar === 'bool') {
    const control = design.toggle({ name: field.name, value: start === true });
    return { field, control, hint: undefined, read: () => ({ value: control.read() }) };
  }
  const limit = limitOf(field);
  if (type.scalar === 'text') {
    const control = design.text({ name: field.name, value: typeof start === 'string' ? start : '', longest: limit, required: required(field), long: isProse(field.name) });
    return {
      field,
      control,
      hint: field.notBlank !== true ? undefined : required(field) ? 'Must not be blank.' : 'May be left empty, but not blank.',
      read: () => {
        const text = control.read();
        if (text === '' && (field.nullable === true || field.optional === true)) {
          // Left empty: null for a field that may hold null, else left out, so it takes its start.
          return empty();
        }
        if (text.length > limit) {
          return { problem: `At most ${limit.toLocaleString('en-US')} characters.` };
        }
        return field.notBlank === true && text.trim() === '' ? { problem: 'Must not be blank.' } : { value: text };
      },
    };
  }
  const isMoney = type.scalar === 'money';
  const shown = typeof start === 'number' ? (isMoney ? money(start).replaceAll(',', '') : String(start)) : '';
  const least = Math.max(field.atLeast ?? -limit, -limit);
  const most = Math.min(field.atMost ?? limit, limit);
  const control = design.number({ name: field.name, value: shown, money: isMoney, required: required(field), ...(field.atLeast === undefined ? {} : { atLeast: field.atLeast }), ...(field.atMost === undefined ? {} : { atMost: field.atMost }) });
  const bound = (n: number): string => (isMoney ? money(n) : n.toLocaleString('en-US'));
  const range = field.atLeast !== undefined && field.atMost !== undefined ? `From ${bound(field.atLeast)} to ${bound(field.atMost)}.` : field.atLeast !== undefined ? `${bound(field.atLeast)} or more.` : field.atMost !== undefined ? `${bound(field.atMost)} or less.` : undefined;
  const fallback = field.optional === true && field.start !== undefined ? `Leave empty for ${isMoney && typeof field.start === 'number' ? money(field.start) : textOf(field.start)}.` : undefined;
  const hint = [range, fallback].filter((h) => h !== undefined).join(' ');
  return {
    field,
    control,
    hint: hint === '' ? undefined : hint,
    read: () => {
      const text = control.read().trim();
      if (text === '') {
        return empty();
      }
      const n = isMoney ? cents(text) : whole(text);
      if (n === undefined) {
        return { problem: isMoney ? 'An amount, such as 12.50.' : 'A whole number.' };
      }
      if (n < least) {
        return { problem: `At least ${bound(least)}.` };
      }
      if (n > most) {
        return { problem: `At most ${bound(most)}.` };
      }
      return { value: n };
    },
  };
}

export interface FormParts {
  readonly c: UiCall;
  readonly id?: number;
  readonly title?: string;
  readonly submit: string;
  readonly done: (value: unknown) => void;
  /** The record whose page the form is on, and what it holds. */
  readonly on?: { readonly record: UiRecord; readonly value: unknown };
}

/**
 * A form for a call's input. It checks what was typed against the contract before it sends, and
 * shows what the service said when it refuses, beside the field it names when it names one.
 */
export async function formFor(ui: Ui, parts: FormParts): Promise<HTMLElement> {
  const { design } = ui;
  // On a record's page, an input named and typed as one of the record's fields starts with what
  // the record holds: renaming starts from the name it has.
  const held = (f: UiField): unknown => {
    const same = parts.on?.record.fields.find((r) => r.name === f.name && JSON.stringify(r.type) === JSON.stringify(f.type));
    return same === undefined ? undefined : fieldOf(parts.on?.value, f.name);
  };
  const inputs = await Promise.all(parts.c.input.map((f) => inputFor(ui, f, held(f) ?? (f.optional === true ? undefined : f.start), undefined)));
  const holder = el('div', {}, []);
  const draw = (busy: boolean, errors: ReadonlyMap<string, string>, notice: HTMLElement | undefined): void => {
    const fields = inputs.map((i) => {
      const error = errors.get(i.field.name);
      return design.field({ label: labelOf(i.field.name), required: required(i.field), control: i.control, ...(i.hint === undefined || error !== undefined ? {} : { hint: i.hint }), ...(error === undefined ? {} : { error }) });
    });
    holder.replaceChildren(design.form({ ...(parts.title === undefined ? {} : { title: parts.title }), fields, submit: parts.submit, busy, onSubmit: () => void send(), ...(notice === undefined ? {} : { notice }) }));
  };
  const send = async (): Promise<void> => {
    const reads = inputs.map((i) => [i.field.name, i.read()] as const);
    const errors = new Map(reads.flatMap(([name, read]) => (read !== undefined && 'problem' in read ? [[name, read.problem] as const] : [])));
    if (errors.size > 0) {
      draw(false, errors, design.notice({ tone: 'error', title: 'Check the fields marked below.', lines: [] }));
      return;
    }
    draw(true, errors, undefined);
    const body = Object.fromEntries(reads.flatMap(([name, read]) => (read !== undefined && 'value' in read ? [[name, read.value] as const] : [])));
    const reply = await ui.invoke(parts.c, parts.id, undefined, body);
    if (reply.ok) {
      // Ready again before the reply is shown: an operation on its own may be called again.
      draw(false, new Map(), undefined);
      parts.done(reply.value);
      return;
    }
    const byField = problemsByField(reply, parts.c.input.map((f) => f.name));
    const said = failureLines(reply, parts.c);
    draw(false, byField.fields, design.notice({ tone: 'error', title: said.title, lines: reply.error === 'invalid-request' ? byField.rest : said.lines }));
  };
  draw(false, new Map(), undefined);
  return holder;
}
