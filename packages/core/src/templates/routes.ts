import type { Access, Entity, Field, Machine, Operation, Shape } from '../self/index.ts';
import { collectionPath, entityParam, fieldMachine, header, indent, inputType, kebabCase, outputFields, pascalCase, quote, tableName, transitionsConst, valuesConst, wordsIn } from '../self/index.ts';
import { PATHS } from './common.ts';

/** A route's policy, from the access the shape file gives it. */
export function routePolicy(access: Access): string {
  return access === 'public' ? "{ access: 'public', reason: 'declared public in the shape file' }" : "{ access: 'authenticated' }";
}

/** The statements that call an operation's logic between its checks; when promised, its early replies are promises. */
export function checkedCallLines(shape: Shape, o: Operation, promised: boolean): string[] {
  const t = pascalCase(o.name);
  const early = (r: string): string => (promised ? `return Promise.resolve(${r});` : `return ${r};`);
  const entities = shape.entities.filter((e) => e.name === o.on).slice(0, 1);
  const inputFields = [
    ...entities.map((e) => `${entityParam(e.name)}: ${entityParam(e.name)}Fields(${entityParam(e.name)})`),
    ...o.input.map((f) => `${f.name}: request.${f.name}`),
  ];
  return [
    `const input: ${inputType(o.name)} = { ${inputFields.join(', ')} };`,
    `const unmet = unmet${t}Assumptions(input);`,
    'if (unmet.length > 0) {',
    `  ${early('preconditionFailed(unmet)')}`,
    '}',
    `const output = ${o.name}(input);`,
    `const broken = broken${t}Invariants(input, output);`,
    'if (broken.length > 0) {',
    `  ports.logger.error('invariant-broken', { operation: ${quote(o.name)}, broken });`,
    `  ${early('internalError()')}`,
    '}',
  ];
}

/** The statements that load an entity's stored row by id, replying when it is missing or invalid. */
export function loadRowLines(e: Entity): string[] {
  const param = entityParam(e.name);
  return [
    'const row = await tx.get(TABLE, id);',
    'if (row === undefined) {',
    `  return notFound(\`No ${e.name.toLowerCase()} has id \${id}.\`);`,
    '}',
    `const ${param} = decode${pascalCase(e.name)}Row(row, problems);`,
    `if (${param} === undefined) {`,
    "  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });",
    '  return internalError();',
    '}',
  ];
}

/** The route that creates an entity's record. */
export function createRouteCode(e: Entity): string {
  return [
    '{',
    "  method: 'POST',",
    `  path: '/${collectionPath(e.name)}',`,
    `  policy: ${routePolicy(e.access)},`,
    '  handle: async (request) => {',
    '    const problems: string[] = [];',
    `    const fields = decode${pascalCase(e.name)}Create(request.body, problems);`,
    '    if (fields === undefined) {',
    '      return invalid(problems);',
    '    }',
    `    const id = await ports.store.insert(TABLE, ${entityParam(e.name)}Row(fields));`,
    '    return reply(201, { ...fields, id });',
    '  },',
    '}',
  ].join('\n');
}

/** The route that lists an entity's records. */
export function listRouteCode(e: Entity): string {
  return [
    '{',
    "  method: 'GET',",
    `  path: '/${collectionPath(e.name)}',`,
    `  policy: ${routePolicy(e.access)},`,
    '  handle: async () => {',
    '    const problems: string[] = [];',
    '    const rows = await ports.store.list(TABLE, LIST_LIMIT);',
    '    const items = rows.flatMap((row) => {',
    `      const record = decode${pascalCase(e.name)}Row(row, problems);`,
    '      return record === undefined ? [] : [record];',
    '    });',
    '    if (problems.length > 0) {',
    "      ports.logger.error('stored-record-invalid', { table: TABLE, problems });",
    '      return internalError();',
    '    }',
    '    return reply(200, { items });',
    '  },',
    '}',
  ].join('\n');
}

/** The route that reads one of an entity's records. */
export function readRouteCode(e: Entity): string {
  return [
    '{',
    "  method: 'GET',",
    `  path: '/${collectionPath(e.name)}/:id',`,
    `  policy: ${routePolicy(e.access)},`,
    '  handle: async (request) => {',
    '    const problems: string[] = [];',
    '    const id = readId(request.params, problems);',
    '    if (id === undefined) {',
    '      return invalid(problems);',
    '    }',
    '    const tx = ports.store;',
    ...loadRowLines(e).map((l) => `    ${l}`),
    `    return reply(200, ${entityParam(e.name)});`,
    '  },',
    '}',
  ].join('\n');
}

