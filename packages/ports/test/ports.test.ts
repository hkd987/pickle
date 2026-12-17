import { expect, test } from 'bun:test';
import type { CompilerPorts } from '../src/index.ts';
import { PORT_NAMES } from '../src/index.ts';

type Unlisted = Exclude<keyof CompilerPorts, (typeof PORT_NAMES)[number]>;

test('every port of the compiler is listed, once, in order', () => {
  // A port added to CompilerPorts but not to PORT_NAMES makes this line a type error.
  const unlisted: [Unlisted] extends [never] ? 'none' : Unlisted = 'none';
  expect(unlisted).toBe('none');
  expect(new Set(PORT_NAMES).size).toBe(PORT_NAMES.length);
  expect([...PORT_NAMES]).toEqual([...PORT_NAMES].sort());
});
