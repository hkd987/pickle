# Project files: reference

## Problems

`pickle check` and `pickle build` report these about the project's files: pickle.json, the shape
file, the feature files, the project's own adapters, its profile and its cache. Each is an error,
and stops the build.

| code          | what it means, and what to do                                                         |
| ------------- | ------------------------------------------------------------------------------------- |
| `no-config`   | there is no pickle.json in the folder; run pickle in the project's folder, or pass `--dir` |
| `bad-config`  | pickle.json is not valid JSON, or a setting in it is wrong; the message names the setting |
| `no-shape`    | the shape file pickle.json names is missing                                           |
| `bad-shape`   | the shape file is not valid YAML                                                      |
| `no-features` | no feature file matches the `features` patterns in pickle.json                        |
| `no-adapter`  | pickle.json binds a port with the project's own adapter, but `adapters/<port>.ts` is missing |
| `no-profile`  | a service's profile cannot be found: no built-in profile has its name, or its folder holds no TypeScript files; use `builtin:bun-service` |
| `cache-entry` | a file in `.pickle/cache` was changed after pickle wrote it, has no digest, or is not a JSON object; restore it from git, or delete it and run a dev build. Never edit the cache by hand |
| `stale-cache-entry` | a warning: no rule, operation, function or feature file uses a file in `.pickle/cache`, usually because a rule's id was changed or a rule removed; delete that file |

## What pickle reverse leaves out

`pickle reverse` reports these as it drafts a shape file from `schema.lock.json`. A table left out
is a warning: the old service keeps serving it. A column left out is a warning when the database
fills it in for new rows, because it has a default or may hold null, and an error otherwise,
because the new service could not add a row without it.

| code                   | what it means, and what to do |
| ---------------------- | ----------------------------- |
| `reverse-key`          | the table's key is not the one column `id`; pickle adopts only such tables, so leave it to the old service |
| `reverse-id`           | the table's `id` does not hold whole numbers (smallint, integer or bigint) |
| `reverse-id-default`   | the database does not fill in the table's `id`; make it an identity column or give it a default |
| `reverse-table-name`   | the table's name is not letters, digits and underscores, not starting with a digit |
| `reverse-entity-name`  | the table would be an entity whose name pickle reserves, such as `Class` from `classes`; adopt it by hand under another name in `tables` |
| `reverse-entity-clash` | two tables would be the same entity, such as `tool` and `tools`; adopt the second by hand under another name |
| `reverse-empty`        | no column of the table but its `id` makes a field, and an entity needs one; the other tables are drafted as if it were not there, so a link to it is a plain column |
| `reverse-cannot-add`   | the new service could not add a row to the table, because a column it needs is left out (the warnings before it say which); the table is left out so the draft builds and starts, and a link to it is a plain column |
| `reverse-null`         | the column may hold null, and would be a link or a machine field, which never do; make it NOT NULL, or leave it to the old service |
| `reverse-column-name`  | the column's name is not letters, digits and underscores, not starting with a digit |
| `reverse-type`         | pickle has no field for the column's type, such as a date, a boolean, a uuid or an enum type |
| `reverse-field-name`   | the column would be a field whose name pickle reserves, such as `type`; add the field by hand under another name, with `columns` mapping it to the column |
| `reverse-field-clash`  | two columns would be the same field, such as `member_id` and `member`; add the second by hand under another name |
| `reverse-link`         | a foreign key is not a link: it has more than one column, refers to a table the draft left out, or refers to a column other than `id`; its columns are kept as plain fields |