/** The route that moves one of an entity's machine fields to another state. */
export function transitionRouteCode(e: Entity, f: Field, machine: Machine): string {
  const param = entityParam(e.name);
  return [
    '{',
    "  method: 'POST',",
    `  path: '/${collectionPath(e.name)}/:id/${kebabCase(f.name)}',`,
    `  policy: ${routePolicy(e.access)},`,
    '  handle: async (request) => {',
    '    const problems: string[] = [];',
    '    const id = readId(request.params, problems);',
    '    const body = readObject(request.body, problems);',
    "    onlyKeys(body, ['to'], problems);",
    `    const to = readEnum(body, 'to', ${valuesConst(machine.name)}, problems);`,
    '    if (id === undefined || to === undefined || problems.length > 0) {',
    '      return invalid(problems);',
    '    }',
    '    return ports.store.transaction(async (tx) => {',
    ...loadRowLines(e).map((l) => `      ${l}`),
    `      if (!canTransition(${transitionsConst(machine.name)}, ${param}.${f.name}, to)) {`,
    `        return transitionNotAllowed('${f.name}', ${param}.${f.name}, to);`,
    '      }',
    `      const updated: ${pascalCase(e.name)} = { ...${param}, ${f.name}: to };`,
    `      await tx.update(TABLE, id, ${param}Row(updated));`,
    '      return reply(200, updated);',
    '    });',
    '  },',
    '}',
  ].join('\n');
}

/** The route that runs an operation on one of an entity's records. */
export function entityOperationRouteCode(shape: Shape, e: Entity, o: Operation): string {
  const param = entityParam(e.name);
  const changed = o.changes.flatMap((name) => e.fields.filter((f) => f.name === name).slice(0, 1));
  const transitionChecks = changed.flatMap((f) => fieldMachine(shape, f.type).flatMap((m) => [
    `if (output.${f.name} !== ${param}.${f.name} && !canTransition(${transitionsConst(m.name)}, ${param}.${f.name}, output.${f.name})) {`,
    `  return transitionNotAllowed('${f.name}', ${param}.${f.name}, output.${f.name});`,
    '}',
  ]));
  return [
    '{',
    "  method: 'POST',",
    `  path: '/${collectionPath(e.name)}/:id/${kebabCase(o.name)}',`,
    `  policy: ${routePolicy(o.access)},`,
    '  handle: async (raw) => {',
    '    const problems: string[] = [];',
    '    const id = readId(raw.params, problems);',
    `    const request = decode${pascalCase(o.name)}Request(raw.body, problems);`,
    '    if (id === undefined || request === undefined) {',
    '      return invalid(problems);',
    '    }',
    '    return ports.store.transaction(async (tx) => {',
    ...[...loadRowLines(e), ...checkedCallLines(shape, o, false), ...transitionChecks].map((l) => `      ${l}`),
    `      const updated: ${pascalCase(e.name)} = { ...${param}${o.changes.map((c) => `, ${c}: output.${c}`).join('')} };`,
    `      await tx.update(TABLE, id, ${param}Row(updated));`,
    `      return reply(200, { ${param}: updated${o.output.map((f) => `, ${f.name}: output.${f.name}`).join('')} });`,
    '    });',
    '  },',
    '}',
  ].join('\n');
}

/** An entity's routes file: its record routes, a route per machine field, and a route per operation on it. */
export function entityRoutesFile(shape: Shape, e: Entity): string {
  const T = pascalCase(e.name);
  const param = entityParam(e.name);
  const ops = shape.operations.filter((o) => o.on === e.name);
  const machineFields = e.fields.filter((f) => f.type.kind === 'machine');
  const routes = [
    createRouteCode(e),
    listRouteCode(e),
    readRouteCode(e),
    ...machineFields.flatMap((f) => fieldMachine(shape, f.type).map((m) => transitionRouteCode(e, f, m))),
    ...ops.map((o) => entityOperationRouteCode(shape, e, o)),
  ];
  const body = routes.map((r) => indent(r, '    ')).join(',\n');
  const hasMachines = machineFields.length > 0;
  const runtime = [
    ...(hasMachines ? ['canTransition'] : []),
    'internalError',
    'invalid',
    'notFound',
    ...(hasMachines ? ['onlyKeys'] : []),
    ...(ops.length > 0 ? ['preconditionFailed'] : []),
    ...(hasMachines ? ['readEnum'] : []),
    'readId',
    ...(hasMachines ? ['readObject'] : []),
    'reply',
    ...(hasMachines ? ['transitionNotAllowed'] : []),
  ];
  const codec = wordsIn([`decode${T}Create`, `decode${T}Row`, `${param}Fields`, `${param}Row`, ...ops.flatMap((o) => [`decode${pascalCase(o.name)}Request`, `unmet${pascalCase(o.name)}Assumptions`, `broken${pascalCase(o.name)}Invariants`])], body);
  const typeNames = wordsIn([T, ...ops.map((o) => inputType(o.name))], body);
  const values = wordsIn([...new Set(machineFields.flatMap((f) => (f.type.kind === 'machine' ? [valuesConst(f.type.machine), transitionsConst(f.type.machine)] : [])))], body);
  return [
    header('the shape file'),
    "import type { Ports, Route } from '@pickle/runtime';",
    `import { ${runtime.join(', ')} } from '@pickle/runtime';`,
    ...ops.map((o) => `import { ${o.name} } from '../logic/${kebabCase(o.name)}.ts';`),
    ...(typeNames.length > 0 ? [`import type { ${typeNames.join(', ')} } from '../types/index.ts';`] : []),
    ...(values.length > 0 ? [`import { ${[...values].sort().join(', ')} } from '../types/index.ts';`] : []),
    `import { ${[...codec].sort().join(', ')} } from './codec.ts';`,
    '',
    `const TABLE = '${tableName(e.name)}';`,
    'const LIST_LIMIT = 100;',
    '',
    `export function ${param}Routes(ports: Ports): readonly Route[] {`,
    '  return [',
    `${body},`,
    '  ];',
    '}',
    '',
  ].join('\n');
}

