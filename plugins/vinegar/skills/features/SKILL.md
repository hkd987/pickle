---
name: features
description: Write, review or fix the feature files of a pickle project, the Gherkin rules and scenarios that pickle compiles into a verified TypeScript service or library. Use when adding a behaviour to a pickle project, turning requirements into rules and scenarios, or fixing what pickle check or pickle build says about a feature file.
---

# Writing pickle feature files

Pickle compiles feature files and a shape file into a verified TypeScript service or library. The
shape file (see the `shape` skill) says what data and operations exist. The feature files say what
must be true of them. A model writes only three things from those files: a rule tree for each rule,
the logic of each operation or function, and the step definitions of each feature. Deterministic
gates decide what is accepted. So the feature files are the specification: what they leave unsaid,
the build cannot know, and what they say loosely, the model may read another way.

## The loop

1. Read the project's `pickle.json`, `shape.yaml` and existing feature files first. Each rule is
   about one operation of a service, or one function of a library, declared in the shape file.
2. Write or change rules and scenarios.
3. Run `pickle check --dir <project>`, or from a pickle checkout,
   `bun run pickle check --dir <project>`. It reads pickle.json, the shape file and every feature
   file, and lists each problem with its file and line. It builds nothing and asks no model. Fix
   every `error:` line, and read every `warning:` line.
4. Run a dev build to have every rule verified; see the `build` skill.

## A feature file

```gherkin
Feature: Greetings
  A visitor asks the service to greet them by name.

  @id:greeting-names-the-visitor
  Rule: A greeting is "Hello, ", the visitor's name and "!"

    Scenario: greeting a visitor
      When a visitor named "Ada" asks for a greeting
      Then the message is "Hello, Ada!"

    Scenario: a name of two words
      When a visitor named "Grace Hopper" asks for a greeting
      Then the message is "Hello, Grace Hopper!"
```

- One `Feature:` per file, with a line under it saying who wants what.
- A `Rule:` is one statement that is always true. Each `Scenario:` under it is one concrete example
  of the rule, and runs end to end against the built service or library.
- Give every rule at least one scenario. A rule with none is a warning, and no end-to-end test
  checks it.
- Put every scenario under a rule. A scenario outside any rule tests no rule, which is a warning.

## Rules

- **State a fact about the business, in plain words.** "A coupon takes its percent off the cart
  total, and the new total is rounded down to the cent." Not "the endpoint returns the discounted
  total".
- **Be exact.** The model reads the rule as written. Say the edge cases: how to round, what happens
  at zero or with nothing, the order of a list, what is kept as it is. Pickle's own spec found that
  "each of its assumptions" was read as one line joined by "and" instead of one line each, and
  "line break" was read to include a carriage return. Write "a line for each", "a line feed".
- **One behaviour per rule.** A rule that needs "and also" is two rules.
- **Each rule stands alone.** The model reads one rule and its scenarios at a time to record what
  the rule claims. A rule that leans on a word another rule defines, such as "each step after the
  first" when another rule says what a step is, makes the build stop with a question. Say what the
  word means in the rule that uses it: "each started 500 grams after the first".
- **Name the subject first.** In a build, the model decides which operation or function each rule
  is about, from the rule's words. A rule that opens with another function's subject can go to that
  function. Open with the thing the rule is about.
- **Give each rule an id** with a tag on the line above it: `@id:` and lowercase words joined by
  hyphens. Without one, the id is made from the rule's words, so it changes when they do. Two rules
  with one id is an error.
- **Name no technology.** A rule's text, its assumptions, and its scenarios' names and steps may not
  use a technology word such as api, http, endpoint, json, database, sql, url or status code. The
  full list is in [reference.md](reference.md). Describe what the business needs; the profile
  decides how. When the subject itself is a technology, such as a library that reads JSON, list the
  word under `subjectWords` in pickle.json.
- **Never write `@proves:`.** The compiler binds each rule to its code itself.

## Assumptions

```gherkin
Feature: Cart discounts
  A shopper applies a percentage coupon to an open cart.

  @id:discount-never-negative @pattern:bounds
  Rule: A discount never makes the cart total negative and never raises it
    Assumes: the cart total is zero or greater
    Assumes: the percent is from 0 to 100

    Scenario: a full discount
      Given a cart with a total of 50.00
      When the shopper applies a 100 percent coupon
      Then the cart total is 0.00
```

An `Assumes:` line under a rule states a precondition, as a range of a number in the input. Write
one `Assumes:` line for each precondition. A line may also bound one number by another, such as
`Assumes: the days kept is at most the loan's days plus 365`: its amounts count from the other
number, which may be a field of the record the operation acts on. Write such a bound on a line of
its own, apart from the fixed range of the same number.

