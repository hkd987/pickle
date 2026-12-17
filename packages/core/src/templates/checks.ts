import type { Assumption, Callable, Field, Fn, Json, Operation, RecordField, RuleTree, Shape, SpecRule, TypeDecl, ValueType } from '../self/index.ts';
import { argsType, callArrow, canonicalJson, entityParam, header, idempotentParam, inputType, kebabCase, outputFields, outputType, quote, restate, tsType, typeImports } from '../self/index.ts';

/** The least and the most a generated number may be; either may be left out. */
export interface Range {
  readonly min?: number;
  readonly max?: number;
}

/** How a rule's property check runs: its seed, and how many inputs it tries. */
export interface CheckSettings {
  readonly seed: number;
  readonly runs: number;
}

/** A declared type is named, not spelled out: types may contain themselves. See `valueTypesFile`. */
export function namedSpec(name: string, shape: Shape): string {
  return shape.types.some((t) => t.name === name) ? `{ kind: 'ref', name: ${quote(name)} }` : "{ kind: 'json' }";
}

/** An object's spec; a record that a union names as a variant also carries its `kind`, its one tag. */
export function recordSpec(fields: readonly RecordField[], shape: Shape, tags: readonly string[]): string {
  const optional = fields.filter((f) => f.optional).map((f) => quote(f.name));
  const entries = [...tags.map((tag) => `kind: { kind: 'enum', values: [${quote(tag)}] }`), ...fields.map((f) => `${f.name}: ${valueSpec(f.type, shape, {})}`)].join(', ');
  return `{ kind: 'object', fields: {${entries.length === 0 ? '' : ` ${entries} `}}${optional.length === 0 ? '' : `, optional: [${optional.join(', ')}]`} }`;
}

/** A declared type's spec. */
export function declSpec(t: TypeDecl, shape: Shape): string {
  switch (t.kind) {
    case 'enum':
      return `{ kind: 'enum', values: [${t.values.map(quote).join(', ')}] }`;
    case 'record':
      return recordSpec(t.fields, shape, t.tag === undefined ? [] : [t.tag]);
    case 'union':
      return `{ kind: 'union', variants: { ${t.variants.map((v) => `${quote(v.name)}: ${recordSpec(v.fields, shape, [])}`).join(', ')} } }`;
  }
}

/**
 * `test/value-types.ts`: a library's declared types as value specs. Specs elsewhere refer to them by
 * name, so the testkit can follow a type that contains itself. The name VALUE_TYPES cannot collide
 * with a function's, which is in camelCase.
 */
export function valueTypesFile(shape: Shape): string {
  return [
    header('the shape file'),
    "import type { ValueTypes } from '@pickle/runtime';",
    '',
    '/** Every declared type, as property checks and scenario calls see it. */',
    'export const VALUE_TYPES: ValueTypes = {',
    ...shape.types.map((t) => `  ${t.name}: ${declSpec(t, shape)},`),
    '};',
    '',
  ].join('\n');
}

/**
 * A value's spec. Money and int values are generated within their default ranges, so arithmetic stays
 * far from the edge of safe integers, narrowed by the bounds the rule assumes.
 */
export function valueSpec(type: ValueType, shape: Shape, bounds: Range): string {
  switch (type.kind) {
    case 'machine': {
      const m = shape.machines.find((x) => x.name === type.machine);
      return `{ kind: 'enum', values: [${(m?.states ?? []).map(quote).join(', ')}] }`;
    }
    case 'list':
      return `{ kind: 'list', of: ${valueSpec(type.of, shape, {})} }`;
    case 'json':
      return "{ kind: 'json' }";
    case 'named':
      return namedSpec(type.name, shape);
    case 'result':
      return `{ kind: 'result', value: ${valueSpec(type.value, shape, {})}, error: ${valueSpec(type.error, shape, {})} }`;
    case 'scalar':
      switch (type.scalar) {
        case 'money':
        case 'int': {
          const limit = type.scalar === 'money' ? 1_000_000_000 : 1_000_000;
          const min = Math.max(bounds.min ?? -limit, -limit);
          const max = Math.min(bounds.max ?? limit, limit);
          return `{ kind: '${type.scalar}', min: ${String(min)}, max: ${String(max)} }`;
        }
        case 'text':
          return "{ kind: 'text' }";
        case 'bool':
          return "{ kind: 'bool' }";
      }
  }
}

