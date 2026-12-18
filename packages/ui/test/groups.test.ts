import { describe, expect, test } from 'bun:test';
import type { UiCall, UiContract } from '../src/contract.ts';
import { callOf, groupsOf, isMove, isOperation, nameOf, onOne, pageOf, required, rolesNote } from '../src/groups.ts';

const base = { method: 'POST', access: 'authenticated', summary: '', query: [], input: [], status: 200, reasons: [] } as const;
const call = (over: Partial<UiCall> & Pick<UiCall, 'group' | 'name' | 'path' | 'reply'>): UiCall => ({ ...base, ...over });

const task = { name: 'Task', fields: [{ name: 'id', type: { kind: 'scalar', scalar: 'int' } }, { name: 'title', type: { kind: 'scalar', scalar: 'text' } }] } as const;
const contract: UiContract = {
  service: 'team-tracker',
  records: [task],
  calls: [
    call({ group: 'tasks', name: 'create', path: '/tasks', reply: { kind: 'record', entity: 'Task' } }),
    call({ group: 'tasks', name: 'moveStatus', path: '/tasks/:id/status', input: [{ name: 'to', type: { kind: 'state', states: ['open', 'done'] } }], reply: { kind: 'record', entity: 'Task' } }),
    call({ group: 'tasks', name: 'assign', path: '/tasks/:id/assign', roles: ['lead', 'admin'], reply: { kind: 'fields', fields: [] } }),
    call({ group: 'greetings', name: 'greet', path: '/greet', access: 'public', reply: { kind: 'fields', fields: [] } }),
  ],
};

describe('groups', () => {
  test('calls are grouped by their group, and a group that replies with an entity is that entity', () => {
    const groups = groupsOf(contract);
    expect(groups.map((g) => [g.name, g.label, g.record?.name, g.calls.length])).toEqual([
      ['tasks', 'Tasks', 'Task', 3],
      ['greetings', 'Greetings', undefined, 1],
    ]);
    const tasks = groups[0];
    expect(tasks === undefined ? undefined : callOf(tasks, 'assign')?.path).toBe('/tasks/:id/assign');
    expect(tasks === undefined ? undefined : callOf(tasks, 'delete')).toBeUndefined();
  });

  test('a call is a move, an operation, or on one record by its shape', () => {
    const [create, move, assign, greet] = contract.calls;
    expect([create, move, assign, greet].map((c) => (c === undefined ? [] : [isMove(c), isOperation(c), onOne(c)]))).toEqual([
      [false, false, false],
      [true, false, true],
      [false, true, true],
      [false, true, false],
    ]);
    expect(move === undefined ? undefined : isMove({ ...move, name: 'setStatus', moves: [{ from: 'open', to: 'done' }] })).toBe(true);
    expect(assign === undefined ? undefined : rolesNote(assign)).toBe('lead or admin only');
    expect(create === undefined ? undefined : rolesNote(create)).toBeUndefined();
  });

  test('a field is required unless it may be left out or hold null', () => {
    const type = { kind: 'scalar', scalar: 'text' } as const;
    expect([required({ name: 'a', type }), required({ name: 'a', type, optional: true }), required({ name: 'a', type, nullable: true })]).toEqual([true, false, false]);
  });

  test('a record is named by its first text field, else by its entity and id', () => {
    expect(nameOf(task, { id: 3, title: 'Ship it' })).toBe('Ship it');
    expect(nameOf(task, { id: 3, title: '  ' })).toBe('Task 3');
    expect(nameOf({ name: 'Tag', fields: [] }, { id: 4 })).toBe('Tag 4');
  });

  test('a page gives its items and the after of the next page, or null', () => {
    expect(pageOf({ items: [{ id: 1 }], next: 1 })).toEqual({ items: [{ id: 1 }], next: 1 });
    expect(pageOf({ items: [], next: null })).toEqual({ items: [], next: null });
    expect(pageOf('nonsense')).toEqual({ items: [], next: null });
  });
});
