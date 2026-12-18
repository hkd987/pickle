# 15. A typed client from a service's contract

Status: accepted. The first step toward a UI: a design-library profile comes later.

## Context

A service pickle builds says what it serves in `contract.json`: each route's method, path, access,
summary, body and reply. The test generator reads it, and so does a person. But its types are
words: a reply is `201 with the Loan {"id": int, "member": id of a Member, ...}`, and a list's
filters are in its summary. Code cannot be made from words without guessing, so a caller of the
service, a UI first of all, writes its own types and its own requests, and they drift from the
service.

## Decision

1. **The contract says its types as data too.** `contract.json` keeps `routes`, in words, and
   gains two keys, made from the shape by the same functions:
   - `records`: each entity's record, its `id` first, then each field with its type.
   - `calls`: one for each route, in the order of `routes`, with the same method and path: the
     group and name a client calls it by, its access and roles, its summary, its query, its input,
     the status it answers with, what it gives back, and the reasons it may refuse for.

   A type is a scalar (`int`, `money`, `text` or `bool`), the id of a record of an entity, one of
   a machine's states, or an entity's record. A field may be `nullable` (it may hold null) and,
   in an input or a query, `optional` (a request may leave it out: it has a default, may hold
   null, or is a list's paging or filter). A call gives back a record, a page of records, or an
   object of fields.

2. **Every service build writes a typed client**, `src/client/index.ts`, from that data alone. It
   imports nothing and needs only `fetch`, so a browser, Bun or Node can use it, and the build's
   type check checks it like the rest of the app. It has:
   - an interface for each record, and `Page<T>`;
   - `createClient({ url, token, fetch })`, whose result has a group for each entity, named by
     its collection path in camel case (`loans`, `lineItems`), and `operations` for operations
     on their own;
   - in each group, `create(input)`, `list(query)`, `get(id)`, `move<Field>(id, { to })` for each
     machine field a route moves, and each operation by its name: `giveBack(id, input)`;
   - a `Reply<T, Reason>` for every call: `{ ok: true, status, value }` when the service took it,
     and `{ ok: false, status, error, reason?, body }` when it did not, with the error code the
     service gave and, for an operation that refuses, its reason, typed as one of the operation's
     reasons. A call never throws for an answer the service gave.

   A route that needs sign-in sends the token `token()` gives; a public route sends none.

3. **`pickle client --from <contract.json> --to <file>`** writes the same client from a contract
   alone, for a caller who has the contract but not the project. It reads the contract's data
   back, says what is wrong with one that is not a contract pickle wrote, and writes the same
   bytes the build does.

4. **A name a client would call twice is refused.** An operation on an entity named `create`,
   `list` or `get`, or `move` and one of the entity's machine fields, would be a second method of
   that name in the entity's group: the shape file is refused with `call-clash`.

## Consequences

- The client is written by template from the shape, as the codec and the contract are: no model
  writes it, and a release build writes the same bytes.
- The client trusts the service's replies as the contract types them. The service's codec checks
  every record it stores and sends, so a reply that breaks its type is a bug in the service,
  which its own gates look for. Checking replies in the client is left for later.
- The contract's settings (`atLeast`, `atMost`, `blank`, `limit`) and its limits are still words
  only. A form in a UI will want them as data, with the design-library profile.
