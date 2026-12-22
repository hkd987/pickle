Feature: Building a project
  A build loads a project, gets a tree for each rule, a body for each callable and step definitions
  for each feature with scenarios, runs the gate loop over them, saves what passed, and reports. A
  build stops before the gates when the project cannot be loaded, when an entry in its cache was
  changed after pickle wrote it (features/sealed-cache.feature), when its profile is missing, when
  a rule's tree has an error, or when the model asked a question instead of giving a tree.

  A build reaches every port the workflows it runs reach, and three more methods: the model port
  says what the model has been sent so far, the prover port gives its verdicts on the rules at the
  proved level once the gates pass (features/proofs.feature), and the reporter port writes the
  finished report. pickle's
  build command runs a build too: it asks the shell port for the folder's absolute path and writes
  the build's summary through it.

  In these scenarios the project is the library doubler, in the folder "/p", with the functions
  double and twice, where twice uses double; each takes an int n and gives an int. The rules
  double-it and twice-it, in features/double.feature, are about them. The project's shape file
  holds the text "shape: doubler", its feature file the text "Feature: Doubling", and it has no
  adapters of its own. The hash port gives the hashes a step lists, in order, the last one again
  for any further text. A cache file holds nothing unless a step gives it an entry, and the cache
  port lists the files steps give entries for, in order of their paths. The model gives the answers
  a step lists, in order, and the data port reads a json block's text as the JSON value it holds.
  The model port says it has spent no requests and no cost unless a step says otherwise. The
  prover port gives the verdicts a step lists, and none unless a step says so; a report is made
  with no proofs unless a step gives some. The library port gives no runtime files. The type check
  and every lint find nothing.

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
      {"file": "features/double.feature", "name": "Doubling", "source": "Feature: Doubling", "scenarios": [], "background": [],
       "rules": [{"id": "double-it", "text": "double-it text", "assumes": [], "level": "standard", "feature": "features/double.feature", "location": {"file": "features/double.feature", "line": 4},
                  "scenarios": [{"name": "double-it scenario", "line": 6, "steps": [{"keyword": "When", "text": "it runs", "line": 7}], "examples": []}]},
                 {"id": "twice-it", "text": "twice-it text", "assumes": [], "level": "standard", "feature": "features/double.feature", "location": {"file": "features/double.feature", "line": 10},
                  "scenarios": [{"name": "twice-it scenario", "line": 12, "steps": [{"keyword": "When", "text": "it runs", "line": 13}], "examples": []}]}]}
      """
    And the trees:
      """
      [{"rule": "double-it", "operation": "double", "assumes": []}, {"rule": "twice-it", "operation": "twice", "assumes": []}]
      """

  @id:build-version
  Rule: A build's version is "0.0.0+" followed by the first 12 characters of the hash port's answer for the canonical JSON text of a list: the project's shape file text, then, for each feature in order, the list of its file and its text

    Scenario: the version of the doubler
      Given the hash port answers "0123456789abcdef"
      When the build's version is taken
      Then it is "0.0.0+0123456789ab"
      And the hash port was asked once, for this text:
        """
        ["shape: doubler",["features/double.feature","Feature: Doubling"]]
        """

  @id:shape-hashes
  Rule: A shape's hashes are, for each of its units in order, the unit's id and the hash port's answer for the canonical JSON text of the unit, asked in that order

    Scenario: the doubler's shape
      Given the hash port answers "h1", then "h2"
      When the shape's hashes are taken
      Then they are [{"unit": "function:double", "hash": "h1"}, {"unit": "function:twice", "hash": "h2"}]
      And the hash port was asked for these texts, in order:
        """
        ["{\"internal\":false,\"output\":\"int\",\"params\":[{\"name\":\"n\",\"type\":\"int\"}],\"uses\":[]}",
         "{\"internal\":false,\"output\":\"int\",\"params\":[{\"name\":\"n\",\"type\":\"int\"}],\"uses\":[\"double\"]}"]
        """

  @id:examples-signature
  Rule: The examples signature of a callable, for the shape and the shape's hashes, is the canonical JSON text of the read hashes of what the callable reads in the shape, with those hashes

    Scenario: twice reads double and itself
      When the examples signature of twice is taken with the hashes [{"unit": "function:double", "hash": "h1"}, {"unit": "function:twice", "hash": "h2"}]
      Then it is "{\"function:double\":\"h1\",\"function:twice\":\"h2\"}"

    Scenario: double reads itself
      When the examples signature of double is taken with the hashes [{"unit": "function:twice", "hash": "h2"}]
      Then it is "{\"function:double\":\"missing\"}"

  @id:prepare-units
  Rule: Preparing a build's units, for the project and the shape's hashes, gets, first, for each of the project's rules, its tree unit, for the rule, the shape, the rule's tree key and the build settings' model; then, once every tree unit is got, both for each callable of the shape its logic unit, for the shape, the callable, each rule whose tree, among the tree units, has the callable's name as its operation, in the order of the rules and with that tree, and the hashes, and for each feature that needs step definitions its steps unit, for the project's kind and name, the shape, the feature and the trees the tree units have, in order; and last, for each rule whose tree's operation names a callable of the shape, in order, the examples the cache gives back from the entry it holds in the examples file for the rule's id, or from null when it holds none, under the examples signature of that callable with the hashes; the units of the first step, and those of the second, are each asked for all at once, none waiting for another to be got, since a tree unit may wait on a model, and the tree, logic and steps units keep the order of their rules, callables and features

    Scenario: trees from the cache, and the examples it holds
      Given the hash port answers "k"
      And the cache's files hold:
        """
        {"rule-trees/double-it.json": {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}},
         "rule-trees/twice-it.json": {"key": "k", "rule": "twice-it", "tree": {"rule": "twice-it", "operation": "twice", "assumes": []}},
         "examples/double-it.json": {"rule": "double-it", "signature": "{\"function:double\":\"h1\"}", "examples": [{"n": 3}]}}
        """
      When the units are prepared with the hashes [{"unit": "function:double", "hash": "h1"}, {"unit": "function:twice", "hash": "h2"}]
      Then the tree units are for double-it and twice-it, each with the key "k", its tree and the status reused
      And the logic units are for double, with the rule double-it, and twice, with the rule twice-it, each with the key "k" and the status failed
      And the steps units are for "features/double.feature", with the key "k" and the status failed
      And the examples are [{"rule": "double-it", "examples": [{"n": 3}]}, {"rule": "twice-it", "examples": []}]
      And the model was asked nothing

    Scenario: a rule with no tree gets no logic and no examples
      Given the hash port answers "k"
      And the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}}
        """
      And the model answers:
        """
        ```json
        {"operation": "twice", "ambiguities": ["Is twice double of double?"]}
        ```
        """
      When the units are prepared with the hashes []
      Then the tree unit for twice-it has no tree, the status failed and the questions ["Is twice double of double?"]
      And the logic units are for double, with the rule double-it, and twice, with no rules
      And the examples are [{"rule": "double-it", "examples": []}]
      And the model was asked once, for rule-tree, "twice-it" and the model "sonnet"

  @id:save-units
  Rule: Saving a build's units after the gate loop, for the project, the shape's hashes, the tree units and the loop, takes the misbound rules for the project's features, the trees the tree units have, in order, its shape and the loop's scenario results; then, for each tree unit in order, when a misbinding is its rule's, whatever the unit's status, it writes to the cache, in the rule-tree file for the rule's id, the entry, sealed, with these fields in this order: "key", the unit's key; "rule", the rule's id; "text", the rule's text; and "misbound", with the fields "tree", the unit's tree encoded, and "reached", the misbinding's reached names; otherwise, when the unit has a tree whose operation has no failures among the loop's last attribution's logic failures, it saves the unit for the shape and the build settings' model; then each of the loop's logic units that has no failures; then each of its steps units that has no failures; then, for each rule's examples in the loop, in order, when there is at least one example and the rule's tree, among the tree units, names a callable of the shape, it writes to the cache, in the examples file for the rule's id, the entry, sealed, with these fields in this order: "rule", the rule's id; "signature", the examples signature of that callable with the hashes; and "examples", the examples; it gives how many entries were written, counting each save that wrote

    Scenario: a body that still fails keeps its rule's tree out of the cache
      Given each rule's tree unit has its tree, the key "k" and the status generated
      And the hash port answers "d"
      And the loop ended with these units:
        """
        [{"logic": "double", "body": "return n + n;", "status": "repaired", "attempts": 2, "failures": ["it fails"]},
         {"logic": "twice", "body": "return double(double(n));", "writer": "sonnet", "status": "generated", "attempts": 1, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "writer": "haiku", "status": "carried", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has the logic failures [{"unit": "double", "failures": ["it fails"]}]
      And the loop's examples are [{"rule": "double-it", "examples": [{"n": 3}]}, {"rule": "twice-it", "examples": []}]
      When the units are saved with the hashes [{"unit": "function:double", "hash": "h1"}, {"unit": "function:twice", "hash": "h2"}]
      Then it gives 4
      And the cache's files written are, in order, ["rule-trees/twice-it.json", "logic/twice.json", "steps/double.json", "examples/double-it.json"]
      And the entry written to "rule-trees/twice-it.json" is:
        """
        {"key": "k", "rule": "twice-it", "text": "twice-it text", "restated": "For any call to twice, the rule's scenarios must pass.", "tree": {"rule": "twice-it", "operation": "twice", "assumes": []}, "origin": {"status": "generated", "model": "sonnet"}, "digest": "d"}
        """
      And the entry written to "logic/twice.json" has the origin {"status": "generated", "model": "sonnet"} and the digest "d"
      And the entry written to "steps/double.json" has the origin {"status": "carried", "model": "haiku"} and the digest "d"
      And the entry written to "examples/double-it.json" is:
        """
        {"rule": "double-it", "signature": "{\"function:double\":\"h1\"}", "examples": [{"n": 3}], "digest": "d"}
        """

    Scenario: units reused from the cache are not written again
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the loop ended with these units:
        """
        [{"logic": "double", "body": "return n * 2;", "status": "reused", "attempts": 0, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "reused", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has no logic failures
      And the loop's examples are []
      When the units are saved with the hashes []
      Then it gives 0
      And nothing was written to the cache

    Scenario: a rule whose scenarios passed without calling what its tree names is marked to be asked again
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the loop ended with these units:
        """
        [{"logic": "double", "body": "return n * 2;", "status": "reused", "attempts": 0, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "reused", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has no logic failures
      And the loop's examples are []
      And the loop's scenario results are:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["twice"]},
         {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["double", "double"]}]
        """
      And the hash port answers "d"
      When the units are saved with the hashes []
      Then it gives 1
      And the cache's files written are, in order, ["rule-trees/twice-it.json"]
      And the entry written to "rule-trees/twice-it.json" is:
        """
        {"key": "k", "rule": "twice-it", "text": "twice-it text", "misbound": {"tree": {"rule": "twice-it", "operation": "twice", "assumes": []}, "reached": ["double"]}, "digest": "d"}
        """

  @id:stopped-report
  Rule: The report of a build that stopped before it got its units, for a service's name, the mode and the problems, has that name as its service, an empty version and the mode; it is not ok and ran 0 rounds; it has no rules, units, failures or questions; it has the problems; and it has 0 model calls, a cost of 0, and 0 template and 0 model lines

    Scenario: a build stopped by a problem
      When the report of a build that stopped is made for "doubler", a release build and the problems [{"severity": "error", "code": "no-profile", "message": "no profile"}]
      Then the report is:
        """
        {"service": "doubler", "version": "", "mode": "release", "ok": false, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [],
         "problems": [{"severity": "error", "code": "no-profile", "message": "no profile"}], "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """

  @id:build-report
  Rule: A build's report, from its parts, has the project's name as its service, the version and the mode; it is ok when the gate loop ran, the failure lines of its last attribution are none, no rule is misbound for the project's features, the trees the tree units have, in order, its shape and the loop's scenario results, and none of its proofs refuted its rule; its rounds are the loop's, or 0 when it did not run; its rules are the rule reports for the tree units, the project's features and its shape, with, when the loop ran, the gates: the loop's property and scenario results, and as failing the unit of each entry of its last attribution's logic failures, in order; those reports with its proofs; its units are each tree unit, as a rule-tree unit named by its rule's id, with its status, and no attempts when it was reused and one otherwise; then each logic unit, the loop's when it ran and the prepared ones otherwise, as a logic unit named by its callable's name, with the status failed when it has failures and its own status otherwise, and its attempts; then each steps unit, chosen likewise, as a steps unit named by its feature's file, with its status and attempts decided likewise; its failures are the failure lines of the loop's last attribution, followed by the line of each of those misbindings, for the shape, and then the failure lines of its proofs, or none when the loop did not run; it has the questions and problems as given; its model calls and cost are those spent; and its template and model lines are those of the line share of the loop's files, or of no files when it did not run, with the text of each runtime file and then of each profile file of the library

    Background:
      Given the version is "0.0.0+abc" and the library's runtime files are [{"path": "json.ts", "content": "one\n"}] and its profile files [{"path": "app.ts", "content": "two\nthree\n"}]

    Scenario: a build whose gates passed in the second round
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the loop ran 2 rounds and ended with these units:
        """
        [{"logic": "double", "body": "return n + n;", "status": "repaired", "attempts": 2, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "generated", "attempts": 1, "failures": []}]
        """
      And the loop's last attribution has no failures
      And the loop's files are:
        """
        [{"path": "src/logic/double.ts", "content": "a\nb\n", "origin": "model"}, {"path": "src/index.ts", "content": "x\n\n  \ny\n", "origin": "template"}]
        """
      And the loop's property results are:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And the loop's scenario results are:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      And the model port says it has spent 3 requests, costing 4500
      When the report is made for a dev build with no questions and no problems
      Then the report is:
        """
        {"service": "doubler", "version": "0.0.0+abc", "mode": "dev", "ok": true, "rounds": 2,
         "rules": [{"id": "double-it", "text": "double-it text", "level": "standard", "operation": "double", "restated": "For any call to double, the rule's scenarios must pass.",
                    "property": {"rule": "double-it", "operation": "double", "status": "passed", "runs": 50},
                    "scenarios": [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}], "verdict": "verified", "assurance": "checked"},
                   {"id": "twice-it", "text": "twice-it text", "level": "standard", "operation": "twice", "restated": "For any call to twice, the rule's scenarios must pass.",
                    "property": {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50},
                    "scenarios": [{"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}], "verdict": "verified", "assurance": "checked"}],
         "units": [{"kind": "rule-tree", "name": "double-it", "status": "reused", "attempts": 0}, {"kind": "rule-tree", "name": "twice-it", "status": "reused", "attempts": 0},
                   {"kind": "logic", "name": "double", "status": "repaired", "attempts": 2}, {"kind": "logic", "name": "twice", "status": "reused", "attempts": 0},
                   {"kind": "steps", "name": "features/double.feature", "status": "generated", "attempts": 1}],
         "failures": [], "questions": [], "problems": [], "modelCalls": 3, "costMicroUsd": 4500, "templateLines": 5, "modelLines": 2}
        """

    Scenario: a build whose last round still fails
      Given each rule's tree unit has its tree, the key "k" and the status generated
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the loop ran 4 rounds and ended with these units:
        """
        [{"logic": "double", "body": "return n + 1;", "status": "repaired", "attempts": 4, "failures": ["it fails"]},
         {"logic": "twice", "body": "return double(double(n));", "status": "generated", "attempts": 1, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "generated", "attempts": 1, "failures": []}]
        """
      And the loop's last attribution has the logic failures [{"unit": "double", "failures": ["it fails"]}]
      And the loop has no files, no property results and no scenario results
      When the report is made for a dev build with no questions and no problems
      Then the report is not ok, with 4 rounds and the failures ["logic double: it fails"]
      And its units are:
        """
        [{"kind": "rule-tree", "name": "double-it", "status": "generated", "attempts": 1}, {"kind": "rule-tree", "name": "twice-it", "status": "generated", "attempts": 1},
         {"kind": "logic", "name": "double", "status": "failed", "attempts": 4}, {"kind": "logic", "name": "twice", "status": "generated", "attempts": 1},
         {"kind": "steps", "name": "features/double.feature", "status": "generated", "attempts": 1}]
        """
      And the verdict of the rule double-it is failed

    Scenario: a build whose scenarios passed without calling what a rule's tree names
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the loop ran 2 rounds and ended with these units:
        """
        [{"logic": "double", "body": "return n * 2;", "status": "reused", "attempts": 0, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "reused", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has no failures
      And the loop's files are:
        """
        []
        """
      And the loop's property results are:
        """
        []
        """
      And the loop's scenario results are:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["twice"]},
         {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["double"]}]
        """
      When the report is made for a dev build with no questions and no problems
      Then the report is not ok, with 2 rounds and the failures ["rule twice-it: none of its scenarios calls twice, the function its tree names, or a function that uses it; they call double. The next dev build asks for its tree again."]
      And the verdict of the rule double-it is verified
      And the verdict of the rule twice-it is failed

    Scenario: a build stopped by a question
      Given the tree unit for double-it has its tree, the key "k" and the status reused
      And the tree unit for twice-it has no tree, the key "k", the status failed and the questions ["Is twice double of double?"]
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the gate loop did not run
      And the model port says it has spent 1 request, costing 1200
      When the report is made for a dev build with the questions [{"rule": "twice-it", "question": "Is twice double of double?"}] and no problems
      Then the report is:
        """
        {"service": "doubler", "version": "0.0.0+abc", "mode": "dev", "ok": false, "rounds": 0,
         "rules": [{"id": "double-it", "text": "double-it text", "level": "standard", "operation": "double", "restated": "For any call to double, the rule's scenarios must pass.", "scenarios": [], "verdict": "not-built"},
                   {"id": "twice-it", "text": "twice-it text", "level": "standard", "scenarios": [], "verdict": "not-built"}],
         "units": [{"kind": "rule-tree", "name": "double-it", "status": "reused", "attempts": 0}, {"kind": "rule-tree", "name": "twice-it", "status": "failed", "attempts": 1},
                   {"kind": "logic", "name": "double", "status": "failed", "attempts": 0}, {"kind": "logic", "name": "twice", "status": "failed", "attempts": 0},
                   {"kind": "steps", "name": "features/double.feature", "status": "failed", "attempts": 0}],
         "failures": [], "questions": [{"rule": "twice-it", "question": "Is twice double of double?"}], "problems": [], "modelCalls": 1, "costMicroUsd": 1200, "templateLines": 3, "modelLines": 0}
        """

    Scenario: a build whose prover proved one rule and could not prove the other
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the loop ran 1 round and ended with these units:
        """
        [{"logic": "double", "body": "return n * 2;", "status": "reused", "attempts": 0, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "reused", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has no failures
      And the loop's files are:
        """
        []
        """
      And the loop's property results are:
        """
        []
        """
      And the loop's scenario results are:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      And the proofs are:
        """
        [{"rule": "double-it", "outcome": "proved-on-model", "reason": "the proof checks"}, {"rule": "twice-it", "outcome": "not-proved", "reason": "no proof of it is committed"}]
        """
      When the report is made for a release build with no questions and no problems
      Then the report is ok, with 1 round, no failures, no questions and no problems
      And its rules are:
        """
        [{"id": "double-it", "text": "double-it text", "level": "standard", "operation": "double", "restated": "For any call to double, the rule's scenarios must pass.",
          "scenarios": [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}], "verdict": "verified",
          "proof": {"rule": "double-it", "outcome": "proved-on-model", "reason": "the proof checks"}, "assurance": "proved-on-model"},
         {"id": "twice-it", "text": "twice-it text", "level": "standard", "operation": "twice", "restated": "For any call to twice, the rule's scenarios must pass.",
          "scenarios": [{"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}], "verdict": "verified",
          "proof": {"rule": "twice-it", "outcome": "not-proved", "reason": "no proof of it is committed"}, "assurance": "checked"}]
        """

    Scenario: a build whose prover refuted a rule
      Given each rule's tree unit has its tree, the key "k" and the status reused
      And the prepared units are a logic unit for each function and a steps unit for the feature, each with the status failed and no attempts
      And the loop ran 1 round and ended with these units:
        """
        [{"logic": "double", "body": "return n * 2;", "status": "reused", "attempts": 0, "failures": []},
         {"logic": "twice", "body": "return double(double(n));", "status": "reused", "attempts": 0, "failures": []},
         {"steps": "features/double.feature", "source": "export const steps = [];\n", "status": "reused", "attempts": 0, "failures": []}]
        """
      And the loop's last attribution has no failures
      And the loop's files are:
        """
        []
        """
      And the loop's property results are:
        """
        []
        """
      And the loop's scenario results are:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      And the proofs are:
        """
        [{"rule": "twice-it", "outcome": "refuted", "reason": "3 gives 13"}]
        """
      When the report is made for a release build with no questions and no problems
      Then the report is not ok, with 1 round and the failures ["rule twice-it: the prover refuted it: 3 gives 13"]
      And the verdict of the rule double-it is verified
      And the verdict of the rule twice-it is failed

  @id:build-project
  Rule: Building a loaded project, for the problems loading found and the build's mode, first reports "pickle ", the mode, " build: ", the project's name, " (", the number of its rules, " rules, " and, for a library, the number of the shape's functions and " functions", otherwise the number of its operations and " operations", then ")"; then it finds the faults of the cache in ".pickle/cache", and when there are any, the build stops with the report of a build that stopped, for the project's name, the mode, and the loading problems followed by the faults, gives no files, and writes no report; otherwise it gets the library files for the project's folder and settings, and when they cannot be had, the build stops with the report of a build that stopped, for the project's name, the mode, and the loading problems followed by the error no-profile with the reason as its message and no location, gives no files, and writes no report; otherwise it takes the build's version and the shape's hashes, and prepares the units with those hashes; the build's problems are the loading problems, then the tree problems of the tree units for the shape, then the empty ranges of the shape for the project's rules and the trees the tree units have, in order; its questions are each tree unit's questions, in order, each with its rule's id; when none of the problems is an error and there are no questions, it writes every prepared logic unit, with the shape, the project's rules, those trees, no failures and the build settings' model, and every prepared steps unit, for the project's kind with the testing surface of the library files, no failures and the build settings' test model, all at once, none waiting for another, since each may wait on a model, each carrying what the cache holds forward only in a dev build and the written units keeping the order of the prepared ones; it runs the gate loop over the written units and the prepared examples for the task of the project's settings, shape, features and rules, those trees, the project's adapters, the library files, the layout of the project's folder, the mode, the version and the project's command line when it has one, and saves the units with the hashes, the tree units and the loop; then, when the failure lines of the loop's last attribution are none and the project's rules have proof targets for those trees, it reports "  prove: " and the targets' rules joined by a comma and a space, and asks the prover port for its verdicts on those targets, for the project's root; the report is the build's report from the project, the version, the mode, the prepared units, the loop when it ran, the questions, the problems, the prover's verdicts, or none when it was not asked, what the model port says was spent, asked after the units are saved, and the library files; the reporter port writes it to the layout's report file, and the build gives it with the loop's files, or none when the gates did not run

    Scenario: every unit from the cache, and the gates pass
      Given the hash port answers "k"
      And the cache's files hold:
        """
        {"rule-trees/double-it.json": {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "digest": "k"},
         "rule-trees/twice-it.json": {"key": "k", "rule": "twice-it", "tree": {"rule": "twice-it", "operation": "twice", "assumes": []}, "digest": "k"},
         "logic/double.json": {"key": "k", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "digest": "k"},
         "logic/twice.json": {"key": "k", "operation": "twice", "rules": ["twice-it"], "body": "return double(double(n));", "digest": "k"},
         "steps/double.json": {"key": "k", "feature": "features/double.feature", "source": "export const steps = [];\n", "digest": "k"}}
        """
      And the property checks give:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And the scenarios give:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      When the project is built for a dev build with no loading problems
      Then the progress reported is:
        """
        ["pickle dev build: doubler (2 rules, 2 functions)", "  gates: round 1"]
        """
      And the reporter port wrote the build's report to "/p/.pickle/build/report.json"
      And the report is ok, with the version "0.0.0+k", 1 round, no failures, no questions, no problems and 0 model calls
      And its units are:
        """
        [{"kind": "rule-tree", "name": "double-it", "status": "reused", "attempts": 0}, {"kind": "rule-tree", "name": "twice-it", "status": "reused", "attempts": 0},
         {"kind": "logic", "name": "double", "status": "reused", "attempts": 0}, {"kind": "logic", "name": "twice", "status": "reused", "attempts": 0},
         {"kind": "steps", "name": "features/double.feature", "status": "reused", "attempts": 0}]
        """
      And the verdicts of its rules are verified and verified
      And the build gives the app's files, "src/logic/double.ts" among them
      And nothing was written to the cache, and the model was asked nothing

    Scenario: a rule at the proved level goes to the prover once the gates pass
      Given the rule double-it is at the proved level
      And the hash port answers "k"
      And the cache's files hold:
        """
        {"rule-trees/double-it.json": {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "digest": "k"},
         "rule-trees/twice-it.json": {"key": "k", "rule": "twice-it", "tree": {"rule": "twice-it", "operation": "twice", "assumes": []}, "digest": "k"},
         "logic/double.json": {"key": "k", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "digest": "k"},
         "logic/twice.json": {"key": "k", "operation": "twice", "rules": ["twice-it"], "body": "return double(double(n));", "digest": "k"},
         "steps/double.json": {"key": "k", "feature": "features/double.feature", "source": "export const steps = [];\n", "digest": "k"}}
        """
      And the property checks give:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And the scenarios give:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      And the prover answers:
        """
        [{"rule": "double-it", "outcome": "proved-on-model", "reason": "the proof checks"}]
        """
      When the project is built for a dev build with no loading problems
      Then the progress reported is:
        """
        ["pickle dev build: doubler (2 rules, 2 functions)", "  gates: round 1", "  prove: double-it"]
        """
      And the prover was asked once, for the folder "/p" and the targets [{"rule": "double-it", "operation": "double"}]
      And the report is ok, with the version "0.0.0+k", 1 round, no failures, no questions, no problems and 0 model calls
      And its rules are:
        """
        [{"id": "double-it", "text": "double-it text", "level": "proved", "operation": "double", "restated": "For any call to double, the rule's scenarios must pass.",
          "property": {"rule": "double-it", "operation": "double", "status": "passed", "runs": 50},
          "scenarios": [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "passed", "reached": ["double"]}], "verdict": "verified",
          "proof": {"rule": "double-it", "outcome": "proved-on-model", "reason": "the proof checks"}, "assurance": "proved-on-model"},
         {"id": "twice-it", "text": "twice-it text", "level": "standard", "operation": "twice", "restated": "For any call to twice, the rule's scenarios must pass.",
          "property": {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50},
          "scenarios": [{"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}], "verdict": "verified", "assurance": "checked"}]
        """

    Scenario: a rule at the proved level does not go to the prover when the gates fail
      Given the rule double-it is at the proved level
      And the hash port answers "k"
      And the cache's files hold:
        """
        {"rule-trees/double-it.json": {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "digest": "k"},
         "rule-trees/twice-it.json": {"key": "k", "rule": "twice-it", "tree": {"rule": "twice-it", "operation": "twice", "assumes": []}, "digest": "k"},
         "logic/double.json": {"key": "k", "operation": "double", "rules": ["double-it"], "body": "return n * 2;", "digest": "k"},
         "logic/twice.json": {"key": "k", "operation": "twice", "rules": ["twice-it"], "body": "return double(double(n));", "digest": "k"},
         "steps/double.json": {"key": "k", "feature": "features/double.feature", "source": "export const steps = [];\n", "digest": "k"}}
        """
      And the property checks give:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 50}, {"rule": "twice-it", "operation": "twice", "status": "passed", "runs": 50}]
        """
      And the scenarios give:
        """
        [{"feature": "features/double.feature", "scenario": "double-it scenario", "line": 6, "status": "failed", "reached": ["double"], "message": "expected 4, got 5"}, {"feature": "features/double.feature", "scenario": "twice-it scenario", "line": 12, "status": "passed", "reached": ["twice"]}]
        """
      And the prover answers:
        """
        [{"rule": "double-it", "outcome": "proved-on-model", "reason": "the proof checks"}]
        """
      When the project is built for a release build with no loading problems
      Then the prover was asked nothing
      And the report is not ok
      And the verdict of the rule double-it is failed, and it has no proof and no assurance

    Scenario: a question stops the build before the gates
      Given the hash port answers "k"
      And the cache's file "rule-trees/double-it.json" holds:
        """
        {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "digest": "k"}
        """
      And the model answers:
        """
        ```json
        {"operation": "twice", "ambiguities": ["Is twice double of double?"]}
        ```
        """
      And the model port says it has spent 1 request, costing 1200
      When the project is built for a dev build with no loading problems
      Then the progress reported is:
        """
        ["pickle dev build: doubler (2 rules, 2 functions)"]
        """
      And the reporter port wrote the build's report to "/p/.pickle/build/report.json"
      And the report is:
        """
        {"service": "doubler", "version": "0.0.0+k", "mode": "dev", "ok": false, "rounds": 0,
         "rules": [{"id": "double-it", "text": "double-it text", "level": "standard", "operation": "double", "restated": "For any call to double, the rule's scenarios must pass.", "scenarios": [], "verdict": "not-built"},
                   {"id": "twice-it", "text": "twice-it text", "level": "standard", "scenarios": [], "verdict": "not-built"}],
         "units": [{"kind": "rule-tree", "name": "double-it", "status": "reused", "attempts": 0}, {"kind": "rule-tree", "name": "twice-it", "status": "failed", "attempts": 1},
                   {"kind": "logic", "name": "double", "status": "failed", "attempts": 0}, {"kind": "logic", "name": "twice", "status": "failed", "attempts": 0},
                   {"kind": "steps", "name": "features/double.feature", "status": "failed", "attempts": 0}],
         "failures": [], "questions": [{"rule": "twice-it", "question": "Is twice double of double?"}], "problems": [], "modelCalls": 1, "costMicroUsd": 1200, "templateLines": 0, "modelLines": 0}
        """
      And the build gives no files
      And no folder was removed and nothing was written to the cache

    Scenario: an entry changed after pickle wrote it stops the build before anything is read from the cache
      Given the hash port answers "k"
      And the cache's files hold:
        """
        {"rule-trees/double-it.json": {"key": "k", "rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}, "digest": "k"},
         "logic/double.json": {"key": "k", "operation": "double", "rules": ["double-it"], "body": "return n * 3;", "digest": "changed"}}
        """
      When the project is built for a release build with the loading problems [{"severity": "warning", "code": "no-scenario", "message": "a warning"}]
      Then the progress reported is:
        """
        ["pickle release build: doubler (2 rules, 2 functions)"]
        """
      And the report is:
        """
        {"service": "doubler", "version": "", "mode": "release", "ok": false, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [],
         "problems": [{"severity": "warning", "code": "no-scenario", "message": "a warning"},
                      {"severity": "error", "code": "cache-entry", "message": "The cache entry was changed after pickle wrote it: its digest does not match. Restore it from git, or delete it and run a dev build to make it again.", "location": {"file": ".pickle/cache/logic/double.json", "line": 1}}],
         "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """
      And the build gives no files, and the reporter port wrote no report
      And the model was asked nothing

    Scenario: a service whose built-in profile is missing
      Given the project's settings make it a service with the built-in profile "nowhere"
      When the project is built for a release build with the loading problems [{"severity": "warning", "code": "no-scenario", "message": "a warning"}]
      Then the progress reported is:
        """
        ["pickle release build: doubler (2 rules, 0 operations)"]
        """
      And the report is:
        """
        {"service": "doubler", "version": "", "mode": "release", "ok": false, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [],
         "problems": [{"severity": "warning", "code": "no-scenario", "message": "a warning"}, {"severity": "error", "code": "no-profile", "message": "There is no built-in profile named \"nowhere\"."}],
         "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """
      And the build gives no files, and the reporter port wrote no report

  @id:run-build
  Rule: Running a build of the project in a folder, in a mode, loads the project there; when loading gives no project, the build stops with the report of a build that stopped, for an empty name, the mode and the loading problems, gives no files, and writes no report; otherwise it is the build of the loaded project, for the loading problems and the mode

    Scenario: a folder with no pickle.json
      When a dev build is run in the folder "/p", where no file is
      Then the report is:
        """
        {"service": "", "version": "", "mode": "dev", "ok": false, "rounds": 0, "rules": [], "units": [], "failures": [], "questions": [],
         "problems": [{"severity": "error", "code": "no-config", "message": "There is no pickle.json here. Run pickle in the project's folder.", "location": {"file": "pickle.json", "line": 1}}],
         "modelCalls": 0, "costMicroUsd": 0, "templateLines": 0, "modelLines": 0}
        """
      And the build gives no files, and the reporter port wrote no report

  @id:build-command
  Rule: Running the build command for a folder first sets aside the pieces its rewrite text names, for a release build when release is set; when that is refused, it writes through the shell port, in one write, "pickle build: ", the reason and a line feed, builds nothing, and the exit code is 2; otherwise it runs a build of the project at the absolute path the shell port gives for the folder, or for "." when the folder is empty text, a release build when release is set and a dev build otherwise, then, when any piece was set aside and the report is not ok, has the cache port put back what was set aside, once, and last writes through the shell port, in one write, the build summary of the build's report; the exit code is 0 when the report is ok, and 1 otherwise

    Scenario: a build from the command line, in a folder with no pickle.json
      Given the shell gives "/q" as the absolute path of "work", where no file is
      When the command line is run with "build --dir work"
      Then it exits with 1
      And the shell wrote, in one write, these lines, each followed by a line feed:
        """
        error: pickle.json:1: There is no pickle.json here. Run pickle in the project's folder.
        build failed
        """
      And the files read are:
        """
        ["/q/pickle.json"]
        """
      And the cache port was not told to put anything back

    Scenario: a release build of the folder the command runs in
      Given the shell gives "/q" as the absolute path of ".", where no file is
      When the command line is run with "build --release"
      Then it exits with 1
      And the files read are:
        """
        ["/q/pickle.json"]
        """

    Scenario: a build that was to write a piece again, and fails
      Given the shell gives "/q" as the absolute path of "work", where no file is
      And the cache's files hold:
        """
        {"logic/double.json": {"key": "k", "operation": "double", "body": "return n * 2;"}}
        """
      When the command line is run with "build --rewrite logic/double --dir work"
      Then it exits with 1
      And the cache's files set aside are ["logic/double.json"]
      And the cache port was told to put back what was set aside, once
      And the files read are:
        """
        ["/q/pickle.json"]
        """

    Scenario: a release build writes nothing again
      Given the cache's files hold:
        """
        {"logic/double.json": {"key": "k", "operation": "double", "body": "return n * 2;"}}
        """
      When the command line is run with "build --release --rewrite logic/double"
      Then it exits with 2
      And the shell wrote, in one write, these lines, each followed by a line feed:
        """
        pickle build: a release build asks no model, so it cannot rewrite anything
        """
      And the files read are:
        """
        []
        """
