import type { Loaded, Ports } from '@pickle/core';
import { loadProject as load } from '@pickle/core';
import type { CompilerPorts } from '@pickle/ports';

export type { Loaded, Project } from '@pickle/core';

/**
 * The ports the loader workflow reaches, over the compiler's own. pickle builds the loader from
 * spec/pickle (features/load-project.feature), where every port method is asynchronous; the
 * compiler's parsers answer at once, so they are wrapped in a resolved promise.
 */
export function loaderPorts(ports: CompilerPorts): Pick<Ports, 'fs' | 'data' | 'gherkin' | 'identity'> {
  return {
    fs: ports.fs,
    data: { yaml: (source) => Promise.resolve(ports.data.yaml(source)), json: (source) => Promise.resolve(ports.data.json(source)) },
    gherkin: { parse: (file, source) => Promise.resolve(ports.gherkin.parse(file, source)) },
    identity: { wording: (text) => Promise.resolve(ports.identity(text)) },
  };
}

/** Reads pickle.json, the shape file and every feature file, with everything wrong found on the way. */
export function loadProject(root: string, ports: CompilerPorts): Promise<Loaded> {
  return load(loaderPorts(ports), root);
}
