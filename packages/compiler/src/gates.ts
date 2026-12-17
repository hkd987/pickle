import type { Diagnostic, GateRun, GeneratedFile } from '@pickle/core';
import { filePath, joinPath } from '@pickle/core';
import type { Session, StepsUnit } from './session.ts';

/** The library files every build carries: the runtime, and the profile's adapters. */
export interface LibraryFiles {
  readonly runtime: ReadonlyMap<string, string>;
  readonly profile: ReadonlyMap<string, string>;
}

/**
 * Writes the app to the build folder: generated files, the project's own adapter modules in
 * src/adapters, then the copied runtime and profile.
 */
export async function writeApp(session: Session, files: readonly GeneratedFile[], library: LibraryFiles): Promise<void> {
  const { fs } = session.ports;
  await fs.removeOwned(session.layout.app);
  for (const file of files) {
    await fs.writeText(joinPath([session.layout.app, file.path]), file.content);
  }
  for (const { path, content } of session.project.adapters) {
    await fs.writeText(joinPath([session.layout.app, 'src/adapters', path]), content);
  }
  for (const [path, content] of library.runtime) {
    await fs.writeText(joinPath([session.layout.app, 'lib/runtime', path]), content);
  }
  for (const [path, content] of library.profile) {
    await fs.writeText(joinPath([session.layout.app, 'lib/profile', path]), content);
  }
}

/** Runs every gate over the written app: types, lints, property checks, scenarios. */
export async function runGates(session: Session, files: readonly GeneratedFile[], steps: readonly StepsUnit[]): Promise<GateRun> {
  const { code, tests } = session.ports;
  const app = session.layout.app;
  const diagnostics: Diagnostic[] = [...(await code.typeCheck(app))];
  const workflows = new Set(session.project.shape.functions.filter((f) => f.ports !== undefined).map((f) => filePath({ kind: 'logic', name: f.name })));
  for (const file of files) {
    if (workflows.has(file.path)) {
      diagnostics.push(...code.lintWorkflow(file.path, file.content));
    } else if (file.path.startsWith('src/logic/')) {
      diagnostics.push(...code.lintLogic(file.path, file.content));
    } else if (file.path.startsWith('test/steps/')) {
      diagnostics.push(...code.lintSteps(file.path, file.content));
    }
  }
  const harness: string[] = [];
  const checks = files.filter((f) => f.path.startsWith('test/checks/')).map((f) => f.path);
  const properties = checks.length === 0 ? { ok: true as const, value: [] } : await tests.properties(app, checks);
  if (!properties.ok) {
    harness.push(`Property checks: ${properties.error}`);
  }
  const withSteps = steps.filter((s) => s.source !== undefined).map((s) => ({ feature: filePath({ kind: 'feature', file: s.feature.file }), steps: filePath({ kind: 'steps', feature: s.feature.file }) }));
  const scenarios = withSteps.length === 0 ? { ok: true as const, value: [] } : await tests.scenarios(app, withSteps, session.project.config.kind);
  if (!scenarios.ok) {
    harness.push(`Scenarios: ${scenarios.error}`);
  }
  return { diagnostics, properties: properties.ok ? properties.value : [], scenarios: scenarios.ok ? scenarios.value : [], harness };
}
