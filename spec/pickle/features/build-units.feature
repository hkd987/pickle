Feature: Building units
  A build gets three kinds of unit from the model: a rule's tree, a callable's body, and a feature's
  step definitions. Each unit has a key, and while its key is the same the build reuses what the
  cache holds for it instead of asking the model. These workflows make a unit's key, get the unit
  from the cache or the model, and save what passed the gates.

  A body and step definitions also have a basis: what their key covers, but for the shape they
  read. When only that changed, a dev build carries what the cache holds forward, and the gates
  decide whether it still holds; a release build never does (docs/adr/0011). Unless a step says
  otherwise, a body or step definitions are written in a build that may carry them forward.

  A body and step definitions also have a writer: the model that wrote them, when that is known. A
  key does not hold the model, so code one model wrote stays when a project moves to another, and
  its writer stays with it: the entry a build saves names the model that wrote it, not the one the
  build would have asked.

  They reach the cache only through the cache port, the model only through the model port, and take
  hashes through the hash port. A request to the model is what it is for (rule-tree, logic or
  steps), the unit it is for, the model, and the prompt. The compiler counts each request and what
  it cost.

  In these scenarios the shape has one function, double, which takes an int n and gives an int. The
  rule double-it is about it, in the feature file features/double.feature, and it is the project's
  only rule; the rule trees are the one tree a step gives. A cache file holds nothing unless a step
  gives it an entry. The model gives the answers a step lists, in order, the last one again for any
  further request, and the hash port gives the hashes a step lists, in order. The data port reads a
  json block's text as the JSON value it holds, unless a step says it refuses it.

  Background:
    Given the shape:
      """
      {"entities": [], "machines": [], "operations": [], "types": [],
       "functions": [{"kind": "function", "name": "double", "params": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}]}
      """
    And the rule:
      """
      {"id": "double-it", "text": "Doubling a number gives twice the number", "assumes": [], "level": "standard",
       "scenarios": [{"name": "doubling two", "line": 6, "steps": [{"keyword": "When", "text": "2 is doubled", "line": 7}, {"keyword": "Then", "text": "the result is 4", "line": 8}], "examples": []}],
       "feature": "features/double.feature", "location": {"file": "features/double.feature", "line": 4}}
      """

  @id:tree-unit-key
  Rule: A rule tree's key, for a rule, is the hash port's answer for the canonical JSON text of the rule tree's key input made from the rule's hash; the rule's hash is the hash port's answer for the canonical JSON text of the rule's fingerprint, asked first

    Scenario: the key of the rule's tree
      Given the hash port answers "r1" and then "k1"
      When the key of the rule's tree is made
      Then the key is "k1"
      And the hash port was asked for these texts, in order:
        """
        ["{\"assumes\":[],\"id\":\"double-it\",\"level\":\"standard\",\"pattern\":null,\"scenarios\":[{\"name\":\"doubling two\",\"steps\":[\"When 2 is doubled\",\"Then the result is 4\"]}],\"text\":\"Doubling a number gives twice the number\"}",
         "{\"prompt\":1,\"rule\":\"r1\",\"stage\":\"rule-tree\"}"]
        """

  @id:logic-unit
  Rule: A callable's logic unit, for the shape, the callable, the rules on it with their trees and the shape's entry hashes, is the callable; the rules as given; its key; its basis; no body, no writer and no generation error; the status failed; no attempts; and no failures; its key is the hash port's answer for the canonical JSON text of the logic key input made from the shape, the callable, each rule as the rule's id, its hash and its tree, in order, and the entry hashes; its basis is the hash port's answer for the canonical JSON text of that key input without its "reads", asked after the key; a rule's hash is the hash port's answer for the canonical JSON text of its fingerprint, asked for each rule in order before the key

    Scenario: the logic unit of double
      Given the hash port answers "r1", then "k2" and then "b2"
      When the logic unit of the shape's function double is made with the rule, its tree {"rule": "double-it", "operation": "double", "assumes": []} and the entry hashes [{"unit": "function:double", "hash": "f1"}]
      Then the unit's key is "k2" and its basis "b2"
      And the unit has no body, the status failed, no attempts and no failures
      And the hash port was asked for these texts, in order:
        """
        ["{\"assumes\":[],\"id\":\"double-it\",\"level\":\"standard\",\"pattern\":null,\"scenarios\":[{\"name\":\"doubling two\",\"steps\":[\"When 2 is doubled\",\"Then the result is 4\"]}],\"text\":\"Doubling a number gives twice the number\"}",
         "{\"ports\":1,\"prompt\":1,\"reads\":{\"function:double\":\"f1\"},\"rules\":[{\"hash\":\"r1\",\"tree\":{\"assumes\":[],\"operation\":\"double\",\"rule\":\"double-it\"}}],\"stage\":\"logic\"}",
         "{\"ports\":1,\"prompt\":1,\"rules\":[{\"hash\":\"r1\",\"tree\":{\"assumes\":[],\"operation\":\"double\",\"rule\":\"double-it\"}}],\"stage\":\"logic\"}"]
        """

  @id:steps-unit
  Rule: A feature's steps unit, for an app's kind and name, the shape, the feature and the rule trees, is the feature; its contract, the steps contract for the kind, the name, the shape, the feature and the trees; its key; its basis; no source, no writer and no generation error; the status failed; no attempts; and no failures; its key is the hash port's answer for the canonical JSON text of the steps key input made from the feature's source and the contract's hash; its basis is the hash port's answer for the canonical JSON text of that key input without its "contract", asked after the key; the contract's hash is the hash port's answer for the contract, asked first

    Scenario: the steps unit of a feature
      Given the feature "features/double.feature" with the rule, whose source is:
        """
        Feature: Doubling

          @id:double-it
          Rule: Doubling a number gives twice the number

            Scenario: doubling two
              When 2 is doubled
              Then the result is 4
        """
      And the hash port answers "c1", then "k3" and then "b3"
      When the steps unit of the feature is made for the library "doubler" with the tree {"rule": "double-it", "operation": "double", "assumes": []}
      Then the unit's key is "k3" and its basis "b3"
      And the unit's contract is the steps contract for the library "doubler", the shape, the feature and the tree
      And the unit has no source, the status failed, no attempts and no failures
      And the first text the hash port was asked for is the unit's contract
      And the third text the hash port was asked for is:
        """
        {"feature":"Feature: Doubling\n\n  @id:double-it\n  Rule: Doubling a number gives twice the number\n\n    Scenario: doubling two\n      When 2 is doubled\n      Then the result is 4","prompt":1,"stage":"steps"}
        """

  @id:rule-tree-unit
  Rule: A rule's tree unit, for a rule, the shape, its key and a model, keeps that rule and key; it is reused when the entry the cache holds in the rule-tree file for the rule's id has exactly that "key", and its "tree", or null when it has none, reads for the rule and the shape as a tree with no questions: the unit is then that tree with the status reused and no problems or questions, and the model is asked nothing; otherwise the model is asked at most twice, for rule-tree, the rule's id and the model, with the rule-tree prompt for the rule and the shape: the first time with no repair, unless that entry has exactly that "key" and a "misbound" object whose "tree" is an object and whose "reached" is a list of text, when it has a repair whose previous answer is "```json", a line break, the canonical JSON text of that tree, a line break and "```", and whose one failure is "Its scenarios call ", the reached names joined by ", ", or "nothing" when there are none, ", and none of those is or uses the one this tree names. Name the operation or function whose behaviour the rule describes: one its scenarios call, or one that those use."; the second time with a repair whose previous answer is the first answer and whose failures are the first answer's failures; when the model gives no answer, the unit fails at once with the first answer's failures, if any, followed by the model's reason as its problems; an answer's tree is its json code block, parsed by the data port, read for the rule and the shape; an answer fails with the code block's reason when it has no json block, with "The json block does not parse: " and the data port's reason when the block does not parse, and with the reader's problems when the tree is refused; an answer whose tree reads with questions ends the unit as failed with those questions and no problems; one that reads with none gives the unit its tree, with the status generated and no problems; when both answers fail, the unit fails with the second answer's failures as its problems; a failed unit has no tree

    Scenario: a tree the cache holds under the same key
      Given the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "k1", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}}
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit's tree is {"rule": "double-it", "operation": "double", "assumes": []}
      And the unit's status is reused, with no problems and no questions
      And the model was asked nothing

    Scenario: a tree the cache holds under another key
      Given the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "old", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}}
        """
      And the model answers:
        """
        ```json
        {"operation": "double", "assumes": []}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit's tree is {"rule": "double-it", "operation": "double", "assumes": []}
      And the unit's status is generated, with no problems and no questions
      And the model was asked once, for rule-tree, "double-it" and the model "sonnet", with the rule-tree prompt for the rule and the shape

    Scenario: a tree its scenarios never called is asked for again, with what they called
      Given the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "k1", "rule": "double-it", "text": "Doubling a number gives twice the number", "misbound": {"tree": {"rule": "double-it", "operation": "triple", "assumes": []}, "reached": ["twice", "half"]}}
        """
      And the model answers:
        """
        ```json
        {"operation": "double"}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit's tree is {"rule": "double-it", "operation": "double", "assumes": []}
      And the unit's status is generated, with no problems and no questions
      And the model's first request has the rule-tree prompt for the rule and the shape with this repair:
        """
        {"previous": "```json\n{\"assumes\":[],\"operation\":\"triple\",\"rule\":\"double-it\"}\n```", "failures": ["Its scenarios call twice, half, and none of those is or uses the one this tree names. Name the operation or function whose behaviour the rule describes: one its scenarios call, or one that those use."]}
        """

    Scenario Outline: a misbound entry asks with no repair when it is not for this key or not whole
      Given the cache's file "rule-trees/double-it.json" holds:
        """
        <entry>
        """
      And the model answers:
        """
        ```json
        {"operation": "double"}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit's status is generated, with no problems and no questions
      And the model was asked once, for rule-tree, "double-it" and the model "sonnet", with the rule-tree prompt for the rule and the shape

      Examples:
        | entry                                                                                                             |
        | {"key": "old", "rule": "double-it", "misbound": {"tree": {"rule": "double-it", "operation": "triple"}, "reached": []}} |
        | {"key": "k1", "rule": "double-it", "misbound": {"tree": "triple", "reached": []}}                               |
        | {"key": "k1", "rule": "double-it", "misbound": {"tree": {"operation": "triple"}, "reached": ["twice", 2]}}       |
        | {"key": "k1", "rule": "double-it", "misbound": {"tree": {"operation": "triple"}}}                               |

    Scenario: a misbound entry whose scenarios called nothing
      Given the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "k1", "misbound": {"tree": {"operation": "triple"}, "reached": []}}
        """
      And the model answers:
        """
        ```json
        {"operation": "double"}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the model's first request has the rule-tree prompt for the rule and the shape with this repair:
        """
        {"previous": "```json\n{\"operation\":\"triple\"}\n```", "failures": ["Its scenarios call nothing, and none of those is or uses the one this tree names. Name the operation or function whose behaviour the rule describes: one its scenarios call, or one that those use."]}
        """

    Scenario: an answer with no json block, then a good one
      Given the model answers "I think it doubles." and then:
        """
        ```json
        {"operation": "double"}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit's tree is {"rule": "double-it", "operation": "double", "assumes": []}
      And the unit's status is generated, with no problems and no questions
      And the model's second request has the rule-tree prompt for the rule and the shape with this repair:
        """
        {"previous": "I think it doubles.", "failures": ["The reply has no ```json code block."]}
        """

    Scenario: two trees the reader refuses
      Given the model answers:
        """
        ```json
        {"operation": "triple"}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit has no tree
      And the unit's status is failed, with these problems and no questions:
        """
        ["\"operation\" must name one of the shape file's functions: double; got \"triple\"."]
        """
      And the model was asked twice

    Scenario: a json block that does not parse
      Given the model answers this, which the data port refuses as JSON with "Unexpected end", and then gives no answer, because "the model is unreachable":
        """
        ```json
        {"operation":
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit has no tree
      And the unit's status is failed, with these problems and no questions:
        """
        ["The json block does not parse: Unexpected end", "the model is unreachable"]
        """

    Scenario: a tree with questions
      Given the model answers:
        """
        ```json
        {"operation": "double", "ambiguities": ["Does doubling a negative number keep its sign?"]}
        ```
        """
      When the rule's tree unit is got with the key "k1" and the model "sonnet"
      Then the unit has no tree
      And the unit's status is failed, with no problems and these questions:
        """
        ["Does doubling a negative number keep its sign?"]
        """
      And the model was asked once

  @id:write-logic
  Rule: Writing a callable's body, for its logic unit, the shape, the project's rules, the rule trees, the failures to fix, a model and whether the build may carry a body forward, gives the unit with what it got and its other fields as they were; when the unit has no attempts and there are no failures, and the entry the cache holds in the logic file for the callable's name gives the cached text "body" for the unit's key, the unit gets that body and the status reused, its writer, the model that wrote it, is the text "model" of the object that entry has as its "origin", and it has no writer when there is no such text, and the model is asked nothing; otherwise, when the build may carry a body forward, the unit has no attempts, there are no failures, and that entry is an object whose "basis" is exactly the unit's basis and whose "body" is text, the unit gets that body and the status carried, with its writer from that entry's "origin" in the same way, and the model is asked nothing; otherwise the model is asked at most twice, for logic, the callable's name and the model, with the logic prompt for the callable, the shape, the shape's types text, the unit's rules, the callable's helpers among the shape, the project's rules and the trees, and a repair when there are failures: its previous answer is the unit's body, or empty text when there is none, and its failures are those; each request adds one to the unit's attempts; when the model gives no answer, the unit's generation error is the model's reason and nothing else changes; when an answer has the callable's body block, the unit's body is that block, its writer is the model, it has no generation error, and its status is repaired when there were failures and generated otherwise; when it has none, the unit's generation error is "the model never answered in the requested format: " and the block's reason, its body, writer and status stay as they were, and the next request's repair has that answer as its previous answer and the block's reason as its one failure

    Background:
      Given the logic unit of double, with the rule and its tree {"rule": "double-it", "operation": "double", "assumes": []}, the key "k2" and the basis "b2"

    Scenario: a body the cache holds under the same key
      Given the cache's file "logic/double.json" holds:
        """
        {"key": "k2", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "origin": {"status": "generated", "model": "haiku"}}
        """
      When the body is written with no failures and the model "sonnet"
      Then the unit's body is "return n * 2;", and its writer is "haiku"
      And the unit's status is reused, with no attempts and no generation error
      And the model was asked nothing

    Scenario: a body the cache holds under another key, for the same basis, keeps the model that wrote it
      Given the cache's file "logic/double.json" holds:
        """
        {"key": "k1", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "origin": {"status": "repaired", "model": "haiku"}}
        """
      When the body is written with no failures and the model "sonnet"
      Then the unit's body is "return n * 2;", and its writer is "haiku"
      And the unit's status is carried, with no attempts and no generation error
      And the model was asked nothing

    Scenario Outline: an entry that does not say which model wrote it
      Given the cache's file "logic/double.json" holds:
        """
        {"key": "<key>", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;"<origin>}
        """
      When the body is written with no failures and the model "sonnet"
      Then the unit's body is "return n * 2;", and it has no writer
      And the unit's status is <status>, with no attempts and no generation error

      Examples:
        | key | origin                                   | status  |
        | k2  |                                          | reused  |
        | k1  |                                          | carried |
        | k1  | , "origin": {"status": "carried"}        | carried |
        | k1  | , "origin": {"status": "x", "model": 5}  | carried |
        | k1  | , "origin": "sonnet"                     | carried |

    Scenario: a release build carries no body forward
      Given the cache's file "logic/double.json" holds:
        """
        {"key": "k1", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;"}
        """
      And the model gives no answer, because "a release build asks no model"
      When the body is written with no failures and the model "sonnet", in a build that may not carry a body forward
      Then the unit has no body
      And the unit's status is failed, with 1 attempt and the generation error "a release build asks no model"

    Scenario: a body the cache holds for another basis is not carried forward
      Given the cache's file "logic/double.json" holds:
        """
        {"key": "k1", "basis": "b1", "operation": "double", "rules": ["double-it"], "body": "return n + n;"}
        """
      And the model answers:
        """
        ```ts
        export function double(n: number): number {
          return n * 2;
        }
        ```
        """
      When the body is written with no failures and the model "sonnet"
      Then the unit's body is "return n * 2;"
      And the unit's status is generated, with 1 attempt and no generation error

    Scenario: a body from the model
      Given the model answers:
        """
        ```ts
        export function double(n: number): number {
          return n * 2;
        }
        ```
        """
      When the body is written with no failures and the model "sonnet"
      Then the unit's body is "return n * 2;", and its writer is "sonnet"
      And the unit's status is generated, with 1 attempt and no generation error
      And the model was asked once, for logic, "double" and the model "sonnet", with the logic prompt for the unit, with no repair

    Scenario: repairing a body another model wrote
      Given the unit's body is "return n + n + 1;", its writer "haiku", its status carried and its attempts 0
      And the model answers:
        """
        ```ts
        export function double(n: number): number {
          return n + n;
        }
        ```
        """
      When the body is written with the failures ["doubling two: expected 4, got 5"] and the model "sonnet"
      Then the unit's body is "return n + n;", and its writer is "sonnet"
      And the unit's status is repaired, with 1 attempt and no generation error
      And the model's first request has the logic prompt for the unit with this repair:
        """
        {"previous": "return n + n + 1;", "failures": ["doubling two: expected 4, got 5"]}
        """

    Scenario: two answers in no format
      Given the model answers "It doubles n."
      When the body is written with no failures and the model "sonnet"
      Then the unit has no body
      And the unit's status is failed, with 2 attempts and the generation error "the model never answered in the requested format: The reply has no ```ts code block."
      And the model's second request has the logic prompt for the unit with this repair:
        """
        {"previous": "It doubles n.", "failures": ["The reply has no ```ts code block."]}
        """

    Scenario: a repair the model answers twice in no format
      Given the unit's body is "return n + n + 1;", its writer "haiku", its status generated and its attempts 1
      And the model answers "It doubles n."
      When the body is written with the failures ["doubling two: expected 4, got 5"] and the model "sonnet"
      Then the unit's body is "return n + n + 1;", and its writer is "haiku"
      And the unit's status is generated, with 3 attempts and the generation error "the model never answered in the requested format: The reply has no ```ts code block."

    Scenario: no answer from the model
      Given the unit's body is "return n + n + 1;", its status generated and its attempts 1
      And the model gives no answer, because "the model is unreachable"
      When the body is written with the failures ["doubling two: expected 4, got 5"] and the model "sonnet"
      Then the unit's body is "return n + n + 1;"
      And the unit's status is generated, with 2 attempts and the generation error "the model is unreachable"
      And the model was asked once

  @id:write-steps
  Rule: Writing a feature's step definitions, for its steps unit, the app's kind, the testing surface, the failures to fix, a model and whether the build may carry step definitions forward, gives the unit with what it got and its other fields as they were; when the unit has no attempts and there are no failures, and the entry the cache holds in the steps file for the feature's file gives the cached text "source" for the unit's key, the unit gets that source and the status reused, its writer, the model that wrote it, is the text "model" of the object that entry has as its "origin", and it has no writer when there is no such text, and the model is asked nothing; otherwise, when the build may carry step definitions forward, the unit has no attempts, there are no failures, and that entry is an object whose "basis" is exactly the unit's basis and whose "source" is text, the unit gets that source and the status carried, with its writer from that entry's "origin" in the same way, and the model is asked nothing; otherwise the model is asked at most twice, for steps, the feature's file and the model, with the steps prompt for the kind, the feature, the unit's contract, the testing surface, and a repair when there are failures: its previous answer is the unit's source, or empty text when there is none, and its failures are those; each request adds one to the unit's attempts; when the model gives no answer, the unit's generation error is the model's reason and nothing else changes; when an answer has a module block, the unit's source is that block, its writer is the model, it has no generation error, and its status is repaired when there were failures and generated otherwise; when it has none, the unit's generation error is "the model never answered in the requested format: " and the block's reason, and the next request's repair has that answer as its previous answer and the block's reason as its one failure

    Background:
      Given the steps unit of the feature "features/double.feature", with the rule, the contract "double(n: int): int", the key "k3" and the basis "b3"

    Scenario: steps the cache holds under the same key
      Given the cache's file "steps/double.json" holds:
        """
        {"key": "k3", "basis": "b3", "feature": "features/double.feature", "source": "export const steps = [];"}
        """
      When the steps are written for a library with the testing surface "surface", no failures and the model "haiku"
      Then the unit's source is "export const steps = [];", and it has no writer
      And the unit's status is reused, with no attempts and no generation error
      And the model was asked nothing

    Scenario: steps the cache holds for a feature in a folder, in a file named for the whole path
      Given the steps unit of the feature "features/billing/double.feature", with the rule, the contract "double(n: int): int", the key "k3" and the basis "b3"
      And the cache's file "steps/billing-double.json" holds:
        """
        {"key": "k3", "basis": "b3", "feature": "features/billing/double.feature", "source": "export const steps = [];"}
        """
      When the steps are written for a library with the testing surface "surface", no failures and the model "haiku"
      Then the unit's source is "export const steps = [];"
      And the unit's status is reused, with no attempts and no generation error
      And the model was asked nothing

    Scenario: steps the cache holds under another key, for the same basis, keep the model that wrote them
      Given the cache's file "steps/double.json" holds:
        """
        {"key": "k2", "basis": "b3", "feature": "features/double.feature", "source": "export const steps = [];", "origin": {"status": "generated", "model": "opus"}}
        """
      When the steps are written for a library with the testing surface "surface", no failures and the model "haiku"
      Then the unit's source is "export const steps = [];", and its writer is "opus"
      And the unit's status is carried, with no attempts and no generation error
      And the model was asked nothing

    Scenario: a release build carries no step definitions forward
      Given the cache's file "steps/double.json" holds:
        """
        {"key": "k2", "basis": "b3", "feature": "features/double.feature", "source": "export const steps = [];"}
        """
      And the model gives no answer, because "a release build asks no model"
      When the steps are written for a library with the testing surface "surface", no failures and the model "haiku", in a build that may not carry step definitions forward
      Then the unit has no source
      And the unit's status is failed, with 1 attempt and the generation error "a release build asks no model"

    Scenario: steps the model repairs after an answer in no format
      Given the unit's source is "export const steps = [1];", its status generated and its attempts 1
      And the model answers "Here are the steps." and then:
        """
        ```ts
        export const steps = [];
        ```
        """
      When the steps are written for a library with the testing surface "surface", the failures ["doubling two: no step matches"] and the model "haiku"
      Then the unit's source is "export const steps = [];" followed by a line break, as the module block gives it
      And the unit's writer is "haiku"
      And the unit's status is repaired, with 3 attempts and no generation error
      And the model's first request is for steps, "features/double.feature" and the model "haiku", with the steps prompt for a library, the feature, the contract, the testing surface "surface" and this repair:
        """
        {"previous": "export const steps = [1];", "failures": ["doubling two: no step matches"]}
        """
      And the model's second request has the steps prompt for a library, the feature, the contract, the testing surface "surface" and this repair:
        """
        {"previous": "Here are the steps.", "failures": ["The reply has no ```ts code block."]}
        """

  @id:save-tree
  Rule: Saving a rule's tree unit, for the shape and the model, writes its entry only when the unit has a tree and its status is not reused, and answers whether it wrote; the entry goes to the rule-tree file for the rule's id, sealed, with these fields in this order: "key", the unit's key; "rule", the rule's id; "text", the rule's text; "restated", the tree restated for the shape; "tree", the tree written as JSON; and "origin", with the fields "status", the unit's status, and "model", the model

    Scenario: saving a generated tree
      Given the hash port answers "d1"
      When the rule's tree unit with the key "k1", the tree {"rule": "double-it", "operation": "double", "assumes": []} and the status generated is saved for the model "sonnet"
      Then it was written
      And the cache's file "rule-trees/double-it.json" was written with:
        """
        {"key": "k1", "rule": "double-it", "text": "Doubling a number gives twice the number", "restated": "For any call to double, the rule's scenarios must pass.", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "origin": {"status": "generated", "model": "sonnet"}, "digest": "d1"}
        """
      And the hash port was asked once, for this text:
        """
        {"key":"k1","origin":{"model":"sonnet","status":"generated"},"restated":"For any call to double, the rule's scenarios must pass.","rule":"double-it","text":"Doubling a number gives twice the number","tree":{"assumes":[],"operation":"double","rule":"double-it"}}
        """

    Scenario: a reused tree is not saved again
      When the rule's tree unit with the key "k1", the tree {"rule": "double-it", "operation": "double", "assumes": []} and the status reused is saved for the model "sonnet"
      Then it was not written
      And nothing was written to the cache

  @id:save-logic
  Rule: Saving a logic unit writes its entry only when the unit has a body and its status is not reused, and answers whether it wrote; the entry goes to the logic file for the callable's name, sealed, with these fields in this order: "key", the unit's key; "basis", its basis; "operation", the callable's name; "rules", the ids of its rules in order; "body", its body; and "origin", with the fields "status", the unit's status, and, only when the unit has a writer, "model", its writer

    Scenario: saving a repaired body
      Given the logic unit of double, with the rule and its tree {"rule": "double-it", "operation": "double", "assumes": []}, the key "k2" and the basis "b2"
      And the unit's body is "return n + n;", its writer "sonnet", its status repaired and its attempts 2
      And the hash port answers "d2"
      When the logic unit is saved
      Then it was written
      And the cache's file "logic/double.json" was written with:
        """
        {"key": "k2", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n + n;", "origin": {"status": "repaired", "model": "sonnet"}, "digest": "d2"}
        """
      And the hash port was asked once, for this text:
        """
        {"basis":"b2","body":"return n + n;","key":"k2","operation":"double","origin":{"model":"sonnet","status":"repaired"},"rules":["double-it"]}
        """

    Scenario: a body carried forward is saved under its new key, with the model that wrote it
      Given the logic unit of double, with the rule and its tree {"rule": "double-it", "operation": "double", "assumes": []}, the key "k2" and the basis "b2"
      And the unit's body is "return n * 2;", its writer "opus", its status carried and its attempts 0
      And the hash port answers "d3"
      When the logic unit is saved
      Then it was written
      And the cache's file "logic/double.json" was written with:
        """
        {"key": "k2", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "origin": {"status": "carried", "model": "opus"}, "digest": "d3"}
        """

    Scenario: a body carried forward from an entry that does not say which model wrote it
      Given the logic unit of double, with the rule and its tree {"rule": "double-it", "operation": "double", "assumes": []}, the key "k2" and the basis "b2"
      And the unit's body is "return n * 2;", its status carried and its attempts 0
      And the hash port answers "d3"
      When the logic unit is saved
      Then it was written
      And the cache's file "logic/double.json" was written with:
        """
        {"key": "k2", "basis": "b2", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "origin": {"status": "carried"}, "digest": "d3"}
        """

    Scenario: a body that failed is not saved
      Given the logic unit of double, with the rule and its tree {"rule": "double-it", "operation": "double", "assumes": []}, the key "k2" and the basis "b2"
      When the logic unit is saved
      Then it was not written
      And nothing was written to the cache

  @id:save-steps
  Rule: Saving a steps unit writes its entry only when the unit has a source and its status is not reused, and answers whether it wrote; the entry goes to the steps file for the feature's file, sealed, with these fields in this order: "key", the unit's key; "basis", its basis; "feature", the feature's file; "source", its source; and "origin", with the fields "status", the unit's status, and, only when the unit has a writer, "model", its writer

    Scenario: saving generated steps
      Given the steps unit of the feature "features/double.feature", with the rule, the contract "double(n: int): int", the key "k3" and the basis "b3"
      And the unit's source is "export const steps = [];", its writer "haiku", its status generated and its attempts 1
      And the hash port answers "d4"
      When the steps unit is saved
      Then it was written
      And the cache's file "steps/double.json" was written with:
        """
        {"key": "k3", "basis": "b3", "feature": "features/double.feature", "source": "export const steps = [];", "origin": {"status": "generated", "model": "haiku"}, "digest": "d4"}
        """
      And the hash port was asked once, for this text:
        """
        {"basis":"b3","feature":"features/double.feature","key":"k3","origin":{"model":"haiku","status":"generated"},"source":"export const steps = [];"}
        """

    Scenario: saving the steps of a feature in a folder, in a file named for the whole path
      Given the steps unit of the feature "features/billing/double.feature", with the rule, the contract "double(n: int): int", the key "k3" and the basis "b3"
      And the unit's source is "export const steps = [];", its writer "haiku", its status generated and its attempts 1
      And the hash port answers "d5"
      When the steps unit is saved
      Then it was written
      And the cache's file "steps/billing-double.json" was written with:
        """
        {"key": "k3", "basis": "b3", "feature": "features/billing/double.feature", "source": "export const steps = [];", "origin": {"status": "generated", "model": "haiku"}, "digest": "d5"}
        """

    Scenario: reused steps are not saved again
      Given the steps unit of the feature "features/double.feature", with the rule, the contract "double(n: int): int", the key "k3" and the basis "b3"
      And the unit's source is "export const steps = [];", its status reused and its attempts 0
      When the steps unit is saved
      Then it was not written
      And nothing was written to the cache
