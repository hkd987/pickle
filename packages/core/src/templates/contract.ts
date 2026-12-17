import type { Access, Entity, Json, Operation, RecordField, Shape, TypeDecl, ValueType } from '../self/index.ts';
import { collectionPath, declFields, entityParam, kebabCase, libraryTypes, outputFields, typeImports } from '../self/index.ts';

/** A field of a route's body: its name and its type in words. */
export interface BodyField {
  readonly name: string;
  readonly type: string;
}

/** One route of the service's public surface, as tests and hygiene suites see it. A GET route has no body. */
export interface ContractRoute {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly access: Access;
  readonly summary: string;
  readonly body: readonly BodyField[];
  readonly reply: string;
}

/** A type as the contract writes it in words. */
export function typeWords(type: ValueType, shape: Shape): string {
  switch (type.kind) {
    case 'machine': {
      const m = shape.machines.find((x) => x.name === type.machine);
      return `one of ${(m?.states ?? []).join(' | ')}`;
    }
    case 'list':
      return `list of ${typeWords(type.of, shape)}`;
    case 'json':
      return 'json';
    case 'named':
      return type.name;
    case 'result':
      return `result<${typeWords(type.value, shape)}, ${typeWords(type.error, shape)}>`;
    case 'scalar':
      return type.scalar;
  }
}

/** An entity's routes to create, list and read its records. */
export function entityRoutes(shape: Shape, entity: Entity): ContractRoute[] {
  const base = `/${collectionPath(entity.name)}`;
  const record = `the ${entity.name} {"id": int, ${entity.fields.map((f) => `"${f.name}": ${typeWords(f.type, shape)}`).join(', ')}}`;
  const settable = entity.fields.filter((f) => f.type.kind !== 'machine').map((f) => ({ name: f.name, type: typeWords(f.type, shape) }));
  return [
    { method: 'POST', path: base, access: entity.access, summary: `Create a ${entity.name}.`, body: settable, reply: `201 with ${record}` },
    { method: 'GET', path: base, access: entity.access, summary: `List ${entity.name} records (at most 100).`, body: [], reply: `200 with {"items": [${entity.name}, ...]}` },
    { method: 'GET', path: `${base}/:id`, access: entity.access, summary: `Read one ${entity.name}.`, body: [], reply: `200 with ${record}; 404 when there is none` },
  ];
}

/** An entity's routes that move each of its machine fields to another state. */
export function transitionRoutes(shape: Shape, entity: Entity): ContractRoute[] {
  return entity.fields.flatMap((f) => {
    if (f.type.kind !== 'machine') {
      return [];
    }
    const name = f.type.machine;
    const m = shape.machines.find((x) => x.name === name);
    return [
      {
        method: 'POST',
        path: `/${collectionPath(entity.name)}/:id/${kebabCase(f.name)}`,
        access: entity.access,
        summary: `Move ${f.name} to another state. Allowed: ${(m?.transitions ?? []).map((t) => `${t.from} -> ${t.to}`).join(', ')}. New records start as ${m?.initial ?? '?'}.`,
        body: [{ name: 'to', type: typeWords(f.type, shape) }],
        reply: `200 with the updated ${entity.name}; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed`,
      },
    ];
  });
}

const UNMET = '422 {"error": "precondition-failed", "unmet": [...]} when a rule\'s precondition does not hold';

/** An operation's route: on one record of its entity, or on its own. */
export function operationRoute(shape: Shape, operation: Operation): ContractRoute {
  const body = operation.input.map((f) => ({ name: f.name, type: typeWords(f.type, shape) }));
  if (operation.on === undefined) {
    return {
      method: 'POST',
      path: `/operations/${kebabCase(operation.name)}`,
      access: operation.access,
      summary: `Operation ${operation.name}.`,
      body,
      reply: `200 with {${outputFields(shape, operation).map((f) => `"${f.name}": ${typeWords(f.type, shape)}`).join(', ')}}; ${UNMET}`,
    };
  }
  return {
    method: 'POST',
    path: `/${collectionPath(operation.on)}/:id/${kebabCase(operation.name)}`,
    access: operation.access,
    summary: `Operation ${operation.name} on one ${operation.on}${operation.changes.length > 0 ? `; it changes ${operation.changes.join(', ')}` : ''}.`,
    body,
    reply: `200 with {"${entityParam(operation.on)}": the updated ${operation.on}${operation.output.map((f) => `, "${f.name}": ${typeWords(f.type, shape)}`).join('')}}; 404 when there is none; ${UNMET}`,
  };
}

/** The public surface the templates generate, derived from the shape file alone. */
export function contractRoutes(shape: Shape): ContractRoute[] {
  return [...shape.entities.flatMap((e) => [...entityRoutes(shape, e), ...transitionRoutes(shape, e)]), ...shape.operations.map((o) => operationRoute(shape, o))];
}

/** A service's public surface as data; a GET route's body is null. */
export function contractJson(name: string, shape: Shape): Json {
  return {
    service: name,
    money: 'whole cents',
    routes: contractRoutes(shape).map((r) => ({
      method: r.method,
      path: r.path,
      access: r.access,
      summary: r.summary,
      body: r.method === 'GET' ? null : r.body.map((f) => ({ name: f.name, type: f.type })),
      reply: r.reply,
    })),
  };
}