/** An operation's handler, which no entity's record is loaded for. */
export function operationHandlerCode(shape: Shape, o: Operation): string {
  const inputs = o.input.map((f) => f.name).join(', ') || 'no input';
  const outputs = outputFields(shape, o);
  return [
    `/** ${o.name}: ${inputs} to ${outputs.map((f) => f.name).join(', ')}. */`,
    `function ${o.name}Handler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {`,
    '  return (raw) => {',
    '    const problems: string[] = [];',
    `    const request = decode${pascalCase(o.name)}Request(raw.body, problems);`,
    '    if (request === undefined) {',
    '      return Promise.resolve(invalid(problems));',
    '    }',
    ...checkedCallLines(shape, o, true).map((l) => `    ${l}`),
    `    return Promise.resolve(reply(200, { ${outputs.map((f) => `${f.name}: output.${f.name}`).join(', ')} }));`,
    '  };',
    '}',
  ].join('\n');
}

/** The routes and commands of the operations that are on no entity. */
export function operationsFile(shape: Shape): string {
  const ops = shape.operations.filter((o) => o.on === undefined);
  const ports = ops.length > 0 ? 'ports' : '_ports';
  const codec = ops.flatMap((o) => [`decode${pascalCase(o.name)}Request`, `unmet${pascalCase(o.name)}Assumptions`, `broken${pascalCase(o.name)}Invariants`]);
  return [
    header('the shape file'),
    ...(ops.length > 0
      ? [
          "import type { Command, Ports, Reply, Route, RouteRequest } from '@pickle/runtime';",
          "import { internalError, invalid, preconditionFailed, reply } from '@pickle/runtime';",
          ...ops.map((o) => `import { ${o.name} } from '../logic/${kebabCase(o.name)}.ts';`),
          `import type { ${ops.map((o) => inputType(o.name)).join(', ')} } from '../types/index.ts';`,
          `import { ${codec.sort().join(', ')} } from './codec.ts';`,
        ]
      : ["import type { Command, Ports, Route } from '@pickle/runtime';"]),
    '',
    ...ops.flatMap((o) => [operationHandlerCode(shape, o), '']),
    `export function operationRoutes(${ports}: Ports): readonly Route[] {`,
    '  return [',
    ...ops.map((o) => `    { method: 'POST', path: '/operations/${kebabCase(o.name)}', policy: ${routePolicy(o.access)}, handle: ${o.name}Handler(ports) },`),
    '  ];',
    '}',
    '',
    `export function operationCommands(${ports}: Ports): readonly Command[] {`,
    '  return [',
    ...ops.map((o) => `    { name: '${kebabCase(o.name)}', summary: ${quote(`${o.name}: ${o.input.map((f) => f.name).join(', ') || 'no input'}`)}, run: (input) => ${o.name}Handler(ports)({ params: {}, body: input, principal: undefined }) },`),
    '  ];',
    '}',
    '',
  ].join('\n');
}

/** The module that gathers every route and command. */
export function routesFile(shape: Shape): string {
  return [
    header('the shape file'),
    "import type { Command, Ports, Route } from '@pickle/runtime';",
    ...shape.entities.map((e) => `import { ${entityParam(e.name)}Routes } from './${kebabCase(e.name)}.ts';`),
    "import { operationCommands, operationRoutes } from './operations.ts';",
    '',
    'export function routes(ports: Ports): readonly Route[] {',
    `  return [${[...shape.entities.map((e) => `...${entityParam(e.name)}Routes(ports)`), '...operationRoutes(ports)'].join(', ')}];`,
    '}',
    '',
    'export function commands(ports: Ports): readonly Command[] {',
    '  return operationCommands(ports);',
    '}',
    '',
  ].join('\n');
}

/** Every file under `src/http/` except the codec. */
export function routeFiles(shape: Shape): ReadonlyMap<string, string> {
  return new Map([
    ...shape.entities.map((e): [string, string] => [PATHS.entityRoutes(e.name), entityRoutesFile(shape, e)]),
    [PATHS.operationRoutes, operationsFile(shape)],
    [PATHS.routes, routesFile(shape)],
  ]);
}