/** The range the assumptions give a value: the greatest minimum and the least maximum assumed on its path. */
export function assumedRange(assumes: readonly Assumption[], path: string): Range {
  const mine = assumes.filter((a) => a.on === path);
  const mins = mine.flatMap((a) => (a.min === undefined ? [] : [a.min]));
  const maxs = mine.flatMap((a) => (a.max === undefined ? [] : [a.max]));
  return { ...(mins.length > 0 ? { min: Math.max(...mins) } : {}), ...(maxs.length > 0 ? { max: Math.min(...maxs) } : {}) };
}

/** An object's spec over an entity's fields, each on a line of its own, with the ranges assumed on the path under the prefix. */
export function objectSpec(fields: readonly Field[], prefix: string, shape: Shape, assumes: readonly Assumption[], pad: string): string {
  const inner = fields.map((f) => `${pad}  ${f.name}: ${valueSpec(f.type, shape, assumedRange(assumes, `${prefix}.${f.name}`))},`);
  return `{ kind: 'object', fields: {\n${inner.join('\n')}\n${pad}} }`;
}

/** An operation's input spec: the entity it is on, if the shape has it, then its input fields. */
export function inputSpec(shape: Shape, o: Operation, assumes: readonly Assumption[]): string {
  const entities = shape.entities.filter((e) => e.name === o.on).slice(0, 1);
  const parts = [
    ...entities.map((entity) => `    ${entityParam(entity.name)}: ${objectSpec(entity.fields, `input.${entityParam(entity.name)}`, shape, assumes, '    ')},`),
    ...o.input.map((f) => `    ${f.name}: ${valueSpec(f.type, shape, assumedRange(assumes, `input.${f.name}`))},`),
  ];
  return `{ kind: 'object', fields: {\n${parts.join('\n')}\n  } }`;
}

/** A function's parameters spec. */
export function paramsSpec(fn: Fn, shape: Shape, assumes: readonly Assumption[], pad: string): string {
  if (fn.params.length === 0) {
    return "{ kind: 'object', fields: {} }";
  }
  const inner = fn.params.map((p) => `${pad}  ${p.name}: ${valueSpec(p.type, shape, assumedRange(assumes, `input.${p.name}`))},`);
  return `{ kind: 'object', fields: {\n${inner.join('\n')}\n${pad}} }`;
}

/** A dotted path as a list of its parts, quoted. */
export function pathRef(path: string): string {
  return `[${path.split('.').map(quote).join(', ')}]`;
}

/** The property a rule tree's pattern asks the check for. */
export function propertySpec(tree: RuleTree, o: Callable): string {
  const p = tree.pattern;
  if (p === undefined) {
    return "{ kind: 'total' }";
  }
  switch (p.kind) {
    case 'bounds': {
      const b = (x: NonNullable<typeof p.min>): string => (x.kind === 'value' ? `{ value: ${String(x.value)} }` : `{ ref: ${pathRef(x.ref)} }`);
      return `{ kind: 'bounds', on: ${pathRef(p.on)}${p.min === undefined ? '' : `, min: ${b(p.min)}`}${p.max === undefined ? '' : `, max: ${b(p.max)}`} }`;
    }
    case 'monotonic':
      return `{ kind: 'monotonic', in: ${pathRef(p.in)}, on: ${pathRef(p.on)}, direction: '${p.direction}' }`;
    case 'idempotent':
      return o.kind === 'function'
        ? `{ kind: 'idempotent-function', param: ${quote(idempotentParam(o))} }`
        : `{ kind: 'idempotent', entity: '${entityParam(o.on ?? '')}', changes: [${o.changes.map(quote).join(', ')}] }`;
    case 'conservation':
      return `{ kind: 'conservation', from: [${p.from.map(pathRef).join(', ')}], to: [${p.to.map(pathRef).join(', ')}] }`;
    case 'total':
      return "{ kind: 'total' }";
  }
}

/** The first lines of a check file: the rule it checks, as written and as read back. */
export function checkHeader(rule: SpecRule, tree: RuleTree, shape: Shape): string[] {
  return [
    `// Generated by pickle from rule "${rule.id}"${rule.pattern === undefined ? '' : ` (@pattern:${rule.pattern})`}. Do not edit: change the rule instead.`,
    `// ${rule.text}`,
    `// Read back: ${restate(tree, shape)}`,
  ];
}

/** A check's stored examples: each in canonical JSON on a line of its own, or [] when there are none. */
export function examplesText(examples: readonly Json[]): string {
  return `[${examples.map((e) => `\n    ${canonicalJson(e)},`).join('')}${examples.length > 0 ? '\n  ' : ''}]`;
}

