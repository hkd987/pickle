# 24. The model is not in the key

Status: accepted. Changes [ADR 0011](0011-carrying-bodies-forward.md), whose keys held the model.

## Context

The cache key of a rule tree, a logic body and a steps file held the name of the model that was to
write it. So naming another model in `pickle.json` missed every entry. A dev build then asked the new
model to write the whole app again, and a release build failed until someone ran one.

That threw away code the gates had accepted, for no gain: who wrote a body does not change whether
it is right. It also made each new model cost a full rebuild, and a fresh read of every body.

## Decision

**The key says what a piece must do, not who wrote it.** The three keys keep everything else they
held. Changing `build.model` or `build.testModel` changes no key, so it asks no model and builds the
same app. The new model writes only what the cache lacks from then on.

**An entry's `origin` names the model that wrote it.** An entry used to record the model the settings
named when it was saved. For a piece carried forward (ADR 11) that could now be another model than
the one that wrote it. So a unit read from the cache keeps its `writer`, and saving it keeps the
name.

**A person can ask for chosen pieces again.** `pickle build --rewrite logic/greet,steps/greetings`
sets those entries aside, and asks the current model for them. A piece is named by its file in
`.pickle/cache`, without `.json`. The build refuses a name the cache does not hold, and refuses
`--rewrite` with `--release`, before it asks anything.

**A failed rewrite changes nothing.** When the build fails, what was set aside is put back. Without
that, a new body that broke its scenarios could replace the good one: once a body has been written
twice, a scenario that still fails is put down to its steps, and the body is saved.

## Consequences

- **Moving a project to another model costs nothing on the day.** It also shows nothing about the new
  model. To compare two models, rewrite pieces, or build from an empty cache.
- One app can hold code from several models. Each entry's `origin` says which wrote it.
- A one-time script moved all 1,010 keyed entries in `spec/pickle` and the examples to the new keys.
  For each it worked out the old key, checked that the entry still had it, and sealed the entry
  again under the new one. No body, tree or steps file changed.
- **A project built by an earlier pickle needs its cache moved too.** Its logic and steps are not
  carried, since the basis held the model as well. Without the move, the first dev build asks for
  every piece once.
