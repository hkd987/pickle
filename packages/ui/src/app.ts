import type { UiCall, UiContract, UiType } from './contract.ts';
import type { Design, Place } from './design.ts';
import { el } from './dom.ts';
import type { Fields, Group, Ui } from './groups.ts';
import { callOf, groupsOf, nameOf, onOne } from './groups.ts';
import type { Reply } from './reply.ts';
import { callFn } from './reply.ts';
import { createScreen, detailScreen, listScreen, ownScreen } from './screens.ts';
import type { Session } from './session.ts';
import { labelOf, money, textOf, whole } from './words.ts';

export interface UiOptions {
  readonly contract: UiContract;
  /** The service's typed client: what its createClient gives. */
  readonly client: object;
  readonly design: Design;
  readonly session: Session;
  /** The element the screens are drawn in. */
  readonly root: HTMLElement;
}

/**
 * Draws a service's screens in the root element: a list, a form and a page for each entity, and a
 * form for each operation, all from the contract. Every call goes through the typed client, and
 * every refusal is shown in the words the service gave.
 */
export function mountUi(options: UiOptions): void {
  const { contract, client, design, session, root } = options;
  const groups = groupsOf(contract);
  const entities = groups.filter((g) => g.record !== undefined);
  const own = groups.filter((g) => g.record === undefined);
  const groupOf = (entity: string): Group | undefined => entities.find((g) => g.record?.name === entity);
  const needsSignIn = contract.calls.some((c) => c.access === 'authenticated');
  const names = new Map<string, Promise<string>>();
  let kept: HTMLElement | undefined;

  const style = document.createElement('style');
  style.textContent = design.styles;
  document.head.append(style);
  document.title = contract.service;

  const invoke = async (c: UiCall, id: number | undefined, query: Fields | undefined, input: Fields | undefined): Promise<Reply> => {
    const fn = callFn(client, c.group, c.name);
    if (fn === undefined) {
      return { ok: false, status: 0, error: 'unreachable', body: `The client has no call ${c.group}.${c.name}.` };
    }
    const args = [...(onOne(c) ? [id] : []), ...(c.query.length > 0 ? [query ?? {}] : []), ...(c.input.length > 0 ? [input ?? {}] : [])];
    try {
      return await fn(...args);
    } catch (error) {
      return { ok: false, status: 0, error: 'unreachable', body: error instanceof Error ? error.message : String(error) };
    }
  };

  /** The name of a linked record, read once each time a screen is drawn. */
  const linkName = (entity: string, id: number): Promise<string> => {
    const key = `${entity}:${id}`;
    const known = names.get(key);
    if (known !== undefined) {
      return known;
    }
    const group = groupOf(entity);
    const get = group === undefined ? undefined : callOf(group, 'get');
    const record = group?.record;
    const read = get === undefined || record === undefined ? Promise.resolve(`${entity} ${id}`) : invoke(get, id, undefined, undefined).then((r) => (r.ok ? nameOf(record, r.value) : `${entity} ${id}`));
    names.set(key, read);
    return read;
  };

  const valueOf = (type: UiType, value: unknown): HTMLElement => {
    if (value === null || value === undefined) {
      return design.none({ text: 'none' });
    }
    switch (type.kind) {
      case 'state': {
        const text = textOf(value);
        return design.badge({ text: labelOf(text), position: type.states.indexOf(text), of: type.states.length });
      }
      case 'link': {
        const group = groupOf(type.entity);
        const id = Number(value);
        const link = design.link({ label: `${type.entity} ${id}`, href: group === undefined ? '#/' : `#/${group.name}/${id}` });
        void linkName(type.entity, id).then((name) => {
          link.textContent = name;
        });
        return link;
      }
      case 'record': {
        const record = contract.records.find((r) => r.name === type.entity);
        return el('span', {}, [record === undefined ? JSON.stringify(value) : nameOf(record, value)]);
      }
      case 'scalar':
        switch (type.scalar) {
          case 'money':
            return el('span', {}, [typeof value === 'number' ? money(value) : textOf(value)]);
          case 'int':
            return el('span', {}, [typeof value === 'number' ? value.toLocaleString('en-US') : textOf(value)]);
          case 'bool':
            return el('span', {}, [value === true ? 'Yes' : 'No']);
          case 'text':
            return el('span', {}, [textOf(value)]);
        }
    }
  };

  const account = (): HTMLElement[] => {
    if (!needsSignIn) {
      return [];
    }
    const who = session.who();
    if (who !== undefined) {
      const signOut = (): void => {
        session.set(undefined);
        void render();
      };
      return [el('span', {}, [who === '' ? 'Signed in' : `Signed in as ${who}`]), design.button({ label: 'Sign out', tone: 'secondary', onPress: signOut })];
    }
    const token = design.text({ name: 'token', value: '', longest: 10_000, required: true, long: false });
    const signIn = (): void => {
      const t = token.read().trim();
      session.set(t === '' ? undefined : t);
      void render();
    };
    return [design.field({ label: 'Token', hint: 'Paste a token to sign in.', required: true, control: token }), design.button({ label: 'Sign in', tone: 'primary', onPress: signIn })];
  };

  const go = (hash: string): void => {
    if (location.hash === hash) {
      void render();
    } else {
      location.hash = hash;
    }
  };

  const ui: Ui = {
    contract,
    design,
    entities,
    groupOf,
    invoke,
    valueOf,
    go,
    keep: (notice) => {
      kept = notice;
    },
    take: () => {
      const notice = kept;
      kept = undefined;
      return notice;
    },
    redraw: () => void render(),
  };

  const screenFor = async (): Promise<{ readonly place: string; readonly screen: HTMLElement }> => {
    const [path = '', search = ''] = location.hash.replace(/^#\/?/u, '').split('?');
    const [name = '', second] = path.split('/');
    const group = groups.find((g) => g.name === name) ?? entities[0] ?? own[0];
    if (group === undefined) {
      return { place: '', screen: design.screen({ title: contract.service, actions: [], body: [] }) };
    }
    if (group.record === undefined) {
      return { place: group.name, screen: await ownScreen(ui, group) };
    }
    if (second === 'new') {
      return { place: group.name, screen: await createScreen(ui, group) };
    }
    const id = whole(second ?? '');
    if (id !== undefined) {
      return { place: group.name, screen: await detailScreen(ui, group, id) };
    }
    return { place: group.name, screen: await listScreen(ui, group, new URLSearchParams(search)) };
  };

  let drawing = 0;
  const render = async (): Promise<void> => {
    drawing += 1;
    const mine = drawing;
    names.clear();
    const { place, screen } = await screenFor();
    if (mine !== drawing) {
      return;
    }
    const places: Place[] = [...entities, ...own].map((g) => ({ label: g.label, href: `#/${g.name}`, current: g.name === place }));
    root.replaceChildren(design.frame({ title: contract.service, places, account: account(), body: screen }));
    root.setAttribute('data-ready', String(mine));
  };

  window.addEventListener('hashchange', () => void render());
  void render();
}
