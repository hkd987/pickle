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
  `fields`, because the database fills in 0. Each field holds what its column holds: under
  `fields`, a name or an email may be 1,000,000,000 characters, as a `TEXT` column has no bound,
  and a deposit or a late fee 2^53 - 1 cents, the most a `BIGINT` column and a JavaScript number
  both hold. It left out join time, which pickle has no type for; the database fills it in.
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
  be blank, a tool's deposit is never below 0, and a loan is for 1 to 28 days. Those days are held
  closer than the limit drafted from their `INTEGER` column, so that limit went.
- `features/returning.feature` assumes the days kept is at most the loan's days plus
  180,143,985,094,819: the most days past them whose late fee, at 50 cents a day, fits in
  2^53 - 1 cents. The line bounds one input by another, so the service checks it against the loan
  it loaded, and the property check draws only inputs that meet it.
- `back-late`, the rule for the late fee, is tagged `@prove @pattern:total`, and `leadline.json`
  beside `pickle.json` lets Leadline prove it. Its proof is committed under
  `.leadline/evidence/giveBack/back-late`. On Leadline's model of `giveBack`, a loan that is out
  and kept past its days is given back with 50 cents for each day past them, and the fee fits its
  field. That holds for every loan's days and days kept that the `int` type and the `Assumes:`
  lines admit, including days outside 1 to 28, which only the old service can store. Each build
  has Leadline re-check the proof with Lean, and prints `proof: proved on the model`.

The build took one round and five model calls, with no repairs. Tagging `back-late` for a proof
wrote its tree, its body and the steps of `returning.feature` again: one more round, three model
calls.

## How the files connect

| File | What it says | Where it came from |
| --- | --- | --- |
| `schema.lock.json` | The old tables | `pickle schema`, from the old service's database |
| `shape.yaml` | Entities, the machine, `giveBack`, limits, fields, the tables they adopt | `pickle reverse`, then a person |
| `routes.lock.json` | The old routes, and what each runs | `pickle routes`, from the old service's code |
| `features/returning.feature` | The rules of `giveBack` | A person, from the old `giveBack` function |
| `leadline.json`, `.leadline/evidence` | Where Leadline finds the rules to prove, and the proof of `back-late` | A person; the proof by Leadline's proof lane, once a person approved the rule |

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
| request-size | Takes a request of up to 128 MB, Bun's default | Refuses a request over 1 MB with 413 | A service's own request size |

Where they differ by design: days kept past the loan's days plus 180,143,985,094,819, from one day
past, such as a loan of 7 days kept 180,143,985,094,827 days, to far past, such as
999,999,999,999,999. The old service takes them and charges a fee past 2^53 - 1 cents, where a
JavaScript number no longer holds every whole number; the new one refuses them with 422, as the
rule's `Assumes:` line says.

Closed so far:
- **assumes-between-inputs**: the new service refused days kept past 180,143,985,094,819 for every
  loan, so a loan of 7 days kept 180,143,985,094,820 days, whose fee of 9,007,199,254,740,650 cents
  fits, was charged by the old service and refused by the new. An assumption may now be bounded by
  another input: its `ref` names that input, and its min and max count from its value. The line
  "the days kept is at most the loan's days plus 180,143,985,094,819" reads that way, and both
  services now charge a loan of 7 days kept 180,143,985,094,826 days 9,007,199,254,740,950 cents.
  One day more, the new one refuses. Two mutants of pickle each fail the test: one that counts the
  bound one day short, and one that drops what bounds it. The rebuild took four model calls.
- **value-bounds**: the old service took a name of any length and a deposit up to 2^53 - 1 cents,
  and the new one refused a text past 10,000 characters and money past 9,999,999,999,999 cents. A
  record the old service stored past them, read by the new one from the same tables, was answered
  500, alone and in every list that held it. (A list now leaves out a row it cannot read, and logs
  it with its id.) A field may now give its own `limit` under `fields`, `pickle reverse` drafts
  each column's, and the shape gives a name and an email 1,000,000,000 characters and a deposit
  and a late fee 2^53 - 1 cents. Both services now take and refuse the same values: a name of
  10,001 and of 900,000 characters, deposits of 10^13 and 2^53 - 1 cents, and a fee of
  9,007,199,254,740,600 cents; both refuse a deposit of 2^53. The random asks send such values
  now and then. The new service run on the old one's database, and the old on the new one's,
  answer every read as each does on its own. Seven mutants of the old service each fail the
  test: a text capped at 10,000 characters, an email cut short, a deposit capped at
  9,999,999,999,999 or taken up to 2^53, a fee capped, the days kept capped, and a large number
  read back one less. So do three mutants of the new shape, each with a limit taken away or
  narrowed. The limits alone asked no model. The `Assumes:` line took five model calls, for two
  rule trees, the body and the step definitions twice, as the feature's text changed. Two more
  went on a line that bounded the days kept by the loan's days, which a rule tree cannot say: the
  build asked about it instead of guessing (assumes-between-inputs).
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
