# apply-coupon.ts (`applyCoupon`): ledger

## Approximations

| source | encoding | class | evidence |
|---|---|---|---|
| `input: { cart: { total, status }, percent }` | three arguments `total`, `status`, `raw`; the harness passes the globals of the same names | exact | the function reads each field once and keeps no reference to the record |
| `total: Money` | unbounded `Int`; `pre` admits `0..9_999_999_999_999` | exact | `readMoney` (runtime `read.ts`) admits only safe integers within `MONEY_LIMIT` when the cart is read from the store (`decodeCartRow`); the lower bound is the first `Assumes:` line, which the route checks before calling (`unmetApplyCouponAssumptions`) |
| `percent: number` (`int`) | unbounded `Int`; `pre` admits `0..100` | exact | `readInt` admits only safe integers; the range is the second `Assumes:` line, checked by the route before calling |
| `status: 'open' \| 'paid' \| 'cancelled'` | tags 0, 1, 2; `pre` admits `0..2` | exact | `readEnum` with `CART_STATUS_VALUES` admits only the three strings |
| `input.cart.status === 'paid'` | `V "status" ==? 1` | exact | one tag per member |
| `return { total: total }` | `RETURN (V "total")` | exact | the record has one field |
| `!(total > 0)` | `!? (V "total" >? 0)` | exact | integer comparison; `total` is never `NaN` on the domain |
| `Number.isNaN(raw) ? 0 : …` | the `…` branch only | exact | a safe integer is never `NaN`, so the `0` branch is unreachable on the domain |
| `Math.max(0, raw)` | `"percent" ::= V "raw" ;; WHEN (V "percent" <? 0) ("percent" ::= 0)` | exact | `Math.max` of two integers is the larger; `-0` and `0` are the same integer (`Math.max(0, -0)` is `0`) |
| `Math.min(100, …)` | `WHEN (V "percent" >? 100) ("percent" ::= 100)` | exact | the smaller of two integers |
| `total * (100 - percent)` | `V "total" * (100 - V "percent")` over `Int` | exact | on the domain `0 ≤ total ≤ 9_999_999_999_999` and `0 ≤ percent ≤ 100` the product is at most `999_999_999_999_900 < 2^53`, so every double operation is exact |
| `Math.floor(x / 100)` | Euclidean `x / 100` | exact | `x` is a whole number from 0 to `999_999_999_999_900`; `x / 100` in doubles is the correctly rounded quotient, below `10^13`, whose unit in the last place is at most `2^-9`; a non-whole quotient is at least `0.01` from a whole number, so rounding cannot cross one and `Math.floor` gives `⌊x / 100⌋`, which Euclidean division gives for `x ≥ 0` |
| `Math.max(0, discounted)` | `"result" ::= V "discounted" ;; WHEN (V "result" <? 0) ("result" ::= 0)` | exact | the larger of two integers |
| `Math.min(total, …)` | `WHEN (V "result" >? V "total") ("result" ::= V "total")` | exact | the smaller of two integers |
| no entry point | harness `main`: `r = applyCoupon(total, status, percent)` | exact | the function has no side effects: it reads its argument and returns a new record |

## Spec

| conjunct | source |
|---|---|
| `pre`: `0 ≤ total` | Assumes: "the cart total is zero or greater" |
| `pre`: `total ≤ 9_999_999_999_999` | the `money` type (`MONEY_LIMIT`, enforced by `readMoney`) |
| `pre`: `0 ≤ percent ≤ 100` | Assumes: "the percent is from 0 to 100" |
| `pre`: `0 ≤ status ≤ 2` | the `CartStatus` type: three members |
| `post`: `0 ≤ r` | rule: "never makes the cart total negative" (pattern `bounds`, lower limit) |
| `post`: `r ≤ total` | rule: "and never raises it" (pattern `bounds`, upper limit) |
| checks: `(5000, open, 100) ↦ 0`; `post` accepts 0, rejects -1 and 5001 | the rule's scenario "a full discount" |
| checks: `(8000, open, 10) ↦ 7200`, `(99, open, 50) ↦ 49`, `(2000, paid, 10) ↦ 2000` | the operation's other scenarios, run on the encoding |

## Native comparison

`difftest/run.sh`: 93 inputs (35 boundary values of total and percent for an open cart, 8 for paid
and cancelled carts, the 2 other scenarios, 40 random inputs within `pre` from `random.Random(0)`,
and 8 outside `pre`), each run once by the encoding (`Run.lean`, compiled interpreter) and once by
the unchanged function under Node 22.23.5. All 93 agreed; none failed to run. Observable native
faults: thrown exceptions and results that are not safe integers.

## Frozen

frozen: cffd27e1f802d42889f0d33d1c852e4a587c9dca6a0a61a9a72382547701f5b1
