# 23. A column no field uses stops the service

Status: accepted. The first step of safe changes to live data. Guided migrations come later.

## Context

A service makes its own tables when it starts, and adds a column for each new field. It never
changes or drops a column. So to the store, a field renamed in the shape file is a new field and a
missing one. The new column started empty, the old values stayed in the old column, and nothing
said so. To the person who renamed the field, that looks like lost data.

Taking a table out of `owned` had a worse form of the same fault. Postgres refused to start, because
the owner policy was still on the table. SQLite has no policy, so the service started and showed
every person's records to every caller.

## Decision

**A service refuses to start when a table it keeps has a column no field uses.** Both stores check
every table before they change any, in the transaction that migrates them. One message names every
such column, and the new fields that have no column yet, since one of them may be the new name. The
service logs it as `migrate-failed` and exits with code 1. Nothing in the database changes.

There are two ways on, and a person chooses:
- **Move the values.** Rename the column to match the field, by hand:
  `ALTER TABLE todo RENAME COLUMN heading TO title`.
- **Leave them behind.** `PICKLE_LEAVE_COLUMNS=todo.heading` says so. It lists columns as
  `table.column`, separated by commas. Set it in the environment, or under `settings` in
  `pickle.json`, where the choice is reviewed and committed. A part that is not `table.column` is
  refused, so a slip is never taken for a yes. The column and its values stay in the database.

A table the service adopts (ADR 12) is another system's, so its other columns stop nothing.

## What this does not do

- **It does not see a renamed entity.** That makes a new table, and the store cannot tell the old one
  from another system's. Seeing it needs the last released shape to compare with.
- **It does not write the migration.** The person renames the column.
- **It does not see a change of meaning.** A field that keeps its name and changes from pence to
  pounds looks the same.

Comparing each new shape with the last released one closes all three as far as they can be closed.

## Consequences

- **Going back to an earlier version stops too, when the later one added a field.** The earlier
  version finds a column it has no field for. The message gives the setting that lets it start, and
  the later version's values are kept. Copies that are already running are not affected: the check
  runs only at start.
- A column someone else added to a table pickle keeps stops the service, until it is listed.
- A job table of pickle's own is checked like any other.
