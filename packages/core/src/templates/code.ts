import type { Entity, Field, Fn, Operation, RecordField, RuleTree, Shape, SpecRule, TypeDecl } from '../self/index.ts';
import { describeAssumption, entityParam, fieldsType, functionSignature, header, indent, initialValue, inputType, kebabCase, libraryTypes, machineType, outputFields, outputType, pascalCase, quote, readCall, requestType, restate, storeExpr, transitionsConst, tsType, typeImports, usesTypesModule, valuesConst } from '../self/index.ts';

/** The JSON type and its guards, in a types module whose signatures use `json`. */
const JSON_PRELUDE = [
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

/** The result type and its constructors, in a types module whose signatures use `result<value, error>`. */
const RESULT_PRELUDE = [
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

function fieldText(f: RecordField): string {
  return `readonly ${f.name}${f.optional ? '?' : ''}: ${tsType(f.type, '')}`;
}

function declaredType(t: TypeDecl): readonly string[] {
  switch (t.kind) {
    case 'enum':
      return [`export const ${valuesConst(t.name)} = [${t.values.map(quote).join(', ')}] as const;`, `export type ${t.name} = (typeof ${valuesConst(t.name)})[number];`, ''];
    case 'record':
      return [`export type ${t.name} = {`, ...(t.tag === undefined ? [] : [`  readonly kind: ${quote(t.tag)};`]), ...t.fields.map((f) => `  ${fieldText(f)};`), '};', ''];
    case 'union':
      return [
        `export type ${t.name} =`,
        ...t.variants.map((v, i) => `  | ${v.record ?? `{ ${[`readonly kind: ${quote(v.name)}`, ...v.fields.map(fieldText)].join('; ')} }`}${i === t.variants.length - 1 ? ';' : ''}`),
        '',
      ];
  }
}

/** The names a declared type uses from the types module, other than its own. */
function declaredTypeNames(t: TypeDecl): readonly string[] {
  switch (t.kind) {
    case 'enum':
      return [];
    case 'record':
      return typeImports(t.fields.map((f) => f.type)).filter((n) => n !== t.name);
    case 'union':
      return [...new Set([...typeImports(t.variants.flatMap((v) => (v.record === undefined ? v.fields.map((f) => f.type) : []))), ...t.variants.flatMap((v) => (v.record === undefined ? [] : [v.record]))])]
        .filter((n) => n !== t.name)
        .sort();
  }
}

/**
 * `src/types/declared/<type>.ts`: one declared type, with the names it uses brought in from the types
 * module. Each declared type has its own file, so the types module stays small however many there are.
 */
export function declaredTypeFile(t: TypeDecl): string {
  const used = declaredTypeNames(t);
  return `${[header('the shape file'), ...(used.length === 0 ? [] : [`import type { ${used.join(', ')} } from '../index.ts';`, '']), ...declaredType(t)].join('\n').trimEnd()}\n`;
}

/**
 * `src/types/index.ts`: the types of entities, machines, declared types and operation inputs and
 * outputs. A service always has `Money`; a library has it, the JSON guards and the result type only
 * when its signatures use them. Declared types are in files of their own, which it exports.
 */
export function typesFile(shape: Shape): string {
  return typesModule(shape, (t) => [`export * from './declared/${kebabCase(t.name)}.ts';`]);
}

/** The whole types module as one text, with its declared types written in place: what a prompt shows the model. */
export function typesText(shape: Shape): string {
  return typesModule(shape, declaredType);
}

function typesModule(shape: Shape, declared: (t: TypeDecl) => readonly string[]): string {
  const service = shape.entities.length > 0 || shape.operations.length > 0;
  const used = typeImports(libraryTypes(shape));
  const out: string[] = [
    header('the shape file'),
    ...(service || used.includes('Money') ? ['/** An amount of money in whole cents: 10 dollars is 1000. */', 'export type Money = number;', ''] : []),
    ...(used.includes('Json') ? JSON_PRELUDE : []),
    ...(used.includes('Result') ? RESULT_PRELUDE : []),
  ];
  for (const m of shape.machines) {
    out.push(
      `export const ${valuesConst(m.name)} = [${m.states.map(quote).join(', ')}] as const;`,
      `export type ${machineType(m.name)} = (typeof ${valuesConst(m.name)})[number];`,
      `export const ${transitionsConst(m.name)}: readonly (readonly [${machineType(m.name)}, ${machineType(m.name)}])[] = [`,
      ...m.transitions.map((t) => `  [${quote(t.from)}, ${quote(t.to)}],`),
      '];',
      '',
    );
  }
  const declarations = shape.types.flatMap(declared);
  out.push(...declarations, ...(declarations.length === 0 || declarations.at(-1) === '' ? [] : ['']));
  const fieldLines = (fields: readonly Field[]): string[] => fields.map((f) => `  readonly ${f.name}: ${tsType(f.type, '')};`);
  for (const e of shape.entities) {
    out.push(`export type ${fieldsType(e.name)} = {`, ...fieldLines(e.fields), '};', `export type ${pascalCase(e.name)} = ${fieldsType(e.name)} & { readonly id: number };`, '');
  }
  for (const o of shape.operations) {
    const entityLine = o.on === undefined ? [] : [`  readonly ${entityParam(o.on)}: ${fieldsType(o.on)};`];
    out.push(
      `/** What ${o.name} receives${o.on === undefined ? '' : `: the ${entityParam(o.on)} as it is, and the request's fields`}. */`,
      `export type ${inputType(o.name)} = {`,
      ...entityLine,
      ...fieldLines(o.input),
      '};',
      `export type ${requestType(o.name)} = {`,
      ...fieldLines(o.input),
      '};',
      `/** What ${o.name} returns${o.changes.length > 0 ? `: the new ${o.changes.join(', ')}` : ''}. */`,
      `export type ${outputType(o.name)} = {`,
      ...fieldLines(outputFields(shape, o)),
      '};',
      '',
    );
  }
  return `${out.join('\n').trimEnd()}\n`;
}

/** The marker the logic template puts around the model's body, so tools can find it. */
export const BODY_START = '  // --- body: generated by the model, checked by the gates ---';
export const BODY_END = '  // --- end of body ---';

/** `src/logic/<operation>.ts`: a fixed signature around the model's function body. */
export function logicFile(operation: Operation, rules: readonly SpecRule[], body: string): string {
  const ruleLines = rules.map((r) => `//   ${r.id}: ${r.text}`);
  return [
    `// Generated by pickle for operation ${operation.name}. Do not edit: change the feature files instead.`,
    '// The rules this function must satisfy:',
    ...ruleLines,
    '// The signature comes from the shape file; the body came from the model and passed every gate.',
    `import type { ${inputType(operation.name)}, ${outputType(operation.name)} } from '../types/index.ts';`,
    '',
    `export function ${operation.name}(input: ${inputType(operation.name)}): ${outputType(operation.name)} {`,
    BODY_START,
    indent(body.trim(), '  '),
    BODY_END,
    '}',
    '',
  ].join('\n');
}

/**
 * `src/logic/<function>.ts`: a fixed signature around the model's function body. The functions it
 * uses are imported from their own modules, so the body calls them by name. When the signature names
 * anything from the types module, the file imports that module whole, as `T`: the body may then use
 * any of its types and helpers, and no import is ever unused.
 */
export function functionFile(fn: Fn, rules: readonly SpecRule[], body: string): string {
  const imports = [
    ...(usesTypesModule(fn) ? [`import * as T from '../types/index.ts';`] : []),
    ...fn.uses.map((used) => `import { ${used} } from './${kebabCase(used)}.ts';`),
  ];
  return [
    `// Generated by pickle for function ${fn.name}. Do not edit: change the feature files instead.`,
    '// The rules this function must satisfy:',
    ...rules.map((r) => `//   ${r.id}: ${r.text}`),
    '// The signature comes from the shape file; the body came from the model and passed every gate.',
    ...imports,
    ...(imports.length === 0 ? [] : ['']),
    `export function ${functionSignature(fn)} {`,
    BODY_START,
    indent(body.trim(), '  '),
    BODY_END,
    '}',
    '',
  ].join('\n');
}

/** `src/index.ts`: a library's public module, exporting every function that is not internal. */
export function indexFile(shape: Shape, withTypes: boolean): string {
  return [
    header('the shape file'),
    ...shape.functions.filter((f) => !f.internal).map((f) => `export { ${f.name} } from './logic/${kebabCase(f.name)}.ts';`),
    ...(withTypes ? ["export * from './types/index.ts';"] : []),
    '',
  ].join('\n');
}

/** Extracts the body from a logic file the template wrote. */
export function bodyOf(file: string): string | undefined {
  const start = file.indexOf(BODY_START);
  const end = file.indexOf(BODY_END);
  if (start < 0 || end < start) {
    return undefined;
  }
  return file
    .slice(start + BODY_START.length, end)
    .split('\n')
    .map((l) => (l.startsWith('  ') ? l.slice(2) : l))
    .join('\n')
    .trim();
}

function entityCodec(shape: Shape, e: Entity): string[] {
  const t = pascalCase(e.name);
  const names = e.fields.map((f) => f.name);
  const reads = (source: string, stored: boolean): string[] => e.fields.map((f) => `  const ${f.name} = ${readCall(f, source, stored)};`);
  const missing = (extra: readonly string[]): string => [...extra, ...names].map((n) => `${n} === undefined`).join(' || ');
  const settable = e.fields.filter((f) => f.type.kind !== 'machine');
  const machines = e.fields.filter((f) => f.type.kind === 'machine');
  return [
    `/** A stored ${e.name}, read back and checked. */`,
    `export function decode${t}Row(row: Row, problems: string[]): ${t} | undefined {`,
    '  const id = rowId(row);',
    ...reads('row', true),
    `  if (${missing(['id'])}) {`,
    '    return undefined;',
    '  }',
    `  return { id, ${names.join(', ')} };`,
    '}',
    '',
    `export function ${entityParam(e.name)}Row(fields: ${fieldsType(e.name)}): Row {`,
    `  return { ${e.fields.map((f) => `${f.name}: ${storeExpr(f, `fields.${f.name}`)}`).join(', ')} };`,
    '}',
    '',
    `export function ${entityParam(e.name)}Fields(record: ${t}): ${fieldsType(e.name)} {`,
    `  return { ${names.map((n) => `${n}: record.${n}`).join(', ')} };`,
    '}',
    '',
    `/** The body of a request that creates a ${e.name}. ${machines.map((f) => `${f.name} starts as ${initialValue(f.type, shape)}`).join('; ')} */`,
    `export function decode${t}Create(body: JsonValue | undefined, problems: string[]): ${fieldsType(e.name)} | undefined {`,
    '  const source = readObject(body, problems);',
    `  onlyKeys(source, [${settable.map((f) => quote(f.name)).join(', ')}], problems);`,
    ...settable.map((f) => `  const ${f.name} = ${readCall(f, 'source', false)};`),
    `  if (${[...settable.map((f) => `${f.name} === undefined`), 'problems.length > 0'].join(' || ')}) {`,
    '    return undefined;',
    '  }',
    `  return { ${e.fields.map((f) => (f.type.kind === 'machine' ? `${f.name}: ${initialValue(f.type, shape)}` : f.name)).join(', ')} };`,
    '}',
    '',
  ];
}

function outputChecks(shape: Shape, operation: Operation, trees: readonly RuleTree[]): string[] {
  const lines: string[] = [];
  for (const f of outputFields(shape, operation)) {
    const expr = `output.${f.name}`;
    if (f.type.kind === 'machine') {
      lines.push(`  if (!${valuesConst(f.type.machine)}.includes(${expr})) {`, `    broken.push('${f.name} is not a ${f.type.machine} state');`, '  }');
    } else if (f.type.scalar === 'money' || f.type.scalar === 'int') {
      lines.push(`  if (!isWhole(${expr})) {`, `    broken.push('${f.name} is not a whole number');`, '  }');
    } else if (f.type.scalar === 'text') {
      lines.push(`  if (${expr}.length > MAX_TEXT) {`, `    broken.push('${f.name} is too long');`, '  }');
    }
  }
  for (const tree of trees) {
    const p = tree.pattern;
    if (p?.kind !== 'bounds') {
      continue;
    }
    const bound = (b: NonNullable<typeof p.min>): string => (b.kind === 'value' ? String(b.value) : b.ref);
    const conds = [...(p.min === undefined ? [] : [`${p.on} >= ${bound(p.min)}`]), ...(p.max === undefined ? [] : [`${p.on} <= ${bound(p.max)}`])];
    lines.push(`  if (!(${conds.join(' && ')})) {`, `    broken.push(${quote(`rule ${tree.rule}: ${restate(tree, shape)}`)});`, '  }');
  }
  return lines;
}

function operationCodec(shape: Shape, o: Operation, trees: readonly RuleTree[]): string[] {
  const t = pascalCase(o.name);
  const assumptions = trees.flatMap((tree) => tree.assumes.map((a) => ({ a, tree })));
  const seen = new Set<string>();
  const unmet: string[] = [];
  for (const { a } of assumptions) {
    const conds = [...(a.min === undefined ? [] : [`${a.on} >= ${a.min}`]), ...(a.max === undefined ? [] : [`${a.on} <= ${a.max}`])];
    const key = conds.join(' && ');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unmet.push(`  if (!(${key})) {`, `    unmet.push(${quote(describeAssumption(a, shape, o))});`, '  }');
  }
  const usesInput = unmet.some((l) => l.includes('input.')) ? 'input' : '_input';
  const outputUsesInput = outputChecks(shape, o, trees).some((l) => l.includes('input.'));
  return [
    `export function decode${t}Request(body: JsonValue | undefined, problems: string[]): ${requestType(o.name)} | undefined {`,
    '  const source = readObject(body, problems);',
    `  onlyKeys(source, [${o.input.map((f) => quote(f.name)).join(', ')}], problems);`,
    ...o.input.map((f) => `  const ${f.name} = ${readCall(f, 'source', false)};`),
    `  if (${[...o.input.map((f) => `${f.name} === undefined`), 'problems.length > 0'].join(' || ')}) {`,
    '    return undefined;',
    '  }',
    `  return { ${o.input.map((f) => f.name).join(', ')} };`,
    '}',
    '',
    `/** The preconditions of ${o.name}'s rules (their Assumes: lines) that the input does not meet. */`,
    `export function unmet${t}Assumptions(${usesInput}: ${inputType(o.name)}): readonly string[] {`,
    '  const unmet: string[] = [];',
    ...unmet,
    '  return unmet;',
    '}',
    '',
    `/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */`,
    `export function broken${t}Invariants(${outputUsesInput ? 'input' : '_input'}: ${inputType(o.name)}, output: ${outputType(o.name)}): readonly string[] {`,
    '  const broken: string[] = [];',
    ...outputChecks(shape, o, trees),
    '  return broken;',
    '}',
    '',
  ];
}

/** `src/http/codec.ts`: decoding requests and stored rows, and the checks around every operation call. */
export function codecFile(shape: Shape, treesByOperation: ReadonlyMap<string, readonly RuleTree[]>): string {
  const typeImports = [
    'Money',
    ...shape.machines.flatMap((m) => [machineType(m.name)]),
    ...shape.entities.flatMap((e) => [pascalCase(e.name), fieldsType(e.name)]),
    ...shape.operations.flatMap((o) => [inputType(o.name), outputType(o.name), requestType(o.name)]),
  ];
  const valueImports = shape.machines.map((m) => valuesConst(m.name));
  const body = [
    ...shape.entities.flatMap((e) => entityCodec(shape, e)),
    ...shape.operations.flatMap((o) => operationCodec(shape, o, treesByOperation.get(o.name) ?? [])),
  ].join('\n');
  const runtimeNames = ['MAX_TEXT', 'flag', 'isWhole', 'onlyKeys', 'readBool', 'readEnum', 'readFlag', 'readInt', 'readMoney', 'readObject', 'readText', 'rowId'].filter((n) =>
    new RegExp(`\\b${n}\\(|\\b${n}\\b`, 'u').test(body),
  );
  const usedTypes = typeImports.filter((n) => new RegExp(`\\b${n}\\b`, 'u').test(body));
  return [
    header('the shape file and the rule trees'),
    "import type { JsonValue, Row } from '@pickle/runtime';",
    ...(runtimeNames.length > 0 ? [`import { ${runtimeNames.join(', ')} } from '@pickle/runtime';`] : []),
    ...(usedTypes.length > 0 ? [`import type { ${usedTypes.join(', ')} } from '../types/index.ts';`] : []),
    ...(valueImports.filter((n) => body.includes(n)).length > 0 ? [`import { ${valueImports.filter((n) => body.includes(n)).join(', ')} } from '../types/index.ts';`] : []),
    '',
    body,
  ].join('\n').trimEnd() + '\n';
}
