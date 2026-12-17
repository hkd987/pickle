import type { Entity, Operation, Shape } from '../self/index.ts';
import { camelCase, collectionPath, kebabCase, pascalCase } from '../self/index.ts';
import { outputFields } from '../ruletree.ts';
import {
  entityParam,
  header,
  inputType,
  machineOf,
  quote,
  tableName,
  transitionsConst,
  valuesConst,
} from './common.ts';

function policy(access: Entity['access']): string {
  return access === 'public' ? "{ access: 'public', reason: 'declared public in the shape file' }" : "{ access: 'authenticated' }";
}

/** The statements that call an operation's logic with its checks, inside a transaction for entity operations. */
function operationCall(shape: Shape, o: Operation, entityVar: string | undefined): string[] {
  const t = pascalCase(o.name);
  const entity = o.on === undefined ? undefined : shape.entities.find((e) => e.name === o.on);
  const inputFields = [...(entity === undefined ? [] : [`${entityParam(entity.name)}: ${camelCase(entity.name)}Fields(${entityVar ?? ''})`]), ...o.input.map((f) => `${f.name}: request.${f.name}`)];
  const lines = [
    `const input: ${inputType(o)} = { ${inputFields.join(', ')} };`,
    `const unmet = unmet${t}Assumptions(input);`,
    'if (unmet.length > 0) {',
    '  return preconditionFailed(unmet);',
    '}',
    `const output = ${o.name}(input);`,
    `const broken = broken${t}Invariants(input, output);`,
    'if (broken.length > 0) {',
    `  ports.logger.error('invariant-broken', { operation: ${quote(o.name)}, broken });`,
    '  return internalError();',
    '}',
  ];
  return lines;
}

