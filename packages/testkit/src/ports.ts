import type { JsonValue, PortMethodSpec, PortSpec, ValueTypes, WorkflowCall } from '@pickle/runtime';
import { toJson } from '@pickle/runtime';
import { describeError } from './properties.ts';
import { canonical, nonconformance } from './values.ts';

/** The test's own mistake while faking a port: a broken test, never the workflow's failure. */
export class BrokenFake extends Error {
  override readonly name = 'BrokenFake';
}

/** A method's fake: a port's method, as one scenario set it up and as the workflows called it. */
interface Fake {
  readonly port: string;
  readonly method: PortMethodSpec;
  /** Answers for any arguments, in the order they were set; the last one repeats. */
  readonly answers: JsonValue[];
  /** Answers for calls with exactly these arguments, keyed by the arguments written canonically. */
  readonly exact: Map<string, JsonValue[]>;
  /** How many answers each list has given: the key is "" for `answers`, and the arguments for `exact`. */
  readonly taken: Map<string, number>;
  /** The arguments of each call, in order. */
  readonly calls: (readonly JsonValue[])[];
}

/** A port as a workflow sees it: each method takes its arguments and answers asynchronously. */
export type FakePort = Readonly<Record<string, (...args: readonly unknown[]) => Promise<JsonValue | undefined>>>;

/** One scenario's fake ports: what the steps set them to answer, and what the workflows asked of them. */
export interface FakePorts {
  answer(port: string, method: string, output: JsonValue, args?: readonly JsonValue[]): void;
  calls(port: string, method: string): readonly (readonly JsonValue[])[];
  /** The fakes of the ports a workflow lists, as the object it is given. */
  portsFor(names: readonly string[]): Readonly<Record<string, FakePort>>;
}

/** A value as plain JSON: fields that are undefined are left out, as JSON.stringify leaves them. */
function plain(value: unknown): JsonValue {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return null;
  }
  return toJson(JSON.parse(JSON.stringify(value)));
}

/** Takes the next answer of a list: answers are taken in order, and the last one repeats. */
function take(fake: Fake, key: string, list: readonly JsonValue[]): JsonValue | undefined {
  const used = fake.taken.get(key) ?? 0;
  fake.taken.set(key, used + 1);
  return list[Math.min(used, list.length - 1)];
}

export function createFakePorts(specs: readonly PortSpec[], types: ValueTypes): FakePorts {
  const fakes = new Map<string, Fake>(
    specs.flatMap((port) =>
      port.methods.map((method): [string, Fake] => [
        `${port.name}.${method.name}`,
        { port: port.name, method, answers: [], exact: new Map(), taken: new Map(), calls: [] },
      ]),
    ),
  );
  const fakeOf = (port: string, method: string): Fake => {
    const found = fakes.get(`${port}.${method}`);
    if (found !== undefined) {
      return found;
    }
    const spec = specs.find((p) => p.name === port);
    throw new BrokenFake(
      spec === undefined
        ? specs.length === 0
          ? `There are no ports here, so none named "${port}".`
          : `There is no port named "${port}"; the ports are ${specs.map((p) => p.name).join(', ')}.`
        : `The port ${port} has no method named "${method}"; its methods are ${spec.methods.map((m) => m.name).join(', ')}.`,
    );
  };
  const called = (fake: Fake, args: readonly unknown[]): Promise<JsonValue | undefined> => {
    const given = args.map(plain);
    fake.calls.push(given);
    const where = `${fake.port}.${fake.method.name}`;
    if (fake.method.output === undefined) {
      return Promise.resolve(undefined);
    }
    const key = canonical(given);
    const exact = fake.exact.get(key);
    const answer = exact === undefined ? (fake.answers.length === 0 ? undefined : take(fake, '', fake.answers)) : take(fake, key, exact);
    if (answer === undefined) {
      if (fake.method.optional) {
        return Promise.resolve(undefined);
      }
      return Promise.reject(
        new BrokenFake(`${where} was called with ${key}, but no answer was set for it: set one with world.answer('${fake.port}', '${fake.method.name}', <answer>).`),
      );
    }
    return Promise.resolve(answer === null && fake.method.optional ? undefined : answer);
  };
  return {
    answer: (port, method, output, args) => {
      const fake = fakeOf(port, method);
      const where = `${port}.${method}`;
      if (fake.method.output === undefined) {
        throw new BrokenFake(`${where} answers nothing, so it takes no answer.`);
      }
      if (output !== null || !fake.method.optional) {
        const wrong = nonconformance(fake.method.output, output, 'the answer', types);
        if (wrong !== undefined) {
          throw new BrokenFake(`The answer set for ${where} is of the wrong type: ${wrong}`);
        }
      }
      if (args === undefined) {
        fake.answers.push(output);
        return;
      }
      if (args.length !== fake.method.params.length) {
        throw new BrokenFake(`${where} takes ${fake.method.params.length} argument(s) (${fake.method.params.join(', ')}); the answer was set for ${args.length}.`);
      }
      const key = canonical(args.map(plain));
      const list = fake.exact.get(key);
      if (list === undefined) {
        fake.exact.set(key, [output]);
      } else {
        list.push(output);
      }
    },
    calls: (port, method) => fakeOf(port, method).calls.map((args) => [...args]),
    portsFor: (names) =>
      Object.fromEntries(
        names.map((name) => {
          const spec = specs.find((p) => p.name === name);
          if (spec === undefined) {
            throw new BrokenFake(`A workflow lists the port "${name}", which the library does not declare.`);
          }
          const methods: FakePort = Object.fromEntries(
            spec.methods.map((method) => [method.name, (...args: readonly unknown[]) => called(fakeOf(name, method.name), args)]),
          );
          return [name, methods];
        }),
      ),
  };
}

/** Runs one workflow the way a step asks: arguments checked first (the test's fault), then the result (the code's). */
export async function runWorkflow(
  workflows: readonly WorkflowCall<JsonValue, JsonValue, Readonly<Record<string, FakePort>>>[],
  fakes: FakePorts,
  name: string,
  args: readonly JsonValue[],
  failure: (message: string) => Error,
): Promise<JsonValue> {
  const target = workflows.find((w) => w.name === name);
  if (target === undefined) {
    throw new Error(
      workflows.length === 0
        ? `There are no workflows to run here, so none named "${name}".`
        : `There is no workflow named "${name}"; the workflows are ${workflows.map((w) => w.name).join(', ')}.`,
    );
  }
  if (args.length !== target.params.length) {
    throw new Error(`${name} takes ${target.params.length} argument(s) (${target.params.join(', ')}); the step passed ${args.length}.`);
  }
  const input: JsonValue = Object.fromEntries(target.params.map((param, i) => [param, args[i] ?? null]));
  const wrong = nonconformance(target.input, input, 'the arguments', target.types ?? {});
  if (wrong !== undefined) {
    throw new Error(`${name} was run with the wrong arguments: ${wrong}`);
  }
  let output: JsonValue;
  try {
    output = plain(await target.run(fakes.portsFor(target.ports), input));
  } catch (error) {
    if (error instanceof BrokenFake) {
      throw error;
    }
    throw failure(`${name} threw: ${describeError(error)}`);
  }
  const bad = nonconformance(target.output, output, 'the result', target.types ?? {});
  if (bad !== undefined) {
    throw failure(`${name} returned a value of the wrong type: ${bad}`);
  }
  return output;
}
