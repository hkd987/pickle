import type { Control, Design } from './design.ts';
import { el } from './dom.ts';

const STYLES = `
:root {
  --ink: #1d2433; --muted: #5b6475; --line: #e3e6ec; --paper: #ffffff; --wash: #f6f7f9;
  --accent: #2f5bea; --accent-ink: #ffffff; --danger: #c8372d; --ok: #1f7a4d;
  --radius: 8px; --gap: 16px;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--wash); }
.p-frame { display: grid; grid-template-columns: 220px 1fr; min-height: 100vh; }
.p-side { background: var(--paper); border-right: 1px solid var(--line); padding: 20px 14px; display: flex; flex-direction: column; gap: 4px; }
.p-brand { font-weight: 700; font-size: 15px; padding: 0 10px 16px; letter-spacing: .2px; }
.p-place { display: block; padding: 8px 10px; border-radius: 6px; color: var(--ink); text-decoration: none; font-size: 14px; }
.p-place:hover { background: var(--wash); }
.p-place[aria-current="page"] { background: #e9eefc; color: var(--accent); font-weight: 600; }
.p-account { margin-top: auto; padding-top: 16px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--muted); }
.p-main { padding: 28px 36px; max-width: 1100px; }
.p-screen-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--gap); margin-bottom: 20px; }
.p-screen-head h1 { margin: 0; font-size: 22px; }
.p-lead { margin: 6px 0 0; color: var(--muted); font-size: 14px; }
.p-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.p-screen-body { display: flex; flex-direction: column; gap: 20px; }
.p-section { background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; }
.p-section h2 { margin: 0 0 4px; font-size: 15px; }
.p-section > .p-lead { margin: 0 0 12px; }
/* What an operation gave back, below its form. */
.p-section > div + div:not(:empty) { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }
.p-table { width: 100%; border-collapse: collapse; background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; font-size: 14px; }
.p-table th { text-align: left; font-weight: 600; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .4px; padding: 10px 14px; border-bottom: 1px solid var(--line); background: #fafbfc; }
.p-table td { padding: 11px 14px; border-bottom: 1px solid var(--line); }
.p-table tr:last-child td { border-bottom: 0; }
.p-table .p-num { text-align: right; font-variant-numeric: tabular-nums; }
.p-table tr[data-href] { cursor: pointer; }
.p-table tr[data-href]:hover td { background: #f8f9fc; }
.p-empty { padding: 28px; text-align: center; color: var(--muted); }
.p-row { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: flex-end; }
.p-row > .p-field { min-width: 220px; flex: 0 1 280px; }
.p-facts { display: grid; grid-template-columns: 160px 1fr; gap: 10px 16px; margin: 0; font-size: 14px; }
.p-facts dt { color: var(--muted); }
.p-facts dd { margin: 0; }
.p-form { display: flex; flex-direction: column; gap: 14px; max-width: 520px; }
.p-form h3 { margin: 0; font-size: 14px; }
.p-field { display: flex; flex-direction: column; gap: 6px; }
.p-field label { font-size: 13px; font-weight: 600; }
.p-field .p-req { color: var(--danger); margin-left: 2px; }
.p-hint { font-size: 12px; color: var(--muted); }
.p-error { font-size: 12px; color: var(--danger); }
.p-input { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid #cfd4dd; border-radius: 6px; background: var(--paper); color: var(--ink); width: 100%; }
.p-input:focus { outline: 2px solid #c7d4fb; border-color: var(--accent); }
textarea.p-input { min-height: 84px; resize: vertical; }
.p-toggle { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.p-button { font: inherit; font-size: 14px; font-weight: 600; padding: 8px 14px; border-radius: 6px; border: 1px solid transparent; cursor: pointer; display: inline-flex; flex-direction: column; align-items: center; }
.p-button small { font-weight: 400; font-size: 11px; opacity: .8; }
.p-primary { background: var(--accent); color: var(--accent-ink); }
.p-secondary { background: var(--paper); color: var(--ink); border-color: #cfd4dd; }
.p-danger { background: var(--paper); color: var(--danger); border-color: #efc4c0; }
.p-button:disabled { opacity: .55; cursor: default; }
.p-link { color: var(--accent); text-decoration: none; }
.p-link:hover { text-decoration: underline; }
.p-badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #eef0f4; color: #3c4456; }
.p-badge[data-tone="1"] { background: #e7efff; color: #2346b8; }
.p-badge[data-tone="2"] { background: #e3f4ea; color: var(--ok); }
.p-badge[data-tone="3"] { background: #fbe9e7; color: var(--danger); }
.p-notice { border-radius: var(--radius); padding: 12px 14px; font-size: 14px; border: 1px solid; }
.p-notice strong { display: block; margin-bottom: 2px; }
.p-notice ul { margin: 4px 0 0; padding-left: 18px; }
.p-notice-error { background: #fdf1f0; border-color: #f2c9c4; color: #8f241b; }
.p-notice-success { background: #edf8f2; border-color: #bfe3cf; color: #17573a; }
.p-notice-info { background: #f1f4fd; border-color: #cdd8f8; color: #263f8c; }
.p-pager { display: flex; align-items: center; gap: 10px; justify-content: flex-end; font-size: 13px; color: var(--muted); }
.p-none { color: var(--muted); font-style: italic; }
`;

