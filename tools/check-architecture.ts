// Checks the Nx project graph and package manifests against architecture.json, the single source of
// truth for module layering. Unslop checks the same file against the import graph (`unslop check`);
// this script checks what Unslop cannot see: Nx projects, their tags and their package.json dependencies.
// Exits 1 on any violation.
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Module {
  readonly name: string;
  readonly path: string;
  readonly dependsOn: readonly string[];
  readonly thirdParty: boolean;
  readonly builtins: boolean;
  readonly pure: boolean;
}

interface Graph {
  readonly graph: {
    readonly nodes: Record<string, { readonly data: { readonly root: string; readonly tags?: readonly string[] } }>;
    readonly dependencies: Record<string, readonly { readonly target: string }[]>;
  };
}

const root = join(import.meta.dirname, '..');
const architecture = JSON.parse(readFileSync(join(root, 'architecture.json'), 'utf8')) as { modules: readonly Module[] };
const modules = new Map(architecture.modules.map((m) => [m.name, m]));
const problems: string[] = [];
const projectName = (module: string): string => `@pickle/${module}`;

for (const module of architecture.modules) {
  for (const key of ['thirdParty', 'builtins', 'pure'] as const) {
    if (typeof module[key] !== 'boolean') {
      problems.push(`architecture.json: module "${module.name}" needs a boolean "${key}"`);
    }
  }
  if (!existsSync(join(root, module.path))) {
    problems.push(`architecture.json: module "${module.name}" path ${module.path} does not exist`);
  }
  for (const dep of module.dependsOn) {
    if (!modules.has(dep)) {
      problems.push(`architecture.json: module "${module.name}" depends on unknown module "${dep}"`);
    }
  }
  if (module.pure && (module.thirdParty || module.builtins)) {
    problems.push(`architecture.json: pure module "${module.name}" may not use third-party packages or built-ins`);
  }
}

const dir = mkdtempSync(join(tmpdir(), 'pickle-graph-'));
let graph: Graph;
try {
  const file = join(dir, 'graph.json');
  const run = Bun.spawnSync([join(root, 'node_modules', '.bin', 'nx'), 'graph', `--file=${file}`], {
    cwd: root,
    env: { ...process.env, NX_DAEMON: 'false', NX_TUI: 'false' },
  });
  if (run.exitCode !== 0) {
    process.stderr.write(`nx graph failed:\n${run.stderr.toString()}\n`);
    process.exit(2);
  }
  graph = JSON.parse(readFileSync(file, 'utf8')) as Graph;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const moduleOfProject = new Map<string, string>();
for (const [project, node] of Object.entries(graph.graph.nodes)) {
  const tags = (node.data.tags ?? []).filter((t) => t.startsWith('layer:')).map((t) => t.slice('layer:'.length));
  const [tag] = tags;
  if (tag === undefined || tags.length > 1) {
    problems.push(`${project}: needs exactly one layer:<module> tag, has [${tags.join(', ')}]`);
    continue;
  }
  const module = modules.get(tag);
  if (module === undefined) {
    problems.push(`${project}: tag layer:${tag} names no module in architecture.json`);
    continue;
  }
  if (project !== projectName(tag)) {
    problems.push(`${project}: is tagged layer:${tag}, so it must be named ${projectName(tag)}`);
  }
  if (dirname(module.path) !== node.data.root) {
    problems.push(`${project}: root ${node.data.root} does not hold module path ${module.path}`);
  }
  moduleOfProject.set(project, tag);

  const manifest = JSON.parse(readFileSync(join(root, node.data.root, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  for (const [dep, version] of Object.entries(manifest.dependencies ?? {})) {
    if (version.startsWith('workspace:')) {
      const target = dep.startsWith('@pickle/') ? dep.slice('@pickle/'.length) : undefined;
      if (target === undefined || !module.dependsOn.includes(target)) {
        problems.push(`${project}: depends on ${dep}, which module "${tag}" does not list in dependsOn`);
      }
    } else if (!module.thirdParty) {
      problems.push(`${project}: module "${tag}" may not depend on third-party package ${dep}; put it behind a port in adapters`);
    }
  }
}

for (const module of architecture.modules) {
  if (!(projectName(module.name) in graph.graph.nodes)) {
    problems.push(`architecture.json: module "${module.name}" has no Nx project ${projectName(module.name)}`);
  }
}

for (const [project, deps] of Object.entries(graph.graph.dependencies)) {
  const from = moduleOfProject.get(project);
  if (from === undefined) {
    continue;
  }
  const allowed = modules.get(from)?.dependsOn ?? [];
  for (const { target } of deps) {
    const to = moduleOfProject.get(target);
    if (to !== undefined && to !== from && !allowed.includes(to)) {
      problems.push(`${project} (${from}) depends on ${target} (${to}); architecture.json allows only [${allowed.join(', ')}]`);
    }
  }
}

if (problems.length > 0) {
  process.stderr.write(`Architecture check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Architecture check passed: ${moduleOfProject.size} projects match architecture.json.\n`);
