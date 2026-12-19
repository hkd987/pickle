# examples/lending

The tool library's lending service, built by pickle on the tables of
[examples/legacy-lending](../legacy-lending), the hand-written service it replaces. Both services
read and write the same rows. A differential test sends the same requests to both. It checks that
they take and refuse the same ones and leave the same rows, and it names the one gap left.

It is where pickle's reverse path ends: from a running service to a pickle project
([ADR 0014](../../docs/adr/0014-brownfield-from-a-running-service.md)). pickle read the old
service's tables and routes, and drafted the shape file. A person then wrote the old service's
rules down.

Three files here say what the service does:
- `shape.yaml`, the shape file, says what exists. Here that is three entities, or kinds of record
  (`Member`, `Tool` and `Loan`), the loan's states, and the operation `giveBack`, which gives a
  loan back.
- `features/returning.feature`, a feature file, holds the rules of `giveBack`. A rule is a sentence
  that must always hold. Each has scenarios, worked examples that show it.
- `pickle.json` names those files, and says the project is a Bun service.

## Run it

You need a Postgres database, and the setup in the [root README](../../README.md)'s quick start:
Bun, `bun install`, and `bun tools/fetch-deps.ts`. Then, from the repository's root:

```sh
bun run pickle build --release --dir examples/lending

# The old service makes the tables. The new one adopts them, and never creates a table.
DATABASE_URL=postgres://user@localhost:5432/library \
  bun examples/legacy-lending/src/main.ts serve --port 8080

# In a second shell: the new service, on the same database.
PICKLE_DATABASE_URL=postgres://user@localhost:5432/library PICKLE_API_TOKENS=ada=secret \
  bun examples/lending/.pickle/build/app/src/main.ts serve --port 8081

# In a third: store a member through the new service, and read it through the old one.
# On an empty database, Ada is member 1.
curl -X POST localhost:8081/members -H 'authorization: Bearer secret' \
  -H 'content-type: application/json' -d '{"name": "Ada"}'
curl localhost:8080/members/1
```

A release build (`--release`) never asks a model, the language model that writes code. It builds
from `.pickle/cache`, where earlier dev builds committed the code a model wrote.

Every route of the new service needs a signed-in caller. `PICKLE_API_TOKENS=ada=secret` lets the
caller `ada` sign in with the token `secret`. `.pickle/build/app/contract.md` lists every route,
with its body, its reply and its errors. The service also serves screens for its records at
`/ui/`.

## How it differs from the old service

Neither service changes a table, so both can run on one database, and each reads the rows the
other writes. They speak different contracts by design: the new one speaks pickle's.

| | The old service | The new one |
| --- | --- | --- |
| Sign-in | None | Every route needs a signed-in caller |
| Field names | `member_id`, `tool_id`, `deposit_cents`, `late_fee_cents`, `days_kept` | `member`, `tool`, `deposit`, `lateFee`, `daysKept` |
| Give a loan back | `POST /loans/:id/return`, which replies with the loan | `POST /loans/:id/give-back`, which replies `{"loan": ...}` |
| A member's loans | `GET /loans?member_id=1`, a list | `GET /loans?member=1`, a page: `{"items", "next"}` |
| Lists of members and tools | None | `GET /members`, `GET /tools` |
| A bad body | 400 `{"error": "name must be a non-empty string"}` | 400 `{"error": "invalid-request", "problems": [...]}` |
| A field the route does not take | Ignored | Refused with 400 |
| A lend to a member or tool that does not exist | 404 | 422 `link-not-found` |
| A tool that is out, or a fourth tool for one member | 409 | 422 `limit-reached` |
| A loan given back twice | 409 `already returned` | 422 `{"error": "refused", "reason": "alreadyReturned"}` |
| Days kept below 0 | 400 | 422 `precondition-failed` |