function entityRoutesFile(shape: Shape, e: Entity): string {
  const T = pascalCase(e.name);
  const param = entityParam(e.name);
  const base = `/${collectionPath(e.name)}`;
  const ops = shape.operations.filter((o) => o.on === e.name);
  const machineFields = e.fields.filter((f) => f.type.kind === 'machine');
  const loadLines = (what: string): string[] => [
    'const row = await tx.get(TABLE, id);',
    'if (row === undefined) {',
    `  return notFound(\`No ${what} has id \${id}.\`);`,
    '}',
    `const ${param} = decode${T}Row(row, problems);`,
    `if (${param} === undefined) {`,
    `  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });`,
    '  return internalError();',
    '}',
  ];
  const routes: string[] = [];
  routes.push(
    `{
  method: 'POST',
  path: '${base}',
  policy: ${policy(e.access)},
  handle: async (request) => {
    const problems: string[] = [];
    const fields = decode${T}Create(request.body, problems);
    if (fields === undefined) {
      return invalid(problems);
    }
    const id = await ports.store.insert(TABLE, ${param}Row(fields));
    return reply(201, { ...fields, id });
  },
}`,
    `{
  method: 'GET',
  path: '${base}',
  policy: ${policy(e.access)},
  handle: async () => {
    const problems: string[] = [];
    const rows = await ports.store.list(TABLE, LIST_LIMIT);
    const items = rows.flatMap((row) => {
      const record = decode${T}Row(row, problems);
      return record === undefined ? [] : [record];
    });
    if (problems.length > 0) {
      ports.logger.error('stored-record-invalid', { table: TABLE, problems });
      return internalError();
    }
    return reply(200, { items });
  },
}`,
    `{
  method: 'GET',
  path: '${base}/:id',
  policy: ${policy(e.access)},
  handle: async (request) => {
    const problems: string[] = [];
    const id = readId(request.params, problems);
    if (id === undefined) {
      return invalid(problems);
    }
    const tx = ports.store;
${loadLines(e.name.toLowerCase()).map((l) => `    ${l}`).join('\n')}
    return reply(200, ${param});
  },
}`,
  );
  for (const f of machineFields) {
    const machine = machineOf(shape, f.type);
    if (machine === undefined) {
      continue;
    }
    routes.push(`{
  method: 'POST',
  path: '${base}/:id/${kebabCase(f.name)}',
  policy: ${policy(e.access)},
  handle: async (request) => {
    const problems: string[] = [];
    const id = readId(request.params, problems);
    const body = readObject(request.body, problems);
    onlyKeys(body, ['to'], problems);
    const to = readEnum(body, 'to', ${valuesConst(machine.name)}, problems);
    if (id === undefined || to === undefined || problems.length > 0) {
      return invalid(problems);
    }
    return ports.store.transaction(async (tx) => {
${loadLines(e.name.toLowerCase()).map((l) => `      ${l}`).join('\n')}
      if (!canTransition(${transitionsConst(machine.name)}, ${param}.${f.name}, to)) {
        return transitionNotAllowed('${f.name}', ${param}.${f.name}, to);
      }
      const updated: ${T} = { ...${param}, ${f.name}: to };
      await tx.update(TABLE, id, ${param}Row(updated));
      return reply(200, updated);
    });
  },
}`);
  }
  for (const o of ops) {
    const changedMachines = o.changes
      .map((name) => e.fields.find((f) => f.name === name))
      .flatMap((f) => (f === undefined ? [] : [{ f, m: machineOf(shape, f.type) }]))
      .flatMap(({ f, m }) => (m === undefined ? [] : [{ f, m }]));
    const transitionChecks = changedMachines.flatMap(({ f, m }) => [
      `if (output.${f.name} !== ${param}.${f.name} && !canTransition(${transitionsConst(m.name)}, ${param}.${f.name}, output.${f.name})) {`,
      `  return transitionNotAllowed('${f.name}', ${param}.${f.name}, output.${f.name});`,
      '}',
    ]);
    const extra = o.output.map((f) => `${f.name}: output.${f.name}`);
    routes.push(`{
  method: 'POST',
  path: '${base}/:id/${kebabCase(o.name)}',
  policy: ${policy(o.access)},
  handle: async (raw) => {
    const problems: string[] = [];
    const id = readId(raw.params, problems);
    const request = decode${pascalCase(o.name)}Request(raw.body, problems);
    if (id === undefined || request === undefined) {
      return invalid(problems);
    }
    return ports.store.transaction(async (tx) => {
${loadLines(e.name.toLowerCase()).map((l) => `      ${l}`).join('\n')}
${operationCall(shape, o, param).map((l) => `      ${l}`).join('\n')}
${transitionChecks.map((l) => `      ${l}`).join('\n')}
      const updated: ${T} = { ...${param}${o.changes.map((c) => `, ${c}: output.${c}`).join('')} };
      await tx.update(TABLE, id, ${param}Row(updated));
      return reply(200, { ${param}: updated${extra.map((x) => `, ${x}`).join('')} });
    });
  },
}`);
  }
  const body = routes.map((r) => r.split('\n').map((l) => `    ${l}`).join('\n')).join(',\n');
  const usesTransitions = machineFields.length > 0 || ops.some((o) => o.changes.some((c) => e.fields.find((f) => f.name === c)?.type.kind === 'machine'));
  const runtime = ['internalError', 'invalid', 'notFound', 'readId', 'reply', ...(machineFields.length > 0 ? ['onlyKeys', 'readEnum', 'readObject'] : []), ...(usesTransitions ? ['canTransition', 'transitionNotAllowed'] : []), ...(ops.length > 0 ? ['preconditionFailed'] : [])].sort();
  const codecNames = [`decode${T}Create`, `decode${T}Row`, `${param}Fields`, `${param}Row`, ...ops.flatMap((o) => [`decode${pascalCase(o.name)}Request`, `unmet${pascalCase(o.name)}Assumptions`, `broken${pascalCase(o.name)}Invariants`])];
  const usedCodec = codecNames.filter((n) => new RegExp(`\\b${n}\\b`, 'u').test(body)).sort();
  const typeNames = [T, ...ops.map((o) => inputType(o))].filter((n) => new RegExp(`\\b${n}\\b`, 'u').test(body));
  const valueNames = machineFields.flatMap((f) => (f.type.kind === 'machine' ? [valuesConst(f.type.machine), transitionsConst(f.type.machine)] : []));
  const opTransitions = ops.flatMap((o) => o.changes.flatMap((c) => {
    const f = e.fields.find((x) => x.name === c);
    return f?.type.kind === 'machine' ? [transitionsConst(f.type.machine)] : [];
  }));
  const values = [...new Set([...valueNames, ...opTransitions])].filter((n) => body.includes(n)).sort();
  return [
    header('the shape file'),
    "import type { Ports, Route } from '@pickle/runtime';",
    `import { ${runtime.join(', ')} } from '@pickle/runtime';`,
    ...ops.map((o) => `import { ${o.name} } from '../logic/${kebabCase(o.name)}.ts';`),
    ...(typeNames.length > 0 ? [`import type { ${typeNames.join(', ')} } from '../types/index.ts';`] : []),
    ...(values.length > 0 ? [`import { ${values.join(', ')} } from '../types/index.ts';`] : []),
    `import { ${usedCodec.join(', ')} } from './codec.ts';`,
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

function operationsFile(shape: Shape): string {
  const ops = shape.operations.filter((o) => o.on === undefined);
  const handlers = ops.map((o) => {
    const extra = outputFields(shape, o).map((f) => `${f.name}: output.${f.name}`);
    return `/** ${o.name}: ${o.input.map((f) => f.name).join(', ') || 'no input'} to ${outputFields(shape, o).map((f) => f.name).join(', ')}. */
function ${o.name}Handler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
  return (raw) => {
    const problems: string[] = [];
    const request = decode${pascalCase(o.name)}Request(raw.body, problems);
    if (request === undefined) {
      return Promise.resolve(invalid(problems));
    }
${operationCall(shape, o, undefined).map((l) => `    ${l}`).join('\n').replace(/return (preconditionFailed\(unmet\)|internalError\(\));/gu, 'return Promise.resolve($1);')}
    return Promise.resolve(reply(200, { ${extra.join(', ')} }));
  };
}`;
  });
  const routes = ops.map(
    (o) => `    { method: 'POST', path: '/operations/${kebabCase(o.name)}', policy: ${policy(o.access)}, handle: ${o.name}Handler(ports) },`,
  );
  const commands = ops.map(
    (o) => `    { name: '${kebabCase(o.name)}', summary: ${quote(`${o.name}: ${o.input.map((f) => f.name).join(', ') || 'no input'}`)}, run: (input) => ${o.name}Handler(ports)({ params: {}, body: input, principal: undefined }) },`,
  );
  const codec = ops.flatMap((o) => [`decode${pascalCase(o.name)}Request`, `unmet${pascalCase(o.name)}Assumptions`, `broken${pascalCase(o.name)}Invariants`]).sort();
  return [
    header('the shape file'),
    ...(ops.length > 0
      ? [
          "import type { Command, Ports, Reply, Route, RouteRequest } from '@pickle/runtime';",
          "import { internalError, invalid, preconditionFailed, reply } from '@pickle/runtime';",
          ...ops.map((o) => `import { ${o.name} } from '../logic/${kebabCase(o.name)}.ts';`),
          `import type { ${ops.map((o) => inputType(o)).join(', ')} } from '../types/index.ts';`,
          `import { ${codec.join(', ')} } from './codec.ts';`,
        ]
      : ["import type { Command, Ports, Route } from '@pickle/runtime';"]),
    '',
    ...handlers.flatMap((h) => [h, '']),
    `export function operationRoutes(${ops.length > 0 ? 'ports' : '_ports'}: Ports): readonly Route[] {`,
    '  return [',
    ...routes,
    '  ];',
    '}',
    '',
    `export function operationCommands(${ops.length > 0 ? 'ports' : '_ports'}: Ports): readonly Command[] {`,
    '  return [',
    ...commands,
    '  ];',
    '}',
    '',
  ].join('\n');
}

/** Every file under `src/http/` except the codec. */
export function routeFiles(shape: Shape): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const e of shape.entities) {
    files.set(`src/http/${kebabCase(e.name)}.ts`, entityRoutesFile(shape, e));
  }
  files.set('src/http/operations.ts', operationsFile(shape));
  files.set(
    'src/http/routes.ts',
    [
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
    ].join('\n'),
  );
  return files;
}

