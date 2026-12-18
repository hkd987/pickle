import type { UiCall } from './contract.ts';
import type { Fact, Row } from './design.ts';
import { el } from './dom.ts';
import { formFor, inputFor } from './forms.ts';
import type { Fields, Group, Ui } from './groups.ts';
import { PAGE, RELATED, callOf, isMove, isOperation, nameOf, onOne, pageOf, rolesNote } from './groups.ts';
import type { Reply } from './reply.ts';
import { failureLines } from './reply.ts';
import { fieldOf, isNumeric, labelOf, plainWords, textOf, whole } from './words.ts';

function failure(ui: Ui, reply: Reply, c: UiCall): HTMLElement {
  const said = failureLines(reply, c);
  return ui.design.notice({ tone: 'error', title: said.title, lines: said.lines });
}

function tableOf(ui: Ui, group: Group, items: readonly unknown[], skip: string | undefined): HTMLElement {
  const record = group.record;
  if (record === undefined) {
    return el('div', {}, []);
  }
  const fields = record.fields.filter((f) => f.name !== skip);
  const rows: Row[] = items.map((item) => {
    const href = `#/${group.name}/${String(fieldOf(item, 'id'))}`;
    return { href, cells: fields.map((f) => (f.name === 'id' ? ui.design.link({ label: String(fieldOf(item, 'id')), href }) : ui.valueOf(f.type, fieldOf(item, f.name)))) };
  });
  return ui.design.table({ columns: fields.map((f) => ({ label: f.name === 'id' ? '#' : labelOf(f.name), numeric: isNumeric(f.type) && f.name !== 'id' })), rows, empty: `No ${group.label.toLowerCase()} yet.` });
}

/** An entity's records, a page at a time, filtered by the records they link to. */
export async function listScreen(ui: Ui, group: Group, params: URLSearchParams): Promise<HTMLElement> {
  const { design, go } = ui;
  const list = callOf(group, 'list');
  const create = callOf(group, 'create');
  const thing = plainWords(group.record?.name ?? group.name);
  const actions = create === undefined ? [] : [design.button({ label: `New ${thing}`, tone: 'primary', onPress: () => { go(`#/${group.name}/new`); }, note: rolesNote(create) })];
  if (list === undefined) {
    return design.screen({ title: group.label, actions, body: [] });
  }
  const filters = list.query.filter((f) => f.type.kind === 'link');
  const chosen = (name: string): number | undefined => whole(params.get(name) ?? '');
  const after = chosen('after');
  const query: Fields = Object.fromEntries([['limit', PAGE] as const, ...(after === undefined ? [] : [['after', after] as const]), ...filters.flatMap((f) => (chosen(f.name) === undefined ? [] : [[f.name, chosen(f.name)] as const]))]);
  const reply = await ui.invoke(list, undefined, query, undefined);
  const body: HTMLElement[] = [];
  if (filters.length > 0) {
    const controls = await Promise.all(filters.map((f) => inputFor(ui, { ...f, optional: true }, chosen(f.name), `Any ${f.type.kind === 'link' ? plainWords(f.type.entity) : f.name}`)));
    const apply = (): void => {
      const next = new URLSearchParams(controls.flatMap((c) => {
        const read = c.read();
        return read !== undefined && 'value' in read && read.value !== null ? [[c.field.name, textOf(read.value)]] : [];
      }));
      go(`#/${group.name}${next.size === 0 ? '' : `?${next.toString()}`}`);
    };
    for (const c of controls) {
      c.control.element.addEventListener('change', apply);
    }
    body.push(design.section({ title: 'Filter', body: [design.row({ items: controls.map((c) => design.field({ label: labelOf(c.field.name), required: false, control: c.control })) })] }));
  }
  if (!reply.ok) {
    body.push(failure(ui, reply, list));
    return design.screen({ title: group.label, actions, body });
  }
  const page = pageOf(reply.value);
  body.push(tableOf(ui, group, page.items, undefined));
  if (after !== undefined || page.next !== null) {
    const keep = new URLSearchParams(params);
    keep.delete('after');
    const onward = new URLSearchParams(keep);
    onward.set('after', String(page.next));
    body.push(
      design.pager({
        label: `${page.items.length} shown`,
        ...(after === undefined ? {} : { onFirst: () => { go(`#/${group.name}${keep.size === 0 ? '' : `?${keep.toString()}`}`); } }),
        ...(page.next === null ? {} : { onNext: () => { go(`#/${group.name}?${onward.toString()}`); } }),
      }),
    );
  }
  return design.screen({ title: group.label, lead: list.summary.split('. Query:')[0]?.replace(/\.$/u, '') ?? '', actions, body });
}

/** The form that makes a new record of an entity. */
export async function createScreen(ui: Ui, group: Group): Promise<HTMLElement> {
  const { design, go } = ui;
  const create = callOf(group, 'create');
  const thing = plainWords(group.record?.name ?? group.name);
  const back = design.button({ label: 'Back', tone: 'secondary', onPress: () => { go(`#/${group.name}`); } });
  if (create === undefined) {
    return design.screen({ title: `New ${thing}`, actions: [back], body: [design.notice({ tone: 'info', title: `The service makes no ${thing} on request.`, lines: [] })] });
  }
  const form = await formFor(ui, {
    c: create,
    submit: `Create ${thing}`,
    done: (value) => {
      const id = String(fieldOf(value, 'id'));
      ui.keep(design.notice({ tone: 'success', title: `Created ${thing} ${id}.`, lines: [] }));
      go(`#/${group.name}/${id}`);
    },
  });
  const note = rolesNote(create);
  return design.screen({ title: `New ${thing}`, lead: create.summary, actions: [back], body: [design.section({ title: 'Details', ...(note === undefined ? {} : { lead: `Only a ${note.replace(/ only$/u, '')} may create one.` }), body: [form] })] });
}

