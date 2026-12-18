Feature: Test reports
  The testkit runs a generated app's property checks and scenarios in a child process and prints
  what happened as JSON. Pickle decodes the two reports, and refuses one that is not as the testkit
  writes it, saying why.

  A whole number here is an int: a number with no fraction of at most 999999999999999 either way
  from zero.
  In the examples, reports and results are written as JSON.

  @id:property-report
  Rule: A property report is a list of property results, each an object; a report that is not a list is refused because "The property report must be a list.", and an item that is not an object because "Each property result must be an object."; items are checked in order, and the first item with a problem decides the reason

    Scenario Outline: refusing a property report that is not a list of objects
      When this property report is decoded:
        """
        <report>
        """
      Then the report is refused because:
        """
        <reason>
        """

      Examples:
        | report                                                                    | reason                                       |
        | {}                                                                        | The property report must be a list.          |
        | null                                                                      | The property report must be a list.          |
        | "[]"                                                                      | The property report must be a list.          |
        | 3                                                                         | The property report must be a list.          |
        | [1]                                                                       | Each property result must be an object.      |
        | [[]]                                                                      | Each property result must be an object.      |
        | [null]                                                                    | Each property result must be an object.      |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 1}, "x"]     | Each property result must be an object.      |
        | [1, {"rule": "r"}]                                                        | Each property result must be an object.      |
        | [{"rule": "r"}, 1]                                                        | A property result is malformed: {"rule":"r"} |

  @id:property-result
  Rule: A property result has a rule and an operation that are text, a status of passed, failed or errored, and runs that is a whole number of at most 999999999999999 either way from zero, or the report is refused because "A property result is malformed: " followed by the item as JSON.stringify writes it; a result keeps its counterexample whatever JSON value it is, keeps its message only when that is text, and drops every other field

    Scenario Outline: decoding property results
      When this property report is decoded:
        """
        <report>
        """
      Then the results are:
        """
        <results>
        """

      Examples:
        | report                                                                                                                     | results                                                                                                 |
        | []                                                                                                                         | []                                                                                                      |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 300}]                                                         | [{"rule": "r", "operation": "f", "status": "passed", "runs": 300}]                                      |
        | [{"rule": "r", "operation": "f", "status": "failed", "runs": 12, "counterexample": {"x": [1, "a"]}, "message": "boom"}]     | [{"rule": "r", "operation": "f", "status": "failed", "runs": 12, "counterexample": {"x": [1, "a"]}, "message": "boom"}] |
        | [{"rule": "r", "operation": "f", "status": "failed", "runs": 1, "counterexample": null}]                                   | [{"rule": "r", "operation": "f", "status": "failed", "runs": 1, "counterexample": null}]                |
        | [{"rule": "r", "operation": "f", "status": "failed", "runs": 1, "counterexample": 0}]                                      | [{"rule": "r", "operation": "f", "status": "failed", "runs": 1, "counterexample": 0}]                   |
        | [{"rule": "r", "operation": "f", "status": "errored", "runs": 0, "message": 5}]                                            | [{"rule": "r", "operation": "f", "status": "errored", "runs": 0}]                                       |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 2, "seed": 42, "path": "0:1"}]                                | [{"rule": "r", "operation": "f", "status": "passed", "runs": 2}]                                        |
        | [{"rule": "", "operation": "", "status": "passed", "runs": -1}]                                                            | [{"rule": "", "operation": "", "status": "passed", "runs": -1}]                                         |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 1e3}]                                                         | [{"rule": "r", "operation": "f", "status": "passed", "runs": 1000}]                                     |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 999999999999999}]                                             | [{"rule": "r", "operation": "f", "status": "passed", "runs": 999999999999999}]                          |
        | [{"rule": "a", "operation": "f", "status": "passed", "runs": 1}, {"rule": "b", "operation": "g", "status": "failed", "runs": 2}] | [{"rule": "a", "operation": "f", "status": "passed", "runs": 1}, {"rule": "b", "operation": "g", "status": "failed", "runs": 2}] |

    Scenario Outline: refusing a malformed property result
      When this property report is decoded:
        """
        <report>
        """
      Then the report is refused because:
        """
        A property result is malformed: <item>
        """

      Examples:
        | report                                                                          | item                                                                    |
        | [{}]                                                                            | {}                                                                      |
        | [{"rule": "r"}]                                                                 | {"rule":"r"}                                                            |
        | [{"rule": 5, "operation": "f", "status": "passed", "runs": 1}]                  | {"rule":5,"operation":"f","status":"passed","runs":1}                   |
        | [{"rule": "r", "operation": null, "status": "passed", "runs": 1}]               | {"rule":"r","operation":null,"status":"passed","runs":1}                |
        | [{"rule": "r", "operation": "f", "status": "skipped", "runs": 1}]               | {"rule":"r","operation":"f","status":"skipped","runs":1}                |
        | [{"rule": "r", "operation": "f", "status": "Passed", "runs": 1}]                | {"rule":"r","operation":"f","status":"Passed","runs":1}                 |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 1.5}]              | {"rule":"r","operation":"f","status":"passed","runs":1.5}               |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": "3"}]              | {"rule":"r","operation":"f","status":"passed","runs":"3"}               |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 1000000000000000}] | {"rule":"r","operation":"f","status":"passed","runs":1000000000000000}  |
        | [{"rule": "r", "operation": "f", "status": "passed", "runs": 9007199254740992}] | {"rule":"r","operation":"f","status":"passed","runs":9007199254740992}  |
        | [{"rule": "r", "operation": "f", "status": "passed"}]                           | {"rule":"r","operation":"f","status":"passed"}                          |
        | [{"status": "done", "runs": 1, "operation": "f", "rule": "r", "x": "\u00e9"}, {}] | {"status":"done","runs":1,"operation":"f","rule":"r","x":"é"}          |

  @id:scenario-report
  Rule: A scenario report is a list of scenario results, each an object; a report that is not a list is refused because "The scenario report must be a list.", and an item that is not an object because "Each scenario result must be an object."; items are checked in order, and the first item with a problem decides the reason

    Scenario Outline: refusing a scenario report that is not a list of objects
      When this scenario report is decoded:
        """
        <report>
        """
      Then the report is refused because:
        """
        <reason>
        """

      Examples:
        | report                                                                                       | reason                                       |
        | {}                                                                                           | The scenario report must be a list.          |
        | false                                                                                        | The scenario report must be a list.          |
        | [1]                                                                                          | Each scenario result must be an object.      |
        | [{"feature": "a", "scenario": "s", "line": 1, "status": "passed"}, []]                       | Each scenario result must be an object.      |
        | [{"feature": "a"}, []]                                                                       | A scenario result is malformed: {"feature":"a"} |

  @id:scenario-result
  Rule: A scenario result has a feature and a scenario that are text, a line that is a whole number, and a status of passed, failed, undefined, ambiguous or errored, or the report is refused because "A scenario result is malformed: " followed by the item as JSON.stringify writes it; a result keeps its example only when that is a whole number, its message only when that is text, and its step only when that is an object whose keyword and text are text and whose line is a whole number, keeping just those three fields of the step; its reached only when that is a list whose items are all text, kept as given; and its commanded only when that is true; every other field is dropped; a whole number here is one of at most 999999999999999 either way from zero

    Scenario Outline: decoding scenario results
      When this scenario report is decoded:
        """
        <report>
        """
      Then the results are:
        """
        <results>
        """

      Examples:
        | report                                                                                                                                                         | results                                                                                                                                                   |
        | []                                                                                                                                                             | []                                                                                                                                                        |
        | [{"feature": "features/a.feature", "scenario": "s", "line": 4, "status": "passed"}]                                                                            | [{"feature": "features/a.feature", "scenario": "s", "line": 4, "status": "passed"}]                                                                       |
        | [{"feature": "f", "scenario": "s", "line": 4, "example": 12, "status": "failed", "step": {"keyword": "Then ", "text": "x", "line": 7}, "message": "m"}]           | [{"feature": "f", "scenario": "s", "line": 4, "example": 12, "status": "failed", "step": {"keyword": "Then ", "text": "x", "line": 7}, "message": "m"}]      |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "undefined"}, {"feature": "f", "scenario": "t", "line": 9, "status": "ambiguous"}]                       | [{"feature": "f", "scenario": "s", "line": 4, "status": "undefined"}, {"feature": "f", "scenario": "t", "line": 9, "status": "ambiguous"}]                  |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored", "example": 1.5}]                                                                              | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored"}]                                                                                       |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored", "example": "12"}]                                                                             | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored"}]                                                                                       |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored", "example": null, "message": 7}]                                                               | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored"}]                                                                                       |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": {"keyword": "When ", "text": "x", "line": 7, "column": 5}}]                             | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": {"keyword": "When ", "text": "x", "line": 7}}]                                    |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": {"keyword": "When ", "text": "x"}}]                                                    | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed"}]                                                                                        |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": {"keyword": "When ", "text": "x", "line": 7.5}}]                                        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed"}]                                                                                        |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": {"keyword": 1, "text": "x", "line": 7}}]                                               | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed"}]                                                                                        |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "step": ["When ", "x", 7]}]                                                                    | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed"}]                                                                                        |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed", "duration": 12, "tags": ["@a"]}]                                                               | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed"}]                                                                                        |
        | [{"feature": "", "scenario": "", "line": -3, "example": 0, "status": "passed"}]                                                                                  | [{"feature": "", "scenario": "", "line": -3, "example": 0, "status": "passed"}]                                                                           |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed", "reached": ["create", "giveBack", "create"], "commanded": true}]                               | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed", "reached": ["create", "giveBack", "create"], "commanded": true}]                          |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed", "reached": [], "commanded": false}]                                                           | [{"feature": "f", "scenario": "s", "line": 4, "status": "passed", "reached": []}]                                                                          |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed", "reached": ["decodeConfig", 3], "commanded": "yes"}]                                          | [{"feature": "f", "scenario": "s", "line": 4, "status": "failed"}]                                                                                        |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored", "reached": "decodeConfig", "commanded": 1}]                                                  | [{"feature": "f", "scenario": "s", "line": 4, "status": "errored"}]                                                                                       |

    Scenario Outline: refusing a malformed scenario result
      When this scenario report is decoded:
        """
        <report>
        """
      Then the report is refused because:
        """
        A scenario result is malformed: <item>
        """

      Examples:
        | report                                                                             | item                                                                  |
        | [{}]                                                                               | {}                                                                    |
        | [{"feature": "f", "scenario": "s", "line": "4", "status": "passed"}]               | {"feature":"f","scenario":"s","line":"4","status":"passed"}           |
        | [{"feature": "f", "scenario": "s", "line": 4.5, "status": "passed"}]               | {"feature":"f","scenario":"s","line":4.5,"status":"passed"}           |
        | [{"feature": "f", "scenario": "s", "line": 1e16, "status": "passed"}]              | {"feature":"f","scenario":"s","line":10000000000000000,"status":"passed"} |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": "skipped"}]                | {"feature":"f","scenario":"s","line":4,"status":"skipped"}            |
        | [{"feature": "f", "scenario": "s", "line": 4, "status": null}]                     | {"feature":"f","scenario":"s","line":4,"status":null}                 |
        | [{"feature": "f", "scenario": 2, "line": 4, "status": "passed"}]                   | {"feature":"f","scenario":2,"line":4,"status":"passed"}               |
        | [{"scenario": "s", "line": 4, "status": "passed"}]                                 | {"scenario":"s","line":4,"status":"passed"}                           |
