# 2. The model writes three things; gates decide

Status: accepted

## Context

Generated code is only as trustworthy as what checks it. The more code a model writes, the more
there is to check and the less any two builds have in common.

## Decision

The model writes:
- the body of each operation's logic function,
- each rule's rule tree (the rule restated as a checkable claim),
- each feature's step definitions.

Templates write the rest:
- types, codecs and routes,
- the HTTP pipeline (the hand-written runtime),
- the storage schema,
- the property checks.

A build accepts generated code only when every gate passes, and no gate is ever relaxed:
- the type check,
- the logic and steps lints,
- property checks on every rule,
- every scenario.

Repair rounds are bounded by `repairRetries`. A failure is attributed to the unit that can fix it:
- type errors and property failures go to the logic;
- undefined steps go to the steps;
- a failing scenario goes to the logic first, then the steps.

A failure in template output is a compiler fault. It is never sent to the model.

## Consequences

About 95% of a generated app comes from templates and the library (the template share on a build's last lines, from `templateLines` and `modelLines` in the report).
Counterexamples are stored in the cache and replayed first on every later build. If a unit keeps
failing in the same way, change its template or prompt. Don't add repair rounds.
