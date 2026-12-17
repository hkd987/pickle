// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { afterAll, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scratch, serve } from '../src/index.ts';

const root = await scratch();

afterAll(async () => {
  await root.cleanup();
});

// serve waited on the app's log with no deadline, so an app that wrote nothing (PICKLE_LOG=silent,
// say) held the test until the test runner's own timeout, with no word of why.
test('serve gives up on an app that never reports its port, and says what it saw', async () => {
  await mkdir(join(root.dir, 'silent', 'src'), { recursive: true });
  await writeFile(join(root.dir, 'silent', 'src', 'main.ts'), 'setInterval(() => undefined, 1000);\n');
  const started = Date.now();
  const failed = await serve(join(root.dir, 'silent'), {}, 500).then(
    () => 'started',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
  expect(failed).toBe('The service did not report a port. It wrote: ');
  expect(Date.now() - started).toBeLessThan(5_000);
});