- **In a service**, an operation refuses a request outside any assumption that any rule makes about
  it, before its logic runs, with 422 and `{"error": "precondition-failed"}`. So the property of
  every rule about that operation draws random inputs inside all of those assumptions, and its
  `read as:` line lists them all. The assumptions of all the rules about an operation hold
  together, and a build stops with `assumptions-leave-no-input` when they leave no request.
- **In a library**, a function checks no assumptions when it is called. A rule's assumptions bound
  only that rule's random inputs.

## Saying no

A service refuses a request in one of two ways, and both answer 422. A scenario that expects a
refusal passes only when one of them refuses it; otherwise the operation answers 200.

- **A range of one number**, such as a purchase of 0.00 or less, or over 5000.00: write the range
  that is *accepted* as an `Assumes:` line on the rules that work the result out, such as
  `Assumes: the amount is from 0.01 to 5000.00`. A rule that only says the rest is refused needs
  no `Assumes:` line of its own; its scenarios show the refusal. Never write the refused range as an
  `Assumes:` line: the rules' assumptions would then leave no request at all.
- **Anything that depends on the stored record, or on two numbers together**, such as a cost
  more than the balance, or a loan that is not out: list a reason under the operation's `refuses`
  in the shape file (see the `shape` skill), and write a rule that says when the request is
  refused. The logic gives that reason, nothing is saved, and the reply is
  `{"error": "refused", "reason": "notEnoughPoints"}`. Never answer a refusal with 200 and a field
  such as `redeemed: false`. Keep an `Assumes:` line that bounds one number by another for a limit
  no request may pass, such as a fee that must fit in its field: it is refused with
  `precondition-failed`, and gives the caller no reason to act on.

```gherkin
Feature: Redeeming rewards
  The checkout spends a customer's points on a reward.

  @id:redeeming-takes-the-cost
  Rule: Redeeming a reward takes its cost from the account's balance
    Assumes: the cost is 1 or greater

    Scenario: enough points
      Given an account with a balance of 120 points
      When the checkout redeems a reward that costs 100 points
      Then the account's balance is 20 points

  @id:redeeming-needs-enough-points
  Rule: Redeeming a reward that costs more than the account's balance is refused as not enough points, and the balance stays as it was

    Scenario: one point short
      Given an account with a balance of 99 points
      When the checkout redeems a reward that costs 100 points
      Then the redemption is refused as not enough points
      And the account's balance is 99 points
```

## Patterns: properties on random inputs

Every rule is checked by its scenarios, and by a property over random inputs that keep to its
assumptions. With no `@pattern:` tag, the property is `total`: the logic never fails, and what it
gives back has the declared type. A `@pattern:` tag asks for more. Each pattern checks one exact
form, and a tagged rule must say no more than that form:

| tag                     | what must hold                                                          | what it can name                                   |
| ----------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
| `@pattern:bounds`       | one output number stays at or above a minimum, at or below a maximum, or both | one money or int output field; each bound is a fixed amount, such as `0.00` or `100`, or one other money or int field as it stands |
| `@pattern:monotonic`    | as one input number grows, with the rest of the input the same, one output number never falls, or never rises | one money or int input field and one money or int output field |
| `@pattern:conservation` | the sum of some input numbers equals the sum of some output numbers, exactly | money or int fields, each counted once, with no factor |
| `@pattern:idempotent`   | doing it twice gives the same as doing it once                          | a function with exactly one parameter of its result's type, or an operation that only changes fields of its entity |
| `@pattern:total`        | the same as no tag: never fails, and keeps to the declared types         | anything                                           |
| `@pattern:round-trip`   | not supported yet; it arrives in version 2                              |                                                    |

**A pattern does no arithmetic.** A bound cannot be "the bill plus the tip, divided by the number of
people", and conservation cannot multiply a share by the number of people. Give a rule like that no
`@pattern:` tag, and pin it down with scenarios; the rule that defines the formula needs the most
of them. A rule tagged with a pattern that cannot say it fails its dev build with a question about
the rule.

```gherkin
Feature: Splitting a bill
  A group splits a bill evenly, and each person learns their share.

  @id:share-never-negative @pattern:bounds
  Rule: A share is never less than 0.00
    Assumes: the bill total is zero or greater
    Assumes: the number of people is 1 or greater

    Scenario: an empty bill
      When a bill of 0.00 is split among 2 people
      Then each share is 0.00

  @id:shares-cover-the-bill
  Rule: The shares together are never less than the bill total, and less than one cent per person more
    Assumes: the bill total is zero or greater
    Assumes: the number of people is 1 or greater

    Scenario: a bill that does not divide evenly
      When a bill of 10.00 is split among 3 people
      Then each share is 3.34
```

