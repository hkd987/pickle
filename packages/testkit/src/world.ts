import type { HttpReply, JsonValue, World } from '@pickle/runtime';
import { isFields, isJsonList, toJson } from '@pickle/runtime';

/** A failed expectation: the behavior is wrong, as opposed to the test code being broken. */
export class AssertionFailure extends Error {
  override readonly name = 'AssertionFailure';
}

/** The service under test, as the scenario runner sees it: a request handler. */
export interface ServiceUnderTest {
  handle(request: Request): Promise<Response>;
  close(): Promise<void>;
}

function canonical(value: JsonValue | undefined): string {
  if (isJsonList(value)) {
    return `[${value.map((v) => canonical(v)).join(',')}]`;
  }
  if (isFields(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The World step definitions use: the service's public HTTP surface and a scenario's memory. */
export function createWorld(service: ServiceUnderTest, token: string): World {
  let lastReply: HttpReply | undefined;
  const memory = new Map<string, JsonValue>();
  const send = async (method: 'GET' | 'POST', path: string, body: JsonValue | undefined, signedIn: boolean): Promise<HttpReply> => {
    if (!path.startsWith('/')) {
      throw new Error(`A path must start with "/": ${path}`);
    }
    const headers = new Headers({ accept: 'application/json' });
    if (signedIn) {
      headers.set('authorization', `Bearer ${token}`);
    }
    if (body !== undefined) {
      headers.set('content-type', 'application/json');
    }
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
    request: (method, path, body) => send(method, path, body, true),
    requestAnonymously: (method, path, body) => send(method, path, body, false),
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
