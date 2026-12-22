# 11. A body is carried forward when only what it reads changed

Status: accepted. [ADR 0024](0024-the-model-is-not-in-the-key.md) has since taken the model out of
the key.

## Context

A logic body's cache key covers:
- the stage, and the versions of the prompt and the ports;
- the model;
- its rules, each with its hash and its tree;
- the hashes of what it reads: its own signature, the entity it acts on, the machines and declared
  types it reaches.

A change to a type that many bodies read changes all of their keys, and a dev build then asks the
model to write each of them again. In pickle's own spec, 127 of the 282 bodies reach `FieldType`.
A new kind of field would have rewritten all 127, although none of their rules changed and most
never look at the kind of a field. A user's project has the same cost on a smaller scale: a new
field on an entity changes the key of every operation on it.

The model calls are the smaller cost. A rewritten body is a new body, and it must be read again.
In rung 3e every regenerated body was read by hand and tested against the one it replaced.

## Decision

**A logic or steps unit has a basis besides its key.** The basis is the hash of the key input
without what the unit reads: for logic, without `"reads"`; for step definitions, without
`"contract"`. A cache entry keeps its unit's basis next to its key.

**A dev build carries an entry forward when only what it reads changed.** Sometimes the cache entry
for a unit was made for another key, but its basis is the unit's basis. The build then takes the
entry's body, or its step definitions, as the unit's first draft. Its status is `carried`, and the
model is asked nothing for it. The gates check the draft like any other: the type check, the
properties and the scenarios. A carried draft that fails is repaired like any other, and the repair
prompt shows it as the previous answer. A carried unit that passes is saved under its new key, so
the next build reuses it.

**A release build never carries.** It takes only what the cache holds under the exact key. So a
release builds exactly what a dev build checked and saved, and a stale cache fails a release, as it
always has.

**Rule trees have no basis.** Their key never depends on the shape.

## Why this is sound

- The gates decide what is accepted, whoever wrote the draft (ADR 2). A carried draft meets the same
  gates as one the model wrote.
- The basis holds the rules' hashes and trees, so a changed rule or scenario still asks the model.
  The model writes from the rules, and a body is never kept under a rule it was not written for.
- The TLA+ model of the build loop needs no change. In it, every first draft is right or wrong,
  whoever made it.

## Consequences

- A change to the language costs model calls only for the bodies that fail the gates after it, and
  for the rules that change with it.
- A carried body handles a new case the way its old code happens to. When the new case matters to
  it, a rule must say so, and the rule's new scenario changes the basis.
- The build summary counts carried units: `R reused, C carried, G generated, P repaired, F failed`.
- Entries written before this had no basis. A one-time migration added one to every entry whose key
  matched, in `spec/pickle` and in each example.
