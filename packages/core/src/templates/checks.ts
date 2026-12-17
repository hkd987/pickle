import type { Assumption, Field, Fn, Json, Operation, RecordField, RuleTree, Shape, SpecRule, TypeDecl, ValueType } from '../self/index.ts';
import { canonicalJson, kebabCase } from '../self/index.ts';
import { idempotentParam, outputFields, restate } from '../ruletree.ts';
import { argsType, entityParam, header, inputType, outputType, quote, spreadCall, tsType, typeImports } from './common.ts';

/** Default ranges for generated numbers, so arithmetic stays far from the edge of safe integers. */
export const MONEY_RANGE = { min: -1_000_000_000, max: 1_000_000_000 } as const;
export const INT_RANGE = { min: -1_000_000, max: 1_000_000 } as const;

/** A declared type is named, not spelled out: types may contain themselves. See `valueTypesFile`. */
function namedSpec(name: string, shape: Shape): string {
  return shape.types.some((t) => t.name === name) ? `{ kind: 'ref', name: ${quote(name)} }` : "{ kind: 'json' }";
}

/** An object's spec; a record that a union names as a variant also carries its `kind`. */
function recordSpec(fields: readonly RecordField[], shape: Shape, tag?: string): string {
  const optional = fields.filter((f) => f.optional).map((f) => quote(f.name));
  const entries = [...(tag === undefined ? [] : [`kind: { kind: 'enum', values: [${quote(tag)}] }`]), ...fields.map((f) => `${f.name}: ${valueSpec(f.type, shape, undefined)}`)].join(', ');
  return `{ kind: 'object', fields: {${entries.length === 0 ? '' : ` ${entries} `}}${optional.length === 0 ? '' : `, optional: [${optional.join(', ')}]`} }`;
}

