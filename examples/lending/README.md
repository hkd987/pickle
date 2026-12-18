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
  three tables, the links, money in cents, and the loan's states. A member's email is
  `email?: text`: the `?` says it may hold null, as its column may, so a request may leave it out
  or send null. The deposit and the late fee start at 0 when a request leaves them out, under
  `fields`, because the database fills in 0. It left out join time, which pickle has no type for;
  the database fills it in.
- `routes.lock.json` is the old service's eight routes, read from its syntax tree, each with the
  fields its handler reads and the functions it calls. Seven were routes the draft already has.
  The eighth, `POST /loans/:id/return`, had none.

Then a person added what only the code knows, reading the functions each route reaches:
- `out -> returned` is the loan's one move, and `allow` closes `Loan.status`, so only giving a
  loan back moves it.
- `allow` closes `Loan.lateFee` too. A lend cannot name a late fee, a loan starts with none, and
  only giving it back works one out, as in the old service. A closed field takes no default, so
  the drafted one went.
- `giveBack` is the old return, and `features/returning.feature` holds its rules: no late fee
  when a tool comes back in time, 50 cents for each day past the loan's days, and a loan cannot
  be given back twice. `return` is a word pickle keeps for itself, so the operation has a new
  name, and so its route is `POST /loans/:id/give-back`.
- `limits` holds the lend's two checks: a tool is out on one loan at a time, and a member has at
  most three tools out. Every write that could break one checks it in its transaction, as the
  old service's row locks do.
- `fields` holds what the old service checks when it makes a record: a name or an email must not
  be blank, a tool's deposit is never below 0, and a loan is for 1 to 28 days.

The build took one round and five model calls, with no repairs.

## How the files connect

| File | What it says | Where it came from |
| --- | --- | --- |
| `schema.lock.json` | The old tables | `pickle schema`, from the old service's database |
| `shape.yaml` | Entities, the machine, `giveBack`, limits, fields, the tables they adopt | `pickle reverse`, then a person |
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
| value-bounds | Takes a name of any length, and a deposit up to 2^53 cents | Refuses a text over 10,000 characters, and money over 9,999,999,999,999 cents | Bounds of a field's own, past its type's |

Closed so far:
- **operation-only-fields**: the new service took the late fee a lend gave. `allow: Loan.lateFee:
  []` now leaves the fee to `giveBack`, so the differential test lends with the same fields on
  both sides. A lend that names a late fee is still answered differently: the old service ignores
  the field, and the new one refuses it with 400, as it refuses any field it does not take.
  Neither stores the fee, and the test checks both. The rebuild took three gate rounds and two
  model calls: the step definitions still sent a late fee when they made a loan, and the build
  took it out.
- **create-checks** and **create-defaults**: the new service took a blank name, a deposit below
  zero and a loan for 0 or 29 days, and refused a tool with no deposit. The shape's `fields` now
  says what the old service checks, and the codec checks it before anything is written. The
  scripted day sends each of these to both services, and the random asks send them now and then;
  both take and refuse the same ones and leave the same rows. Four mutants of the old service
  each fail the test: one that takes a blank name, one whose deposit defaults to 1.00, one that
  takes deposits down to -0.05, and one that lends for 0 days. The rebuild asked no model: the codec
  and the contract are written from the shape, and the step definitions were carried forward.
- **nullable-columns**: the new service had no field for a member's email, so it stored null
  where the old one kept an address. `email?: text` is a field that may hold null: a request may
  leave it out or send null, a blank one is refused, as is one that is not text, and the stores
  read and write null. Both services now take and refuse the same members and leave the same
  emails, in the scripted day and in the random asks, which send an email that is left out, null,
  blank or an address. Six mutants of the old service each fail the test: a blank email taken,
  every email stored as null, an email trimmed, a left-out email stored empty, a null email
  refused, and the email left out of what is read back. The rebuild asked no model.
