# 25. Models through an API, at a known price

Status: accepted.

## Context

A dev build could reach a model through the `claude` command or through Anthropic's API. Two things
were wrong with the second. It reported every call as free, so a build's cost read as $0. And it
capped a reply at 8,192 tokens, then used what came back even when it had been cut off there.

Neither could reach a model served the way most open models are: an OpenAI-style chat completions
API, hosted by someone else or by us.

## Decision

**`PICKLE_MODEL_PROVIDER=openai` reaches any OpenAI-style API.** `OPENAI_BASE_URL` says where it is, so
one provider covers hosted models and our own server. `OPENAI_API_KEY` is optional, because a server
of our own may need none.

**Each API is called through its vendor's own library.** They handle streaming, retries and errors
as the vendor documents them. A library is loaded only when its provider is asked something, so a
release build never loads one.

**A call to a model with no known price is refused before it is made.** Anthropic's prices are in
`packages/adapters/src/model-prices.ts`. `PICKLE_MODEL_PRICES` gives any other, and 0 is a price. So a
cost in `report.json` is never a guess, and a server that does not say how many tokens a call used
is an error.

**A reply that was cut off or refused is an error, and is still counted.** Half a body can parse and
pass a type check. The call is paid for all the same, so its cost is in the report.

**A refusal is never passed on to another model.** The API offers to do that. An entry's `origin` names
the model that wrote it (ADR 24), and a silent switch would make that untrue.

`PICKLE_REASONING` asks either API for a reasoning level. Left out, the API's own default applies.

## Consequences

- The price list goes out of date. A new model is refused until it is added there, or its price is
  set. A changed price is wrong until someone changes the list.
- `anthropic` needs a full model id, such as `claude-sonnet-5-6`. The default, `sonnet`, is a name only
  the `claude` command knows, and the error says so.
- The `claude` command reports its own cost, so it needs no price.
- The build has been run against a local server that answers as each API documents. No hosted
  OpenAI-style model has built an example yet.
