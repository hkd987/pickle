# 3. Release builds call no model and are reproducible

Status: accepted

## Context

A service must be rebuildable from its repository alone: by CI, by a colleague, or years later when
the model that wrote it is gone.

## Decision

A dev build stores every accepted output in `.pickle/cache`, keyed by a hash of everything it was
generated from. That folder is committed. It holds:
- rule trees,
- logic bodies,
- step definitions,
- counterexamples.

A release build (`--release`) binds the `noModel` provider. It rebuilds from the cache and runs every
gate again. A cache miss fails the build and says to run a dev build. The version is
`0.0.0+<spec hash>`.

## Consequences

The M0 exit gate checks this end to end:
- Two fresh checkouts of the pilot build byte-identical apps.
- A release with an empty cache fails without calling a model.

Generated output never depends on the time, randomness or the machine. Property checks use a seed
derived from the rule id.
