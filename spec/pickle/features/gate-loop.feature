Feature: The gate loop
  A build writes its app and runs the gates over it, round after round. Each round sends what failed
  back to the model, unless a callable it uses is failing too, and the loop ends when nothing fails,
  when the build may not repair, or when the repair budget is spent. The decisions it takes are those
  of features/gate-attribution.feature and features/repair-rounds.feature; spec/tla/BuildLoop.tla
  models them with this loop.

  The loop reaches files through the fs port, checks code through the code port, runs checks
  through the tests port, gets units again through the cache and model ports, and reports progress
  through the reporter port.

  In these scenarios the project is the library doubler, in the folder "/p", with the functions
  double and twice, where twice uses double; each takes an int n and gives an int. The rules
  double-it and twice-it, in features/double.feature, are about them. The loop's task holds the
  project's settings below, the shape, that feature, its rules, a tree for each rule, no adapters of
  the project's own, a runtime library and profile with no files, the layout of "/p", the build's
  mode and the version "0.0.0+abc", and no command line unless a scenario gives one. Each logic unit starts with the body a step gives, the status
  generated, one attempt and no failures; the steps unit of the feature starts with the source
  "export const steps = [];" and a line break, likewise. The type check and every lint find
  nothing, the scenarios all pass, and the property checks give what a step says, round by round.

  Background:
    Given the project's settings:
      """
      {"schemaVersion": 1, "name": "doubler", "kind": "library", "features": ["features/**/*.feature"], "shape": "shape.yaml",
       "profile": {"kind": "builtin", "name": "bun-service"}, "adapters": [], "settings": [], "subjectWords": [],
       "build": {"repairRetries": 3, "model": "sonnet", "testModel": "haiku", "propertyRuns": 50, "targets": ["bun-linux-x64"]}}
      """
    And the shape:
      """
      {"entities": [], "machines": [], "operations": [], "types": [],
       "functions": [{"kind": "function", "name": "double", "params": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false},
                     {"kind": "function", "name": "twice", "params": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["double"], "internal": false}]}
      """
    And the feature:
      """
      {"file": "features/double.feature", "name": "Doubling", "source": "Feature: Doubling\n", "scenarios": [], "background": [],
       "rules": [{"id": "double-it", "text": "double-it text", "assumes": [], "level": "standard", "feature": "features/double.feature", "location": {"file": "features/double.feature", "line": 4},
                  "scenarios": [{"name": "double-it scenario", "line": 6, "steps": [{"keyword": "When", "text": "it runs", "line": 7}], "examples": []}]},
                 {"id": "twice-it", "text": "twice-it text", "assumes": [], "level": "standard", "feature": "features/double.feature", "location": {"file": "features/double.feature", "line": 10},
                  "scenarios": [{"name": "twice-it scenario", "line": 12, "steps": [{"keyword": "When", "text": "it runs", "line": 13}], "examples": []}]}]}
      """
    And the trees:
      """
      [{"rule": "double-it", "operation": "double", "assumes": []}, {"rule": "twice-it", "operation": "twice", "assumes": []}]
      """
    And double's body is "return n * 2;" and twice's is "return double(double(n));"

  @id:testing-surface
  Rule: The testing surface step definitions are written against is the testing types made from the content of the runtime file json.ts and that of the runtime file testing.ts, each empty text when the runtime library has no such file

    Scenario: a runtime library with its testing files
      When the testing surface is taken of a runtime library with the files json.ts holding "export type JsonValue = string;" and testing.ts holding "export interface World {}"
      Then it is the testing types made from "export type JsonValue = string;" and "export interface World {}"

    Scenario: a runtime library without them
      When the testing surface is taken of a runtime library with no files
      Then it is the testing types made from "" and ""

  @id:app-input
  Rule: An app's input, for a loop's task, its logic and steps units and the examples, is the project's name and kind, the task's version, the shape, the features, the trees, a body for each logic unit that has one, in order, as its callable's name and its body, the step definitions of each steps unit that has a source, in order, as its feature's file and its source, the examples, the build settings' property runs, the ports the project's config says it binds itself, the settings of the project's config, and the task's command line when it has one

    Scenario: the input of a round
      Given twice has no body
      When the app's input is made for a dev build with the examples [{"rule": "double-it", "examples": [{"n": 3}]}]
      Then the app's input has the name "doubler", the kind library, the version "0.0.0+abc", the shape, the feature, the trees, 50 property runs, no adapters and no settings
      And its bodies are [{"name": "double", "body": "return n * 2;"}]
      And its step definitions are [{"feature": "features/double.feature", "source": "export const steps = [];\n"}]
      And its examples are [{"rule": "double-it", "examples": [{"n": 3}]}]
      And it has no command line

    Scenario: the input of a library with a command line
      Given the task's command line is:
        """
        {"name": "doubler", "summary": "doubles numbers.", "notes": [], "commands": [{"name": "go", "help": "Double a number", "runs": "double", "options": []}]}
        """
      When the app's input is made for a dev build with the examples []
      Then the app's input has the command line:
        """
        {"name": "doubler", "summary": "doubles numbers.", "notes": [], "commands": [{"name": "go", "help": "Double a number", "runs": "double", "options": []}]}
        """

  @id:with-counterexamples
  Rule: Adding counterexamples to the examples adds each counterexample, in order, to the examples of its rule, as a list of examples gets one more example; a rule with no examples yet is added after the rules already there, with that one example

    Scenario: counterexamples for a rule already there and a new one
      When these counterexamples are added to [{"rule": "double-it", "examples": [{"n": 3}]}]:
        """
        [{"rule": "twice-it", "example": {"n": 1}}, {"rule": "double-it", "example": {"n": 3}}, {"rule": "double-it", "example": {"n": 4}}]
        """
      Then the examples are:
        """
        [{"rule": "double-it", "examples": [{"n": 3}, {"n": 4}]}, {"rule": "twice-it", "examples": [{"n": 1}]}]
        """

  @id:repair-round
  Rule: A repair round, for a loop's task, the round counted from 0, the round's files and its units, first goes through the logic units in order: a unit with no failures stays as it is; one that waits for callables, as waiting is decided for the uses of every logic unit's callable (a function's uses, an operation's none), the names of the callables whose units have failures, and its callable's name, reports the wait line for its callable's name and those callables, and stays as it is; any other unit with failures reports the repair line for logic, its callable's name and its failures, keeps the logic file of its callable as rejected, in the layout's rejected folder for the round, with its failures, and is to be written again, and its callable's name is sent; then each steps unit with failures, in order, reports the repair line for steps, its feature's file and its failures, keeps the steps file of its feature's file as rejected likewise, and is to be written again; then every unit to be written again is written again, all at once, none waiting for another, since each waits on the model: a logic unit with its failures, the shape, the project's rules, the trees and the build's model, and a steps unit for the project's kind, the library's testing surface and its failures with the build's test model, each carrying nothing forward; the round gives the units, in order, and the names sent

    Scenario: a function waits while one it uses is repaired
      Given double's failures are ["Rule double-it fails for input {\"n\":3}: the property does not hold."]
      And twice's failures are ["Rule twice-it fails for input {\"n\":1}: the property does not hold."]
      And the model answers:
        """
        ```ts
        export function double(n: number): number {
          return n + n;
        }
        ```
        """
      When the repair round is run for round 0 of a dev build
      Then the progress reported is:
        """
        ["  repair: logic for double: Rule double-it fails for input {\"n\":3}: the property does not hold.",
         "  wait: logic for twice until double pass"]
        """
      And double's body is now "return n + n;", with the status repaired and 2 attempts
      And twice's body is still "return double(double(n));", with the status generated and 1 attempt
      And the names sent are ["double"]
      And the model was asked once, for logic and "double"
      And the file "/p/.pickle/build/rejected/round-1/src/logic/double.ts.failures.txt" was written with "Rule double-it fails for input {\"n\":3}: the property does not hold." and a line break

    Scenario: step definitions sent back
      Given the steps unit's failures are ["double-it scenario: no step matches \"it runs\""]
      And the model answers:
        """
        ```ts
        export const steps = [1];
        ```
        """
      When the repair round is run for round 1 of a dev build
      Then the progress reported is:
        """
        ["  repair: steps for features/double.feature: double-it scenario: no step matches \"it runs\""]
        """
      And the steps unit's source is now "export const steps = [1];" and a line break, with the status repaired and 2 attempts
      And no names were sent
      And the model was asked once, for steps and "features/double.feature", with the model "haiku"
      And the file "/p/.pickle/build/rejected/round-2/test/steps/double.steps.ts.failures.txt" was written

  @id:gate-loop
  Rule: The gate loop, for its task, the logic and steps units as first written and the examples, first removes the layout's rejected folder; then in each round, counted from 0, it makes the app from the app's input for the task, the units and the examples as they are; writes it into the layout's app folder with the task's adapters and library; reports "  gates: round " and the round plus 1; runs the gates over the app folder for the files, the steps units, the shape and the project's kind; attributes the run to the logic units by their callables' names and the steps units by their features' files, with the trees, the features, the shape and the blame so far, which starts empty, and then adds the units the model gave nothing, each logic unit as its callable's name, whether it has a body and its generation error, and each steps unit as its feature's file, whether it has a source and its generation error; adds the attribution's counterexamples to the examples; gives each logic unit the attribution's failures for its callable's name and each steps unit those for its feature's file, or none; then, when the round ends for the attribution, the task's mode, the round and the build settings' repair retries, the loop ends with the round's files, the units, the examples, the attribution, the run's property and scenario results, and the round plus 1 as its rounds; otherwise the repair round for the round gives the units for the next round, and the blame for it is the blame after the attribution's blamed with the names the repair round sent

    Scenario: every gate passes in the first round
      Given the property checks give, in every round:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      When the gate loop is run for a dev build with no examples
      Then the loop ran 1 round
      And the folders removed are ["/p/.pickle/build/rejected", "/p/.pickle/build/app"]
      And the progress reported is:
        """
        ["  gates: round 1"]
        """
      And no unit has failures, and the model was asked nothing
      And the loop's examples are []
      And the loop's property results are the ones the checks gave

    Scenario: a body repaired in the second round
      Given the property checks give, in the first round:
        """
        [{"rule": "double-it", "operation": "double", "status": "failed", "runs": 3, "counterexample": {"n": 3}}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And then, in every round after:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And the model answers:
        """
        ```ts
        export function double(n: number): number {
          return n + n;
        }
        ```
        """
      When the gate loop is run for a dev build with no examples
      Then the loop ran 2 rounds
      And the folders removed are ["/p/.pickle/build/rejected", "/p/.pickle/build/app", "/p/.pickle/build/app"]
      And the progress reported is:
        """
        ["  gates: round 1",
         "  repair: logic for double: Rule double-it fails for input {\"n\":3}: the property does not hold. The rule, as checked: For any call to double, the rule's scenarios must pass.",
         "  gates: round 2"]
        """
      And double's body is now "return n + n;", with the status repaired and 2 attempts
      And no unit has failures
      And the loop's examples are [{"rule": "double-it", "examples": [{"n": 3}]}]

    Scenario: no repair budget
      Given the project's settings allow no repair retries
      And the property checks give, in every round:
        """
        [{"rule": "double-it", "operation": "double", "status": "failed", "runs": 3, "counterexample": {"n": 3}}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      When the gate loop is run for a dev build with no examples
      Then the loop ran 1 round
      And double's failures are ["Rule double-it fails for input {\"n\":3}: the property does not hold. The rule, as checked: For any call to double, the rule's scenarios must pass."]
      And the loop's attribution has those failures for double, and the model was asked nothing
      And the loop's examples are [{"rule": "double-it", "examples": [{"n": 3}]}]

    Scenario: a release build never repairs
      Given the property checks give, in every round:
        """
        [{"rule": "double-it", "operation": "double", "status": "failed", "runs": 3, "counterexample": {"n": 3}}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      When the gate loop is run for a release build with no examples
      Then the loop ran 1 round
      And double's failures are ["Rule double-it fails for input {\"n\":3}: the property does not hold. The rule, as checked: For any call to double, the rule's scenarios must pass."]
      And the model was asked nothing
