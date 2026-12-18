# 13. Operations that refuse, read linked records, own their machine fields, and limits across records

Status: accepted, and built in four steps: refusals, reads, machine fields only operations move, and
limits. Each step lists what it changed under "Built".

## Context

Three product briefs went through the vinegar evaluation (the `evaluate-vinegar` skill). Each was
written in plain words by someone who had never seen pickle's shape language:
- **a**, a tool library: deposits, a late fee of 1.50 a day past a 7-day due day capped at the
  deposit, at most 3 open loans per member, a staff role, paged lists.
- **b**, loyalty points on a customers table the shop already keeps: a point per whole 1.00, gold
  customers earn double, refuse a purchase of 0.00 or less or over 5000.00, rewards, a balance
  that never goes below zero.
- **c**, a shipping-quote library: half-kilo steps by zone, a free or half-price threshold, a 30 kg
  limit.

Each brief was run three times: once by an agent with no plugin, and twice by agents with vinegar.
All nine projects passed `pickle check`. Their dev builds:

| run     | build    | gate rounds | repairs | model calls | cost  | why it failed                                        |
| ------- | -------- | ----------- | ------- | ----------- | ----- | ---------------------------------------------------- |
| a-bare1 | failed   | 0           | 0       | 13          | $0.13 | the refused range written as `Assumes:` lines        |
| a-vin1  | failed   | 4           | 8       | 25          | $0.64 | the logic could not refuse a loan in the wrong state |
| a-vin2  | verified | 3           | 4       | 20          | $0.40 |                                                      |
| b-bare1 | verified | 1           | 0       | 20          | $0.33 |                                                      |
| b-vin1  | failed   | 4           | 8       | 26          | $0.54 | the logic could not refuse a purchase or redemption  |
| b-vin2  | failed   | 4           | 9       | 28          | $0.68 | the logic could not refuse; it threw instead         |
| c-bare1 | verified | 2           | 1       | 17          | $0.26 |                                                      |
| c-vin1  | verified | 1           | 0       | 15          | $0.20 |                                                      |
| c-vin2  | failed   | 0           | 0       | 10          | $0.08 | a question: a rule used a word another rule defined  |

The library brief went well. The two service briefs found four things the shape language cannot
say, and every service run either failed on them or worked around them:

1. **An operation cannot refuse.** A service refuses a request before its logic runs: a bad body
   (400), a missing link (422), a broken assumption (422), a role (403). After the logic, only the
   state machine can refuse (409). Yet "not enough points", "the loan is not out" and "a fourth
   open loan" are the business saying no, and they depend on the record. The logic must give back
   a result, so it cannot say no. Three runs failed here. The two that passed changed the meaning:
   b-bare1 answers 200 with `"redeemed": false`, and a-vin2 leaves a cancelled loan as it was and
   answers 200.
2. **An operation cannot read a linked record.** Handing over a loan needs the tool's deposit;
   recording a purchase needs the customer's tier; redeeming needs the reward's cost. The logic
   sees only its own record and its input, so all six service runs asked the caller to send the
   deposit, the tier or the cost, and trusted it. A caller could send a lower deposit or claim to
   be gold.
3. **A plain transition route skips an operation's logic.** Every machine field gets
   `POST /<entities>/:id/<field>`. When an operation moves the same field and works something out
   on the way, such as `markReturned` working out the late fee, the plain route moves a loan from
   out to returned with no fee. The agents noticed, and limited the plain route to staff.
4. **No limit across records.** "A member has at most 3 loans that are requested or out" counts
   other records. No operation sees them, and creating a record runs no logic. Two runs left the
   limit out and said so. One kept a counter on the member that nothing ties to the loans.

Two findings were about the projects, not pickle: a-bare1 wrote the refused range as an
`Assumes:` line, which vinegar already teaches against, and c-vin2 wrote a rule that leaned on a
word another rule defined. The model reads one rule at a time, so it asked what the word meant.

## Decision

### Refusals

An operation may list the reasons it refuses:

