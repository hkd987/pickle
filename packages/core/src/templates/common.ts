import { featureSlug, kebabCase } from '../self/index.ts';

/** Where generated files live inside the build's app folder. */
export const PATHS = {
  types: 'src/types/index.ts',
  /** A declared type's own file, which the types module exports. */
  declaredType: (name: string): string => `src/types/declared/${kebabCase(name)}.ts`,
  logic: (operation: string): string => `src/logic/${kebabCase(operation)}.ts`,
  /** A library's one public module. */
  index: 'src/index.ts',
  /** A library's functions as scenarios call them. */
  calls: 'test/calls.ts',
  /** A library's declared types as value specs, which its checks and calls refer to by name. */
  valueTypes: 'test/value-types.ts',
  codec: 'src/http/codec.ts',
  entityRoutes: (entity: string): string => `src/http/${kebabCase(entity)}.ts`,
  operationRoutes: 'src/http/operations.ts',
  routes: 'src/http/routes.ts',
  schema: 'src/schema.ts',
  main: 'src/main.ts',
  check: (rule: string): string => `test/checks/${rule}.check.ts`,
  steps: (feature: string): string => `test/steps/${featureSlug(feature)}.steps.ts`,
  feature: (feature: string): string => `features/${feature.replace(/^features\//u, '')}`,
  contractJson: 'contract.json',
  contractMd: 'contract.md',
  tsconfig: 'tsconfig.json',
  architecture: 'architecture.json',
} as const;

