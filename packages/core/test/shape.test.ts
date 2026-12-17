import { describe, expect, test } from 'bun:test';
import type { Json, JsonObject } from '../src/index.ts';
import { readShape, shapeUnits } from '../src/index.ts';
import { findEntity, findMachine, findOperation, PILOT_SHAPE, RICH_SHAPE, shapeOf } from './fixtures.ts';

const codes = (value: Json): readonly string[] => readShape(value).problems.map((p) => p.code);

describe('readShape', () => {
  test('reads the pilot', () => {
    const shape = shapeOf(PILOT_SHAPE);
    expect(shape.entities).toEqual([
      {
        name: 'Cart',
        access: 'authenticated',
        fields: [
          { name: 'total', type: { kind: 'scalar', scalar: 'money' } },
          { name: 'status', type: { kind: 'machine', machine: 'CartStatus' } },
        ],
      },
    ]);
    expect(shape.machines[0]).toEqual({
      name: 'CartStatus',
      states: ['open', 'paid', 'cancelled'],
      initial: 'open',
      transitions: [
        { from: 'open', to: 'paid' },
        { from: 'open', to: 'cancelled' },
      ],
      requires: [],
    });
    expect(shape.operations[0]).toEqual({ kind: 'operation', name: 'applyCoupon', on: 'Cart', input: [{ name: 'percent', type: { kind: 'scalar', scalar: 'int' } }], changes: ['total'], output: [], access: 'authenticated' });
  });

  test('reads public access, standalone operations and requirements', () => {
    const shape = shapeOf(RICH_SHAPE);
    expect(findOperation(shape, 'splitBill')?.access).toBe('public');
    expect(findOperation(shape, 'splitBill')?.on).toBeUndefined();
    expect(findOperation(shape, 'deposit')?.access).toBe('authenticated');
    expect(findMachine(shape, 'AccountState')?.requires).toEqual([{ state: 'closed', after: ['active'] }]);
    expect(findEntity(shape, 'Account')?.fields.map((f) => f.name)).toEqual(['balance', 'owner', 'frozen', 'state', 'visits']);
    expect(findEntity(shape, 'Nope')).toBeUndefined();
  });

  test('shape units are one per entity, machine and operation', () => {
    const units = shapeUnits(shapeOf(PILOT_SHAPE));
    expect(units.map((u) => u.id).sort()).toEqual(['entity:Cart', 'machine:CartStatus', 'operation:applyCoupon']);
    expect(units.find((u) => u.id === 'machine:CartStatus')?.unit).toEqual({ states: ['open', 'paid', 'cancelled'], transitions: ['open->paid', 'open->cancelled'], requires: [] });
  });

  test('rejects malformed documents', () => {
    expect(codes([])).toEqual(['bad-shape']);
    expect(codes({ ...PILOT_SHAPE, extra: 1 })).toContain('unknown-key');
    expect(codes({ ...PILOT_SHAPE, externals: { Payments: {} } })).toContain('externals-unsupported');
    expect(codes({ ...PILOT_SHAPE, public: 'Cart' })).toContain('bad-public');
    expect(codes({ ...PILOT_SHAPE, public: ['Nope'] })).toContain('unknown-public');
  });

  test('rejects bad names and types', () => {
    const entity = (fields: JsonObject, name = 'Cart'): JsonObject => ({ entities: { [name]: fields } });
    expect(codes(entity({ Total: 'money' }))).toContain('bad-name');
    expect(codes(entity({ problems: 'money' }))).toContain('reserved-name');
    expect(codes(entity({ id: 'int' }))).toContain('reserved-name');
    expect(codes(entity({ total: 'float' }))).toContain('unknown-type');
    expect(codes(entity({ total: 3 }))).toContain('bad-type');
    expect(codes(entity({}))).toContain('empty-entity');
    expect(codes(entity({ total: 'money' }, 'cart'))).toContain('bad-name');
    expect(codes({ entities: { Cart: 'money' } })).toContain('bad-fields');
    expect(codes({ entities: { Cart: { a: 'int' } }, machines: { Cart: { states: ['a'] } } })).toContain('name-clash');
  });

  test('rejects bad machines', () => {
    const machine = (value: Json): readonly string[] => codes({ machines: { Status: value } });
    expect(machine('x')).toContain('bad-machine');
    expect(machine({ states: [] })).toContain('bad-states');
    expect(machine({ states: ['Open'] })).toContain('bad-state');
    expect(machine({ states: ['a', 'a'] })).toContain('duplicate-state');
    expect(machine({ states: ['a', 'b'], extra: 1 })).toContain('unknown-key');
    expect(machine({ states: ['a', 'b'], transitions: 'a -> b' })).toContain('bad-transitions');
    expect(machine({ states: ['a', 'b'], transitions: ['a to b'] })).toContain('bad-transition');
    expect(machine({ states: ['a', 'b'], transitions: ['a -> c'] })).toContain('unknown-state');
    expect(machine({ states: ['a', 'b'], transitions: ['a -> a'] })).toContain('self-transition');
    expect(machine({ states: ['a', 'b'], transitions: ['a -> b', 'a -> b'] })).toContain('duplicate-transition');
    expect(machine({ states: ['a', 'b'], requires: [] })).toContain('bad-requires');
    expect(machine({ states: ['a', 'b'], requires: { c: ['a'] } })).toContain('unknown-state');
    expect(machine({ states: ['a', 'b'], requires: { b: 'a' } })).toContain('bad-requires');
    expect(machine({ states: ['a', 'b'], requires: { b: ['z'] } })).toContain('unknown-state');
  });

  test('rejects bad operations', () => {
    const op = (value: Json): readonly string[] => codes({ ...PILOT_SHAPE, operations: { doIt: value } });
    expect(op('x')).toContain('bad-operation');
    expect(op({ on: 'Cart', changes: ['total'], extra: 1 })).toContain('unknown-key');
    expect(op({ on: 'Nope', changes: ['total'] })).toContain('unknown-entity');
    expect(op({ on: 'Cart', changes: 'total' })).toContain('bad-changes');
    expect(op({ on: 'Cart', changes: ['missing'] })).toContain('unknown-field');
    expect(op({ on: 'Cart', input: { cart: 'int' }, changes: ['total'] })).toContain('duplicate-field');
    expect(op({ on: 'Cart', input: { percent: 'int' } })).toContain('no-output');
    expect(codes({ ...PILOT_SHAPE, operations: { DoIt: { output: { a: 'int' } } } })).toContain('bad-name');
  });
});