function control<T>(element: HTMLElement, read: () => T): Control<T> {
  return { element, read };
}

/** pickle's own design: plain HTML, one stylesheet, nothing to install. */
export const plain: Design = {
  name: 'plain',
  styles: STYLES,
  frame: ({ title, places, account, body }) =>
    el('div', { class: 'p-frame' }, [
      el('nav', { class: 'p-side' }, [
        el('div', { class: 'p-brand' }, [title]),
        ...places.map((p) => el('a', { class: 'p-place', href: p.href, ...(p.current ? { 'aria-current': 'page' } : {}) }, [p.label])),
        ...(account.length === 0 ? [] : [el('div', { class: 'p-account' }, account)]),
      ]),
      el('main', { class: 'p-main' }, [body]),
    ]),
  screen: ({ title, lead, actions, body }) =>
    el('div', {}, [
      el('div', { class: 'p-screen-head' }, [
        el('div', {}, [el('h1', {}, [title]), ...(lead === undefined ? [] : [el('p', { class: 'p-lead' }, [lead])])]),
        el('div', { class: 'p-actions' }, actions),
      ]),
      el('div', { class: 'p-screen-body' }, body),
    ]),
  section: ({ title, lead, body }) =>
    el('section', { class: 'p-section' }, [el('h2', {}, [title]), ...(lead === undefined ? [] : [el('p', { class: 'p-lead' }, [lead])]), ...body]),
  table: ({ columns, rows, empty }) => {
    if (rows.length === 0) {
      return el('div', { class: 'p-table p-empty' }, [empty]);
    }
    const table = el('table', { class: 'p-table' }, [
      el('thead', {}, [el('tr', {}, columns.map((c) => el('th', c.numeric ? { class: 'p-num' } : {}, [c.label])))]),
      el('tbody', {}, rows.map((r) => el('tr', r.href === undefined ? {} : { 'data-href': r.href }, r.cells.map((cell, i) => el('td', columns[i]?.numeric === true ? { class: 'p-num' } : {}, [cell]))))),
    ]);
    table.addEventListener('click', (event) => {
      const row = event.target instanceof Element ? event.target.closest('tr[data-href]') : null;
      if (row !== null && !(event.target instanceof HTMLAnchorElement)) {
        location.hash = row.getAttribute('data-href') ?? '';
      }
    });
    return table;
  },
  row: ({ items }) => el('div', { class: 'p-row' }, items),
  facts: ({ facts }) => el('dl', { class: 'p-facts' }, facts.flatMap((f) => [el('dt', {}, [f.label]), el('dd', {}, [f.value])])),
  form: ({ title, fields, submit, onSubmit, busy, notice }) => {
    const button = el('button', { class: 'p-button p-primary', type: 'submit', ...(busy ? { disabled: '' } : {}) }, [busy ? 'Sending…' : submit]);
    const form = el('form', { class: 'p-form', novalidate: '' }, [...(title === undefined ? [] : [el('h3', {}, [title])]), ...(notice === undefined ? [] : [notice]), ...fields, el('div', {}, [button])]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      onSubmit();
    });
    return form;
  },
  field: ({ label, hint, error, required, control: c }) => {
    const id = c.element.getAttribute('id') ?? '';
    return el('div', { class: 'p-field' }, [
      el('label', { for: id }, [label, ...(required ? [el('span', { class: 'p-req', 'aria-hidden': 'true' }, ['*'])] : [])]),
      c.element,
      ...(hint === undefined ? [] : [el('span', { class: 'p-hint' }, [hint])]),
      ...(error === undefined ? [] : [el('span', { class: 'p-error', role: 'alert' }, [error])]),
    ]);
  },
  text: ({ name, value, longest, required, long }) => {
    const input = long
      ? el('textarea', { class: 'p-input', id: `f-${name}`, name, maxlength: String(longest), ...(required ? { required: '' } : {}) }, [value])
      : el('input', { class: 'p-input', id: `f-${name}`, name, type: 'text', value, maxlength: String(longest), ...(required ? { required: '' } : {}) }, []);
    return control(input, () => (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement ? input.value : ''));
  },
  number: ({ name, value, money, atLeast, atMost, required }) => {
    const input = el('input', {
      class: 'p-input',
      id: `f-${name}`,
      name,
      type: 'number',
      inputmode: money ? 'decimal' : 'numeric',
      step: money ? '0.01' : '1',
      value,
      ...(atLeast === undefined ? {} : { min: money ? (atLeast / 100).toFixed(2) : String(atLeast) }),
      ...(atMost === undefined ? {} : { max: money ? (atMost / 100).toFixed(2) : String(atMost) }),
      ...(required ? { required: '' } : {}),
    }, []);
    return control(input, () => (input instanceof HTMLInputElement ? input.value : ''));
  },
  choice: ({ name, value, choices, required }) => {
    const select = el('select', { class: 'p-input', id: `f-${name}`, name, ...(required ? { required: '' } : {}) }, choices.map((c) => el('option', { value: c.value, ...(c.value === value ? { selected: '' } : {}) }, [c.label])));
    return control(select, () => (select instanceof HTMLSelectElement ? select.value : ''));
  },
  toggle: ({ name, value }) => {
    const box = el('input', { type: 'checkbox', id: `f-${name}`, name, ...(value ? { checked: '' } : {}) }, []);
    return control(el('span', { class: 'p-toggle', id: `f-${name}-wrap` }, [box]), () => box instanceof HTMLInputElement && box.checked);
  },
  button: ({ label, tone, onPress, disabled, note }) => {
    const button = el('button', { class: `p-button p-${tone}`, type: 'button', ...(disabled === true ? { disabled: '' } : {}) }, [label, ...(note === undefined ? [] : [el('small', {}, [note])])]);
    button.addEventListener('click', onPress);
    return button;
  },
  link: ({ label, href }) => el('a', { class: 'p-link', href }, [label]),
  badge: ({ text, position, of }) => el('span', { class: 'p-badge', 'data-tone': String(of <= 1 ? 0 : position === of - 1 ? 2 : Math.min(position, 1)) }, [text]),
  notice: ({ tone, title, lines }) =>
    el('div', { class: `p-notice p-notice-${tone}`, role: tone === 'error' ? 'alert' : 'status' }, [
      el('strong', {}, [title]),
      ...(lines.length === 0 ? [] : [el('ul', {}, lines.map((line) => el('li', {}, [line])))]),
    ]),
  pager: ({ label, onFirst, onNext }) =>
    el('div', { class: 'p-pager' }, [
      label,
      ...(onFirst === undefined ? [] : [plain.button({ label: 'First page', tone: 'secondary', onPress: onFirst })]),
      ...(onNext === undefined ? [] : [plain.button({ label: 'Next page', tone: 'secondary', onPress: onNext })]),
    ]),
  none: ({ text }) => el('span', { class: 'p-none' }, [text]),
};
