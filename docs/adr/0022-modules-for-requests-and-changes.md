# 22. Modules for requests and changes, and what sixteen real modules found

Status: accepted. Amends [ADR 0008](0008-adapters-a-project-plugs-in.md).

## Context

ADR 0008 let a project bind its own logger, secrets and sign-in. To learn whether that was enough
for an enterprise, we wrote sixteen modules a company would plausibly need, and ran each against the
real server it talks to: Fluentd, an OpenTelemetry receiver, pino, rsyslog, Vault, AWS Secrets
Manager (moto), Kubernetes-style secret files, an OAuth 2.0 server (node-oidc-provider), API keys in
Postgres, signed session cookies, client certificates through Caddy, Prometheus, OpenTelemetry
traces, a Redis rate limit, NATS, and an audit table.

Reading the code before writing them found five gaps, and writing them found the sixth:
1. **The secrets port was never read.** A project could bind Vault, and the profile still took the
   database address and the API tokens from the environment.
2. **Binding was synchronous.** A secrets module must fetch from Vault before the store opens; a
   NATS module must connect. Neither could.
3. **Sign-in saw only the `Authorization` header.** API keys, session cookies and certificate
   subjects travel in other headers.
4. **Nothing could act around a request.** Metrics, traces and rate limits need to see each request
   before it is handled, and its outcome after.
5. **Nothing heard a change once it committed.** An audit trail or a published event needs to know
   which records a transaction changed, and only once it has committed.
6. **ADR 0008 said a module could not use a package from npm.** It can, when the project installs it.

## Decision

**Port contract 4.** The runtime's `PORT_CONTRACT_VERSION` is 4, and a profile must bind:
- **Async modules.** `OwnAdapter` may return a promise, and `BindPorts` is async. The service starts
  serving only once every module is bound. A module that throws stops the service before it starts,
  with exit code 2 and the reason.
- **Secrets the profile reads.** The profile reads `PICKLE_DATABASE_URL` and `PICKLE_API_TOKENS`
  through the secrets port, and falls back to the settings for a name the port does not hold.
- **Sign-in sees the request.** `Auth.authenticate(authorization, request)` is given an `Incoming`:
  its id, method, path, headers and the route it matched, such as `GET /todos/:id`.
- **A requests port.** `admit(request)` runs before sign-in. It answers the request itself by
  returning a `Response`, such as a 429 or a metrics page, or lets it through with `undefined`. If it
  throws, the request is answered 500. `done(request, outcome)` hears the status, the time taken and
  the caller once the request is answered. It is not awaited, and what it throws is logged.
- **An events port.** `committed(changes)` hears the records of the shape's tables that a
  transaction created, updated or removed, with the subject they belong to, once it has committed.
  An update tells only the fields whose values changed. The request waits for it; what it throws is
  logged, and the changes stay. A change that must never be lost belongs in a queue job (ADR 7),
  which commits with it. With no events module, the store is not wrapped at all.

The ports a project may bind are `auth`, `design`, `events`, `logger`, `requests` and `secrets`.
The profile binds in this order, each module given what is bound before it:
1. the logger, given the profile's `Basics` (logger, secrets, clock and random source); then
   secrets, given those with the project's logger;
2. the profile's own store and sign-in, which read the secrets;
3. the project's sign-in, then its requests module, then its events module, each given every adapter.

A sign-in module can so fall back to the profile's: `bound.auth.authenticate(...)` for a request
without its own header. Three of the four sign-in modules here do.

**Packages from npm.** A project that needs one lists it in a `package.json` beside `pickle.json`
and runs `bun install`. The build copies only the `adapters` folder, so the app finds the package in
the project's `node_modules` when it runs in place. `bun build --compile src/main.ts`, run in the
app's folder, makes one binary with the packages inside; we ran a todo service built with pino that
way, from another folder.

**Every module is tried against its server.** `bun tools/try-modules.ts` builds the todo example
with each module in `examples/modules`, starts the module's servers and a fresh Postgres database,
and checks the effect where the server keeps it. It also stops each server mid-run and checks the
service carries on. `bun run check` runs it, skipping modules whose servers are not installed.

## What the trials found

Beyond the six gaps above, running the modules found four faults in them and one in pickle:
- **pickle told an update's events every field.** The generated operations write a record whole,
  so an audit trail of a todo moved to done showed its title written again. The recording store now
  reads the record first and tells only what changed. A regression test pins it.
- **The syslog module stopped the service when rsyslog went away.** Bun reports each refused UDP
  datagram as an error on the socket, and the module did not handle it.
- **The rate limit held every request for more than 20 seconds while Redis was down.** Bun's Redis
  client queues commands while it reconnects. The module now turns the queue off, waits at most a
  quarter of a second, and reconnects once Redis is back.
- **With the queue off, the rate limit let the first requests through uncounted.** They arrived
  while the client was still connecting. The module now connects before the service starts serving.
- **The NATS module held each write for 1.7 seconds while NATS was down,** waiting for the server to
  confirm. It now waits at most half a second, and logs that it could not confirm.

All are faults of one kind: a module that talks to a server must bound every wait, handle every
error, and recover when the server returns. The runtime does not impose a deadline on `admit` or
`committed`, because only the module knows what its server needs. The modules README says so.

## Consequences

- A project's logging, secrets, sign-in, request policy and change feed are its own modules, and
  sixteen working ones are there to copy.
- A profile built for contract 3 must be updated: binding is async, and it must bind the two new
  ports, by default to `ADMIT_ALL` and `NO_EVENTS`.
- Some trials ran against stand-ins, said here so no one mistakes them for more:
  - AWS Secrets Manager is moto's, not AWS's.
  - The OpenTelemetry trials check each request against the official protobuf definitions
    (`opentelemetry-proto`), not a running Collector. Building one needs `go.opentelemetry.io`,
    which this environment's network refused.
  - The OAuth 2.0 server is node-oidc-provider, which is OpenID certified, rather than Keycloak.
  - The session cookie trial signs its cookies itself, in the format the module reads.
- Events are told after commit and at most once. A service that crashes between commit and
  `committed` loses those events; a queue job does not.
