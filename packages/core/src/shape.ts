import type { Access, Entity, Field, FieldType, Machine, Operation, Problem, Shape, Transition } from './model.ts';
import { SCALAR_TYPES } from './model.ts';
import type { Json, JsonObject } from './json.ts';
import { isObject, isStringArray } from './json.ts';
import { CAMEL, PASCAL, RESERVED_NAMES, STATE, camelCase } from './names.ts';

export interface ShapeReading {
  readonly shape?: Shape;
  readonly problems: readonly Problem[];
}

const TOP_KEYS = ['entities', 'machines', 'operations', 'public', 'externals'] as const;

function problem(code: string, message: string): Problem {
  return { severity: 'error', code, message };
}

function entries(value: Json | undefined): readonly (readonly [string, Json])[] {
  return isObject(value) ? Object.entries(value) : [];
}

function checkName(kind: string, name: string, pattern: RegExp, form: string, problems: Problem[]): void {
  if (!pattern.test(name)) {
    problems.push(problem('bad-name', `${kind} "${name}" must be written ${form}.`));
  } else if (RESERVED_NAMES.has(name.toLowerCase())) {
    problems.push(problem('reserved-name', `${kind} "${name}" uses a reserved word; choose another name.`));
  }
}

function readType(where: string, value: Json, machines: ReadonlySet<string>, problems: Problem[]): FieldType | undefined {
  if (typeof value !== 'string') {
    problems.push(problem('bad-type', `${where} must name a type: one of ${SCALAR_TYPES.join(', ')} or a machine.`));
    return undefined;
  }
  const scalar = SCALAR_TYPES.find((t) => t === value);
  if (scalar !== undefined) {
    return { kind: 'scalar', scalar };
  }
  if (machines.has(value)) {
    return { kind: 'machine', machine: value };
  }
  problems.push(problem('unknown-type', `${where} has type "${value}", which is neither ${SCALAR_TYPES.join(', ')} nor a declared machine.`));
  return undefined;
}

function readFields(where: string, value: Json | undefined, machines: ReadonlySet<string>, problems: Problem[]): readonly Field[] {
  if (value !== undefined && !isObject(value)) {
    problems.push(problem('bad-fields', `${where} must map field names to types.`));
    return [];
  }
  const fields: Field[] = [];
  for (const [name, typeValue] of entries(value)) {
    checkName(`Field ${where}.${name}`, name, CAMEL, 'in camelCase, starting with a lowercase letter', problems);
    const type = readType(`${where}.${name}`, typeValue, machines, problems);
    if (type !== undefined) {
      fields.push({ name, type });
    }
  }
  return fields;
}

const ARROW = /^\s*([a-z][a-z0-9_]*)\s*->\s*([a-z][a-z0-9_]*)\s*$/u;

function readMachine(name: string, value: Json, problems: Problem[]): Machine | undefined {
  const where = `machines.${name}`;
  checkName(`Machine ${name}`, name, PASCAL, 'in PascalCase', problems);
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
    if (!STATE.test(state)) {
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
  machines: ReadonlySet<string>,
  problems: Problem[],
): Operation | undefined {
  const where = `operations.${name}`;
  checkName(`Operation ${name}`, name, CAMEL, 'in camelCase, starting with a lowercase letter', problems);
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
  const input = readFields(`${where}.input`, value['input'], machines, problems);
  const output = readFields(`${where}.output`, value['output'], machines, problems);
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
  return { name, ...(entity === undefined ? {} : { on: entity.name }), input, changes, output, access: 'authenticated' };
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
  const machineNames = new Set(entries(value['machines']).map(([n]) => n));
  const machines: Machine[] = [];
  for (const [name, machineValue] of entries(value['machines'])) {
    const machine = readMachine(name, machineValue, problems);
    if (machine !== undefined) {
      machines.push(machine);
    }
  }
  const entities = new Map<string, Entity>();
  for (const [name, fieldsValue] of entries(value['entities'])) {
    checkName(`Entity ${name}`, name, PASCAL, 'in PascalCase', problems);
    if (machineNames.has(name)) {
      problems.push(problem('name-clash', `"${name}" is both an entity and a machine.`));
    }
    const fields = readFields(`entities.${name}`, fieldsValue, machineNames, problems);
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
  };
  return { shape, problems };
}

/** The shape entries a hash is computed over, one per entity, machine and operation. */
export function shapeUnits(shape: Shape): ReadonlyMap<string, JsonObject> {
  const units = new Map<string, JsonObject>();
  const fieldJson = (f: Field): JsonObject => ({ name: f.name, type: f.type.kind === 'scalar' ? f.type.scalar : f.type.machine });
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