The two keep requests from racing in different ways. The old service locks the member's and the
tool's rows. The new one takes one lock that all of its own transactions share, and counts loans
without waiting for the old one's row locks. So a lend sent to each service at the same moment
could lend one tool twice. This follows from the code; no test sends lends to both at once.

## How it was made

### 1. pickle read the old service

```sh
PICKLE_DATABASE_URL=<the old service's database> bun run pickle schema --dir examples/lending
bun run pickle reverse --dir examples/lending
bun run pickle routes --dir examples/lending --from examples/legacy-lending/src/main.ts
```

- `pickle schema` read the old tables from Postgres into `schema.lock.json`.
- `pickle reverse` drafted `shape.yaml` from that file, with no database and no model. Each table
  became an entity that adopts it, with its links, its money in cents and the loan's two states.
- `pickle routes` read the old service's eight routes from its syntax tree into
  `routes.lock.json`. Each lists the fields its handler reads and the functions it calls.
- Seven of the eight routes matched routes the draft already had. The eighth,
  `POST /loans/:id/return`, had none: it was the operation left to write.

What the draft gave each field:
- A member's email is `email?: text`. The `?` says it may hold null, as its column may, so a
  request may leave it out or send null.
- The deposit and the late fee got a default of 0 under `fields`, because the database fills in 0.
- Each field got its column's limit under `fields`. A name or an email may be 1,000,000,000
  characters, as a `TEXT` column has no bound. The days may be up to 2,147,483,647, as an `INTEGER`
  holds.
- A deposit or a late fee may be 2^53 - 1 cents, the most a `BIGINT` column and a JavaScript number
  both hold.
- `joined_at` was left out. pickle has no type for a time, and the database fills it in.

### 2. A person added what only the code knows

The person read the functions each route reaches, as `routes.lock.json` lists them:
- **The loan's one move.** `out -> returned` is its only transition. `allow: Loan.status: []`
  closes the field: no caller may set it, so only giving a loan back moves it.
- **The late fee.** `allow: Loan.lateFee: []` closes that field too. A lend cannot name a late
  fee, and a loan starts with none. Only giving it back works one out, as in the old service. A
  closed field takes no default, so the drafted default went.
- **The return, as the operation `giveBack`.** Its rules are in `returning.feature`. A tool given
  back in time costs no late fee, and one given back late costs 50 cents for each day past the
  loan's days. No loan is given back twice.
- `return` is a word pickle keeps for itself, so the operation has a new name. pickle names an
  operation's route after it, so the route is `POST /loans/:id/give-back`.
- **The lend's two checks**, under `limits`: a tool is out on one loan at a time, and a member has
  at most three tools out. Every write that could break one checks it inside its transaction.
- **What a new record is checked for**, under `fields`. A name or an email must not be blank, and
  a deposit is never below 0. A loan is for 1 to 28 days, which is closer than the drafted
  `INTEGER` limit, so that limit went.
- **A bound on the days kept.** A late fee must fit in its field. So `returning.feature` assumes
  the days kept is at most the loan's days plus 180,143,985,094,819. That is the most days past
  them whose fee, at 50 cents a day, fits in 2^53 - 1 cents.

That `Assumes:` line bounds one input by another. The service checks it against the loan it
loaded, and refuses a request outside it with 422. The property check, which tries each rule on
random inputs, draws only inputs that meet it.

### What the build cost

A dev build asks a model only for what `.pickle/cache` lacks, and only for three things:
- a rule tree for each rule: the rule restated as a claim pickle can check;
- the logic of each operation;
- the step definitions of each feature file, which run its scenarios.

Gates then decide whether the code is accepted: the type check, lint, the property checks and
every scenario. A round is one pass of the gates.

The first dev build took one round and five model calls, with no repairs. Tagging `back-late` for a
proof later wrote its rule tree, the logic of `giveBack` and the steps of `returning.feature` again:
one more round, three model calls.

## How the files connect

