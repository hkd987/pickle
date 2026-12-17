import type { Entity, Machine, Operation, RecordField, Shape, TypeDecl } from '../self/index.ts';
import { entityParam, fieldsType, header, inputType, kebabCase, libraryTypes, machineType, outputFields, outputType, pascalCase, quote, requestType, transitionsConst, tsType, typeImports, valuesConst } from '../self/index.ts';

/** The JSON type and its guards, in a types module whose signatures use `json`. */
export function jsonPrelude(): string[] {
  return [
    '/** Any JSON value. */',
    'export type Json = string | number | boolean | null | readonly Json[] | JsonObject;',
    'export interface JsonObject {',
    '  readonly [key: string]: Json;',
    '}',
    '',
    '/** Whether a value is a JSON object: not null and not a list. */',
    'export function isObject(value: unknown): value is JsonObject {',
    "  return typeof value === 'object' && value !== null && !Array.isArray(value);",
    '}',
    '',
    '/** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */',
    'export function isJsonArray(value: Json | undefined): value is readonly Json[] {',
    '  return Array.isArray(value);',
    '}',
    '',
  ];
}

/** The result type and its constructors, in a types module whose signatures use `result<value, error>`. */
export function resultPrelude(): string[] {
  return [
    '/** A value, or the reason it could not be produced. */',
    'export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };',
    '',
    'export function ok<T>(value: T): { readonly ok: true; readonly value: T } {',
    '  return { ok: true, value };',
    '}',
    '',
    'export function err<E>(error: E): { readonly ok: false; readonly error: E } {',
    '  return { ok: false, error };',
    '}',
    '',
  ];
}

/** A field of a declared record or variant, as a property of its type. */
export function recordFieldText(field: RecordField): string {
  return `readonly ${field.name}${field.optional ? '?' : ''}: ${tsType(field.type, '')}`;
}

/** A declared type's lines in the types module. */
export function declaredTypeLines(type: TypeDecl): string[] {
  switch (type.kind) {
    case 'enum':
      return [`export const ${valuesConst(type.name)} = [${type.values.map(quote).join(', ')}] as const;`, `export type ${type.name} = (typeof ${valuesConst(type.name)})[number];`, ''];
    case 'record':
      return [`export type ${type.name} = {`, ...(type.tag === undefined ? [] : [`  readonly kind: ${quote(type.tag)};`]), ...type.fields.map((f) => `  ${recordFieldText(f)};`), '};', ''];
    case 'union':
      return [
        `export type ${type.name} =`,
        ...type.variants.map((v, i) => `  | ${v.record ?? `{ ${[`readonly kind: ${quote(v.name)}`, ...v.fields.map(recordFieldText)].join('; ')} }`}${i === type.variants.length - 1 ? ';' : ''}`),
        '',
      ];
  }
}

/** The names a declared type uses from the types module, other than its own. */
export function declaredTypeNames(type: TypeDecl): string[] {
  switch (type.kind) {
    case 'enum':
      return [];
    case 'record':
      return typeImports(type.fields.map((f) => f.type)).filter((n) => n !== type.name);
    case 'union':
      return [...new Set([...typeImports(type.variants.flatMap((v) => (v.record === undefined ? v.fields.map((f) => f.type) : []))), ...type.variants.flatMap((v) => (v.record === undefined ? [] : [v.record]))])]
        .filter((n) => n !== type.name)
        .sort();
  }
}

/**
 * `src/types/declared/<type>.ts`: one declared type, with the names it uses brought in from the types
 * module. Each declared type has its own file, so the types module stays small however many there are.
 */
export function declaredTypeFile(type: TypeDecl): string {
  const used = declaredTypeNames(type);
  return `${[header('the shape file'), ...(used.length === 0 ? [] : [`import type { ${used.join(', ')} } from '../index.ts';`, '']), ...declaredTypeLines(type)].join('\n').trimEnd()}\n`;
}

/** A machine's states, its type and its transitions, in the types module. */
export function machineLines(machine: Machine): string[] {
  return [
    `export const ${valuesConst(machine.name)} = [${machine.states.map(quote).join(', ')}] as const;`,
    `export type ${machineType(machine.name)} = (typeof ${valuesConst(machine.name)})[number];`,
    `export const ${transitionsConst(machine.name)}: readonly (readonly [${machineType(machine.name)}, ${machineType(machine.name)}])[] = [`,
    ...machine.transitions.map((t) => `  [${quote(t.from)}, ${quote(t.to)}],`),
    '];',
    '',
  ];
}

/** An entity's fields type and record type, in the types module. */
export function entityTypeLines(entity: Entity): string[] {
  return [
    `export type ${fieldsType(entity.name)} = {`,
    ...entity.fields.map((f) => `  readonly ${f.name}: ${tsType(f.type, '')};`),
    '};',
    `export type ${pascalCase(entity.name)} = ${fieldsType(entity.name)} & { readonly id: number };`,
    '',
  ];
}

/** An operation's input, request and output types, in the types module. */
export function operationTypeLines(shape: Shape, operation: Operation): string[] {
  const field = (f: { readonly name: string; readonly type: Parameters<typeof tsType>[0] }): string => `  readonly ${f.name}: ${tsType(f.type, '')};`;
  const on = operation.on;
  return [
    `/** What ${operation.name} receives${on === undefined ? '' : `: the ${entityParam(on)} as it is, and the request's fields`}. */`,
    `export type ${inputType(operation.name)} = {`,
    ...(on === undefined ? [] : [`  readonly ${entityParam(on)}: ${fieldsType(on)};`]),
    ...operation.input.map(field),
    '};',
    `export type ${requestType(operation.name)} = {`,
    ...operation.input.map(field),
    '};',
    `/** What ${operation.name} returns${operation.changes.length > 0 ? `: the new ${operation.changes.join(', ')}` : ''}. */`,
    `export type ${outputType(operation.name)} = {`,
    ...outputFields(shape, operation).map(field),
    '};',
    '',
  ];
}

/**
 * The types module: the types of entities, machines, declared types and operation inputs and outputs.
 * A service always has `Money`; a library has it, the JSON guards and the result type only when its
 * signatures use them. Declared types are written in place when inline, and otherwise exported from
 * files of their own.
 */
export function typesModule(shape: Shape, inline: boolean): string {
  const service = shape.entities.length > 0 || shape.operations.length > 0;
  const used = typeImports(libraryTypes(shape));
  const declarations = shape.types.flatMap((t) => (inline ? declaredTypeLines(t) : [`export * from './declared/${kebabCase(t.name)}.ts';`]));
  const out = [
    header('the shape file'),
    ...(service || used.includes('Money') ? ['/** An amount of money in whole cents: 10 dollars is 1000. */', 'export type Money = number;', ''] : []),
    ...(used.includes('Json') ? jsonPrelude() : []),
    ...(used.includes('Result') ? resultPrelude() : []),
    ...shape.machines.flatMap(machineLines),
    ...declarations,
    ...(declarations.length === 0 || declarations.at(-1) === '' ? [] : ['']),
    ...shape.entities.flatMap(entityTypeLines),
    ...shape.operations.flatMap((o) => operationTypeLines(shape, o)),
  ];
  return `${out.join('\n').trimEnd()}\n`;
}

/** `src/types/index.ts`, which exports each declared type from a file of its own. */
export function typesFile(shape: Shape): string {
  return typesModule(shape, false);
}

/** The whole types module as one text, with its declared types written in place: what a prompt shows the model. */
export function typesText(shape: Shape): string {
  return typesModule(shape, true);
}