/** The public surface in words: what the test generator reads instead of the implementation. */
export function contractMarkdown(name: string, shape: Shape): string {
  const lines = [
    `# ${name}: public surface`,
    '',
    'Every request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.',
    'Every route needs a signed-in caller unless it is marked public.',
    'Errors: 400 {"error": "invalid-request", "problems": [...]}, 401 {"error": "unauthenticated"}, 404 {"error": "not-found"},',
    '409 {"error": "transition-not-allowed", "field", "from", "to"}, 422 {"error": "precondition-failed", "unmet": [...]}.',
    'Record ids are positive whole numbers assigned by the service; read them from the reply that created the record.',
    '',
    '## Routes',
    '',
    ...contractRoutes(shape).map((r) => {
      const body = r.method === 'GET' ? '' : ` Body: {${r.body.map((f) => `"${f.name}": ${f.type}`).join(', ')}}.`;
      return `- \`${r.method} ${r.path}\`${r.access === 'public' ? ' (public)' : ''}: ${r.summary}${body} Reply: ${r.reply}.`;
    }),
  ];
  return `${lines.join('\n')}\n`;
}

function fieldEntries(fields: readonly RecordField[], shape: Shape): Json[] {
  return fields.map((f) => ({ name: f.name, type: typeWords(f.type, shape), optional: f.optional }));
}

/** A declared type as the library contract lists it. */
export function typeEntry(type: TypeDecl, shape: Shape): Json {
  switch (type.kind) {
    case 'enum':
      return { name: type.name, values: [...type.values] };
    case 'record':
      return { name: type.name, ...(type.tag === undefined ? {} : { kind: type.tag }), fields: fieldEntries(type.fields, shape) };
    case 'union':
      return { name: type.name, variants: type.variants.map((v) => ({ kind: v.name, ...(v.record === undefined ? {} : { record: v.record }), fields: fieldEntries(v.fields, shape) })) };
  }
}

/** An object as scenarios write it: `{"kind": "x", "a": int, "b"?: text}`. */
function objectWords(fields: readonly RecordField[], shape: Shape, kind: readonly string[]): string {
  const parts = [...kind.map((k) => `"kind": ${JSON.stringify(k)}`), ...fields.map((f) => `"${f.name}"${f.optional ? '?' : ''}: ${typeWords(f.type, shape)}`)];
  return `{${parts.join(', ')}}`;
}

/** A declared type in words, as the library contract writes it. */
export function typeLine(type: TypeDecl, shape: Shape): string {
  const note = declFields(type).some((f) => f.optional) ? ' A field marked ? may be left out.' : '';
  switch (type.kind) {
    case 'enum':
      return `- \`${type.name}\` is one of ${type.values.map((v) => JSON.stringify(v)).join(', ')}.`;
    case 'record':
      return `- \`${type.name}\` is an object ${objectWords(type.fields, shape, type.tag === undefined ? [] : [type.tag])}.${note}`;
    case 'union':
      return `- \`${type.name}\` is an object whose "kind" says which of these it is: ${type.variants.map((v) => objectWords(v.fields, shape, [v.name])).join(' or ')}.${note}`;
  }
}

/** A library's functions as data: what scenarios may call, with their types in words. */
export function libraryContractJson(name: string, shape: Shape): Json {
  return {
    library: name,
    money: 'whole cents',
    functions: shape.functions.map((f) => ({
      name: f.name,
      params: f.params.map((p) => ({ name: p.name, type: typeWords(p.type, shape) })),
      output: typeWords(f.output, shape),
      exported: !f.internal,
    })),
    ...(shape.types.length === 0 ? {} : { types: shape.types.map((t) => typeEntry(t, shape)) }),
  };
}

/** How the values of declared types, json and results look as scenarios see them; empty when a library uses none. */
export function libraryTypeLines(shape: Shape): string[] {
  const used = typeImports(libraryTypes(shape));
  const lines = [
    ...(used.includes('Result') ? ['- A `result<value, error>` is either {"ok": true, "value": <value>} or {"ok": false, "error": <error>}.'] : []),
    ...(used.includes('Json') ? ['- `json` is any JSON value.'] : []),
    ...shape.types.map((t) => typeLine(t, shape)),
  ];
  return lines.length === 0 ? [] : ['', '## Types', '', ...lines];
}

/** A library's functions in words: what the test generator reads instead of the implementation. */
export function libraryContractMarkdown(name: string, shape: Shape): string {
  const lines = [
    `# ${name}: functions`,
    '',
    "Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.",
    'Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),',
    'bool is true or false, a list is an array, and a machine value is the name of its state.',
    'A call with the wrong number or types of arguments fails the scenario as a broken test.',
    '',
    '## Functions',
    '',
    ...shape.functions.map(
      (f) =>
        `- \`${f.name}(${f.params.map((p) => `${p.name}: ${typeWords(p.type, shape)}`).join(', ')})\` returns ${typeWords(f.output, shape)}.${f.internal ? ' Internal: the library does not export it, but scenarios may call it.' : ''}`,
    ),
    ...libraryTypeLines(shape),
  ];
  return `${lines.join('\n')}\n`;
}
