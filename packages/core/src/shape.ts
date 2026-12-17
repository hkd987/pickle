import type { Access, Callable, Entity, Field, Fn, Json, JsonObject, Machine, Operation, Param, Problem, RecordField, Shape, Transition, TypeDecl } from './self/index.ts';
import { camelCase, checkName, isObject, isStateName, readFields, readTypes, typeText } from './self/index.ts';
import { isStringArray } from './lists.ts';
import { checkUses, readFunction } from './functions.ts';
import { entries, problem } from './shape-types.ts';

export { kindProblems } from './functions.ts';

export interface ShapeReading {
  readonly shape?: Shape;
  readonly problems: readonly Problem[];
}

const TOP_KEYS = ['entities', 'machines', 'operations', 'functions', 'types', 'public', 'externals'] as const;

const ARROW = /^\s*([a-z][a-z0-9_]*)\s*->\s*([a-z][a-z0-9_]*)\s*$/u;

function readMachine(name: string, value: Json, problems: Problem[]): Machine | undefined {
  const where = `machines.${name}`;
  problems.push(...checkName(`Machine ${name}`, name, 'pascal'));
  if (!isObject(value)) {
    problems.push(problem('bad-machine', `${where} must have states and transitions.`));
    return undefined;
  }
  const extra = Object.keys(value).filter((k) => !['states', 'transitions', 'requires'].includes(k));
  if (extra.length > 0) {
    problems.push(problem('unknown-key', `${where} has unknown keys: ${extra.join(', ')}.`));
  }
  const statesValue = value['states'];
  if (!isStringArray(statesValue) || statesValue.length === 0) {
    problems.push(problem('bad-states', `${where}.states must list at least one state.`));
    return undefined;
  }
  const states = [...statesValue];
  const seen = new Set<string>();
  for (const state of states) {
    if (!isStateName(state)) {
      problems.push(problem('bad-state', `State "${state}" in ${where} must be lowercase words joined by underscores.`));
    }
    if (seen.has(state)) {
      problems.push(problem('duplicate-state', `State "${state}" is listed twice in ${where}.`));
    }
    seen.add(state);
  }
  const transitions: Transition[] = [];
  const transitionsValue = value['transitions'] ?? [];
  if (!isStringArray(transitionsValue)) {
    problems.push(problem('bad-transitions', `${where}.transitions must list transitions such as "open -> paid".`));
  } else {
    const pairs = new Set<string>();
    for (const text of transitionsValue) {
      const match = ARROW.exec(text);
      const from = match?.[1];
      const to = match?.[2];
      if (from === undefined || to === undefined) {
        problems.push(problem('bad-transition', `Transition "${text}" in ${where} must read "from -> to".`));
        continue;
      }
      for (const state of [from, to]) {
        if (!seen.has(state)) {
          problems.push(problem('unknown-state', `Transition "${text}" in ${where} names unknown state "${state}".`));
        }
      }
      if (from === to) {
        problems.push(problem('self-transition', `Transition "${text}" in ${where} goes nowhere.`));
      }
      if (pairs.has(`${from}>${to}`)) {
        problems.push(problem('duplicate-transition', `Transition "${text}" is listed twice in ${where}.`));
      }
      pairs.add(`${from}>${to}`);
      transitions.push({ from, to });
    }
  }
  const requires: { state: string; after: readonly string[] }[] = [];
  const requiresValue = value['requires'];
  if (requiresValue !== undefined && !isObject(requiresValue)) {
    problems.push(problem('bad-requires', `${where}.requires must map a state to the states that must come before it.`));
  }
  for (const [state, after] of entries(requiresValue)) {
    if (!seen.has(state)) {
      problems.push(problem('unknown-state', `${where}.requires names unknown state "${state}".`));
    }
    if (!isStringArray(after) || after.length === 0) {
      problems.push(problem('bad-requires', `${where}.requires.${state} must list states.`));
      continue;
    }
    for (const prior of after) {
      if (!seen.has(prior)) {
        problems.push(problem('unknown-state', `${where}.requires.${state} names unknown state "${prior}".`));
      }
    }
    requires.push({ state, after: [...after] });
  }
  const [initial] = states;
  return initial === undefined ? undefined : { name, states, initial, transitions, requires };
}

