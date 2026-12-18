import type { CommandRun, FunctionCall, HttpReply, JsonValue, PortSpec, World, WorkflowCall } from '@pickle/runtime';
import { isFields, isJsonList, toJson } from '@pickle/runtime';
import type { FakePort } from './ports.ts';
import { BrokenFake, createFakePorts, runWorkflow } from './ports.ts';
import { describeError } from './properties.ts';
import { canonical, nonconformance } from './values.ts';

/** A failed expectation: the behavior is wrong, as opposed to the test code being broken. */
export class AssertionFailure extends Error {
  override readonly name = 'AssertionFailure';
}

/**
 * A library's `runCommandLine`, from its src/command.ts, as the scenario runner calls it: every call
 * is bound to the scenario's fake ports.
 */
export type CommandLineUnderTest = (
  argv: readonly string[],
  bind: () => Promise<{ readonly ok: true; readonly value: Readonly<Record<string, FakePort>> }>,
  io: { readonly out: (text: string) => void; readonly err: (text: string) => void },
) => Promise<number>;

/** One of a service's routes, by the name of what it calls: an operation's route is named for the operation. */
export interface RouteUnderTest {
  readonly name: string;
  readonly method: string;
  /** The route's path, with a segment such as `:id` for any one segment. */
  readonly path: string;
}

/**
 * What a scenario called through the world: the names of the routes it requested, the functions it
 * called and the workflows it ran, each once in the order first called; and whether it ran the
 * command line, whose workflows the world does not see.
 */
export interface Reached {
  readonly names: string[];
  commanded: boolean;
}

/** An empty record of what a scenario called. */
export function nothingReached(): Reached {
  return { names: [], commanded: false };
}

/** The name of the first route that answers a request with this method and path, if any. */
export function routeNamed(routes: readonly RouteUnderTest[], method: string, path: string): string | undefined {
  const parts = (path.split('?')[0] ?? '').split('/');
  const route = routes.find((r) => {
    const want = r.path.split('/');
    return r.method === method && want.length === parts.length && want.every((segment, i) => (segment.startsWith(':') ? (parts[i] ?? '') !== '' : segment === parts[i]));
  });
  return route?.name;
}

/** The app under test, as the scenario runner sees it: a request handler, and a library's functions. */
export interface ServiceUnderTest {
  handle(request: Request): Promise<Response>;
  close(): Promise<void>;
  /** A service's routes, so that a request is known by what it calls. */
  readonly routes?: readonly RouteUnderTest[];
  /** A library's functions, which steps call through `World.call`. */
  readonly calls?: readonly FunctionCall<JsonValue, JsonValue>[];
  /** A library's workflows, which steps run through `World.run`. */
  readonly workflows?: readonly WorkflowCall<JsonValue, JsonValue, Readonly<Record<string, FakePort>>>[];
  /** A library's ports, which each scenario fakes afresh. */
  readonly ports?: readonly PortSpec[];
  /** A library's command line, which steps run through `World.command`, when its shape file declares one. */
  readonly command?: CommandLineUnderTest;
}

/** Runs a library's command line on fake ports: a fake used wrongly is the test's fault, a throw the code's. */
async function runCommand(command: CommandLineUnderTest | undefined, ports: Readonly<Record<string, FakePort>>, args: readonly string[]): Promise<CommandRun> {
  if (command === undefined) {
    throw new Error('This library has no command line: its shape file declares no command.');
  }
  let out = '';
  let err = '';
  const io = {
    out: (text: string) => {
      out += text;
    },
    err: (text: string) => {
      err += text;
    },
  };
  let exit: number;
  try {
    exit = await command(args, () => Promise.resolve({ ok: true, value: ports }), io);
  } catch (error) {
    if (error instanceof BrokenFake) {
      throw error;
    }
    throw new AssertionFailure(`The command line threw: ${describeError(error)}`);
  }
  return { exit, out, err };
}

/** Calls one function the way a step asks: arguments checked first (the test's fault), then the result (the code's). */
function callFunction(service: ServiceUnderTest, fn: string, args: readonly JsonValue[]): JsonValue {
  const calls = service.calls ?? [];
  const target = calls.find((c) => c.name === fn);
  if (target === undefined) {
    if ((service.workflows ?? []).some((w) => w.name === fn)) {
      throw new Error(`${fn} is a workflow: run it with await world.run('${fn}', [<arguments in order>]).`);
    }
    throw new Error(
      calls.length === 0 ? `There are no functions to call here, so none named "${fn}".` : `There is no function named "${fn}"; the functions are ${calls.map((c) => c.name).join(', ')}.`,
    );
  }
  if (args.length !== target.params.length) {
    throw new Error(`${fn} takes ${target.params.length} argument(s) (${target.params.join(', ')}); the step passed ${args.length}.`);
  }
  const input: JsonValue = Object.fromEntries(target.params.map((name, i) => [name, args[i] ?? null]));
  const wrong = nonconformance(target.input, input, 'the arguments', target.types ?? {});
  if (wrong !== undefined) {
    throw new Error(`${fn} was called with the wrong arguments: ${wrong}`);
  }
  let output: JsonValue;
  try {
    output = target.call(input);
  } catch (error) {
    throw new AssertionFailure(`${fn} threw: ${describeError(error)}`);
  }
  const bad = nonconformance(target.output, output, 'the result', target.types ?? {});
  if (bad !== undefined) {
    throw new AssertionFailure(`${fn} returned a value of the wrong type: ${bad}`);
  }
  return output;
}