```yaml
operations:
  redeem:
    on: Account
    input:
      reward: Reward
    changes: [balance]
    refuses: [notEnoughPoints]
```

Each reason is a name in camelCase. The logic gives back either its usual result or
`{ refused: "<reason>" }`, with one of the listed reasons. Its type says so, so the logic cannot
make up a reason. When the logic refuses, the route writes nothing and answers 422 with
`{ "error": "refused", "reason": "notEnoughPoints" }`. That is the same status as a broken
assumption, so a scenario's "Then the redemption is refused" reads one status whichever refused it.

- Rules say when a request is refused, and their scenarios show it. The logic prompt names the
  reasons and the result's form.
- The properties are checked only on calls that are not refused: a refused call changes nothing,
  so no bound, sum or order can break. A refusal with a reason the operation does not list fails
  every property of the operation.
- The invariants checked at run time are skipped on a refusal, for the same reason.
- `contract.json` lists each operation's reasons, so steps and clients know them.
- An operation that refuses cannot change or give back a field named `refused`.
- `Assumes:` lines stay. They bound a single input number and are checked before the logic, with no
  model involved. A refusal is for what depends on the record or on two numbers together, such as
  a cost more than the balance.

### Reads

An operation may read the records that links point at:

```yaml
operations:
  handOver:
    on: Loan
    reads: [tool]
    changes: [status, deposit]
```

Each name in `reads` is a link: a field of the operation's entity, or of its input, whose type is
an entity. The logic gets the linked record's id and fields:
- A read field of the entity, such as `tool`, arrives as `input.tool` with the tool's id and
  fields, so a rule can say "the tool's deposit". The name must not clash with the entity's name
  or an input field.
- A read input field, such as `reward`, arrives as the reward's id and fields in place of its id
  alone. The id stays, because an operation that reads the record it is given often gives the link
  back: `move` reads the project it moves a task to, and returns `input.to.id` as the task's
  project.

The route reads each record in the same transaction as the write, after it checks the links. A
link of the entity that names no record is answered like a missing link, 422.

### Machine fields only operations move

`allow` may give a machine field no roles at all:

```yaml
allow:
  Loan.status: []   # nobody moves a loan directly: only handOver, markReturned and cancel
```

Nobody may then move the field by itself, so it gets no plain transition route, and the operations
that change it are the only way to move it. Their logic always runs. An empty list stays a
`bad-allow` problem for an entity or an operation. A closed field that no operation changes could
never move, which is a `never-moves` problem.

A plain route stays the default, because a field can need both. In `examples/todo`, people move a
todo along its states themselves, and the `archive` operation moves done todos to archived. Taking
the route away whenever an operation changes the field would break that.

### Limits across records

The shape may limit how many records link to one record:

```yaml
limits:
  Loan.member:
    atMost: 3
    while:
      status: [requested, out]
```

This reads: at most 3 loans link to one member while their status is requested or out. A write
that would break a limit is refused with 422 and `{ "error": "limit-reached", ... }`. The check
runs in the write's transaction, before the write, on every route that can create such a record,
move its link, or move its status into the listed states. Two writes at once for the same member
must not both pass. The store port already promises that transactions do not interleave, so a
count taken in the write's transaction still holds when it writes, and no lock is needed (see
"Step 4" under "Built").

## Consequences

- The logic's result type changes for operations that refuse, and the property runner learns the
  refused form. Operations that refuse nothing are unchanged, byte for byte.
- Reads widen the logic's input, so cached logic bodies for operations with reads are written
  again. Operations without reads keep their cache keys.
- `allow` with an empty list for a machine field was a problem before, so no shape that passed
  `pickle check` changes meaning.
- Limits need no change to the store port: they count with `find`, in a transaction, and the port
  already promises transactions do not interleave.
- The two project findings go into vinegar: when to write an `Assumes:` line and when to refuse,
  and that each rule must define the words it uses.

## Built

### Step 1: refusals

- The shape reader takes `refuses` and reports `bad-refuses`, a reason that is not camelCase,
  `duplicate-reason` and `refused-field` (`spec/pickle/features/operations.feature`).