function readOperation(
  name: string,
  value: Json,
  entities: ReadonlyMap<string, Entity>,
  machines: readonly string[],
  problems: Problem[],
): Operation | undefined {
  const where = `operations.${name}`;
  problems.push(...checkName(`Operation ${name}`, name, 'camel'));
  if (!isObject(value)) {
    problems.push(problem('bad-operation', `${where} must describe its input, changes or output.`));
    return undefined;
  }
  const extra = Object.keys(value).filter((k) => !['on', 'input', 'changes', 'output'].includes(k));
  if (extra.length > 0) {
    problems.push(problem('unknown-key', `${where} has unknown keys: ${extra.join(', ')}.`));
  }
  const onValue = value['on'];
  let entity: Entity | undefined;
  if (onValue !== undefined) {
    entity = typeof onValue === 'string' ? entities.get(onValue) : undefined;
    if (entity === undefined) {
      problems.push(problem('unknown-entity', `${where}.on names ${JSON.stringify(onValue)}, which is not a declared entity.`));
      return undefined;
    }
  }
  const inputRead = readFields(`${where}.input`, value['input'] ?? {}, machines);
  const outputRead = readFields(`${where}.output`, value['output'] ?? {}, machines);
  problems.push(...inputRead.problems, ...outputRead.problems);
  const input = inputRead.fields;
  const output = outputRead.fields;
  const changesValue = value['changes'] ?? [];
  const changes: string[] = [];
  if (!isStringArray(changesValue)) {
    problems.push(problem('bad-changes', `${where}.changes must list fields of the entity.`));
  } else if (entity === undefined && changesValue.length > 0) {
    problems.push(problem('changes-without-entity', `${where} lists changes but acts on no entity; add "on".`));
  } else {
    for (const field of changesValue) {
      if (entity !== undefined && !entity.fields.some((f) => f.name === field)) {
        problems.push(problem('unknown-field', `${where}.changes names "${field}", which ${entity.name} does not have.`));
      } else {
        changes.push(field);
      }
    }
  }
  const names = [...(entity === undefined ? [] : [camelCase(entity.name)]), ...input.map((f) => f.name)];
  const outNames = [...changes, ...output.map((f) => f.name)];
  for (const list of [names, outNames]) {
    const dup = list.find((n, i) => list.indexOf(n) !== i);
    if (dup !== undefined) {
      problems.push(problem('duplicate-field', `${where} uses the name "${dup}" twice.`));
    }
  }
  if (outNames.length === 0) {
    problems.push(problem('no-output', `${where} must change an entity field or declare an output.`));
  }
  return { kind: 'operation', name, ...(entity === undefined ? {} : { on: entity.name }), input, changes, output, access: 'authenticated' };
}

