# give-back.ts (`giveBack`): ledger

## Approximations

| source | encoding | class | evidence |
|---|---|---|---|
| `input: { loan: { member, tool, days, status, lateFee }, daysKept }` | three arguments `status`, `days`, `kept`; the harness passes the globals of the same names | exact | the function reads `loan.status`, `loan.days` and `daysKept` once each, reads no other field, and keeps no reference to the record |
| `loan.days: number` (`int`) | unbounded `Int`; `pre` admits `-999_999_999_999_999..999_999_999_999_999` | exact | `readInt` (runtime `read.ts`) admits only safe integers within `INT_LIMIT` when the loan is read from the store (`decodeLoanRow`); the shape's `atLeast: 1, atMost: 28` is checked at create only, and the table is shared with the old service, so the claim takes every `int` |
| `daysKept: number` (`int`) | unbounded `Int`; `pre` admits `0..999_999_999_999_999` and `kept ≤ days + 180_143_985_094_819` | exact | `readInt` on the request (`decodeGiveBackRequest`); the lower bound and the bound by the loan's days are the two `Assumes:` lines, which the route checks before calling (`unmetGiveBackAssumptions`); on the domain `days + 180143985094819` is at most `1_180_143_985_094_818 < 2^53` in size, so the route's double comparison is the integer one |
| `loan.status: 'out' \| 'returned'` | tags 0, 1; `pre` admits `0..1` | exact | `readEnum` with `LOAN_STATUS_VALUES` (`['out', 'returned']`) admits only the two strings |
| `input.loan.status === 'returned'` | `V "status" ==? 1` | exact | one tag per member |
| `return { refused: 'alreadyReturned' }` | `G "refused" ::= 1 ;; RET` | exact | the refusal union has one member; the harness reads `newStatus` and `lateFee` only when `refused` is 0 |
| `input.daysKept - input.loan.days` | `V "kept" - V "days"` over `Int` | exact | both are safe integers no larger than `10^15` in size, so the difference is at most `2 × 10^15 < 2^53` in size and the double subtraction is exact |
| `Math.max(0, x)` | `"lateDays" ::= x ;; WHEN (V "lateDays" <? 0) ("lateDays" ::= 0)` | exact | `Math.max` of two integers is the larger; it returns `+0`, never `-0`, when `x` is `0` or `-0` |
| `lateDays * 50` | `V "lateDays" * 50` over `Int` | exact | on the domain `0 ≤ lateDays ≤ kept - days ≤ 180_143_985_094_819` (second `Assumes:` line), so the product is at most `9_007_199_254_740_950 < 2^53` and the double multiplication is exact |
| `Math.round(n)` of that product | the product itself | exact | `Math.round` of a whole number is that number |
| `return { status: 'returned', lateFee }` | `G "refused" ::= 0 ;; G "newStatus" ::= 1 ;; G "lateFee" ::= …` | exact | one global per field; `'returned'` is tag 1 |
| no entry point | harness `main`: `giveBack(status, days, kept)` | exact | the function has no side effects: it reads its argument and returns a new record |

## Spec

| conjunct | source |
|---|---|
| `pre`: `0 ≤ status ≤ 1` | the `LoanStatus` type: two members |
| `pre`: `-999_999_999_999_999 ≤ days ≤ 999_999_999_999_999` | the `int` type (`INT_LIMIT`, enforced by `readInt`) |
| `pre`: `kept ≤ 999_999_999_999_999` | the `int` type |
| `pre`: `0 ≤ kept` | Assumes: "the days kept is at least 0" |
| `pre`: `kept ≤ days + 180_143_985_094_819` | Assumes: "the days kept is at most the loan's days plus 180,143,985,094,819" |
| `post` premise: `status = 0` | rule: "Giving back a loan that is out" |
| `post` premise: `days < kept` | rule: "kept for more days than the loan's days" |
| `post`: `refused = 0 ∧ newStatus = 1` | rule: "makes it returned" (pattern `total`: a result, not a refusal) |
| `post`: `lateFee = 50 * (kept - days)` | rule: "with a late fee of 0.50 for each day kept past the loan's days" (money in cents) |
| `post`: `lateFee ≤ 9_007_199_254_740_991` | pattern `total`: the result is an allowed one; the `lateFee` field's limit (`Loan.lateFee: {limit: 9007199254740991}` in the shape) |
| checks: `(out, 7, 8) ↦ returned, 50`; `post` accepts it, rejects 49, 51, status `out` and a refusal | the rule's scenario "one day late" |
| checks: `(out, 14, 17) ↦ 150`, `(out, 28, 58) ↦ 1500` | the rule's other scenarios, "three days late" and "a month late" |
| checks: `(out, 7, 6)`, `(out, 7, 7)`, `(out, 1, 0) ↦ returned, 0`; `(returned, 7, 9) ↦ refused` | the operation's other rules' scenarios (`back-on-time`, `back-twice`), run on the encoding |

## Native comparison

`difftest/run.sh`: 128 inputs (the 7 scenarios; 73 boundary values of the loan's days and the days
kept, at both ends of the `int` type and at the second `Assumes:` line's bound, for out and returned
loans; 40 random inputs within `pre` from `random.Random(0)`; and 8 outside `pre`), each run once by
the encoding (`Run.lean`, compiled interpreter) and once by the unchanged function under Node
22.23.5. All 128 agreed; none failed to run; `post` held on all 120 within `pre`. Observable native
faults: thrown exceptions, other refusals, and results whose status is not a tag or whose fee is not
a safe integer. One day past the second `Assumes:` line the native fee, 9 007 199 254 741 000, is
no longer a safe integer; the route refuses such a request before calling, so no case tests it.

## Frozen

frozen: 9af5dce770da5b433219659a77033a9a4dcf39febbb6dde6541a604ea3c46cba