- The types module writes `<Operation>Refusal`, and the logic file, the logic prompt and each check
  file give the logic the result type `<Operation>Output | <Operation>Refusal`.
- The checked call in every operation route answers `refused(reason)` before the invariants and
  before anything is written. The contract lists the reasons.
- The property runner (`packages/testkit/src/properties.ts`) checks no property on a refused call,
  and fails a reason the operation does not list, or a refusal that carries anything else.
- `examples/team-tracker` refuses assigning a done task (`taskDone`) and moving a task that has
  started (`taskStarted`). Before, both answered 200 and changed nothing, the same silent no-op the
  briefs fell back on. Its acceptance test checks the 422, the reason and the row Postgres keeps,
  and that a missing link is still named first. Four mutations of the built app were each caught:
  a route that ignores the refusal, logic that does not refuse, the wrong reason, and the wrong
  status.
- Operations that refuse nothing build byte for byte as before: stage 2 on hello, notes, pilot
  and todo differs only in the runtime files this step changed.

### After step 1: the failed runs again

The runs that failed were run again with fresh agents, and a bare one besides:

| run     | build    | gate rounds | repairs | model calls | cost  | why it failed                                        |
| ------- | -------- | ----------- | ------- | ----------- | ----- | ---------------------------------------------------- |
| a-bare2 | verified | 1           | 0       | 15          | $0.27 |                                                      |
| a-vin3  | verified | 1           | 0       | 16          | $0.32 |                                                      |
| a-vin4  | failed   | 0           | 0       | 14          | $0.14 | trees assumed what no `Assumes:` line said           |
| b-vin3  | verified | 3           | 2       | 19          | $0.37 |                                                      |
| b-vin4  | verified | 1           | 0       | 20          | $0.34 |                                                      |
| c-vin3  | verified | 1           | 0       | 15          | $0.21 |                                                      |

Every run that needed to say no used `refuses`, and every generated body returns the refusal
before it computes anything. Two findings are new:
- **a-vin4: a tree assumed what the rule did not.** Its rules had no `Assumes:` lines, but the
  model read "for a member with fewer than 3 open loans" in one rule and "with 3 or more" in the
  next as assumptions, so together they left no input. The prompt already says the assumes come
  from `Assumes:` lines only; a tree for a rule with none now assumes nothing, whatever the model
  wrote, as a tree's pattern is read only for a rule with a `@pattern` tag.
- **a-bare2: fields only operations should set are sent on create.** A loan's `lateFee`, `daysOut`
  and `deposit` are written by operations, but the create route takes them from the caller like
  any other field. This is the same gap as machine fields only operations move, for fields that
  are not machines.

a-bare2 had no plugin, but it found pickle's design notes and read this ADR, so it is not a blind
run.

### Step 2: machine fields only operations move

- `allow` may give a machine field no roles, which closes it (`spec/pickle/features/roles.feature`).
  An empty list stays `bad-allow` for anything else. A closed field that no operation on its
  entity changes is `never-moves`, since nothing could ever move it. Closing a field gives no role
  to anyone, so it needs no `roles` and may close a field of an entity that needs no sign-in.
- A closed field has no transition route, in the routes file and in the contract, and the routes
  file imports only what its routes use. The operations that change the field still check each
  move against the machine.
- `examples/team-tracker` closes `Project.status`: `archive` and `reopen` move it, and refuse a
  project already archived or still active. Its acceptance test checks that `POST
  /projects/:id/status` is a 404 that changes nothing, that each operation moves the row in
  Postgres, that a refusal keeps the row, that a member is refused both, and that the contract
  lists the two operations with their roles and no status route.

### Step 3: operations read linked records

- An operation lists `reads`: links of its entity, or of its input, whose records its logic gets
  (`spec/pickle/features/operations.feature`). A name that is not a link is `unknown-read`, a name
  listed twice `duplicate-read`, and `reads` that is not a list `bad-reads`. A link of the entity
  that is read takes its name in the input, so it must not be the entity's own name in camelCase
  (`duplicate-field`). A job cannot run an operation that reads yet (`link-in-job`): the job
  template would have to load the records too.
