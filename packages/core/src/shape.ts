// Finders over a read shape. Reading the shape file is generated: see spec/pickle/features/shape.feature.
import type { Callable, Entity, Fn, Machine, Operation, Shape } from './self/index.ts';

export function findEntity(shape: Shape, name: string): Entity | undefined {
  return shape.entities.find((e) => e.name === name);
}

export function findMachine(shape: Shape, name: string): Machine | undefined {
  return shape.machines.find((m) => m.name === name);
}

export function findOperation(shape: Shape, name: string): Operation | undefined {
  return shape.operations.find((o) => o.name === name);
}

export function findFunction(shape: Shape, name: string): Fn | undefined {
  return shape.functions.find((f) => f.name === name);
}

/** The operation or function with this name. */
export function findCallable(shape: Shape, name: string): Callable | undefined {
  return findOperation(shape, name) ?? findFunction(shape, name);
}

/** Every operation and function, in shape-file order: operations first. */
export function callables(shape: Shape): readonly Callable[] {
  return [...shape.operations, ...shape.functions];
}
