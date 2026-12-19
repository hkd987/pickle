// The fields a validation schema or a DTO class names.
import ts from 'typescript';
import type { Names } from './types.ts';
import { ADDING, MAPPED, OBJECT_SCHEMAS, SAME_FIELDS, keysOf, propertyName, propertyOf, textsOf, unwrap } from './syntax.ts';

/**
 * The fields a validation schema declares, when the files read write it: zod's, valibot's and yup's
 * object({...}), TypeBox's Type.Object({...}), Joi's object({...}) and .keys({...}), a JSON schema's
 * properties, with extend, pick and omit applied. A name is followed to the value it is declared
 * with, in its file or the file it is imported from. Undefined when it is not such a schema.
 */
export function schemaFields(node: ts.Expression | undefined, file: string, names: Names, depth = 0): readonly string[] | undefined {
  if (node === undefined || depth > 8) {
    return undefined;
  }
  const at = unwrap(node);
  if (ts.isIdentifier(at)) {
    const named = names.valueOf(file, at.text);
    return named === undefined ? undefined : schemaFields(named.value, named.file, names, depth + 1);
  }
  if (ts.isObjectLiteralExpression(at)) {
    const properties = propertyOf(at, 'properties');
    return properties !== undefined && ts.isObjectLiteralExpression(properties) ? keysOf(properties) : undefined;
  }
  if (!ts.isCallExpression(at) || !ts.isPropertyAccessExpression(at.expression)) {
    return undefined;
  }
  const name = at.expression.name.text;
  const [first] = at.arguments;
  const callee = at.expression;
  const inner = (): readonly string[] | undefined => schemaFields(callee.expression, file, names, depth + 1);
  const object = first === undefined ? undefined : unwrap(first);
  const given = object !== undefined && ts.isObjectLiteralExpression(object) ? keysOf(object) : undefined;
  if (OBJECT_SCHEMAS.has(name)) {
    return given ?? (at.arguments.length === 0 ? [] : schemaFields(first, file, names, depth + 1));
  }
  if (ADDING.has(name) || name === 'merge') {
    const base = inner();
    const added = given ?? schemaFields(first, file, names, depth + 1);
    return base === undefined ? undefined : [...new Set([...base, ...(added ?? [])])];
  }
  if (name === 'pick' || name === 'omit') {
    const base = inner();
    const named = new Set(given ?? textsOf(first));
    return base?.filter((field) => named.has(field) === (name === 'pick'));
  }
  return SAME_FIELDS.has(name) ? inner() : undefined;
}

/** The fields of a class, its own and those of the classes it extends, NestJS's mapped types and nestjs-zod's createZodDto included. */
export function classFields(name: string, names: Names, depth = 0): readonly string[] {
  const found = names.classes.get(name);
  if (found === undefined || depth > 8) {
    return [];
  }
  const declared = found.node;
  const own = declared.members.flatMap((member) => {
    const field = ts.isPropertyDeclaration(member) ? propertyName(member.name) : undefined;
    return field === undefined ? [] : [field];
  });
  const base = declared.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  return [...new Set([...(base === undefined ? [] : mappedFields(base, found.file, names, depth + 1)), ...own])];
}

/**
 * The fields a class's base gives: a class, PartialType(A), PickType(A, [...]), OmitType(A, [...])
 * or IntersectionType(A, B), or createZodDto(schema).
 */
export function mappedFields(node: ts.Expression, file: string, names: Names, depth: number): readonly string[] {
  if (ts.isIdentifier(node)) {
    return classFields(node.text, names, depth);
  }
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) {
    return [];
  }
  const [first, second] = node.arguments;
  if (node.expression.text === 'createZodDto') {
    const object = first === undefined ? undefined : unwrap(first);
    return (object !== undefined && ts.isObjectLiteralExpression(object) ? keysOf(object) : schemaFields(first, file, names, depth + 1)) ?? [];
  }
  if (!MAPPED.has(node.expression.text)) {
    return [];
  }
  const base = first === undefined ? [] : mappedFields(first, file, names, depth);
  switch (node.expression.text) {
    case 'PickType':
      return base.filter((field) => textsOf(second).includes(field));
    case 'OmitType':
      return base.filter((field) => !textsOf(second).includes(field));
    case 'IntersectionType':
      return [...new Set(node.arguments.flatMap((argument) => mappedFields(argument, file, names, depth)))];
    default:
      return base;
  }
}
