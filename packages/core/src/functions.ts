import type { AppKind } from './config.ts';
import type { Fn, Json, Param, Problem, Shape, TypeScope } from './self/index.ts';
import { checkForm, checkName, isKeyword, isObject, readValueType } from './self/index.ts';
import { isStringArray } from './lists.ts';
import { entries, problem } from './shape-types.ts';

/** Functions in the shape file: pure units of a library, with positional parameters. */

/**
 * Names a library's generated files define next to its functions: the exports of each check file, of
 * the calls file and of the types module. A function with one of these names would collide with them.
 */
const LIBRARY_NAMES = ['check', 'calls', 'ok', 'err', 'isObject', 'isJsonArray'];

export function readFunction(name: string, value: Json, scope: TypeScope, problems: Problem[]): Fn | undefined {
  const where = `functions.${name}`;
  problems.push(...checkName(`Function ${name}`, name, 'camel'));
  if (LIBRARY_NAMES.includes(name)) {
    problems.push(problem('reserved-name', `Function "${name}" has a name the generated library uses itself; choose another name.`));
  }
  if (!isObject(value)) {
    problems.push(problem('bad-function', `${where} must give its input and output.`));
    return undefined;
  }
  const extra = Object.keys(value).filter((k) => !['input', 'output', 'uses', 'internal'].includes(k));
  if (extra.length > 0) {
    problems.push(problem('unknown-key', `${where} has unknown keys: ${extra.join(', ')}.`));
  }
  const inputValue = value['input'];
  if (inputValue !== undefined && !isObject(inputValue)) {
    problems.push(problem('bad-fields', `${where}.input must map parameter names to types, in order.`));
  }
  const params: Param[] = [];
  for (const [param, typeValue] of entries(inputValue)) {
    // A parameter is only ever a parameter name, so only JavaScript's keywords are ruled out.
    const formProblems = checkForm(`Parameter ${where}.${param}`, param, 'camel');
    problems.push(...formProblems);
    if (formProblems.length === 0 && isKeyword(param)) {
      problems.push(problem('reserved-name', `Parameter ${where}.${param} is a JavaScript keyword; choose another name.`));
    }
    const type = readValueType(`${where}.input.${param}`, typeValue, scope);
    if (type.ok) {
      params.push({ name: param, type: type.value });
    } else {
      problems.push(...type.error);
    }
  }
  const outputValue = value['output'];
  if (outputValue === undefined) {
    problems.push(problem('no-output', `${where} must declare its output type.`));
    return undefined;
  }
  const outputRead = readValueType(`${where}.output`, outputValue, scope);
  if (!outputRead.ok) {
    problems.push(...outputRead.error);
  }
  const output = outputRead.ok ? outputRead.value : undefined;
  const usesValue = value['uses'] ?? [];
  if (!isStringArray(usesValue)) {
    problems.push(problem('bad-uses', `${where}.uses must list other functions by name.`));
  }
  const internal = value['internal'] ?? false;
  if (typeof internal !== 'boolean') {
    problems.push(problem('bad-internal', `${where}.internal must be true or false.`));
  }
  if (output === undefined) {
    return undefined;
  }
  return { kind: 'function', name, params, output, uses: isStringArray(usesValue) ? [...usesValue] : [], internal: internal === true };
}

/** Each function may use only other declared functions, each once. */
export function checkUses(functions: readonly Fn[], problems: Problem[]): void {
  const names = new Set(functions.map((f) => f.name));
  for (const f of functions) {
    for (const [i, used] of f.uses.entries()) {
      if (used === f.name) {
        problems.push(problem('uses-itself', `functions.${f.name}.uses names the function itself; it may call itself without that.`));
      } else if (!names.has(used)) {
        problems.push(problem('unknown-function', `functions.${f.name}.uses names "${used}", which is not a declared function.`));
      } else if (f.uses.indexOf(used) !== i) {
        problems.push(problem('duplicate-use', `functions.${f.name}.uses lists "${used}" twice.`));
      }
    }
    // A parameter with the name of a function the body calls would hide that function.
    for (const p of f.params.filter((x) => x.name === f.name || f.uses.includes(x.name))) {
      problems.push(problem('name-clash', `Parameter functions.${f.name}.${p.name} has the name of a function it calls; choose another name.`));
    }
  }
}

/** What the shape may declare for the kind of app the project builds. */
export function kindProblems(shape: Shape, kind: AppKind): readonly Problem[] {
  if (kind === 'library') {
    return [
      ...(shape.entities.length > 0 || shape.operations.length > 0
        ? [problem('not-a-library', 'A library has functions, types and machines only; entities and operations belong to a service. Set "kind": "service" in pickle.json, or remove them.')]
        : []),
      ...(shape.functions.length === 0 ? [problem('empty-library', 'A library needs at least one function under "functions".')] : []),
    ];
  }
  return [
    ...(shape.functions.length > 0
      ? [problem('functions-in-service', 'Functions are built into libraries for now. Set "kind": "library" in pickle.json, or remove "functions".')]
      : []),
    ...(shape.types.length > 0 ? [problem('types-in-service', 'Declared types are used by functions, which are built into libraries for now. Set "kind": "library" in pickle.json, or remove "types".')] : []),
  ];
}
