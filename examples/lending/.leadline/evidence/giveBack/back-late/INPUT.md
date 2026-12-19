# Input

## Function under test

`export function giveBack(input: GiveBackInput): GiveBackOutput | GiveBackRefusal` in
`.pickle/build/app/src/logic/give-back.ts` of `examples/lending` in the pickle repository, as a
release build of lending writes it from the committed cache (pickle revision `25a5389` with the
change that tags this rule `@prove`; file SHA-256
`d063d9e9513089ad514f0db20017968dd6589bf9b72a581df2f0ff15ca116c0c`), copied unchanged as
`give-back.ts`. It calls nothing but `Math.max` and `Math.round`. Its only import is
`import type`, which erases.

```ts
export function giveBack(input: GiveBackInput): GiveBackOutput | GiveBackRefusal {
  if (input.loan.status === 'returned') {
    return { refused: 'alreadyReturned' };
  }
  const lateDays = Math.max(0, input.daysKept - input.loan.days);
  return { status: 'returned', lateFee: Math.round(lateDays * 50) };
}
```

## The rule (`.pickle/build/app/features/returning.feature`)

The build's copy of `examples/lending/features/returning.feature`, to which pickle adds
`@proves:giveBack`, the operation the rule's tree names.

```gherkin
@id:back-late @prove @pattern:total @proves:giveBack
Rule: Giving back a loan that is out, kept for more days than the loan's days, makes it returned with a late fee of 0.50 for each day kept past the loan's days
  Assumes: the days kept is at least 0
  Assumes: the days kept is at most the loan's days plus 180,143,985,094,819
```

Pattern `total`: `giveBack` is defined for every lawful input (no fault), and its result is one the
rule allows.

## Informal specification, one sentence at a time

1. Rule: "Giving back a loan that is out, kept for more days than the loan's days": the case the
   rule covers is a loan whose status is `out` and whose days kept is greater than its days.
2. Rule: "makes it returned": in that case the result is not a refusal, and its `status` is
   `returned`.
3. Rule: "with a late fee of 0.50 for each day kept past the loan's days": its `lateFee` is
   50 cents times (days kept − the loan's days).
4. Assumes: the days kept is at least 0.
5. Assumes: the days kept is at most the loan's days plus 180,143,985,094,819.
6. Pattern `total`: no fault, and the result is an allowed one: the fee fits the `lateFee` field,
   whose limit is 9,007,199,254,740,991 cents.

## Tests (the operation's scenarios, `examples/lending/features/returning.feature`)

| rule | loan's days | status | days kept | expected |
|---|---|---|---|---|
| back-late: one day late | 7 | out | 8 | returned, fee 0.50 (50) |
| back-late: three days late | 14 | out | 17 | returned, fee 1.50 (150) |
| back-late: a month late | 28 | out | 58 | returned, fee 15.00 (1500) |
| back-on-time: back a day early | 7 | out | 6 | returned, fee 0.00 (0) |
| back-on-time: back on its last day | 7 | out | 7 | returned, fee 0.00 (0) |
| back-on-time: back the day it was lent | 1 | out | 0 | returned, fee 0.00 (0) |
| back-twice: a loan given back before, late | 7 | returned | 9 | refused: already returned |

Only the first three belong to this rule; the others check the encoding against the source.

## Inputs and outputs

- `input.loan.days`: `int`, read from the store with `readInt` (`decodeLoanRow` in the built
  `src/http/codec.ts`), which admits only safe integers no further from zero than
  `INT_LIMIT = 999_999_999_999_999` (`packages/runtime/src/read.ts`). The shape's
  `Loan.days: {atLeast: 1, atMost: 28}` is checked when a loan is created, but the `loan` table is
  shared with the old service (`examples/legacy-lending`), so a stored loan may hold any `int`.
- `input.loan.status`: `LoanStatus`, one of `'out'`, `'returned'` (`LOAN_STATUS_VALUES`), read with
  `readEnum`.
- `input.loan.member`, `input.loan.tool`, `input.loan.lateFee`: read by the service, never by
  `giveBack`.
- `input.daysKept`: `int`, read from the request with `readInt`.
- The route (`src/http/loan.ts`) calls `giveBack` only when `unmetGiveBackAssumptions` finds
  nothing: `daysKept >= 0` and `daysKept <= loan.days + 180143985094819` (the rule's `Assumes:`
  lines). On the domain, `loan.days + 180143985094819` is below `2^53` in size, so the route's
  double comparison is the integer one.
- Output: `{ status, lateFee }`, the loan's new status and its late fee in cents; or
  `{ refused: 'alreadyReturned' }`.

## What the source leaves unspecified

- A loan with days below 1 or above 28: only the old service can store one. The rule does not
  exclude it; the claim covers every `int`.
- `-0`: `Number.isSafeInteger(-0)` holds, but `Math.max(0, x)` never returns `-0`, and `-0` days
  kept is the integer 0 for every comparison and subtraction here.
