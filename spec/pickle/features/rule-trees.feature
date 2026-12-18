Feature: Rule trees
  For each rule, the model writes a rule tree: the operation or function the rule is about, the
  pattern of its @pattern tag, the assumptions it makes about the inputs, and any questions the
  rule leaves open. Pickle reads the tree against the rule and the shape, and says exactly what is
  wrong with it, so the model can correct it. Pickle also writes a rule tree as JSON, for its cache
  and its prompts, in the form it reads back.

  Shapes, rule trees and problems are written as JSON; a problem is a message. Unless a scenario
  says otherwise, the shape is this: the entity Cart, with the fields total (money), status (the
  machine CartStatus) and couponCode (text); the operations applyCoupon, splitBill and suspend; and
  the functions kebabCase, pick, score and isCamelName. The numeric fields of applyCoupon are
  input.cart.total, input.percent, output.total and output.discount; those of splitBill are
  input.total, input.people, output.share and output.remainder.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "couponCode", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}],
        "machines": [{"name": "CartStatus", "states": ["open", "suspended"], "initial": "open", "transitions": [{"from": "open", "to": "suspended"}], "requires": []}],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "people", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "remainder", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
          {"kind": "operation", "name": "suspend", "on": "Cart", "input": [], "changes": ["status"], "output": [], "access": "authenticated"}
        ],
        "functions": [
          {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "second", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "score", "params": [{"name": "hitCount", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false},
          {"kind": "function", "name": "isCamelName", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": false}
        ],
        "types": []
      }
      """

  @id:tree-object
  Rule: A rule tree must be a mapping; anything else is refused with the one problem "The record must be a JSON object."

    Scenario Outline: refusing a rule tree that is not a mapping
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        <tree>
        """
      Then the rule tree is refused with:
        """
        ["The record must be a JSON object."]
        """

      Examples:
        | tree                         |
        | []                           |
        | [{"operation": "applyCoupon"}] |
        | "applyCoupon"                |
        | null                         |
        | 3                            |

  @id:tree-null
  Rule: In a rule tree, a key whose value is null is read as if it were left out

    Scenario: null keys of a rule tree
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "ambiguities": null, "assumes": null, "pattern": null}
        """
      Then the rule tree is:
        """
        {"rule": "r", "operation": "applyCoupon", "assumes": []}
        """
      And the questions are:
        """
        []
        """

    Scenario: null bounds and limits
      Given the rule "r" with the pattern bounds and the assumption "The percent is at most 100"
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"value": 0}, "max": null}, "assumes": [{"on": "input.percent", "min": null, "max": 100}]}
        """
      Then the rule tree is:
        """
        {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": 0}}, "assumes": [{"on": "input.percent", "max": 100}]}
        """

    Scenario: a null operation is no operation
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": null}
        """
      Then the rule tree is refused with:
        """
        ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got null."]
        """

  @id:tree-questions
  Rule: A rule tree's ambiguities, left out, are none; otherwise they must be a list of text, or they are the problem '"ambiguities" must be a list of questions.'; each one that is empty, or only white space that JavaScript's trim removes, is dropped, and the rest are kept as questions for the spec owner, as written

    Scenario Outline: keeping questions
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "ambiguities": <ambiguities>}
        """
      Then the questions are:
        """
        <questions>
        """

      Examples:
        | ambiguities                                | questions                     |
        | ["Is the discount rounded up or down?"]    | ["Is the discount rounded up or down?"] |
        | ["  ", "", "Up or down?", "\t\\n"]         | ["Up or down?"]               |
        | [" Up or down? "]                          | [" Up or down? "]             |
        | []                                         | []                            |

    Scenario: no ambiguities
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon"}
        """
      Then the questions are:
        """
        []
        """

    Scenario Outline: refusing ambiguities
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "ambiguities": <ambiguities>}
        """
      Then the rule tree is refused with:
        """
        ["\"ambiguities\" must be a list of questions."]
        """

      Examples:
        | ambiguities        |
        | "Up or down?"      |
        | [1]                |
        | ["Up?", null]      |
        | {"q": "Up?"}       |

  @id:tree-operation
  Rule: A rule tree's operation must be the name of one of the shape's operations or functions, looked for among its operations and then its functions; anything else is refused with the problems found before it and then a problem: "operation" in double quotes, then " must name one of the shape file's ", then "operations" when the shape has no functions, "functions" when it has functions and no operations, and "operations and functions" otherwise, then ": ", the names of its operations and then of its functions joined by a comma and a space, then "; got ", the operation written as JSON, null when it is left out, and "."; nothing after the operation is read

    Scenario Outline: refusing an operation the shape does not have
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        <tree>
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | tree                                                   | problems                                                                                                                                                                       |
        | {"operation": "nope"}                                  | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got \"nope\"."]                |
        | {}                                                     | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got null."]                   |
        | {"operation": 3}                                       | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got 3."]                      |
        | {"operation": ["applyCoupon"]}                         | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got [\"applyCoupon\"]."]      |
        | {"operation": "ApplyCoupon"}                           | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got \"ApplyCoupon\"."]        |
        | {"operation": "Cart"}                                  | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got \"Cart\"."]               |
        | {"operation": "nope", "ambiguities": "x"}              | ["\"ambiguities\" must be a list of questions.", "\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got \"nope\"."] |
        | {"operation": "nope", "assumes": "x", "pattern": 1}    | ["\"operation\" must name one of the shape file's operations and functions: applyCoupon, splitBill, suspend, kebabCase, pick, score, isCamelName; got \"nope\"."]                |

    Scenario Outline: naming what the shape has
      Given this shape:
        """
        <shape>
        """
      And the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "nope"}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | shape                                                                                                                                                                                                                                                  | problems                                                                                        |
        | {"entities": [], "machines": [], "operations": [{"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "functions": [], "types": []}       | ["\"operation\" must name one of the shape file's operations: ping; got \"nope\"."]              |
        | {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}, {"kind": "function", "name": "g", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}], "types": []} | ["\"operation\" must name one of the shape file's functions: f, g; got \"nope\"."]                |
        | {"entities": [], "machines": [], "operations": [], "functions": [], "types": []}                                                                                                                                                                       | ["\"operation\" must name one of the shape file's operations: ; got \"nope\"."]                  |

  @id:tree-fields
  Rule: Where a rule tree names a numeric field, it must name one of the paths of the signature whose type is money or int, on the side that place asks for: the input, the output, or either; anything else is the problem where in the tree it is, " must be one of ", the paths that place may name, in the signature's order, joined by a comma and a space, or "(no numeric field)" when there are none, then "; got ", the value written as JSON, null when it is left out, and "."

    Scenario Outline: refusing a field an assumption names
      Given the rule "r" with no pattern and the assumption "It is at least 0"
      When the model's rule tree is read:
        """
        {"operation": "<operation>", "assumes": [{"on": <on>, "min": 0}]}
        """
      Then the rule tree is refused with:
        """
        ["assumes[0].on must be one of <choices>; got <got>."]
        """

      Examples:
        | operation   | on                   | choices                          | got                  |
        | applyCoupon | "output.total"       | input.cart.total, input.percent  | \"output.total\"     |
        | applyCoupon | "input.code"         | input.cart.total, input.percent  | \"input.code\"       |
        | applyCoupon | "input.cart.status"  | input.cart.total, input.percent  | \"input.cart.status\" |
        | applyCoupon | "input.cart"         | input.cart.total, input.percent  | \"input.cart\"       |
        | applyCoupon | 3                    | input.cart.total, input.percent  | 3                    |
        | applyCoupon | null                 | input.cart.total, input.percent  | null                 |
        | splitBill   | "input.share"        | input.total, input.people        | \"input.share\"      |
        | kebabCase   | "input.name"         | (no numeric field)               | \"input.name\"       |
        | score       | "output"             | input.hitCount                   | \"output\"           |

  @id:tree-pattern
  Rule: A rule tree's pattern is read only for a rule with a @pattern tag; for such a rule, the pattern must be a mapping whose kind is the rule's pattern, or it is a problem: "pattern.kind" in double quotes, then " must be ", the rule's pattern in double quotes, and ", the rule's @pattern tag."; but when its tree names a workflow, the pattern is not read and the problem is '"operation" names the workflow "', the workflow's name, '", which only scenarios check; a rule with a @pattern tag must be about a function that lists no ports.'; for a rule with no @pattern tag, a tree's pattern is ignored

    Scenario Outline: ignoring the pattern of a rule with no @pattern tag
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "score", "pattern": <pattern>}
        """
      Then the rule tree is:
        """
        {"rule": "r", "operation": "score", "assumes": []}
        """

      Examples:
        | pattern                   |
        | {"kind": "total"}         |
        | "junk"                    |
        | {"kind": "bounds"}        |

    Scenario Outline: refusing a pattern of another kind
      Given the rule "r" with the pattern <pattern>
      When the model's rule tree is read:
        """
        <tree>
        """
      Then the rule tree is refused with:
        """
        ["\"pattern.kind\" must be \"<pattern>\", the rule's @pattern tag."]
        """

      Examples:
        | pattern     | tree                                                          |
        | bounds      | {"operation": "applyCoupon", "pattern": {"kind": "total"}}    |
        | bounds      | {"operation": "applyCoupon"}                                  |
        | total       | {"operation": "score", "pattern": "total"}                    |
        | total       | {"operation": "score", "pattern": {"kind": "Total"}}          |
        | idempotent  | {"operation": "kebabCase", "pattern": {}}                     |

    Scenario: refusing a pattern on a rule about a workflow
      Given this shape:
        """
        {"entities": [], "machines": [], "operations": [], "types": [],
         "functions": [{"kind": "function", "name": "sync", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files"]}],
         "ports": [{"name": "files", "methods": [{"name": "list", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]}
        """
      And the rule "r" with the pattern total
      When the model's rule tree is read:
        """
        {"operation": "sync", "pattern": {"kind": "total"}}
        """
      Then the rule tree is refused with:
        """
        ["\"operation\" names the workflow \"sync\", which only scenarios check; a rule with a @pattern tag must be about a function that lists no ports."]
        """

    Scenario: a rule with no pattern may be about a workflow
      Given this shape:
        """
        {"entities": [], "machines": [], "operations": [], "types": [],
         "functions": [{"kind": "function", "name": "sync", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files"]}],
         "ports": [{"name": "files", "methods": [{"name": "list", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]}
        """
      And the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "sync", "pattern": {"kind": "total"}}
        """
      Then the rule tree is:
        """
        {"rule": "r", "operation": "sync", "assumes": []}
        """

  @id:tree-bounds
  Rule: A bounds pattern is on an output field, named "pattern.on", and has a min and a max, each a bound named "pattern.min" and "pattern.max"; it needs at least one of them, or it is the problem 'A bounds pattern needs "min", "max" or both.', and a bound that cannot be read counts as left out; the problems come in this order: the field's, the min's, the max's, then the missing bounds'; the pattern is read as its kind, its field, and the bounds it has

    Scenario Outline: reading bounds
      Given the rule "r" with the pattern bounds
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "pattern": <pattern>}
        """
      Then the rule tree's pattern is:
        """
        <read>
        """

      Examples:
        | pattern                                                                                   | read                                                                                                                 |
        | {"kind": "bounds", "on": "output.total", "min": {"value": 0}}                             | {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": 0}}                                       |
        | {"kind": "bounds", "on": "output.discount", "max": {"ref": "input.cart.total"}}           | {"kind": "bounds", "on": "output.discount", "max": {"kind": "ref", "ref": "input.cart.total"}}                       |
        | {"kind": "bounds", "on": "output.total", "min": {"value": -150}, "max": {"ref": "output.discount"}, "note": 1} | {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": -150}, "max": {"kind": "ref", "ref": "output.discount"}} |

    Scenario Outline: refusing bounds
      Given the rule "r" with the pattern bounds
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "pattern": <pattern>}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | pattern                                                                    | problems                                                                                                                                                                                                                                                                         |
        | {"kind": "bounds", "on": "output.total"}                                   | ["A bounds pattern needs \"min\", \"max\" or both."]                                                                                                                                                                                                                             |
        | {"kind": "bounds", "on": "input.percent", "min": {"value": 0}}             | ["pattern.on must be one of output.total, output.discount; got \"input.percent\"."]                                                                                                                                                                                               |
        | {"kind": "bounds", "on": "output.total", "min": {"value": 1.5}}            | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}.", "A bounds pattern needs \"min\", \"max\" or both."]                                                                                                                                                  |
        | {"kind": "bounds", "min": {"value": "x"}, "max": {"ref": "input.code"}}    | ["pattern.on must be one of output.total, output.discount; got null.", "pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}.", "pattern.max.ref must be one of input.cart.total, input.percent, output.total, output.discount; got \"input.code\".", "A bounds pattern needs \"min\", \"max\" or both."] |
        | {"kind": "bounds", "on": "output.total", "min": {"value": 0}, "max": 100}  | ["pattern.max must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                                                                                                                                                                                       |

  @id:tree-bound
  Rule: A bound is a mapping whose value is a whole number of at most 999999999999999 either way from zero, read as that value, or else whose ref is text, read as a reference to a numeric field on either side, named where the bound is and ".ref"; anything else is the problem where the bound is, then ' must be {"value": <integer>} or {"ref": <field path>}.'

    Scenario Outline: reading a bound
      Given the rule "r" with the pattern bounds
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": <bound>}}
        """
      Then the rule tree's pattern is:
        """
        {"kind": "bounds", "on": "output.total", "min": <read>}
        """

      Examples:
        | bound                                       | read                                          |
        | {"value": 3, "ref": "input.percent"}        | {"kind": "value", "value": 3}                 |
        | {"value": -5}                               | {"kind": "value", "value": -5}                |
        | {"value": 999999999999999}                  | {"kind": "value", "value": 999999999999999}   |
        | {"value": 2.0}                              | {"kind": "value", "value": 2}                 |
        | {"ref": "input.percent"}                    | {"kind": "ref", "ref": "input.percent"}       |
        | {"ref": "output.discount"}                  | {"kind": "ref", "ref": "output.discount"}     |
        | {"value": 1.5, "ref": "input.cart.total"}   | {"kind": "ref", "ref": "input.cart.total"}    |

    Scenario Outline: refusing a bound
      Given the rule "r" with the pattern bounds
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "max": {"value": 0}, "min": <bound>}}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | bound                        | problems                                                                                                          |
        | {"value": 1000000000000000}  | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | {"value": 9007199254740992}  | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | {"value": "3"}               | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | {"ref": 3}                   | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | {}                           | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | 3                            | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | [{"value": 3}]               | ["pattern.min must be {\"value\": <integer>} or {\"ref\": <field path>}."]                                        |
        | {"ref": "input.code"}        | ["pattern.min.ref must be one of input.cart.total, input.percent, output.total, output.discount; got \"input.code\"."] |

  @id:tree-monotonic
  Rule: A monotonic pattern reads in an input field, named "pattern.in", and is on an output field, named "pattern.on"; its direction must be increasing or decreasing, or it is the problem 'pattern.direction must be "increasing" or "decreasing".'; the problems come in that order; the pattern is read as its kind, the field it reads in, the field it is on, and its direction

    Scenario: reading a monotonic pattern
      Given the rule "r" with the pattern monotonic
      When the model's rule tree is read:
        """
        {"operation": "splitBill", "pattern": {"on": "output.share", "direction": "increasing", "in": "input.total", "kind": "monotonic"}}
        """
      Then the rule tree's pattern is:
        """
        {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "increasing"}
        """

    Scenario Outline: refusing a monotonic pattern
      Given the rule "r" with the pattern monotonic
      When the model's rule tree is read:
        """
        {"operation": "splitBill", "pattern": <pattern>}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | pattern                                                                                        | problems                                                                                                                                                                                                      |
        | {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "up"}           | ["pattern.direction must be \"increasing\" or \"decreasing\"."]                                                                                                                                              |
        | {"kind": "monotonic", "in": "output.share", "on": "input.total", "direction": "Increasing"}   | ["pattern.in must be one of input.total, input.people; got \"output.share\".", "pattern.on must be one of output.share, output.remainder; got \"input.total\".", "pattern.direction must be \"increasing\" or \"decreasing\"."] |
        | {"kind": "monotonic", "in": "input.people", "direction": "decreasing"}                         | ["pattern.on must be one of output.share, output.remainder; got null."]                                                                                                                                      |

  @id:tree-conservation
  Rule: A conservation pattern's from lists input fields and its to lists output fields, each named "pattern.from[" or "pattern.to[", its index, and "]"; when either is not a list, or is an empty list, it is the problem 'A conservation pattern needs "from" (input fields) and "to" (output fields).', after the problems of the fields from lists and then to lists; the pattern is read as its kind and its from and to fields, in order

    Scenario: reading a conservation pattern
      Given the rule "r" with the pattern conservation
      When the model's rule tree is read:
        """
        {"operation": "splitBill", "pattern": {"kind": "conservation", "from": ["input.total"], "to": ["output.share", "output.remainder"]}}
        """
      Then the rule tree's pattern is:
        """
        {"kind": "conservation", "from": ["input.total"], "to": ["output.share", "output.remainder"]}
        """

    Scenario Outline: refusing a conservation pattern
      Given the rule "r" with the pattern conservation
      When the model's rule tree is read:
        """
        {"operation": "splitBill", "pattern": <pattern>}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | pattern                                                                               | problems                                                                                                                                                       |
        | {"kind": "conservation", "from": [], "to": ["output.share"]}                          | ["A conservation pattern needs \"from\" (input fields) and \"to\" (output fields)."]                                                                            |
        | {"kind": "conservation", "from": "input.total", "to": ["output.share"]}               | ["A conservation pattern needs \"from\" (input fields) and \"to\" (output fields)."]                                                                            |
        | {"kind": "conservation", "from": ["input.total"]}                                     | ["A conservation pattern needs \"from\" (input fields) and \"to\" (output fields)."]                                                                            |
        | {"kind": "conservation", "from": ["input.total", "output.share"], "to": ["x"]}        | ["pattern.from[1] must be one of input.total, input.people; got \"output.share\".", "pattern.to[0] must be one of output.share, output.remainder; got \"x\"."] |
        | {"kind": "conservation", "from": [3], "to": []}                                       | ["pattern.from[0] must be one of input.total, input.people; got 3.", "A conservation pattern needs \"from\" (input fields) and \"to\" (output fields)."]       |

  @id:tree-idempotent
  Rule: An idempotent pattern needs, for a function, exactly one parameter whose type is written the same as its result's type, or it is the problem "An idempotent rule needs a function with exactly one parameter of its result's type (", the result's type as the shape file writes it, "), to feed the result back into."; and for an operation, an entity it acts on, no output, and at least one change, or it is the problem "An idempotent rule needs an operation that only changes fields of its entity."; the pattern is read as its kind alone

    Scenario Outline: reading an idempotent pattern
      Given the rule "r" with the pattern idempotent
      When the model's rule tree is read:
        """
        {"operation": "<operation>", "pattern": {"kind": "idempotent", "param": "x"}}
        """
      Then the rule tree's pattern is:
        """
        {"kind": "idempotent"}
        """

      Examples:
        | operation |
        | kebabCase |
        | score     |
        | suspend   |

    Scenario Outline: refusing an idempotent pattern
      Given the rule "r" with the pattern idempotent
      When the model's rule tree is read:
        """
        {"operation": "<operation>", "pattern": {"kind": "idempotent"}}
        """
      Then the rule tree is refused with:
        """
        ["<problem>"]
        """

      Examples:
        | operation   | problem                                                                                                            |
        | pick        | An idempotent rule needs a function with exactly one parameter of its result's type (text), to feed the result back into. |
        | isCamelName | An idempotent rule needs a function with exactly one parameter of its result's type (bool), to feed the result back into. |
        | applyCoupon | An idempotent rule needs an operation that only changes fields of its entity.                                      |
        | splitBill   | An idempotent rule needs an operation that only changes fields of its entity.                                      |

  @id:tree-total
  Rule: A total pattern is read as its kind alone; a round-trip pattern is the problem "Round-trip rules span two operations and arrive in version 2; use another pattern or remove the tag."

    Scenario: reading a total pattern
      Given the rule "r" with the pattern total
      When the model's rule tree is read:
        """
        {"operation": "score", "pattern": {"kind": "total", "on": "output"}}
        """
      Then the rule tree's pattern is:
        """
        {"kind": "total"}
        """

    Scenario: refusing a round-trip pattern
      Given the rule "r" with the pattern round-trip
      When the model's rule tree is read:
        """
        {"operation": "kebabCase", "pattern": {"kind": "round-trip"}}
        """
      Then the rule tree is refused with:
        """
        ["Round-trip rules span two operations and arrive in version 2; use another pattern or remove the tag."]
        """

  @id:tree-assumptions
  Rule: A rule tree's assumes are read only for a rule with Assumes: lines, since a rule assumes only what those lines say; for such a rule, the assumes, left out, are none; otherwise they must be a list, or they are the problem '"assumes" must be a list.'; each assumption, by its index, must be a mapping, or it is the problem "assumes[", the index, "] must be an object."; it is on an input field, named "assumes[", the index, and "].on"; its ref, when given, is the input field it is bounded by, named "assumes[", the index, and "].ref"; when its on and its ref are both read and are the same field, it is the problem "assumes[", the index, "] bounds its field by itself; a ref must name another field."; its min and its max, each when it is given, must be a whole number of at most 999999999999999 either way from zero, and it needs at least one of them, or it is the problem "assumes[", the index, '] needs an integer "min", "max" or both.'; a min above the max is the problem "assumes[", the index, "] has min ", the min, " above max ", the max, and "."; the problems of an assumption come in that order; an assumption with a problem is left out, and the others are read as their field, their ref when given, their min when given, and their max when given, in order; for a rule with no Assumes: lines, a tree's assumes are ignored, and it assumes nothing

    Scenario Outline: ignoring the assumptions of a rule with no Assumes: lines
      Given the rule "r" with no pattern
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "assumes": <assumes>}
        """
      Then the rule tree is:
        """
        {"rule": "r", "operation": "applyCoupon", "assumes": []}
        """

      Examples:
        | assumes                                                          |
        | [{"on": "input.percent", "max": 2}, {"on": "input.percent", "min": 3}] |
        | "x"                                                              |
        | [{"on": "output.total", "min": 5, "max": 1}]                     |

    Scenario Outline: reading assumptions
      Given the rule "r" with no pattern and the assumption "The percent is between 0 and 100"
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "assumes": <assumes>}
        """
      Then the rule tree's assumptions are:
        """
        <read>
        """

      Examples:
        | assumes                                                                   | read                                                                  |
        | [{"on": "input.percent", "min": 0, "max": 100}]                           | [{"on": "input.percent", "min": 0, "max": 100}]                       |
        | [{"max": 100, "on": "input.percent", "note": "x"}]                        | [{"on": "input.percent", "max": 100}]                                 |
        | [{"on": "input.percent", "min": 5, "max": 5}]                             | [{"on": "input.percent", "min": 5, "max": 5}]                         |
        | [{"on": "input.percent", "min": 0}, {"on": "input.cart.total", "min": -1}] | [{"on": "input.percent", "min": 0}, {"on": "input.cart.total", "min": -1}] |
        | []                                                                        | []                                                                    |
        | [{"on": "input.percent", "ref": "input.cart.total", "max": 0}]            | [{"on": "input.percent", "ref": "input.cart.total", "max": 0}]        |
        | [{"max": 5, "min": -5, "ref": "input.percent", "on": "input.cart.total"}] | [{"on": "input.cart.total", "ref": "input.percent", "min": -5, "max": 5}] |
        | [{"on": "input.percent", "ref": null, "min": 0}]                          | [{"on": "input.percent", "min": 0}]                                   |

    Scenario Outline: refusing assumptions
      Given the rule "r" with no pattern and the assumption "The percent is between 0 and 100"
      When the model's rule tree is read:
        """
        {"operation": "applyCoupon", "assumes": <assumes>}
        """
      Then the rule tree is refused with:
        """
        <problems>
        """

      Examples:
        | assumes                                                         | problems                                                                                                                  |
        | "x"                                                             | ["\"assumes\" must be a list."]                                                                                           |
        | {"on": "input.percent", "min": 0}                               | ["\"assumes\" must be a list."]                                                                                           |
        | [1]                                                             | ["assumes[0] must be an object."]                                                                                         |
        | [{"on": "input.percent"}]                                       | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.percent", "min": "0"}]                           | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.percent", "min": 1.5, "max": 3}]                 | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.percent", "max": 1000000000000000}]              | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.percent", "max": 9007199254740992}]              | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.percent", "min": 5, "max": 1}]                   | ["assumes[0] has min 5 above max 1."]                                                                                     |
        | [{"on": "output.total", "min": "x"}]                            | ["assumes[0].on must be one of input.cart.total, input.percent; got \"output.total\".", "assumes[0] needs an integer \"min\", \"max\" or both."] |
        | [{"on": "input.percent", "min": 0}, [], {"on": "input.percent", "min": -3, "max": -4}] | ["assumes[1] must be an object.", "assumes[2] has min -3 above max -4."]                                    |
        | [{"on": "input.percent", "ref": "input.percent", "max": 0}]     | ["assumes[0] bounds its field by itself; a ref must name another field."]                                                 |
        | [{"on": "input.percent", "ref": "output.discount", "max": 0}]   | ["assumes[0].ref must be one of input.cart.total, input.percent; got \"output.discount\"."]                               |
        | [{"on": "input.percent", "ref": 3, "max": 0}]                   | ["assumes[0].ref must be one of input.cart.total, input.percent; got 3."]                                                 |
        | [{"on": "input.percent", "ref": "input.cart.total"}]            | ["assumes[0] needs an integer \"min\", \"max\" or both."]                                                                 |
        | [{"on": "input.code", "ref": "input.code", "min": 9, "max": 1}] | ["assumes[0].on must be one of input.cart.total, input.percent; got \"input.code\".", "assumes[0].ref must be one of input.cart.total, input.percent; got \"input.code\".", "assumes[0] has min 9 above max 1."] |

  @id:tree-problems
  Rule: A rule tree's problems come in this order: its ambiguities', its operation's, its pattern's, then its assumptions'; a rule tree with any problem is refused with all of them

    Scenario: refusing a rule tree with many problems
      Given the rule "r" with the pattern bounds and the assumption "The code is at most one letter long"
      When the model's rule tree is read:
        """
        {"assumes": [{"on": "input.code", "max": 1}], "pattern": {"kind": "bounds", "on": "output.total"}, "operation": "applyCoupon", "ambiguities": "Up?"}
        """
      Then the rule tree is refused with:
        """
        ["\"ambiguities\" must be a list of questions.", "A bounds pattern needs \"min\", \"max\" or both.", "assumes[0].on must be one of input.cart.total, input.percent; got \"input.code\"."]
        """

  @id:tree-read
  Rule: A rule tree with no problems is read as the rule's id, the name of the operation or function it names, its pattern when the rule has a @pattern tag, and its assumptions when the rule has Assumes: lines, with the questions kept from its ambiguities; anything else the tree holds is ignored

    Scenario: reading a whole rule tree
      Given the rule "discount-never-negative" with the pattern bounds and the assumption "The percent is between 0 and 100"
      When the model's rule tree is read:
        """
        {"rule": "another-rule", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"value": 0}, "max": {"ref": "input.cart.total"}}, "assumes": [{"on": "input.cart.total", "min": 0}, {"on": "input.percent", "min": 0, "max": 100}], "ambiguities": ["  "], "confidence": "high"}
        """
      Then the rule tree is:
        """
        {"rule": "discount-never-negative", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": 0}, "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.cart.total", "min": 0}, {"on": "input.percent", "min": 0, "max": 100}]}
        """
      And the questions are:
        """
        []
        """

  @id:tree-encoding
  Rule: A rule tree is written as JSON as its rule, its operation, its pattern when it has one, and its assumptions, as it holds them, except that a bounds pattern writes each bound it has as the model writes it: a value as {"value": the value} and a reference as {"ref": the path}; reading the JSON back for the same rule gives the same tree

    Scenario Outline: writing a rule tree as JSON
      Given the rule "r" with the pattern <pattern> and the assumption "The inputs are in range"
      When the rule tree is written as JSON:
        """
        <tree>
        """
      Then the JSON is:
        """
        <json>
        """
      And reading the JSON back gives the same rule tree

      Examples:
        | pattern      | tree                                                                                                                                                                                                                           | json                                                                                                                                                                                       |
        | bounds       | {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": 0}, "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "max": 100}]} | {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.total", "min": {"value": 0}, "max": {"ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "max": 100}]} |
        | bounds       | {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "max": {"kind": "value", "value": -150}}, "assumes": []}                                                                       | {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "max": {"value": -150}}, "assumes": []}                                                   |
        | monotonic    | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "decreasing"}, "assumes": [{"on": "input.people", "min": 1}]}                                  | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "decreasing"}, "assumes": [{"on": "input.people", "min": 1}]} |
        | conservation | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "conservation", "from": ["input.total"], "to": ["output.share", "output.remainder"]}, "assumes": []}                                                                | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "conservation", "from": ["input.total"], "to": ["output.share", "output.remainder"]}, "assumes": []}                            |
        | idempotent   | {"rule": "r", "operation": "suspend", "pattern": {"kind": "idempotent"}, "assumes": []}                                                                                                                                        | {"rule": "r", "operation": "suspend", "pattern": {"kind": "idempotent"}, "assumes": []}                                                                                                    |
        | total        | {"rule": "r", "operation": "score", "pattern": {"kind": "total"}, "assumes": [{"on": "input.hitCount", "min": 0, "max": 10}]}                                                                                                  | {"rule": "r", "operation": "score", "pattern": {"kind": "total"}, "assumes": [{"on": "input.hitCount", "min": 0, "max": 10}]}                                                              |
        | monotonic    | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "increasing"}, "assumes": [{"on": "input.people", "ref": "input.total", "max": -1}]}         | {"rule": "r", "operation": "splitBill", "pattern": {"kind": "monotonic", "in": "input.total", "on": "output.share", "direction": "increasing"}, "assumes": [{"on": "input.people", "ref": "input.total", "max": -1}]} |

    Scenario: writing a rule tree with no pattern
      Given the rule "r" with no pattern
      When the rule tree is written as JSON:
        """
        {"rule": "r", "operation": "applyCoupon", "assumes": []}
        """
      Then the JSON is:
        """
        {"rule": "r", "operation": "applyCoupon", "assumes": []}
        """
      And reading the JSON back gives the same rule tree
