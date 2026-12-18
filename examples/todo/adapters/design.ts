// The todo service's own design, standing in for the design library an organization already has:
// a bar across the top in place of plain's side panel, records as cards in place of table rows,
// and its own colours and type. pickle.json names it ("adapters": ["design"]); the build copies
// this folder into the app, and the service's screens are drawn through it in place of plain. The
// screens decide what is shown and what each control does; this file decides only how it looks.
// See docs/adr/0016-a-design-library-for-a-service-s-screens.md.
import { el } from '@pickle/ui';
import type { Control, Design } from '@pickle/ui';

const STYLES = `
:root {
  --ink: #2b2118; --soft: #7a6a5a; --rule: #e6dccd; --card: #fffdf8; --page: #f4efe6;
  --leaf: #2f6b4f; --leaf-ink: #fffdf8; --rust: #a8452b;
  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; color: var(--ink);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); }
.t-bar { display: flex; align-items: center; gap: 22px; padding: 14px 32px; background: var(--leaf); color: var(--leaf-ink); }
.t-brand { font-size: 20px; font-weight: 700; letter-spacing: .5px; margin-right: 12px; }
.t-place { color: var(--leaf-ink); text-decoration: none; font-size: 15px; padding: 4px 0; border-bottom: 2px solid transparent; opacity: .85; }
.t-place[aria-current="page"] { border-bottom-color: var(--leaf-ink); opacity: 1; }
.t-account { margin-left: auto; display: flex; align-items: center; gap: 10px; font-size: 13px; font-family: system-ui, sans-serif; }
.t-account .t-button { background: transparent; color: var(--leaf-ink); border-color: rgba(255,255,255,.5); }
.t-main { max-width: 860px; margin: 0 auto; padding: 32px 24px 64px; }
.t-head { border-bottom: 1px solid var(--rule); padding-bottom: 14px; margin-bottom: 22px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
.t-head h1 { margin: 0; font-size: 30px; font-weight: 600; }
.t-lead { margin: 6px 0 0; color: var(--soft); font-style: italic; }
.t-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.t-body { display: flex; flex-direction: column; gap: 22px; }
.t-section h2 { font-size: 18px; margin: 0 0 4px; font-weight: 600; }
.t-section > .t-lead { margin: 0 0 12px; }
.t-cards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.t-card { background: var(--card); border: 1px solid var(--rule); border-radius: 14px; padding: 14px 18px; display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 6px 18px; box-shadow: 0 1px 0 rgba(43,33,24,.06); }
.t-card[data-href] { cursor: pointer; }
.t-card[data-href]:hover { border-color: var(--leaf); }
.t-cell { display: flex; flex-direction: column; gap: 2px; }
.t-cell-label { font-family: system-ui, sans-serif; font-size: 11px; text-transform: uppercase; letter-spacing: .8px; color: var(--soft); }
.t-empty { background: var(--card); border: 1px dashed var(--rule); border-radius: 14px; padding: 30px; text-align: center; color: var(--soft); font-style: italic; }
.t-row { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: flex-end; }
.t-row > .t-field { min-width: 200px; flex: 0 1 260px; }
.t-facts { margin: 0; display: grid; grid-template-columns: 150px 1fr; gap: 8px 16px; background: var(--card); border: 1px solid var(--rule); border-radius: 14px; padding: 16px 18px; }
.t-facts dt { color: var(--soft); font-family: system-ui, sans-serif; font-size: 13px; }
.t-facts dd { margin: 0; }
.t-form { display: flex; flex-direction: column; gap: 14px; max-width: 480px; background: var(--card); border: 1px solid var(--rule); border-radius: 14px; padding: 18px; }
.t-form h3 { margin: 0; font-size: 16px; }
.t-field { display: flex; flex-direction: column; gap: 5px; font-family: system-ui, sans-serif; }
.t-field label { font-size: 13px; font-weight: 600; }
.t-req { color: var(--rust); }
.t-hint { font-size: 12px; color: var(--soft); }
.t-error { font-size: 12px; color: var(--rust); font-weight: 600; }
.t-input { font: 15px system-ui, sans-serif; padding: 9px 12px; border: 1px solid #d6c9b5; border-radius: 10px; background: #fff; color: var(--ink); width: 100%; }
.t-input:focus { outline: 2px solid #b9d6c6; border-color: var(--leaf); }
textarea.t-input { min-height: 80px; }
.t-button { font: 600 14px system-ui, sans-serif; padding: 8px 16px; border-radius: 999px; border: 1px solid transparent; cursor: pointer; display: inline-flex; flex-direction: column; align-items: center; }
.t-button small { font-weight: 400; font-size: 11px; }
.t-primary { background: var(--leaf); color: var(--leaf-ink); }
.t-secondary { background: transparent; color: var(--leaf); border-color: var(--leaf); }
.t-danger { background: transparent; color: var(--rust); border-color: var(--rust); }
.t-button:disabled { opacity: .5; cursor: default; }
.t-link { color: var(--leaf); }
.t-badge { display: inline-block; font: 600 12px system-ui, sans-serif; padding: 2px 10px; border-radius: 4px; border: 1px solid var(--rule); background: #f1ebe0; }
.t-badge[data-step="first"] { background: #fdf3d8; border-color: #ecd9a0; }
.t-badge[data-step="last"] { background: #e2efe7; border-color: #b8d6c4; color: var(--leaf); }
.t-notice { border-left: 4px solid; padding: 10px 14px; background: var(--card); font-family: system-ui, sans-serif; font-size: 14px; }
.t-notice ul { margin: 4px 0 0; padding-left: 18px; }
.t-notice-error { border-color: var(--rust); color: #7d2e1b; }
.t-notice-success { border-color: var(--leaf); color: #1f4d38; }
.t-notice-info { border-color: #8a7a64; color: var(--ink); }
.t-pager { display: flex; justify-content: center; gap: 10px; align-items: center; color: var(--soft); font-size: 14px; }
.t-none { color: var(--soft); font-style: italic; }
`;

