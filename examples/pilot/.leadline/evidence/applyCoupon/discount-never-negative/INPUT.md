# Input

## Function under test

`export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput` in
`.pickle/build/app/src/logic/apply-coupon.ts` of `examples/pilot` in the pickle repository, as a
release build of the pilot writes it from the committed cache (`cart-discounts 0.0.0+aaaaccfd9408`,
pickle revision `1e9e7af`; file SHA-256
`c139ad5d79961786139d49b15e1c6d84a76bc67fa3eb0f2f878aea0df26cb8d3`), copied unchanged as
`apply-coupon.ts`. It calls nothing but `Number.isNaN`, `Math.min`, `Math.max` and `Math.floor`.
Its only import is `import type`, which erases.

```ts
export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {
  const total = input.cart.total;
  if (input.cart.status === 'paid') {
    return { total: total };
  }
  if (!(total > 0)) {
    return { total: total };
  }
  const raw = input.percent;
  const percent = Number.isNaN(raw) ? 0 : Math.min(100, Math.max(0, raw));
  const discounted = Math.floor((total * (100 - percent)) / 100);
  const result = Math.min(total, Math.max(0, discounted));
  return { total: result };
}
```

## The rule (`.pickle/build/app/features/discounts.feature`)

The build's copy of `examples/pilot/features/discounts.feature`, to which pickle adds
`@proves:applyCoupon`, the operation the rule's tree names.

```gherkin
@id:discount-never-negative @prove @pattern:bounds @proves:applyCoupon
Rule: A discount never makes the cart total negative and never raises it
  Assumes: the cart total is zero or greater
  Assumes: the percent is from 0 to 100
```

Pattern `bounds`: the result stays within limits, here `0 ≤ new total ≤ old total`.

## Informal specification, one sentence at a time

1. Rule: "A discount never makes the cart total negative": the returned `total` is 0 or more.
2. Rule: "and never raises it": the returned `total` is at most the cart's total.
3. Assumes: the cart total is zero or greater.
4. Assumes: the percent is from 0 to 100.

## Tests (the operation's scenarios, `examples/pilot/features/discounts.feature`)

| rule | cart total | status | percent | expected total |
|---|---|---|---|---|
| discount-never-negative: a full discount | 50.00 (5000) | open | 100 | 0.00 (0) |
| discount-takes-percent-off: ten percent off | 80.00 (8000) | open | 10 | 72.00 (7200) |
| discount-takes-percent-off: rounding favors the shopper | 0.99 (99) | open | 50 | 0.49 (49) |
| paid-cart-keeps-total: coupon after payment | 20.00 (2000) | paid | 10 | 20.00 (2000) |

Only the first belongs to this rule; the others check the encoding against the source.

## Inputs and outputs

- `input.cart.total`: `Money`, a whole number of cents. The service reads it from the store with
  `readMoney` (`decodeCartRow` in the built `src/http/codec.ts`), which admits only safe integers no
  further from zero than `MONEY_LIMIT = 9_999_999_999_999` (`packages/runtime/src/read.ts`).
- `input.cart.status`: `CartStatus`, one of `'open'`, `'paid'`, `'cancelled'`, read with `readEnum`.
- `input.percent`: `int`, read with `readInt`: a safe integer no further from zero than `INT_LIMIT`.
- The route calls `applyCoupon` only when `unmetApplyCouponAssumptions` finds nothing: the cart's
  total is at least 0 and the percent is from 0 to 100 (the rule's `Assumes:` lines).
- Output: `{ total }`, the new total in cents.

## What the source leaves unspecified

- Whether a cancelled cart takes a coupon: the source treats it like an open one. The rule does not
  say; the claim covers every status.
- `-0`: JSON can carry it and `Number.isSafeInteger(-0)` holds. It is the integer 0 here: `-0 < 0` is
  false, and it serializes as `0`.