function declSpec(t: TypeDecl, shape: Shape): string {
  switch (t.kind) {
    case 'enum':
      return `{ kind: 'enum', values: [${t.values.map(quote).join(', ')}] }`;
    case 'record':
      return recordSpec(t.fields, shape, t.tag);
    case 'union':
      return `{ kind: 'union', variants: { ${t.variants.map((v) => `${quote(v.name)}: ${recordSpec(v.fields, shape)}`).join(', ')} } }`;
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

function valueSpec(type: ValueType, shape: Shape, bounds: { readonly min?: number; readonly max?: number } | undefined): string {
  switch (type.kind) {
    case 'machine': {
      const m = shape.machines.find((x) => x.name === type.machine);
      return `{ kind: 'enum', values: [${(m?.states ?? []).map(quote).join(', ')}] }`;
    }
    case 'list':
      return `{ kind: 'list', of: ${valueSpec(type.of, shape, undefined)} }`;
    case 'json':
      return "{ kind: 'json' }";
    case 'named':
      return namedSpec(type.name, shape);
    case 'result':
      return `{ kind: 'result', value: ${valueSpec(type.value, shape, undefined)}, error: ${valueSpec(type.error, shape, undefined)} }`;
    case 'scalar':
      switch (type.scalar) {
        case 'money':
        case 'int': {
          const range = type.scalar === 'money' ? MONEY_RANGE : INT_RANGE;
          const min = Math.max(bounds?.min ?? range.min, range.min);
          const max = Math.min(bounds?.max ?? range.max, range.max);
          return `{ kind: '${type.scalar}', min: ${min}, max: ${max} }`;
        }
        case 'text':
          return "{ kind: 'text' }";
        case 'bool':
          return "{ kind: 'bool' }";
      }
  }
}

function merge(assumes: readonly Assumption[], path: string): { min?: number; max?: number } | undefined {
  const mine = assumes.filter((a) => a.on === path);
  if (mine.length === 0) {
    return undefined;
  }
  const mins = mine.flatMap((a) => (a.min === undefined ? [] : [a.min]));
  const maxs = mine.flatMap((a) => (a.max === undefined ? [] : [a.max]));
  return { ...(mins.length > 0 ? { min: Math.max(...mins) } : {}), ...(maxs.length > 0 ? { max: Math.min(...maxs) } : {}) };
}

function objectSpec(fields: readonly Field[], prefix: string, shape: Shape, assumes: readonly Assumption[], pad: string): string {
  const inner = fields.map((f) => `${pad}  ${f.name}: ${valueSpec(f.type, shape, merge(assumes, `${prefix}.${f.name}`))},`);
  return `{ kind: 'object', fields: {\n${inner.join('\n')}\n${pad}} }`;
}

function inputSpec(shape: Shape, o: Operation, assumes: readonly Assumption[]): string {
  const entity = o.on === undefined ? undefined : shape.entities.find((e) => e.name === o.on);
  const parts: string[] = [];
  if (entity !== undefined) {
    parts.push(`    ${entityParam(entity.name)}: ${objectSpec(entity.fields, `input.${entityParam(entity.name)}`, shape, assumes, '    ')},`);
  }
  for (const f of o.input) {
    parts.push(`    ${f.name}: ${valueSpec(f.type, shape, merge(assumes, `input.${f.name}`))},`);
  }
  return `{ kind: 'object', fields: {\n${parts.join('\n')}\n  } }`;
}

function paramsSpec(fn: Fn, shape: Shape, assumes: readonly Assumption[], pad: string): string {
  if (fn.params.length === 0) {
    return "{ kind: 'object', fields: {} }";
  }
  const inner = fn.params.map((p) => `${pad}  ${p.name}: ${valueSpec(p.type, shape, merge(assumes, `input.${p.name}`))},`);
  return `{ kind: 'object', fields: {\n${inner.join('\n')}\n${pad}} }`;
}

function pathRef(path: string): string {
  return `[${path.split('.').map(quote).join(', ')}]`;
}

function propertySpec(tree: RuleTree, o: Operation | Fn): string {
  const p = tree.pattern;
  if (p === undefined) {
    return "{ kind: 'total' }";
  }
  switch (p.kind) {
    case 'bounds': {
      const b = (x: NonNullable<typeof p.min>): string => (x.kind === 'value' ? `{ value: ${x.value} }` : `{ ref: ${pathRef(x.ref)} }`);
      return `{ kind: 'bounds', on: ${pathRef(p.on)}${p.min === undefined ? '' : `, min: ${b(p.min)}`}${p.max === undefined ? '' : `, max: ${b(p.max)}`} }`;
    }
    case 'monotonic':
      return `{ kind: 'monotonic', in: ${pathRef(p.in)}, on: ${pathRef(p.on)}, direction: '${p.direction}' }`;
    case 'idempotent':
      return o.kind === 'function'
        ? `{ kind: 'idempotent-function', param: ${quote(idempotentParam(o)?.name ?? '')} }`
        : `{ kind: 'idempotent', entity: '${entityParam(o.on ?? '')}', changes: [${o.changes.map(quote).join(', ')}] }`;
    case 'conservation':
      return `{ kind: 'conservation', from: [${p.from.map(pathRef).join(', ')}], to: [${p.to.map(pathRef).join(', ')}] }`;
    case 'total':
      return "{ kind: 'total' }";
  }
}

/** `test/checks/<rule>.check.ts`: the rule's property check, from its rule tree, by template. */
export function checkFile(
  rule: SpecRule,
  tree: RuleTree,
  shape: Shape,
  o: Operation,
  settings: { readonly seed: number; readonly runs: number },
  examples: readonly Json[],
): string {
  const outFields = outputFields(shape, o);
  const out = `{ kind: 'object', fields: {\n${outFields.map((f) => `    ${f.name}: ${valueSpec(f.type, shape, undefined)},`).join('\n')}\n  } }`;
  return [
    `// Generated by pickle from rule "${rule.id}"${rule.pattern === undefined ? '' : ` (@pattern:${rule.pattern})`}. Do not edit: change the rule instead.`,
    `// ${rule.text}`,
    `// Read back: ${restate(tree, shape)}`,
    "import type { RuleCheck } from '@pickle/runtime';",
    `import { ${o.name} } from '../../src/logic/${kebabCase(o.name)}.ts';`,
    `import type { ${inputType(o)}, ${outputType(o)} } from '../../src/types/index.ts';`,
    '',
    `export const check: RuleCheck<${inputType(o)}, ${outputType(o)}> = {`,
    `  rule: ${quote(rule.id)},`,
    `  text: ${quote(rule.text)},`,
    `  operation: ${quote(o.name)},`,
    `  seed: ${settings.seed},`,
    `  runs: ${settings.runs},`,
    `  input: ${inputSpec(shape, o, tree.assumes)},`,
    `  output: ${out},`,
    `  property: ${propertySpec(tree, o)},`,
    `  examples: [${examples.map((e) => `\n    ${canonicalJson(e)},`).join('')}${examples.length > 0 ? '\n  ' : ''}],`,
    `  call: ${o.name},`,
    '};',
    '',
  ].join('\n');
}

/** `test/checks/<rule>.check.ts` for a rule on a function: its property check, by template. */
export function functionCheckFile(
  rule: SpecRule,
  tree: RuleTree,
  shape: Shape,
  fn: Fn,
  settings: { readonly seed: number; readonly runs: number },
  examples: readonly Json[],
): string {
  const types = typeImports([...fn.params.map((p) => p.type), fn.output]);
  return [
    `// Generated by pickle from rule "${rule.id}"${rule.pattern === undefined ? '' : ` (@pattern:${rule.pattern})`}. Do not edit: change the rule instead.`,
    `// ${rule.text}`,
    `// Read back: ${restate(tree, shape)}`,
    "import type { RuleCheck } from '@pickle/runtime';",
    `import { ${fn.name} } from '../../src/logic/${kebabCase(fn.name)}.ts';`,
    ...(types.length === 0 ? [] : [`import type { ${types.join(', ')} } from '../../src/types/index.ts';`]),
    ...(shape.types.length === 0 ? [] : ["import { VALUE_TYPES } from '../value-types.ts';"]),
    '',
    `export const check: RuleCheck<${argsType(fn)}, ${tsType(fn.output)}> = {`,
    `  rule: ${quote(rule.id)},`,
    `  text: ${quote(rule.text)},`,
    `  operation: ${quote(fn.name)},`,
    `  seed: ${settings.seed},`,
    `  runs: ${settings.runs},`,
    `  input: ${paramsSpec(fn, shape, tree.assumes, '  ')},`,
    `  output: ${valueSpec(fn.output, shape, undefined)},`,
    `  property: ${propertySpec(tree, fn)},`,
    `  examples: [${examples.map((e) => `\n    ${canonicalJson(e)},`).join('')}${examples.length > 0 ? '\n  ' : ''}],`,
    ...(shape.types.length === 0 ? [] : ['  types: VALUE_TYPES,']),
    `  call: (input) => ${spreadCall(fn, 'input')},`,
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
  const entries = shape.functions.map((f) => [
    `const call_${f.name}: FunctionCall<${argsType(f)}, ${tsType(f.output)}> = {`,
    `  name: ${quote(f.name)},`,
    `  params: [${f.params.map((p) => quote(p.name)).join(', ')}],`,
    `  input: ${paramsSpec(f, shape, [], '  ')},`,
    `  output: ${valueSpec(f.output, shape, undefined)},`,
    ...(shape.types.length === 0 ? [] : ['  types: VALUE_TYPES,']),
    `  call: (input) => ${spreadCall(f, 'input')},`,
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
    ...entries.flat(),
    '/** Every function of the library, as scenarios call them. */',
    `export const calls: readonly FunctionCall[] = [${shape.functions.map((f) => `call_${f.name}`).join(', ')}];`,
    '',
  ].join('\n');
}
