# Acceptance tests: do the apps do what was meant?

pickle's gates prove that a build matches its rules: the property checks, the scenarios and the
type checks. They don't prove that the app does what its author meant. The examples are a corpus
for that question. Each one has an acceptance test in `packages/e2e/test` that was written by hand
from what its feature and shape files mean. It doesn't use the model-written steps, and it
doesn't use the generated code. It starts the release build, as a fresh checkout would have it,
and uses the app the way a client would: over HTTP, from its command line, and across a restart.
It checks what comes back and what the database keeps.

| Example | Test | What it checks |
| --- | --- | --- |
| `examples/hello` | `hello-acceptance.test.ts` | The exact greeting for names in any script, with spaces, markup and line breaks, and for the longest name a request may carry; no sign-in; bad requests refused; the command line. |
| `examples/pilot` | `pilot-acceptance.test.ts` | The coupon maths against exact integer arithmetic across the whole money range; rounding when coupons are applied one after another or at the same time; percents out of range refused with nothing changed; a paid cart keeps its total; every state transition; sign-in on every route; bad requests; carts that outlive a restart. |
| `examples/todo` | `todo-acceptance.test.ts` | On a Postgres database of its own: the table the service makes; titles stored exactly as given, read back from Postgres without the service; renaming trims the title, an empty title changes nothing, and a done or archived todo keeps its title, with every state transition; bad requests, missing todos and sign-in, with nothing stored by a refused call; todos that outlive a restart; and two copies of the service on one database, which hand out distinct ids and let only one of ten simultaneous moves to done succeed. |
| `examples/todo` | `todo-jobs-acceptance.test.ts` | Its three jobs, on Postgres. The digest job counts every todo, past the first hundred, and a run with no todos makes no digest. With two copies of the service running, the schedule itself makes exactly one digest in the next minute, and claims that minute once. The archive job archives exactly the done todos, keeps their titles, and finds nothing on a second run. A stored todo it can't read fails the whole run, and none of its changes are kept. The notice job makes a notice for each move into done, and for no create, rename, other move or refused move. It cuts titles at 100 characters without splitting an emoji, and stores the longest title and quoted text exactly. With two copies working one queue, each move gets one notice. A message whose todo can't be read is tried five times, then kept as failed and never tried again. A message whose todo is gone is dropped. A message left waiting across a restart is worked when the service starts again. |

Integer amounts are computed with `BigInt` in the tests, so an oracle never shares the app's
floating-point mistakes. The tests that need Postgres read `PICKLE_TEST_POSTGRES_URL`, which
`bun tools/with-postgres.ts` sets for `bun run check`. Each test makes its own database there.

## What the first two found

Both examples passed every gate, and the acceptance tests still found two bugs. Both were in
pickle, not in the examples.

- **Coupons rounded up on large totals.** The service accepted any safe integer as money, but the
  property checks drew whole numbers only from ±1,000,000. Above about $1 trillion, a coupon
  computed in floating point rounded some totals up by a cent. Now `int` and `money` have stated
  ranges that the codec enforces: an `int` is at most 999,999,999,999,999 either way from zero,
  and money at most 9,999,999,999,999 cents ($99,999,999,999.99). The property checks draw from
  the whole range, ends included, so a rule whose result could leave it fails its check. A percent
  of any amount in that range is exact in floating point. The generated output checks use
  `isInt` and `isMoney`, so an operation can never store a value it couldn't read back.
- **A long name got a 500.** A request may carry 10,000 characters of text, but every text output
  was checked against the same limit. So `Hello, ` plus a 10,000-character name broke an output
  check. Now only text the operation stores is length-checked; text that's only returned isn't.

Writing these fixes into pickle's own spec turned up a third bug before it shipped. An operation
with no output checks got an output parameter it never read. Stage 2 caught it as a type error in
hello's build, and the template now names that parameter `_output`.

## What the jobs example found

Building the todo example's jobs found two bugs in pickle before any test ran.

- **An unused import broke the build.** The codec and the jobs file import the names their code
  uses, found as whole words. Names inside messages and summaries counted too. So once an
  operation changed a machine field, as `archive` does, the message `'status is not a TodoStatus
  state'` made the codec import `TodoStatus`, which nothing used, and the app failed to compile.
  Now names in comments and quoted text don't count.
- **A stale scenario made the model hide the new file.** One of pickle's own scenarios still listed
  a service's files without `src/http/jobs.ts`. The model wrote the code to drop that file, so
  `routes.ts` imported a file the app didn't have. The differential test of the self-hosted swap
  caught it. A second stale scenario did the same to the quote fix, and was caught the same way.

The acceptance test itself passed on its first run against the built app, apart from one
mistake of its own: it read the failure's reason from the wrong field.

## Known gaps

- **A list stops at 100.** `GET /todos` replies with the first 100 records and has no way to
  reach the rest. Paging is next. (Jobs read every record: they page through the table.)
- **Tries of a failing message follow one another at once.** Five tries take well under a second,
  so a fault that lasts longer than that still ends in a dead letter.
- **A notice doesn't say which todo it is about.** A record a job makes has no link back to the
  record it was made from yet.
