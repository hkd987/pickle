# Modules a service plugs in

A pickle service reaches the world through ports, and the profile binds each port to an adapter.
A project may bind six of them itself: its logger, its secrets, its sign-in, a hook around each
request, a hook after each change, and the design of its screens. Each folder here holds a module
for one of the first five, written for the todo example. Each was built into the todo service and
run against the real server it talks to.

[ADR 0008](../../docs/adr/0008-adapters-a-project-plugs-in.md) says how a project names its modules.
[ADR 0022](../../docs/adr/0022-modules-for-requests-and-changes.md) says what the five ports give a
module, and what trying these sixteen found.

## The modules

| Module | Port | Talks to | What its trial checks |
| --- | --- | --- | --- |
| [fluentd-logger](fluentd-logger/logger.ts) | logger | Fluentd's `in_http` input | The request line reaches Fluentd's output; with Fluentd stopped, lines go to stderr. |
| [otlp-logger](otlp-logger/logger.ts) | logger | An OpenTelemetry collector, over OTLP/HTTP JSON | Each record parses against the official OTLP protobuf definitions; with the receiver stopped, records go to stderr. |
| [pino-logger](pino-logger/logger.ts) | logger | pino, from npm | The request line is pino's JSON, at level 30. |
| [syslog-logger](syslog-logger/logger.ts) | logger | rsyslog, RFC 5424 over UDP | rsyslog keeps the message id and the request id as structured data; with rsyslog stopped, the service still answers. |
| [vault-secrets](vault-secrets/secrets.ts) | secrets | HashiCorp Vault's key-value store | The database address and tokens come from Vault; a wrong token or a missing secret stops the service. |
| [aws-secrets](aws-secrets/secrets.ts) | secrets | AWS Secrets Manager, with AWS's SDK from npm | The same, through moto's Secrets Manager. |
| [secret-files](secret-files/secrets.ts) | secrets | A folder of files, as Kubernetes mounts a Secret | The same, from files; a missing folder stops the service. |
| [token-introspection](token-introspection/auth.ts) | auth | An OAuth 2.0 server's introspection endpoint | Issued tokens sign in; made-up and revoked ones do not, nor any while the server is down. |
| [api-keys](api-keys/auth.ts) | auth | An `api_keys` table in the service's Postgres | Keys sign machines in; unknown and revoked keys do not; people still use their tokens. |
| [session-cookie](session-cookie/auth.ts) | auth | The signed session cookie a web front end sets | Signed sessions sign in; altered, forged and expired ones do not. |
| [mtls-header](mtls-header/auth.ts) | auth | A proxy that checks client certificates | Caddy passes the certificate's subject on; a forged header straight to the service is refused. |
| [prometheus-metrics](prometheus-metrics/requests.ts) | requests | Prometheus | promtool accepts the metrics; Prometheus scrapes them with a token and counts each route and status. |
| [otel-traces](otel-traces/requests.ts) | requests | An OpenTelemetry collector, over OTLP/HTTP JSON | A request with a `traceparent` joins its caller's trace; with the receiver stopped, spans are dropped and logged. |
| [redis-rate-limit](redis-rate-limit/requests.ts) | requests | Redis | The fourth request in a window gets 429; with Redis stopped, requests pass at once; with Redis back, the limit holds again. |
| [nats-events](nats-events/events.ts) | events | NATS, with its client from npm | Each change is published once it commits; a refused request publishes nothing; with NATS stopped, a write answers in half a second. |
| [audit-table](audit-table/events.ts) | events | An `audit_log` table in the service's Postgres | Each change is a row with who made it and what changed; a refused request leaves none. |

## Run them

```sh
bun tools/try-modules.ts                  # every module
bun tools/try-modules.ts vault-secrets    # one
```

For each module, the run copies the todo example and adds the module to its `pickle.json`. It
builds a release with no model, and starts a fresh Postgres database and the module's servers. Then
it uses the service over HTTP and checks the effect where the server keeps it.

A module whose server is not installed, or cannot run on the machine, is skipped, and the run
says why. A server is found on `PATH`, or where a variable such as `VAULT_BIN` names it.

`bun run check` runs them all too. CI installs Redis, NATS, Prometheus and Caddy for it, so ten
modules run there: those, and the ones that need only Postgres, files, npm or Node. It skips
Fluentd, Vault, moto and the OpenTelemetry receiver, which Ubuntu does not package, and rsyslog,
which Ubuntu's AppArmor keeps from reading a configuration of its own.

The OpenTelemetry trials use a collector when `OTELCOL_BIN` names one. Otherwise they need
`OTLP_PYTHON_BIN`, a Python with the `opentelemetry-proto` package. It checks each request against
the official protobuf definitions, as a collector's receiver would, but it is not a collector.

## Write one of your own

A module is one file in the project's `adapters` folder, named after its port. It exports a
function of that name, which may be async. List the port in `pickle.json`'s `adapters`.

```json
{ "adapters": ["logger", "events"] }
```

A module that needs a package from npm lists it in a `package.json` beside `pickle.json`. Run
`bun install` there before the build. The built app finds the package in the project's
`node_modules`. To ship it elsewhere, `bun build --compile src/main.ts` in the app's folder makes
one binary with the packages inside.

What the trials found holds for any module that talks to a server:
- **Bound every wait.** A request waits for `requests.admit` and `events.committed`. A Redis or NATS
  that is down must not hold it. The rate limit and NATS modules give up after a quarter and half a
  second.
- **Handle the socket's errors.** A UDP socket reports each refused datagram as an error. Unhandled,
  it stopped the whole service when rsyslog went away.
- **Connect before the first request.** A client that is still connecting fails its first commands.
  The rate limit module connects when the service starts.
- **Come back.** A client that gives up reconnecting stays down until the service restarts. The
  rate limit module connects again once a second while Redis is away.