function control<T>(element: HTMLElement, read: () => T): Control<T> {
  return { element, read };
}

function button(label: string, tone: string, onPress: () => void, extra: Readonly<Record<string, string>> = {}, note?: string): HTMLElement {
  const element = el('button', { class: `t-button t-${tone}`, type: 'button', ...extra }, [label, ...(note === undefined ? [] : [el('small', {}, [note])])]);
  element.addEventListener('click', onPress);
  return element;
}

export const design: Design = {
  name: 'todo',
  styles: STYLES,
  frame: ({ title, places, account, body }) =>
    el('div', {}, [
      el('header', { class: 't-bar' }, [
        el('span', { class: 't-brand' }, [title]),
        el('nav', { style: 'display:flex;gap:18px' }, places.map((p) => el('a', { class: 't-place', href: p.href, ...(p.current ? { 'aria-current': 'page' } : {}) }, [p.label]))),
        ...(account.length === 0 ? [] : [el('div', { class: 't-account' }, account)]),
      ]),
      el('main', { class: 't-main' }, [body]),
    ]),
  screen: ({ title, lead, actions, body }) =>
    el('article', {}, [
      el('div', { class: 't-head' }, [
        el('div', {}, [el('h1', {}, [title]), ...(lead === undefined ? [] : [el('p', { class: 't-lead' }, [lead])])]),
        el('div', { class: 't-actions' }, actions),
      ]),
      el('div', { class: 't-body' }, body),
    ]),
  section: ({ title, lead, body }) =>
    el('section', { class: 't-section' }, [el('h2', {}, [title]), ...(lead === undefined ? [] : [el('p', { class: 't-lead' }, [lead])]), ...body]),
  table: ({ columns, rows, empty }) => {
    if (rows.length === 0) {
      return el('div', { class: 't-empty' }, [empty]);
    }
    const list = el(
      'ul',
      { class: 't-cards' },
      rows.map((r) =>
        el(
          'li',
          { class: 't-card', ...(r.href === undefined ? {} : { 'data-href': r.href }) },
          r.cells.map((cell, i) => el('div', { class: 't-cell' }, [el('span', { class: 't-cell-label' }, [columns[i]?.label ?? '']), cell])),
        ),
      ),
    );
    list.addEventListener('click', (event) => {
      const card = event.target instanceof Element ? event.target.closest('[data-href]') : null;
      if (card !== null && !(event.target instanceof HTMLAnchorElement)) {
        location.hash = card.getAttribute('data-href') ?? '';
      }
    });
    return list;
  },
  row: ({ items }) => el('div', { class: 't-row' }, items),
  facts: ({ facts }) => el('dl', { class: 't-facts' }, facts.flatMap((f) => [el('dt', {}, [f.label]), el('dd', {}, [f.value])])),
  form: ({ title, fields, submit, onSubmit, busy, notice }) => {
    const send = el('button', { class: 't-button t-primary', type: 'submit', ...(busy ? { disabled: '' } : {}) }, [busy ? 'Saving…' : submit]);
    const form = el('form', { class: 't-form', novalidate: '' }, [...(title === undefined ? [] : [el('h3', {}, [title])]), ...(notice === undefined ? [] : [notice]), ...fields, el('div', {}, [send])]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      onSubmit();
    });
    return form;
  },
  field: ({ label, hint, error, required, control: c }) =>
    el('div', { class: 't-field' }, [
      el('label', { for: c.element.getAttribute('id') ?? '' }, [label, ...(required ? [el('span', { class: 't-req', 'aria-hidden': 'true' }, [' *'])] : [])]),
      c.element,
      ...(hint === undefined ? [] : [el('span', { class: 't-hint' }, [hint])]),
      ...(error === undefined ? [] : [el('span', { class: 't-error', role: 'alert' }, [error])]),
    ]),
  text: ({ name, value, longest, required, long }) => {
    const common = { class: 't-input', id: `f-${name}`, name, maxlength: String(longest), ...(required ? { required: '' } : {}) };
    const input = long ? el('textarea', common, [value]) : el('input', { ...common, type: 'text', value }, []);
    return control(input, () => (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement ? input.value : ''));
  },
  number: ({ name, value, money, atLeast, atMost, required }) => {
    const shown = (n: number): string => (money ? (n / 100).toFixed(2) : String(n));
    const input = el(
      'input',
      {
        class: 't-input',
        id: `f-${name}`,
        name,
        type: 'number',
        step: money ? '0.01' : '1',
        value,
        ...(atLeast === undefined ? {} : { min: shown(atLeast) }),
        ...(atMost === undefined ? {} : { max: shown(atMost) }),
        ...(required ? { required: '' } : {}),
      },
      [],
    );
    return control(input, () => (input instanceof HTMLInputElement ? input.value : ''));
  },
  choice: ({ name, value, choices, required }) => {
    const select = el(
      'select',
      { class: 't-input', id: `f-${name}`, name, ...(required ? { required: '' } : {}) },
      choices.map((c) => el('option', { value: c.value, ...(c.value === value ? { selected: '' } : {}) }, [c.label])),
    );
    return control(select, () => (select instanceof HTMLSelectElement ? select.value : ''));
  },
  toggle: ({ name, value }) => {
    const box = el('input', { type: 'checkbox', id: `f-${name}`, name, ...(value ? { checked: '' } : {}) }, []);
    return control(el('span', {}, [box]), () => box instanceof HTMLInputElement && box.checked);
  },
  button: ({ label, tone, onPress, disabled, note }) => button(label, tone, onPress, disabled === true ? { disabled: '' } : {}, note),
  link: ({ label, href }) => el('a', { class: 't-link', href }, [label]),
  badge: ({ text, position, of }) => el('span', { class: 't-badge', 'data-step': position === 0 ? 'first' : position === of - 1 ? 'last' : 'middle' }, [text]),
  notice: ({ tone, title, lines }) =>
    el('div', { class: `t-notice t-notice-${tone}`, role: tone === 'error' ? 'alert' : 'status' }, [
      el('strong', {}, [title]),
      ...(lines.length === 0 ? [] : [el('ul', {}, lines.map((line) => el('li', {}, [line])))]),
    ]),
  pager: ({ label, onFirst, onNext }) =>
    el('div', { class: 't-pager' }, [
      ...(onFirst === undefined ? [] : [button('« First', 'secondary', onFirst)]),
      label,
      ...(onNext === undefined ? [] : [button('Next »', 'secondary', onNext)]),
    ]),
  none: ({ text }) => el('span', { class: 't-none' }, [text]),
};
