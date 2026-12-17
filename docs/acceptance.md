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

Integer amounts are computed with `BigInt` in the tests, so an oracle never shares the app's
floating-point mistakes.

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