/** One record: its fields, its moves, the operations on it, and the records that link to it. */
export async function detailScreen(ui: Ui, group: Group, id: number): Promise<HTMLElement> {
  const { design, go } = ui;
  const get = callOf(group, 'get');
  const record = group.record;
  if (get === undefined || record === undefined) {
    return design.screen({ title: group.label, actions: [], body: [] });
  }
  const reply = await ui.invoke(get, id, undefined, undefined);
  const back = design.button({ label: `All ${group.label.toLowerCase()}`, tone: 'secondary', onPress: () => { go(`#/${group.name}`); } });
  if (!reply.ok) {
    return design.screen({ title: `${labelOf(record.name)} ${id}`, actions: [back], body: [failure(ui, reply, get)] });
  }
  const value = reply.value;
  const kept = ui.take();
  const body: HTMLElement[] = kept === undefined ? [] : [kept];
  const facts: Fact[] = record.fields.map((f) => ({ label: f.name === 'id' ? 'Id' : labelOf(f.name), value: ui.valueOf(f.type, fieldOf(value, f.name)) }));
  body.push(design.section({ title: 'Details', body: [design.facts({ facts })] }));
  const reload = (notice: HTMLElement): void => {
    ui.keep(notice);
    ui.redraw();
  };
  for (const move of group.calls.filter(isMove)) {
    const named = move.name.slice('move'.length);
    const fieldName = named.charAt(0).toLowerCase() + named.slice(1);
    const now = String(fieldOf(value, fieldName));
    const to = move.input[0];
    const states = to?.type.kind === 'state' ? to.type.states : [];
    const targets = move.moves === undefined ? states.filter((s) => s !== now) : move.moves.filter((m) => m.from === now).map((m) => m.to);
    const buttons = targets.map((target) =>
      design.button({
        label: `Move to ${plainWords(target)}`,
        tone: 'secondary',
        note: rolesNote(move),
        onPress: () => void ui.invoke(move, id, undefined, { to: target }).then((r) => { reload(r.ok ? design.notice({ tone: 'success', title: `Moved to ${plainWords(target)}.`, lines: [] }) : failure(ui, r, move)); }),
      }),
    );
    body.push(design.section({ title: labelOf(fieldName), lead: `Now ${plainWords(now)}.`, body: buttons.length === 0 ? [design.none({ text: 'No move from here.' })] : [design.row({ items: buttons })] }));
  }
  for (const op of group.calls.filter((c) => isOperation(c) && onOne(c))) {
    const title = labelOf(op.name);
    const note = rolesNote(op);
    const lead = [note === undefined ? undefined : `${labelOf(note)}.`, op.reasons.length === 0 ? undefined : `It may refuse: ${op.reasons.map(plainWords).join(', ')}.`].filter((l) => l !== undefined).join(' ');
    const done = (): void => { reload(design.notice({ tone: 'success', title: `${title}: done.`, lines: [] })); };
    const action =
      op.input.length === 0
        ? design.button({ label: title, tone: /^(archive|delete|remove|cancel|close)/u.test(op.name) ? 'danger' : 'primary', onPress: () => void ui.invoke(op, id, undefined, {}).then((r) => {
              if (r.ok) {
                done();
              } else {
                reload(failure(ui, r, op));
              }
            }) })
        : await formFor(ui, { c: op, id, submit: title, done, on: { record, value } });
    body.push(design.section({ title, ...(lead === '' ? {} : { lead }), body: [action] }));
  }
  for (const other of ui.entities) {
    const list = callOf(other, 'list');
    const filter = list?.query.find((f) => f.type.kind === 'link' && f.type.entity === record.name);
    if (list === undefined || filter === undefined) {
      continue;
    }
    const related = await ui.invoke(list, undefined, { limit: RELATED, [filter.name]: id }, undefined);
    const items = related.ok ? pageOf(related.value).items : [];
    const by = plainWords(filter.name) === plainWords(record.name) ? '' : ` by ${plainWords(filter.name)}`;
    body.push(design.section({ title: `${other.label}${by}`, body: [tableOf(ui, other, items, filter.name), design.link({ label: `All ${other.label.toLowerCase()}${by} of this ${plainWords(record.name)}`, href: `#/${other.name}?${filter.name}=${id}` })] }));
  }
  return design.screen({ title: nameOf(record, value), lead: `${labelOf(record.name)} ${id}`, actions: [back], body });
}

/** A form for each operation on its own, with what it gave back below it. */
export async function ownScreen(ui: Ui, group: Group): Promise<HTMLElement> {
  const { design } = ui;
  const body = await Promise.all(
    group.calls.map(async (op) => {
      const result = el('div', {}, []);
      const fields = op.reply.kind === 'fields' ? op.reply.fields : [];
      const form = await formFor(ui, {
        c: op,
        submit: labelOf(op.name),
        done: (value) => {
          result.replaceChildren(design.notice({ tone: 'success', title: `${labelOf(op.name)}: done.`, lines: [] }), ...(fields.length === 0 ? [] : [design.facts({ facts: fields.map((f) => ({ label: labelOf(f.name), value: ui.valueOf(f.type, fieldOf(value, f.name)) })) })]));
        },
      });
      return design.section({ title: labelOf(op.name), lead: op.summary, body: [form, result] });
    }),
  );
  return design.screen({ title: group.label, actions: [], body });
}
