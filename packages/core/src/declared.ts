import type { Fn, Shape, TypeDecl, ValueType } from './self/index.ts';
import { declFields, machinesIn, reachableTypes } from './self/index.ts';

/**
 * What a function's body works with: the types and machines its signature, and its helpers',
 * reach. The readers of the declared types themselves are built by pickle from spec/pickle: see
 * `features/declared.feature`.
 */

/** The types in the signatures of a function and of the functions it uses: what its body works with. */
export function signatureTypes(shape: Shape, fn: Fn): readonly ValueType[] {
  const used = shape.functions.filter((f) => fn.uses.includes(f.name));
  return [fn, ...used].flatMap((f) => [...f.params.map((p) => p.type), f.output]);
}

/** The declared types a function's body works with: those its signature and its helpers' reach. */
export function functionTypes(shape: Shape, fn: Fn): readonly TypeDecl[] {
  return reachableTypes(shape.types, signatureTypes(shape, fn));
}

/**
 * The part of the shape a function's body works with: the function, the functions it uses, and the
 * declared types and machines their signatures reach. The logic prompt shows this view and the cache
 * key reads it, so the two always agree.
 */
export function functionView(shape: Shape, fn: Fn): Shape {
  const types = functionTypes(shape, fn);
  const reached = [...signatureTypes(shape, fn), ...types.flatMap((t) => declFields(t).map((f) => f.type))];
  const machines = new Set(reached.flatMap(machinesIn));
  return {
    entities: [],
    operations: [],
    machines: shape.machines.filter((m) => machines.has(m.name)),
    functions: shape.functions.filter((f) => f.name === fn.name || fn.uses.includes(f.name)),
    types,
  };
}
