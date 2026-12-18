import type { BuildMode, Built } from '@pickle/core';
import { runBuild } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';
import { openSession, sessionPorts } from './session.ts';

export type BuildResult = Built;

/**
 * Builds a project: rule trees, logic and steps (from the cache, or the model in a dev build), then
 * every gate, with bounded repair. Writes the app to .pickle/build/app and, for units that passed,
 * the cache. The build is pickle's own workflow, runBuild (spec/pickle/features/building.feature),
 * over the compiler's ports; the session counts what the model was asked.
 */
export function build(ports: CompilerPorts, root: string, mode: BuildMode): Promise<BuildResult> {
  return runBuild(sessionPorts(openSession(ports, root)), root, mode);
}
