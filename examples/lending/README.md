# examples/lending

A tool library's lending service, built by pickle on the tables of
[examples/legacy-lending](../legacy-lending), the hand-written service it replaces. It is where
pickle's brownfield path ends ([ADR 0014](../../docs/adr/0014-brownfield-from-a-running-service.md)):
from a running service to a pickle project, proven to answer as the old one does by
`packages/e2e/test/lending-differential.test.ts`.

## How it was made

```sh
PICKLE_DATABASE_URL=<the old service's database> bun run pickle schema --dir examples/lending
bun run pickle reverse --dir examples/lending
bun run pickle routes --dir examples/lending --from examples/legacy-lending/src/main.ts
```

- `schema.lock.json` is the old service's tables, as `pickle schema` read them from Postgres.
- `pickle reverse` drafted `shape.yaml` from it, with no model: three entities that adopt the
  three tables, the links, money in cents, and the loan's states. It left out a member's email,
  which may be null, and join time, which pickle has no type for; the database fills both in.
- `routes.lock.json` is the old service's eight routes, read from its syntax tree, each with the
  fields its handler reads and the functions it calls. Seven were routes the draft already has.
  The eighth, `POST /loans/:id/return`, had none.

Then a person added what only the code knows, reading the functions each route reaches:
- `out -> returned` is the loan's one move, and `allow` closes `Loan.status`, so only giving a
  loan back moves it.
- `allow` closes `Loan.lateFee` too. A lend cannot name a late fee, a loan starts with none, and
  only giving it back works one out, as in the old service.
- `giveBack` is the old return, and `features/returning.feature` holds its rules: no late fee
  when a tool comes back in time, 50 cents for each day past the loan's days, and a loan cannot
  be given back twice. `return` is a word pickle keeps for itself, so the operation has a new
  name, and so its route is `POST /loans/:id/give-back`.
- `limits` holds the lend's two checks: a tool is out on one loan at a time, and a member has at
  most three tools out. Every write that could break one checks it in its transaction, as the
  old service's row locks do.

The build took one round and five model calls, with no repairs.

## How the files connect

| File | What it says | Where it came from |
| --- | --- | --- |
| `schema.lock.json` | The old tables | `pickle schema`, from the old service's database |
| `shape.yaml` | Entities, the machine, `giveBack`, limits, the tables they adopt | `pickle reverse`, then a person |
| `routes.lock.json` | The old routes, and what each runs | `pickle routes`, from the old service's code |
| `features/returning.feature` | The rules of `giveBack` | A person, from the old `giveBack` function |

## Beside the old service

Both services can run on one database: neither changes a table. Their contracts differ, by
design. The new one is pickle's contract: callers sign in, fields are named as the shape names
them (`member`, not `member_id`), a refusal is a 422 with a reason where the old service said 400,
404 or 409, the return is `POST /loans/:id/give-back` and replies `{"loan": ...}`, and a list is
a page, `{"items", "next"}`. The differential test says each request in each service's own words,
and compares what was taken, what came back and the rows left.

## What it does not do yet as the old service does

Each of these is a gap in pickle, not in this project. The differential test names each one and
checks that it is still there, so a change to pickle that closes one fails the test until the
entry is removed.

| Name | The old service | The new one | What pickle needs |
| --- | --- | --- | --- |
| create-checks | Refuses a blank name, a deposit below zero, and days outside 1 to 28 | Takes them | Rules that check a record before it is made |
| create-defaults | Makes a tool with no deposit, at 0 | Refuses a tool with no deposit | A field the create route may leave out, with its starting value |
| nullable-columns | Keeps a member's email | Has no field for it | A field that may hold nothing |

Closed so far:
- **operation-only-fields**: the new service took the late fee a lend gave. `allow: Loan.lateFee:
  []` now leaves the fee to `giveBack`, so the differential test lends with the same fields on
  both sides. A lend that names a late fee is still answered differently: the old service ignores
  the field, and the new one refuses it with 400, as it refuses any field it does not take.
  Neither stores the fee, and the test checks both. The rebuild took three gate rounds and two
  model calls: the step definitions still sent a late fee when they made a loan, and the build
  took it out.
