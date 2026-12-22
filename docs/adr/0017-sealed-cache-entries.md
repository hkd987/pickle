# 17. Cache entries are sealed, and say where they came from

Status: accepted.

## Context

A release build reads only the committed cache (ADR 3). An entry is used when its key matches what
the build asks for, and its body or steps must still pass every gate. Nothing tied what an entry
holds to the build that wrote it, so a body edited by hand under an unchanged key was used, and a
reviewer could not tell an edit from generated code. The rule that generated code is never edited
by hand rested on review alone ([docs/trust.md](../trust.md)).

## Decision

**Every entry pickle writes is sealed.** The entry carries a `digest`: the hash port's answer for
the canonical JSON of the entry without its digest. The save workflows seal rule trees, bodies,
step definitions, stored examples and misbound marks alike (`sealEntry`,
`spec/pickle/features/sealed-cache.feature`).

**A build and `pickle check` refuse a cache with a fault.** `cacheFaults` lists each entry file that
does not hold a JSON object, has no digest, or has a digest that no longer matches, as a
`cache-entry` error at the file. A build stops on any, before it reads a unit from the cache, so a
release never builds from an edited entry. The message says what to do: restore the entry from
git, or delete it and run a dev build to make it again.

**An entry says where it came from.** A rule tree, body or step definitions saved since this
change has an `origin`: the unit's status when it was saved (`generated`, `repaired`, `carried`)
and the model that wrote it. Until [ADR 0024](0024-the-model-is-not-in-the-key.md) it named the
model the build settings named.

**`CODEOWNERS` names a reviewer for every `.pickle/cache` folder.** It applies once branch
protection requires a code owner's review.

The rules are pickle's own, in `spec/pickle`. The cache adapter only lists, reads and writes files.

## What this does not do

A digest is not a signature. Anyone can work out the digest of an edited entry, so the seal makes an
edit evident, not impossible. Signing entries in CI, with a key a contributor does not hold, would
make it impossible; that waits until pickle has a release process. No entry records pickle's own
version, because pickle has had no release.

## Consequences

- Every entry of the seven committed caches was sealed once, by a script that used the generated
  `sealEntry` and the real hash adapter. ADR 0024's migration sealed them again and filled in the
  model of each `origin` they lacked.
- A merge conflict resolved by hand inside an entry is a fault. Take one side of the conflict, or
  delete the entry and build again.
- A tool that writes cache entries must seal them with `sealEntry`, or the next build refuses them.