/** `test/checks/<rule>.check.ts`: the rule's property check, from its rule tree, by template. */
export function checkFile(rule: SpecRule, tree: RuleTree, shape: Shape, o: Operation, settings: CheckSettings, examples: readonly Json[]): string {
  return [
    ...checkHeader(rule, tree, shape),
    "import type { RuleCheck } from '@pickle/runtime';",
    `import { ${o.name} } from '../../src/logic/${kebabCase(o.name)}.ts';`,
    `import type { ${inputType(o.name)}, ${outputType(o.name)} } from '../../src/types/index.ts';`,
    '',
    `export const check: RuleCheck<${inputType(o.name)}, ${outputType(o.name)}> = {`,
    `  rule: ${quote(rule.id)},`,
    `  text: ${quote(rule.text)},`,
    `  operation: ${quote(o.name)},`,
    `  seed: ${String(settings.seed)},`,
    `  runs: ${String(settings.runs)},`,
    `  input: ${inputSpec(shape, o, tree.assumes)},`,
    `  output: { kind: 'object', fields: {\n${outputFields(shape, o)
      .map((f) => `    ${f.name}: ${valueSpec(f.type, shape, {})},`)
      .join('\n')}\n  } },`,
    `  property: ${propertySpec(tree, o)},`,
    `  examples: ${examplesText(examples)},`,
    `  call: ${o.name},`,
    '};',
    '',
  ].join('\n');
}

/** `test/checks/<rule>.check.ts` for a rule on a function: its property check, by template. */
export function functionCheckFile(rule: SpecRule, tree: RuleTree, shape: Shape, fn: Fn, settings: CheckSettings, examples: readonly Json[]): string {
  const types = typeImports([...fn.params.map((p) => p.type), fn.output]);
  return [
    ...checkHeader(rule, tree, shape),
    "import type { RuleCheck } from '@pickle/runtime';",
    `import { ${fn.name} } from '../../src/logic/${kebabCase(fn.name)}.ts';`,
    ...(types.length === 0 ? [] : [`import type { ${types.join(', ')} } from '../../src/types/index.ts';`]),
    ...(shape.types.length === 0 ? [] : ["import { VALUE_TYPES } from '../value-types.ts';"]),
    '',
    `export const check: RuleCheck<${argsType(fn)}, ${tsType(fn.output, '')}> = {`,
    `  rule: ${quote(rule.id)},`,
    `  text: ${quote(rule.text)},`,
    `  operation: ${quote(fn.name)},`,
    `  seed: ${String(settings.seed)},`,
    `  runs: ${String(settings.runs)},`,
    `  input: ${paramsSpec(fn, shape, tree.assumes, '  ')},`,
    `  output: ${valueSpec(fn.output, shape, {})},`,
    `  property: ${propertySpec(tree, fn)},`,
    `  examples: ${examplesText(examples)},`,
    ...(shape.types.length === 0 ? [] : ['  types: VALUE_TYPES,']),
    `  call: ${callArrow(fn)},`,
    '};',
    '',
  ].join('\n');
}

/**
 * `test/calls.ts`: every function of a library as scenarios call it through the World, with the
 * types of its arguments and result, so a call with the wrong arguments is caught as a broken test.
 */
export function callsFile(shape: Shape): string {
  const types = typeImports(shape.functions.flatMap((f) => [...f.params.map((p) => p.type), f.output]));
  const entries = shape.functions.flatMap((f) => [
    `const call_${f.name}: FunctionCall<${argsType(f)}, ${tsType(f.output, '')}> = {`,
    `  name: ${quote(f.name)},`,
    `  params: [${f.params.map((p) => quote(p.name)).join(', ')}],`,
    `  input: ${paramsSpec(f, shape, [], '  ')},`,
    `  output: ${valueSpec(f.output, shape, {})},`,
    ...(shape.types.length === 0 ? [] : ['  types: VALUE_TYPES,']),
    `  call: ${callArrow(f)},`,
    '};',
    '',
  ]);
  return [
    header('the shape file'),
    "import type { FunctionCall } from '@pickle/runtime';",
    ...(types.length === 0 ? [] : [`import type { ${types.join(', ')} } from '../src/types/index.ts';`]),
    ...shape.functions.map((f) => `import { ${f.name} } from '../src/logic/${kebabCase(f.name)}.ts';`),
    ...(shape.types.length === 0 ? [] : ["import { VALUE_TYPES } from './value-types.ts';"]),
    '',
    ...entries,
    '/** Every function of the library, as scenarios call them. */',
    `export const calls: readonly FunctionCall[] = [${shape.functions.map((f) => `call_${f.name}`).join(', ')}];`,
    '',
  ].join('\n');
}