| File | What it says | Where it came from |
| --- | --- | --- |
| `pickle.json` | The project: its files, the Bun service profile, 200 random inputs for each property check | A person |
| `schema.lock.json` | The old tables | `pickle schema`, from the old service's database |
| `shape.yaml` | Entities, the loan's states, `giveBack`, `allow`, `limits`, `fields`, and the tables they adopt | `pickle reverse`, then a person |
| `routes.lock.json` | The old routes, and what each runs | `pickle routes`, from the old service's code |
| `features/returning.feature` | The rules of `giveBack` | A person, from the old `giveBack` function |
| `.pickle/cache` | The rule trees, the logic of `giveBack` and the step definitions a model wrote | Dev builds |
| `leadline.json` | Where Leadline finds the built rules and logic, and which commit of code-proof, its proof checker, re-checks the proof | A person |
| `.leadline/evidence` | The proof of `back-late` | Leadline's proof lane, once a person chose the rule |

## The proved rule: back-late

`back-late`, the rule for the late fee, is tagged `@prove @pattern:total`. `@pattern:total` asks
that `giveBack` never fails, and gives a result the rule allows. `leadline.json` beside
`pickle.json` lets Leadline prove it. The proof is committed under
`.leadline/evidence/giveBack/back-late`.

It is proved on Leadline's model of `giveBack`. On that model, a loan that is out and kept past its
days is given back. Its late fee is 50 cents for each day past them, and fits its field. That holds
for every loan's days and days kept that the `int` type and the `Assumes:` lines admit. It includes
days outside 1 to 28, which only the old service can store.

The proof is about Leadline's model of the function, written in Lean, not about the TypeScript
itself. The proof's `LEDGER.md` maps one to the other, and 128 inputs run through both gave the
same answers.

Each build has Leadline re-check the proof with Lean, and prints `proof: proved on the model`. The
differential test fails if the release build's report does not say so. Without Leadline and Lean,
the rule is `not proved`, and the build still passes. `bun tools/fetch-deps.ts` sets up both.

## How it is tested

[lending-differential.test.ts](../../packages/e2e/test/lending-differential.test.ts) runs both
services, each on a Postgres database of its own made from the same `schema.sql`. It says each
request once, and sends it to each service in that service's own words. It compares whether each
took it, the records each replied with, and at the end the rows each left.

- A scripted day asks every route and rule of the old service.
- 400 requests drawn at random follow. Now and then they send a blank name, or an email left out,
  null or blank. Others leave a deposit out, or send one below zero or past 2^53 - 1 cents, or
  lend for days outside 1 to 28.
- The random requests also send names over 10,000 characters, and days kept near the bound.
- Six lends of one tool sent at once lend it once on each side. Four lends to one member sent at
  once leave three tools out on each.
- pickle's types stop at 10,000 characters of text and 9,999,999,999,999 cents of money. The test
  sends values past them: names of 10,001 and 900,000 characters, deposits of 10^13 and 2^53 - 1
  cents, and a late fee of 9,007,199,254,740,950 cents.
- Both services take those values, and both refuse a deposit of 2^53.
- Each service then runs on the other's database, and answers every read as it does on its own.
- A lend that names a late fee stores none on either side.
- The release build's report gives `back-late` the assurance `proved-on-model`.

```sh
bun tools/with-postgres.ts bun test packages/e2e/test/lending-differential.test.ts
```

It needs PostgreSQL's server programs (`initdb` and `pg_ctl`), and Leadline and Lean for the proof.

## What it does not do yet as the old service does

Each entry here is a gap in pickle, not in this project. The differential test names each one and
checks that both services still do what the table says. So a change to pickle that closes a gap
fails the test until its entry is removed, here and in the test.

