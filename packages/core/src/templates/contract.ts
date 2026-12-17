import type { Access, Field, JsonObject, RecordField, Shape, TypeDecl, ValueType } from '../self/index.ts';
import { collectionPath, kebabCase } from '../self/index.ts';
import { declFields } from '../declared.ts';
import { outputFields } from '../ruletree.ts';
import { libraryTypes, typeImports } from './common.ts';

/** One route of the service's public surface, as tests and hygiene suites see it. */
export interface ContractRoute {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly access: Access;
  readonly summary: string;
  readonly body: readonly { readonly name: string; readonly type: string }[] | null;
  readonly reply: string;
}

function typeWords(type: ValueType, shape: Shape): string {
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

function bodyOf(fields: readonly Field[], shape: Shape): readonly { readonly name: string; readonly type: string }[] {
  return fields.map((f) => ({ name: f.name, type: typeWords(f.type, shape) }));
}

/** The public surface the templates generate, derived from the shape file alone. */
export function contractRoutes(shape: Shape): readonly ContractRoute[] {
  const routes: ContractRoute[] = [];
  for (const e of shape.entities) {
    const base = `/${collectionPath(e.name)}`;
    const settable = e.fields.filter((f) => f.type.kind !== 'machine');
    const record = `the ${e.name} {"id": int, ${e.fields.map((f) => `"${f.name}": ${typeWords(f.type, shape)}`).join(', ')}}`;
    routes.push(
      { method: 'POST', path: base, access: e.access, summary: `Create a ${e.name}.`, body: bodyOf(settable, shape), reply: `201 with ${record}` },
      { method: 'GET', path: base, access: e.access, summary: `List ${e.name} records (at most 100).`, body: null, reply: `200 with {"items": [${e.name}, ...]}` },
      { method: 'GET', path: `${base}/:id`, access: e.access, summary: `Read one ${e.name}.`, body: null, reply: `200 with ${record}; 404 when there is none` },
    );
    for (const f of e.fields) {
      if (f.type.kind === 'machine') {
        const m = shape.machines.find((x) => x.name === (f.type.kind === 'machine' ? f.type.machine : ''));
        routes.push({
          method: 'POST',
          path: `${base}/:id/${kebabCase(f.name)}`,
          access: e.access,
          summary: `Move ${f.name} to another state. Allowed: ${(m?.transitions ?? []).map((t) => `${t.from} -> ${t.to}`).join(', ')}. New records start as ${m?.initial ?? '?'}.`,
          body: [{ name: 'to', type: typeWords(f.type, shape) }],
          reply: `200 with the updated ${e.name}; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed`,
        });
      }
    }
  }
  for (const o of shape.operations) {
    const outs = outputFields(shape, o);
    if (o.on !== undefined) {
      const param = o.on.charAt(0).toLowerCase() + o.on.slice(1);
      routes.push({
        method: 'POST',
        path: `/${collectionPath(o.on)}/:id/${kebabCase(o.name)}`,
        access: o.access,
        summary: `Operation ${o.name} on one ${o.on}${o.changes.length > 0 ? `; it changes ${o.changes.join(', ')}` : ''}.`,
        body: bodyOf(o.input, shape),
        reply: `200 with {"${param}": the updated ${o.on}${o.output.map((f) => `, "${f.name}": ${typeWords(f.type, shape)}`).join('')}}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold`,
      });
    } else {
      routes.push({
        method: 'POST',
        path: `/operations/${kebabCase(o.name)}`,
        access: o.access,
        summary: `Operation ${o.name}.`,
        body: bodyOf(o.input, shape),
        reply: `200 with {${outs.map((f) => `"${f.name}": ${typeWords(f.type, shape)}`).join(', ')}}; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold`,
      });
    }
  }
  return routes;
}

export function contractJson(name: string, shape: Shape): JsonObject {
  return {
    service: name,
    money: 'whole cents',
    routes: contractRoutes(shape).map((r) => ({ method: r.method, path: r.path, access: r.access, summary: r.summary, body: r.body, reply: r.reply })),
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
  ];
  for (const r of contractRoutes(shape)) {
    const body = r.body === null ? '' : ` Body: {${r.body.map((f) => `"${f.name}": ${f.type}`).join(', ')}}.`;
    lines.push(`- \`${r.method} ${r.path}\`${r.access === 'public' ? ' (public)' : ''}: ${r.summary}${body} Reply: ${r.reply}.`);
  }
  return `${lines.join('\n')}\n`;
}

function fieldEntries(fields: readonly RecordField[], shape: Shape): JsonObject[] {
  return fields.map((f) => ({ name: f.name, type: typeWords(f.type, shape), optional: f.optional }));
}

function typeEntry(t: TypeDecl, shape: Shape): JsonObject {
  switch (t.kind) {
    case 'enum':
      return { name: t.name, values: t.values };
    case 'record':
      return { name: t.name, ...(t.tag === undefined ? {} : { kind: t.tag }), fields: fieldEntries(t.fields, shape) };
    case 'union':
      return { name: t.name, variants: t.variants.map((v) => ({ kind: v.name, ...(v.record === undefined ? {} : { record: v.record }), fields: fieldEntries(v.fields, shape) })) };
  }
}

/** An object as scenarios write it: `{"kind": "x", "a": int, "b"?: text}`. */
function objectWords(fields: readonly RecordField[], shape: Shape, kind: string | undefined): string {
  const parts = [...(kind === undefined ? [] : [`"kind": ${JSON.stringify(kind)}`]), ...fields.map((f) => `"${f.name}"${f.optional ? '?' : ''}: ${typeWords(f.type, shape)}`)];
  return `{${parts.join(', ')}}`;
}

function typeLine(t: TypeDecl, shape: Shape): string {
  const note = declFields(t).some((f) => f.optional) ? ' A field marked ? may be left out.' : '';
  switch (t.kind) {
    case 'enum':
      return `- \`${t.name}\` is one of ${t.values.map((v) => JSON.stringify(v)).join(', ')}.`;
    case 'record':
      return `- \`${t.name}\` is an object ${objectWords(t.fields, shape, t.tag)}.${note}`;
    case 'union':
      return `- \`${t.name}\` is an object whose "kind" says which of these it is: ${t.variants.map((v) => objectWords(v.fields, shape, v.name)).join(' or ')}.${note}`;
  }
}

/** A library's functions as data: what scenarios may call, with their types in words. */
export function libraryContractJson(name: string, shape: Shape): JsonObject {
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
function typeLines(shape: Shape): readonly string[] {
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
    ...typeLines(shape),
  ];
  return `${lines.join('\n')}\n`;
}
