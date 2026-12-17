// Finders over a read shape. Reading the shape file is generated: see spec/pickle/features/shape.feature.
import type { Callable, Shape } from './self/index.ts';

/** Every operation and function, in shape-file order: operations first. */
export function callables(shape: Shape): Callable[] {
  return [...shape.operations, ...shape.functions];
}

/** The operations, then the functions, with this name: one in a shape that reads, or none. */
export function callablesNamed(shape: Shape, name: string): Callable[] {
  return callables(shape).filter((c) => c.name === name);
}