- `features/reads.feature` says once which links an operation reads, and the types, the signature,
  the property checks' input, the route and the contract all ask it. A record that is read arrives
  with its id and its fields, typed as the entity (`Project`, not `ProjectFields`), so an operation
  that reads the record it is given can give the link back.
- The route checks the request's links, then reads each record in the same transaction as the
  write, in the order `reads` lists them. A link of the record that names no record answers 422
  `link-not-found`; a stored record that cannot be decoded is logged and answers 500. Nothing is
  written in either case.
- `examples/team-tracker`: `assign` reads the task's project and `move` reads the project it is
  given; each refuses `projectArchived`. The acceptance test checks both refusals and that the
  rows stay as they were, that the project is read again on each request (reopening lets the same
  request through), that a task leaves an archived project but does not enter one, that `move`
  gives back the project's own id, that a project row deleted behind the service's back is
  answered as a missing link and an unreadable one as a 500, and that the contract says which
  records each operation reads. Seven mutants of the logic and the route (ignoring the archive in
  either operation, keeping the old project, reading the wrong record, answering a gone project
  with 500, skipping the decode, reading the task's project in `move`) each fail it.

### Step 4: limits across records

- The shape file's `limits` maps a link, such as `Task.assignee`, to `atMost`, a whole number
  from 1 to 10000, and an optional `while`: one machine field of the entity and the states in which a
  record counts (`spec/pickle/features/limits.feature`). The problems are `bad-limits`,
  `unknown-limit` (a name that is not an entity's link), `bad-limit`, and `unknown-while` (a field
  that is not a machine field, or a state its machine does not have). A limit on an owned entity
  is `owned-limit`: each caller sees only their own records, so a count would miss everyone
  else's. A job whose operation moves a field a limit counts by is `limit-in-job`, as a job cannot
  check a limit yet. A job cannot change a link either (`link-in-job`), so no job can break one.
- The routes check the limits a write could break, in the write's transaction, after the links
  and the rules and before the write: the create route checks every limit of its entity, the route
  that moves a machine field checks the limits that count by it, and an operation's route checks
  those whose link or field it changes. Other routes have no check.
- The runtime's `reachedLimit` decides from the row before and after the write. A row that
  counted toward the same record before is not counted again, so starting a task to do, or
  assigning a task to the member who has it, is never refused. Otherwise it counts the other rows
  with `find`, one call per counted state, reading at most `atMost` rows in all. That is why
  `atMost` is kept to 10000: a count method on the store port would read none, and is left for
  when a limit needs more.
- The decision asked for a row lock. None was needed: the store port promises that transactions
  do not interleave, the SQLite store serializes them, and the Postgres store takes one advisory
  lock in every transaction, across processes too. The store conformance suite already tests both.
  So a count taken in the write's transaction still holds when it writes, and nothing has to be
  rolled back.
- The contract adds `422 {"error": "limit-reached", ...}` to each route that checks a limit, and
  says the limit in words.
- `examples/team-tracker` gives each member at most three open tasks (`Task.assignee`, while the
  status is `todo` or `doing`). Its acceptance test checks the 422 and that nothing is stored,
  from a new task, an assignment and a done task moved back to in progress; that a member's own
  task, starting a task, moving a task to another project and another member are not refused; that
  finishing a task makes room for exactly one more; that links, the machine and `taskDone` answer
  first; that twenty creates and twelve assignments sent at once leave exactly three, sent to one
  service and then, eight rounds over, spread over two on one database; and that the contract
  names the limit on exactly the three routes that check it. Seven mutants each fail it: skipping
  the check in the create, move or assign route, counting a row that already counted, refusing
  only past `atMost`, counting every state, and taking out the Postgres store's transaction lock.
  The last one passed a first version with one round over two services: a round can only catch two
  processes interleaving as the third open task is stored. With eight it failed eight runs out of
  eight.