/**
 * The World step definitions use: the service's public HTTP surface and a scenario's memory. What
 * the scenario calls through it is added to `reached`.
 */
export function createWorld(
  service: ServiceUnderTest,
  token: string,
  tokenFor: (roles: readonly string[]) => string = () => token,
  reached: Reached = nothingReached(),
): World {
  const reach = (name: string | undefined): void => {
    if (name !== undefined && !reached.names.includes(name)) {
      reached.names.push(name);
    }
  };
  let lastReply: HttpReply | undefined;
  const memory = new Map<string, JsonValue>();
  const workflows = service.workflows ?? [];
  const fakes = createFakePorts(service.ports ?? [], workflows.find((w) => w.types !== undefined)?.types ?? {});
  const send = async (method: 'GET' | 'POST', path: string, body: JsonValue | undefined, as: string | null): Promise<HttpReply> => {
    if (!path.startsWith('/')) {
      throw new Error(`A path must start with "/": ${path}`);
    }
    const headers = new Headers({ accept: 'application/json' });
    if (as !== null) {
      headers.set('authorization', `Bearer ${as}`);
    }
    if (body !== undefined) {
      headers.set('content-type', 'application/json');
    }
    reach(routeNamed(service.routes ?? [], method, path));
    const response = await service.handle(
      new Request(`http://service.test${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    );
    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    lastReply = { status: response.status, body: toJson(parsed) };
    return lastReply;
  };
  const get = (value: JsonValue, path: string): JsonValue => {
    let current: JsonValue | undefined = value;
    for (const key of path.split('.')) {
      if (isJsonList(current)) {
        current = /^\d+$/u.test(key) ? current[Number(key)] : undefined;
      } else {
        current = isFields(current) ? current[key] : undefined;
      }
      if (current === undefined) {
        throw new AssertionFailure(`The reply has no "${path}": ${canonical(value)}`);
      }
    }
    return current;
  };
  return {
    request: (method, path, body) => send(method, path, body, token),
    requestWithRoles: (roles, method, path, body) => send(method, path, body, tokenFor(roles)),
    requestAnonymously: (method, path, body) => send(method, path, body, null),
    last: () => {
      if (lastReply === undefined) {
        throw new Error('No request has been made yet in this scenario.');
      }
      return lastReply;
    },
    remember: (key, value) => {
      memory.set(key, value);
    },
    recall: (key) => {
      const value = memory.get(key);
      if (value === undefined) {
        throw new Error(`Nothing was remembered as "${key}" in this scenario.`);
      }
      return value;
    },
    get,
    number: (value, path) => {
      const found = get(value, path);
      if (typeof found !== 'number') {
        throw new AssertionFailure(`"${path}" is not a number: ${canonical(found)}`);
      }
      return found;
    },
    text: (value, path) => {
      const found = get(value, path);
      if (typeof found !== 'string') {
        throw new AssertionFailure(`"${path}" is not text: ${canonical(found)}`);
      }
      return found;
    },
    cents: (dollars) => Math.round(dollars * 100),
    call: (fn, args) => {
      reach((service.calls ?? []).find((c) => c.name === fn)?.name);
      return callFunction(service, fn, args);
    },
    run: (workflow, args) => {
      reach(workflows.find((w) => w.name === workflow)?.name);
      return runWorkflow(workflows, fakes, workflow, args, (message) => new AssertionFailure(message));
    },
    answer: (port, method, output, args) => {
      fakes.answer(port, method, output, args);
    },
    command: (args) => {
      reached.commanded = true;
      return runCommand(service.command, fakes.portsFor((service.ports ?? []).map((port) => port.name)), args);
    },
    calls: (port, method) => fakes.calls(port, method),
    expectEqual: (actual, expected, what) => {
      if (canonical(actual) !== canonical(expected)) {
        throw new AssertionFailure(`${what}: expected ${canonical(expected)}, got ${canonical(actual)}`);
      }
    },
    expectStatus: (reply, status) => {
      if (reply.status !== status) {
        throw new AssertionFailure(`Expected status ${status}, got ${reply.status}: ${canonical(reply.body)}`);
      }
    },
  };
}