A rule has at most one `@pattern:` tag. `@prove` asks for a proof that the rule holds for every
input, and needs a `@pattern:` tag. The rule is checked like any other; once its gates pass, the
build asks the prover about it. In a project with a `leadline.json`, Leadline re-checks the proof
committed for it. A rule the prover refutes fails the build. Leadline's proof lane (its
`leadline-prove` skill) makes the proof, once a person has approved the rule: commit what it
records under `.leadline/evidence`. `examples/pilot` has one.

## Scenarios and steps

- Use `Given`, `When` and `Then`, with concrete values: money as `50.00`, whole numbers as `100`,
  text in double quotes.
- Write steps in the business's words. The model writes step definitions that drive the built app
  through its public surface: a service's routes, or a library's functions.
- Say the same action the same way in every scenario. Each distinct wording is its own step
  definition.
- **Word a check differently from the action it checks.** A step definition is found by its words
  alone, not its keyword, so `When it is assigned to "Bo"` and `Then it is assigned to "Bo"` are
  one step that must both act and check. Write `Then its assignee is "Bo"`.
- **A role is checked by a caller who lacks it.** The shape's `allow` says who may do what. To
  check it, write a scenario whose caller holds fewer roles, such as `When a member who is not a
  lead moves it to the project "Website"`, and expect the refusal and that nothing changed. Other
  scenarios' callers hold every role.
- Use a `Scenario Outline:` with an `Examples:` table for a set of cases. The model sees every row.
- **White space in a value.** The model is shown each step's text with every run of white space
  folded into one space. When a value's spacing matters, such as two spaces or a line break, put the
  value in a doc string, a `"""` block under the step, which reaches the model as written.
  `pickle check` warns with `folded-step` when a step would be shown folded.

```gherkin
Feature: Table rows
  A report writes each row of a table on one line.

  @id:row-of-no-cells
  Rule: A row with no cells is a bar, two spaces and a bar

    Scenario: no cells
      When a row is written with no cells
      Then the row is:
        """
        |  |
        """
```

## Several feature files

A project's features are every file `pickle.json` lists under `features`, read together. Nothing in
one feature points at another: the shape file is what ties them.

- **Names live in the shape.** Entities, machines, operations, functions and jobs are declared
  there and nowhere else. A feature describes how they behave, in plain words.
- **A rule goes to the operation or function its words name, wherever the rule is.** The file it is
  in plays no part. Give each operation, or each concern, a file of its own so its rules sit
  together, and open every rule with its subject. A build fails when an operation or function has
  no rule.
- **Each feature's steps are its own.** Two features may use the same step words, such as
  `Given a done todo titled "File taxes"`; each gets its own step definitions. Renaming a feature
  file writes its steps again.
- **A job has no rules of its own.** When it runs and which records it reads are in the shape. The
  rules of the operation it runs say what happens to one record. Say in the feature's description
  which job runs the operation, so a reader can follow the link.
- **Rule ids are one list for the whole project.** Two rules with one `@id:` are an error, even in
  different files.

`examples/todo` in the pickle repository has four features tied by one shape file, and its
README shows how they connect.

## Libraries

In a library, each rule is about one function, and scenarios call functions directly. A feature's
steps see only the functions its rules are about. A feature with a scenario outside its rules sees
every function, at the cost of that scenario's warning.

A workflow's scenarios run it on fake ports. Say in Given steps what each port answers, run the
workflow in a When step, and check in Then steps what it gave and what it asked of its ports:

```gherkin
Feature: Indexing a folder of notes

  @id:index-lists-notes
  Rule: The index of a folder holds a note for each name the folder lists that ends in ".md"

    Scenario: indexing a folder
      Given the folder "notes" lists "b.md", "photo.png"
      And reading "notes/b.md" answers:
        """
        # Bananas
        """
      When the folder "notes" is indexed
      Then the index holds "notes/b.md", titled "Bananas"
      And the files read are "notes/b.md"
```

A method that may answer nothing answers nothing until a step says otherwise, so a scenario can show
a file that is gone by not giving it an answer.

## What only a build can tell

`pickle check` cannot tell which operation or function a rule is about: the model decides that in a
dev build. A build fails with "Function ... has no rule" when no rule went to a function, and a
rule that went to the wrong one shows in the build's `read as:` line for it. Reword the rule so it
opens with its subject. When the model finds a rule unclear, the build asks a question about it;
answer by making the rule exact, not by explaining it elsewhere.

Every problem code, and what to do about it, is in [reference.md](reference.md).
