# 15. A typed client from a service's contract

Status: accepted. The first step toward a UI; the screens and their design library are [ADR 0016](0016-a-design-library-for-a-service-s-screens.md).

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

2. **Every service with at least one call gets a typed client**, `src/client/index.ts`, written
   from that data alone. It imports nothing and needs only `fetch`, so a browser, Bun or Node can
   use it, and the build's type check checks it like the rest of the app. The app's
   `architecture.json` gains a module `client`, after `main`, that depends on nothing. It has:
   - an interface for each record, and `ClientPage<T>`;
   - `createClient({ url, token, fetch })`, whose result has a group for each entity, named by
     its collection path in camel case (`loans`, `lineItems`), and `operations` for operations
     on their own; `ServiceClient` is its type;
   - in each group, `create(input)`, `list(query)`, `get(id)`, `move<Field>(id, { to })` for each
     machine field a route moves, and each operation by its name: `giveBack(id, input)`;
   - a `ClientReply<T, Reason>` for every call: `{ ok: true, status, value }` when the service
     took it, and `{ ok: false, status, error, reason?, body }` when it did not, with the error
     code the service gave and, for an operation that refuses, its reason, typed as one of the
     operation's reasons. A call never throws: when no reply comes, or the token cannot be had,
     the status is 0 and the error `unreachable`; a reply with no error code, such as a proxy's
     page, has the error `unexpected-reply`, and so does a reply with the call's status whose
     value is not what the call gives back.

   A route that needs sign-in sends the token `token()` gives; a public route sends none. A
   service with no calls, with no entities and no operations, gets no client and no `client`
   module, since its helpers would be unused.

3. **`pickle client --from <contract.json> --to <file>`** writes the same client from a contract
   alone, for a caller who has the contract but not the project. It reads the contract's data
   back, says what is wrong with one that is not a contract pickle wrote, and writes the same
   bytes the build does. It refuses a contract with no calls, and a library's contract: a library
   is imported, not called, so it has no client. It needs no project, so it takes no `--dir`.

4. **A name the client uses itself, or would use twice, is refused.** An entity may not be named
   `CheckField`, `CheckReply`, `CheckType`, `ClientFetch`, `ClientOptions`, `ClientPage`,
   `ClientReply`, `Promise`, `ReturnType` or `ServiceClient` (`name-clash`). Two calls with one group and one name are refused with
   `call-clash`: an operation on an entity named `create`, `list` or `get`, or `move` and one of
   the entity's machine fields that callers may move, and an operation of its own named like a
   call of an entity named `Operation`. The check runs on a shape with no other problems, over the
   calls the contract would list.

## Consequences

- The client is written by template from the shape, as the codec and the contract are: no model
  writes it, and a release build writes the same bytes.
- The client checks each reply before it gives it back, so a caller never holds a value its
  types misdescribe. It holds what it checks as data, written from the contract: the fields of
  each record, and what each call gives back. A value fits when each field the call names is
  there, of its type, or null where the field may hold null, or missing where it may be left out;
  a whole number for an int, money or a link, and one of a machine's states for a state. Fields
  the client does not know are let through, so a service may add one without breaking its old
  clients. A reply that does not fit is `unexpected-reply`, with the body. The service's codec
  checks every record it stores and sends, so this catches what lies between: a proxy, a stale
  contract, or a client written for another version of the service.
- The contract's settings (`atLeast`, `atMost`, `blank`, `limit`) were words only at first. They
  are now data on each create call's input fields, as `limit`, `start`, `atLeast`, `atMost` and
  `notBlank`, with a transition call's `moves` (ADR 16), so the screens can check a form before
  they send it.