| Name | The old service | The new one | What pickle needs |
| --- | --- | --- | --- |
| request-size | Takes a request over 1 MB (Bun's default limit is 128 MB) | Refuses a request over 1 MB with 413 | A service's own request size |

### Where they differ by design

The new service refuses days kept past the loan's days plus 180,143,985,094,819, with 422, as the
rule's `Assumes:` line says. The test sends a loan of 7 days kept one day past that bound
(180,143,985,094,827 days), and one kept 999,999,999,999,999 days.

The old service takes both. It charges a fee past 2^53 - 1 cents, where a JavaScript number no
longer holds every whole number.

A lend that names a late fee is also answered differently. The old service ignores the field, and
the new one refuses it with 400, as it refuses any field it does not take.

### Gaps closed so far

Each of these was once an entry in the table above. pickle learned to say it, and the entry became
a check that both services agree. The "Closing a gap" parts of
[ADR 0014](../../docs/adr/0014-brownfield-from-a-running-service.md#built) tell each in full.

A mutant is a copy of the old service, of pickle or of the new shape file, with one bug put in on
purpose. Each mutant below fails the test.

- **assumes-between-inputs**
  - Before: the new service refused days kept past 180,143,985,094,819 for every loan. So a loan of
    7 days kept 180,143,985,094,820 days, whose fee of 9,007,199,254,740,650 cents fits, was charged
    by the old service and refused by the new.
  - Now: an `Assumes:` line may be bounded by another input. Its `ref` names that input, and its
    min and max count from that input's value.
  - Both services charge a loan of 7 days kept 180,143,985,094,826 days 9,007,199,254,740,950
    cents. One day more, the new one refuses.
  - Two mutants of pickle fail the test: one counts the bound a day short, and one drops what bounds
    it. The rebuild took four model calls.
- **value-bounds**
  - Before: the old service took a name of any length and a deposit up to 2^53 - 1 cents. The new
    one refused text past 10,000 characters and money past 9,999,999,999,999 cents.
  - A record the old service stored past those limits was answered 500 by the new one, alone and in
    every list that held it.
  - Now: a field may give its own `limit` under `fields`, and `pickle reverse` drafts each
    column's. A list also leaves out a row it cannot read, and logs it with its id.
  - Seven mutants of the old service fail the test. One caps a text at 10,000 characters, and one
    cuts an email short. Two cap a deposit at 9,999,999,999,999 or take one up to 2^53. The others
    cap the fee, cap the days kept, and read a large number back one less.
  - Three mutants of the new shape fail it too, each with a limit taken away or narrowed.
  - The limits asked no model. The `Assumes:` line took five model calls, for two rule trees, the
    logic and the step definitions twice, as the feature's text changed.
  - Two more calls went on a line that bounded the days kept by the loan's days, which a rule tree
    could not say then. The build asked about it instead of guessing.
- **operation-only-fields**
  - Before: the new service took the late fee a lend gave.
  - Now: `allow: Loan.lateFee: []` leaves the fee to `giveBack`, so neither service stores one from
    a lend. A mutant of the old service that stores it fails the test.
  - The rebuild took three rounds and two model calls. The step definitions still sent a late fee
    when they made a loan, and the build took it out.
- **create-checks** and **create-defaults**
  - Before: the new service took a blank name, a deposit below zero and a loan for 0 or 29 days. It
    refused a tool with no deposit.
  - Now: `fields` says what the old service checks, and the new one checks it before anything is
    written. The scripted day and the random requests send each case to both.
  - Four mutants of the old service fail the test. One takes a blank name, one gives a deposit 1.00
    when it is left out, one takes deposits down to -0.05, and one lends for 0 days.
  - The rebuild asked no model. pickle writes the checks from the shape, and kept the step
    definitions.
- **nullable-columns**
  - Before: the new service had no field for a member's email, so it stored null where the old one
    kept an address.
  - Now: `email?: text` may hold null. A request may leave it out or send null. A blank email, or
    one that is not text, is refused. Both services take and refuse the same members, and keep
    the same emails.
  - Six mutants of the old service fail the test. Three take a blank email, store every email as
    null, or trim an email. Three store a left-out email as empty, refuse a null email, or leave the
    email out of what is read back.
  - The rebuild asked no model.
