# Feature files: reference

## Tags

Write tags on the line above `Rule:`.

| tag                 | meaning                                                                             |
| ------------------- | ----------------------------------------------------------------------------------- |
| `@id:<words>`       | the rule's id: lowercase words joined by hyphens, such as `@id:discount-never-negative` |
| `@pattern:<kind>`   | the property checked on random inputs: `bounds`, `monotonic`, `conservation`, `idempotent`, `total`; `round-trip` arrives in version 2 |
| `@prove`            | marks the rule for Leadline's proof lane; needs a `@pattern:` tag                   |

Put a rule's `Assumes:` lines in its description, the lines between `Rule:` and its first
scenario, one precondition per line.

## Technology words

A rule's text and assumptions, and the names and steps of its scenarios, may not use these words or
phrases, in any letter case, unless pickle.json lists them under `subjectWords`. A feature's name,
its background steps and its scenarios outside a rule are checked too.

<!-- technology words -->
sql, sqlite, postgres, postgresql, mysql, mongodb, database, http, https, api, endpoint, json,
xml, yaml, graphql, url, typescript, javascript, bun, nodejs, react, docker, kubernetes, redis,
kafka, jwt, oauth, status code, request body, response body, query string
<!-- end -->

A word is found only where it stands alone: "apiary" has no "api" in it, and neither has "my_api".

For example, pickle refuses this rule, which says how instead of what, and warns that nothing tests
it:

```gherkin wrong names-technology no-scenario
Feature: Greetings
  A visitor asks the service to greet them by name.

  @id:greeting-endpoint
  Rule: The greeting endpoint returns the visitor's name as json
```

## Problems

`pickle check` and `pickle build` print each problem as `error:` or `warning:`, the file and line,
and a message. An error stops the build; a warning does not.

| code                    | kind    | what it means, and what to do                                                       |
| ----------------------- | ------- | ----------------------------------------------------------------------------------- |
| `gherkin-syntax`        | error   | the file is not valid Gherkin; the message says where the parser stopped             |
| `no-feature`            | error   | the file has no `Feature:` line                                                     |
| `empty-rule`            | error   | a `Rule:` line with no statement; write the rule                                    |
| `duplicate-rule`        | error   | another rule already has this id; give one of them its own `@id:`                   |
| `several-ids`           | error   | a rule with two `@id:` tags; keep one                                               |
| `bad-id`                | error   | an `@id:` that is not lowercase words joined by hyphens                             |
| `several-patterns`      | error   | a rule with two `@pattern:` tags; a rule has one property                           |
| `unknown-pattern`       | error   | a `@pattern:` that is not one of the kinds above                                    |
| `prove-needs-pattern`   | error   | `@prove` without a `@pattern:` tag; a proof needs a property to prove               |
| `proves-tag`            | error   | a `@proves:` tag; remove it, as the compiler binds each rule to its code             |
| `names-technology`      | error   | a technology word; say what the business needs, or list the word in `subjectWords`  |
| `no-scenario`           | warning | a rule with no scenario; add one, or nothing tests the rule end to end              |
| `scenario-outside-rule` | warning | a scenario under no `Rule:`; move it under the rule it shows                        |
| `folded-step`           | warning | a step whose white space the model would see folded; put the value in a doc string  |

A build can also report:
- `function-without-rule` or `operation-without-rule`, an error: "Function ... has no rule, so
  nothing says what it should do." No rule went to it. Write one that opens with its subject.
- `assumptions-leave-no-input`, an error: the assumptions of the rules about one operation, or of
  one rule about a function, allow no value of some field, such as at least 1 and at most 0. A
  service would refuse every request. The usual cause is a refusal written as an `Assumes:` line:
  write the refused request as a scenario instead, and keep `Assumes:` for what every request meets.
- `rule-not-understood`, an error: the model's reading of the rule could not be checked, and the
  message says why. Most often the rule does not name what it is about: open it with its subject.
- **question about rule ...**: the model found the rule unclear. Make the rule exact. When the
  question says the rule's `@pattern:` cannot express it, such as a bound that is a sum or a
  quotient, remove the tag and keep the rule's scenarios: a pattern does no arithmetic.
- **A release build calls no model**: something is not in `.pickle/cache`. Run a dev build and
  commit `.pickle/cache`.
