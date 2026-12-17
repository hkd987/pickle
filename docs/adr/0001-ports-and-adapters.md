# 1. Ports and adapters, with architecture.json as the source of truth

Status: accepted

## Context

A compiler that runs a model and executes generated code has a lot of moving parts: files, a
Gherkin parser, a model, a type checker and a child process for tests. Each part needs a fake for
tests, and each must be impossible to reach from the wrong layer.

## Decision

- `core` is pure. It has no I/O, no throw, no classes, no async, no clock and no randomness, and lint
  rules enforce this.
- `ports` declares the interfaces the compiler needs.
- `compiler` uses only ports.
- `adapters` is the only module that may use third-party packages and built-ins to implement them.
- `cli` wires them together.

`architecture.json` lists every module, what it may depend on, and whether it may use third-party
code or built-ins. `tools/check-architecture.ts` checks it against the Nx graph, and `eslint.config.js`
generates the import rules from it. Changing the architecture means changing that file, in review.

## Consequences

The compiler's tests run on in-memory fakes in milliseconds. Every adapter has its own tests against
the real thing. A new port must be listed in `PORT_NAMES`, or the type test fails.
