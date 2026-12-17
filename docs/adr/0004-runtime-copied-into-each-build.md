# 4. The runtime and profile are copied into each build

Status: accepted

## Context

A generated app needs an HTTP pipeline, storage, auth and logging. If these came from a package
dependency, an app's behaviour could change without a rebuild, and the app's tests would not cover
the code it runs.

## Decision

`packages/runtime` (the request pipeline, readers and the entry point) and the chosen profile
(`profile-bun-service` by default) are hand-written and reviewed. A build copies them into the
app's `lib/runtime` and `lib/profile`. Generated code imports them by path alias. The app's own
`architecture.json` lets only `main` import the profile.

## Consequences

A built app is self-contained, and its scenarios run against exactly the code it ships. A fix to
the runtime reaches an app at its next build.

The version (`0.0.0+<hash>`) hashes the shape and feature files only, so a runtime change does not
change it yet. The M2 manifest must record the runtime and profile hashes next to the spec hash, so
two builds with the same version but different runtimes can be told apart.