/** Validates the shape file, already parsed from YAML into plain JSON. */
export function readShape(value: unknown): ShapeReading {
  const problems: Problem[] = [];
  if (!isObject(value)) {
    return { problems: [problem('bad-shape', 'The shape file must be a mapping with entities, machines and operations.')] };
  }
  const extra = Object.keys(value).filter((k) => !(TOP_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) {
    problems.push(problem('unknown-key', `The shape file has unknown keys: ${extra.join(', ')}.`));
  }
  if (entries(value['externals']).length > 0) {
    problems.push(problem('externals-unsupported', 'External systems declared by contract arrive in version 2; remove "externals" for now.'));
  }
  const machineNames = entries(value['machines']).map(([n]) => n);
  const machines: Machine[] = [];
  for (const [name, machineValue] of entries(value['machines'])) {
    const machine = readMachine(name, machineValue, problems);
    if (machine !== undefined) {
      machines.push(machine);
    }
  }
  const entities = new Map<string, Entity>();
  for (const [name, fieldsValue] of entries(value['entities'])) {
    problems.push(...checkName(`Entity ${name}`, name, 'pascal'));
    if (machineNames.includes(name)) {
      problems.push(problem('name-clash', `"${name}" is both an entity and a machine.`));
    }
    const { fields, problems: fieldProblems } = readFields(`entities.${name}`, fieldsValue, machineNames);
    problems.push(...fieldProblems);
    if (fields.length === 0) {
      problems.push(problem('empty-entity', `Entity ${name} needs at least one field.`));
    }
    entities.set(name, { name, fields, access: 'authenticated' });
  }
  const operations: Operation[] = [];
  for (const [name, opValue] of entries(value['operations'])) {
    const operation = readOperation(name, opValue, entities, machineNames, problems);
    if (operation !== undefined) {
      operations.push(operation);
    }
  }
  const scope = { machines: machineNames, types: entries(value['types']).map(([n]) => n) };
  const typesRead = readTypes(value['types'] ?? {}, scope);
  problems.push(...typesRead.problems);
  const types = typesRead.types;
  const functions: Fn[] = [];
  for (const [name, fnValue] of entries(value['functions'])) {
    const fn = readFunction(name, fnValue, scope, problems);
    if (fn !== undefined) {
      functions.push(fn);
    }
    if (operations.some((o) => o.name === name)) {
      problems.push(problem('name-clash', `"${name}" is both an operation and a function.`));
    }
  }
  checkUses(functions, problems);
  const publicValue = value['public'] ?? [];
  const publicNames = new Set<string>();
  if (!isStringArray(publicValue)) {
    problems.push(problem('bad-public', '"public" must list entities and operations that need no sign-in.'));
  } else {
    for (const name of publicValue) {
      if (!entities.has(name) && !operations.some((o) => o.name === name)) {
        problems.push(problem('unknown-public', `"public" names "${name}", which is not a declared entity or operation.`));
      }
      publicNames.add(name);
    }
  }
  const access = (name: string): Access => (publicNames.has(name) ? 'public' : 'authenticated');
  if (problems.some((p) => p.severity === 'error')) {
    return { problems };
  }
  const shape: Shape = {
    entities: [...entities.values()].map((e) => ({ ...e, access: access(e.name) })),
    machines,
    operations: operations.map((o) => ({ ...o, access: access(o.name) })),
    functions,
    types,
  };
  return { shape, problems };
}

function typeUnit(t: TypeDecl): JsonObject {
  const fields = (list: readonly RecordField[]): JsonObject[] => list.map((f) => ({ name: f.name, type: typeText(f.type), optional: f.optional }));
  switch (t.kind) {
    case 'enum':
      return { values: t.values };
    case 'record':
      return { fields: fields(t.fields), ...(t.tag === undefined ? {} : { tag: t.tag }) };
    case 'union':
      return { variants: t.variants.map((v) => ({ name: v.name, fields: fields(v.fields), ...(v.record === undefined ? {} : { record: v.record }) })) };
  }
}

/** The shape entries a hash is computed over, one per entity, machine, operation, function and declared type. */
export function shapeUnits(shape: Shape): ReadonlyMap<string, JsonObject> {
  const units = new Map<string, JsonObject>();
  const fieldJson = (f: Field | Param): JsonObject => ({ name: f.name, type: typeText(f.type) });
  for (const e of shape.entities) {
    units.set(`entity:${e.name}`, { access: e.access, fields: e.fields.map(fieldJson) });
  }
  for (const m of shape.machines) {
    units.set(`machine:${m.name}`, {
      states: m.states,
      transitions: m.transitions.map((t) => `${t.from}->${t.to}`),
      requires: m.requires.map((r) => ({ state: r.state, after: r.after })),
    });
  }
  for (const o of shape.operations) {
    units.set(`operation:${o.name}`, {
      on: o.on ?? null,
      access: o.access,
      input: o.input.map(fieldJson),
      changes: o.changes,
      output: o.output.map(fieldJson),
    });
  }
  for (const f of shape.functions) {
    units.set(`function:${f.name}`, { params: f.params.map(fieldJson), output: typeText(f.output), uses: f.uses, internal: f.internal });
  }
  for (const t of shape.types) {
    units.set(`type:${t.name}`, typeUnit(t));
  }
  return units;
}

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
