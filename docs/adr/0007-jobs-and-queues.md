# 7. Jobs and queues: triggers over operations, state kept in the database

Status: accepted

## Context

A service needs work that no request starts. Some work runs on a clock: archive what is finished,
count what is open. Some work runs after an event: when a todo is done, make a notice. Users
expect both from a backend, and both must keep their state in the same database as the records,
so nothing is lost when a process stops.

Two rules constrain the design. The model keeps to its three outputs (ADR 2), so a job's logic
must be something the model already writes and the gates already check. And a release build is
offline and deterministic (ADR 3), so schedules and queues come from templates and the runtime.

## Decision

**A job is a trigger and an operation.** The shape file's `jobs` section names, for each job, the
entity it reads (`each`), what starts it, and the operation it runs (`run`). The operation is an
ordinary operation from the `operations` section. Its rules, logic, rule trees and checks are
unchanged, and the model writes its body as it would for a route.

```yaml
jobs:
  archiveFinished:
    each: Todo
    schedule: "0 * * * *"
    run: archive          # an operation on Todo with no input
  countTodos:
    each: Todo
    schedule: "0 6 * * *"
    into: Digest
    run: tally            # an operation on Digest; its input is read from each Todo
  announceDone:
    each: Todo
    enters: { status: done }
    into: Notice
    run: announce         # an operation on Notice; its input is read from the Todo
```

**Two triggers.**
- `schedule` is a cron expression in UTC: five fields (minute, hour, day of month, month, day of
  week), or six with seconds first. A field is `*`, or a list of numbers, ranges `a-b` and steps
  `*/n` or `a-b/n`. When both day fields are restricted, a day that matches either one counts, as
  in classic cron. pickle reads the expression when it checks the shape. The generated code holds
  the parsed fields, so the runtime never parses cron.
- `enters` names a machine field of the entity and one of its states. When a record moves into that
  state, the same transaction adds a message to the job's queue (a transactional outbox). The
  runtime does this, not the routes: it watches every update of that entity's table, so a move by a
  route, an operation or another job all count. A record created in that state does not count,
  because creation is not a transition.

**Two bodies.**
- Without `into`, the operation acts on the `each` entity and takes no input. A scheduled job runs
  it on every record. A queue job runs it on the record its message names. Each changed record is
  saved, its transitions checked, and its own messages sent.
- With `into`, the operation acts on the `into` entity. Each of its input fields is read, by name,
  from the `each` record, and must have the same type there. A new `into` record starts from its
  fields' initial values. The operation runs on it once for each record that is read: every record
  for a schedule, so the result is a fold such as a digest, or the one record for a queue. Then
  the new record is stored.

A record whose operation's assumptions are unmet is passed over, so assumptions act as the job's
filter. Anything else that goes wrong stops the run, and none of its writes land: an invariant
broken, a transition refused, or a stored record that does not decode.

**A run is one transaction.** Every read and write of a run happens in one store transaction, so a
digest never mixes two moments and an archive never lands halfway. Transactions do not interleave
(SQLite allows one writer; Postgres takes an advisory lock), so a run holds back writes until it
ends. That is the price of simple, correct jobs. A job over many records belongs in a later
version that can work in batches.

**The database holds the state.** The runtime adds two tables of its own:
- `pickle_job` holds the last slot each scheduled job ran for. A run claims its slot in its own
  transaction, so when several copies of a service run, each slot runs once.
- `pickle_message` holds the queue: the job, the record, the attempts and the last error. The
  worker takes the oldest pending message. In one transaction it runs the job and deletes the
  message. If the run fails, a second transaction counts the attempt. After five attempts the
  message is marked failed and kept, as a dead letter.

**One process does everything.** `serve` answers requests, runs the schedule and works the queue.
`run <job>` runs a scheduled job once, now, outside the schedule, and prints what it did. A missed
slot is not made up: the schedule waits for the next one, as cron does. On the command line, in
the logs and in pickle's tables, a job is named in kebab case, as commands are: the job
`countTodos` is `run count-todos`.

**The store port grows three small methods**, all needed by both adapters and the conformance
suite: `list` after a given id (paging), `find` by equal fields in id order, and `remove` by id.
No SQL crosses the port.

## Consequences

- The model writes nothing new. A job's logic is an operation's logic, checked by the same gates.
  Its scenarios read like any operation's: "a done todo is archived", "tallying an open todo adds
  one to open".
- Jobs and queues need no infrastructure beyond the database the service already has. Delivery is
  exactly once in effect: the work and the message's deletion commit together.
- A queue job sees the record as it is when the job runs, not as it was when the message was sent.
- An operation a job runs is also a route, as every operation is.
- Not yet: time as a value (so "done for a day" cannot be said), batches for large tables, a link
  from a new `into` record back to its source, catching up missed slots, and a wait between the
  tries of a failing message (they follow one another at once).
