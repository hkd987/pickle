Feature: Cache keys
  Pickle keeps what the model wrote in its cache, each output under a key, and reuses an output
  while its key is the same. A key is the hash of a value, taken over the value written as
  canonical JSON. This feature says what each key's value holds: everything whose change should
  make the model write that output again, and nothing else. A rule is known by the hash of its
  fingerprint, and each entry of the shape, such as entity:Cart, by a hash of its own.

  Rules, shapes, rule trees, hashes and keys are written as JSON; hashes here are short stand-ins.
  Unless a scenario says otherwise, the shape is this: the machines CartStatus, Light, Door, Lamp,
  Zone and aux; the entities Cart and Box; the operations applyCoupon, splitBill, openBox and
  relight; the functions count, summary, paint and alone; and the declared types Report, Color,
  Step and Unused.

  Background:
    Given this shape:
      """
      {
        "machines": [
          {"name": "CartStatus", "states": ["open", "suspended"], "initial": "open", "transitions": [{"from": "open", "to": "suspended"}], "requires": []},
          {"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}], "requires": []},
          {"name": "Door", "states": ["shut"], "initial": "shut", "transitions": [], "requires": []},
          {"name": "Lamp", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []},
          {"name": "Zone", "states": ["near"], "initial": "near", "transitions": [], "requires": []},
          {"name": "aux", "states": ["idle"], "initial": "idle", "transitions": [], "requires": []}
        ],
        "entities": [
          {"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated"},
          {"name": "Box", "fields": [{"name": "lid", "type": {"kind": "machine", "machine": "Door"}}, {"name": "size", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "glow", "type": {"kind": "machine", "machine": "aux"}}], "access": "authenticated"}
        ],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "people", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
          {"kind": "operation", "name": "openBox", "on": "Box", "input": [{"name": "zone", "type": {"kind": "machine", "machine": "Zone"}}], "changes": [], "output": [{"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}}], "access": "authenticated"},
          {"kind": "operation", "name": "relight", "on": "Ghost", "input": [{"name": "light", "type": {"kind": "machine", "machine": "Light"}}], "changes": [], "output": [{"name": "again", "type": {"kind": "machine", "machine": "Light"}}], "access": "public"}
        ],
        "functions": [
          {"kind": "function", "name": "count", "params": [{"name": "items", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": true},
          {"kind": "function", "name": "summary", "params": [{"name": "report", "type": {"kind": "named", "name": "Report"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": ["paint", "count", "count"], "internal": false},
          {"kind": "function", "name": "paint", "params": [{"name": "color", "type": {"kind": "named", "name": "Color"}}], "output": {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}, "uses": [], "internal": false},
          {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": ["missing"], "internal": false}
        ],
        "types": [
          {"kind": "record", "name": "Report", "fields": [{"name": "rule", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "optional": true}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}, "optional": false}]},
          {"kind": "enum", "name": "Color", "values": ["red"]},
          {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]},
          {"kind": "record", "name": "Unused", "fields": [{"name": "lamp", "type": {"kind": "machine", "machine": "Lamp"}, "optional": false}]}
        ]
      }
      """

  @id:rule-fingerprint
  Rule: A rule's fingerprint is an object of what a change to the rule should rebuild: "id", its id; "text", its text; "assumes", its assumptions; "pattern", its pattern, or null when it has none; "level", its level; and "scenarios", its scenarios in order; neither its feature nor where it is; each scenario is an object of "name", its name, "steps", its steps in order, and, only when it has examples, "examples", each table as a list of its header followed by its rows; each step is its keyword, a space and its text, followed, when it has a doc string, by a new line and the doc string written as canonical JSON writes a string

    Scenario Outline: taking a rule's fingerprint
      When the fingerprint of this rule is taken:
        """
        <rule>
        """
      Then the fingerprint is:
        """
        <fingerprint>
        """

      Examples:
        | rule | fingerprint |
        | {"id": "totals-kept", "text": "Totals are kept", "assumes": [], "level": "standard", "scenarios": [], "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 4}} | {"id": "totals-kept", "text": "Totals are kept", "assumes": [], "pattern": null, "level": "standard", "scenarios": []} |
        | {"id": "discount-never-negative", "text": "Discount is never negative", "assumes": ["percent >= 0", "percent <= 100"], "pattern": "bounds", "level": "proved", "scenarios": [{"name": "a big coupon", "line": 9, "steps": [{"keyword": "Given", "text": "a cart of 100", "line": 10}, {"keyword": "When", "text": "a coupon of 150 percent is applied", "line": 11}, {"keyword": "Then", "text": "the discount is 0", "line": 12}], "examples": []}], "feature": "features/coupons.feature", "location": {"file": "features/coupons.feature", "line": 7}} | {"id": "discount-never-negative", "text": "Discount is never negative", "assumes": ["percent >= 0", "percent <= 100"], "pattern": "bounds", "level": "proved", "scenarios": [{"name": "a big coupon", "steps": ["Given a cart of 100", "When a coupon of 150 percent is applied", "Then the discount is 0"]}]} |
        | {"id": "r", "text": "Shares add up", "assumes": [], "pattern": "conservation", "level": "standard", "scenarios": [{"name": "splitting", "line": 3, "steps": [{"keyword": "When", "text": "<total> is split <people> ways", "line": 4}, {"keyword": "Then", "text": "each share is <share>", "line": 5}], "examples": [{"header": ["total", "people", "share"], "rows": [["10", "2", "5"], ["9", "3", "3"]]}, {"header": ["total"], "rows": []}]}, {"name": "plain", "line": 12, "steps": [], "examples": []}], "feature": "f", "location": {"file": "f", "line": 1}} | {"id": "r", "text": "Shares add up", "assumes": [], "pattern": "conservation", "level": "standard", "scenarios": [{"name": "splitting", "steps": ["When <total> is split <people> ways", "Then each share is <share>"], "examples": [[["total", "people", "share"], ["10", "2", "5"], ["9", "3", "3"]], [["total"]]]}, {"name": "plain", "steps": []}]} |
        | {"id": "a", "text": "A", "assumes": [], "level": "standard", "scenarios": [{"name": "", "line": 1, "steps": [{"keyword": "And", "text": "", "line": 2}, {"keyword": "* ", "text": "x  y", "line": 3}], "examples": []}], "feature": "", "location": {"file": "", "line": 0}} | {"id": "a", "text": "A", "assumes": [], "pattern": null, "level": "standard", "scenarios": [{"name": "", "steps": ["And ", "*  x  y"]}]} |

    Scenario: a rule whose steps have doc strings
      When the fingerprint of this rule is taken:
        """
        {"id": "replies", "text": "Replies are read", "assumes": [], "level": "standard", "feature": "features/replies.feature", "location": {"file": "features/replies.feature", "line": 2},
         "scenarios": [{"name": "a reply", "line": 4, "examples": [], "steps": [
           {"keyword": "Given", "text": "this reply:", "line": 5, "docString": "{\"a\": 1}\nsaid \\ \"twice\"\tthen \u0001 and \ud83d\ude00"},
           {"keyword": "When", "text": "it is read", "line": 9},
           {"keyword": "Then", "text": "nothing is left:", "line": 10, "docString": ""}
         ]}]}
        """
      Then the fingerprint is:
        """
        {"id": "replies", "text": "Replies are read", "assumes": [], "pattern": null, "level": "standard",
         "scenarios": [{"name": "a reply", "steps": [
           "Given this reply:\n\"{\\\"a\\\": 1}\\nsaid \\\\ \\\"twice\\\"\\tthen \\u0001 and \ud83d\ude00\"",
           "When it is read",
           "Then nothing is left:\n\"\""
         ]}]}
        """

  @id:callable-reads
  Rule: The reads of an operation or a function are the entries of the shape its signature depends on, each written as its kind, a colon and its name, and sorted in order of their UTF-16 code units: for an operation, "operation:" and its name, "entity:" and the entity it acts on, if any, and "machine:" and the name of each of the shape's machines that the types of that entity's fields, the operation's input or its output name; for a function, "function:" and its name, "function:" and each name it uses, as often as it is listed, "type:" and each declared type it works with, and "machine:" and each machine of its view of the shape; and for a workflow, also "port:" and each port it lists

    Scenario Outline: listing what a signature reads
      When the reads of the <kind> "<name>" are listed
      Then the reads are:
        """
        <reads>
        """

      Examples:
        | kind      | name        | reads |
        | operation | applyCoupon | ["entity:Cart", "machine:CartStatus", "operation:applyCoupon"] |
        | operation | splitBill   | ["operation:splitBill"] |
        | operation | openBox     | ["entity:Box", "machine:CartStatus", "machine:Door", "machine:Light", "machine:Zone", "machine:aux", "operation:openBox"] |
        | operation | relight     | ["entity:Ghost", "machine:Light", "operation:relight"] |
        | function  | count       | ["function:count", "type:Step"] |
        | function  | summary     | ["function:count", "function:count", "function:paint", "function:summary", "machine:Door", "machine:Light", "type:Color", "type:Report", "type:Step"] |
        | function  | paint       | ["function:paint", "machine:Door", "type:Color"] |
        | function  | alone       | ["function:alone", "function:missing"] |

    Scenario: what a workflow reads
      Given this shape:
        """
        {"machines": [], "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}, {"kind": "enum", "name": "Stamp", "values": ["early", "late"]}, {"kind": "enum", "name": "Spare", "values": ["x"]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "named", "name": "Stamp"}, "optional": false}]}, {"name": "spare", "methods": [{"name": "get", "params": [], "output": {"kind": "named", "name": "Spare"}, "optional": false}]}], "functions": [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["title"], "internal": false, "ports": ["clock", "files"]}, {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false}], "entities": [], "operations": []}
        """
      When the reads of the function "index" are listed
      Then the reads are:
        """
        ["function:index", "function:title", "port:clock", "port:files", "type:Note", "type:Stamp"]
        """

  @id:read-hashes
  Rule: The read hashes of a list of entries are an object that maps each entry to the hash of the first unit hash for that entry, or to "missing" when no unit hash is for it

    Scenario Outline: finding the hashes of the entries read
      Given these unit hashes:
        """
        [{"unit": "entity:Cart", "hash": "c1"}, {"unit": "machine:CartStatus", "hash": "s1"}, {"unit": "entity:Cart", "hash": "c2"}, {"unit": "constructor", "hash": "k1"}, {"unit": "", "hash": "e1"}]
        """
      When the read hashes of these entries are found:
        """
        <entries>
        """
      Then the read hashes are:
        """
        <hashes>
        """

      Examples:
        | entries | hashes |
        | [] | {} |
        | ["entity:Cart", "machine:CartStatus"] | {"entity:Cart": "c1", "machine:CartStatus": "s1"} |
        | ["operation:applyCoupon", "entity:Cart", "operation:applyCoupon"] | {"operation:applyCoupon": "missing", "entity:Cart": "c1"} |
        | ["constructor", "toString", "", "Entity:Cart"] | {"constructor": "k1", "toString": "missing", "": "e1", "Entity:Cart": "missing"} |

  @id:logic-key
  Rule: The logic key input of an operation or a function is an object: "stage" is "logic"; "prompt" is 1, the prompt version; "ports" is 1, the port version; "model" is the model; "reads" is the read hashes of its reads; and "rules" lists its rules sorted by id in order of their UTF-16 code units, rules with the same id keeping their order, each as an object of "hash", the rule's hash, and "tree", its rule tree written as JSON

    Scenario: the logic key of an operation
      Given these unit hashes:
        """
        [{"unit": "operation:applyCoupon", "hash": "a1"}, {"unit": "entity:Cart", "hash": "c1"}, {"unit": "operation:splitBill", "hash": "b1"}]
        """
      When the logic key input of the operation "applyCoupon" is made for the model "m1" from these rules:
        """
        [
          {"id": "beta", "hash": "hb", "tree": {"rule": "beta", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "min": {"kind": "value", "value": 0}, "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "min": 0, "max": 100}]}},
          {"id": "Zeta", "hash": "hz", "tree": {"rule": "Zeta", "operation": "applyCoupon", "assumes": []}},
          {"id": "alpha", "hash": "ha", "tree": {"rule": "alpha", "operation": "applyCoupon", "pattern": {"kind": "total"}, "assumes": []}}
        ]
        """
      Then the logic key input is:
        """
        {"stage": "logic", "prompt": 1, "ports": 1, "model": "m1",
         "reads": {"entity:Cart": "c1", "machine:CartStatus": "missing", "operation:applyCoupon": "a1"},
         "rules": [
           {"hash": "hz", "tree": {"rule": "Zeta", "operation": "applyCoupon", "assumes": []}},
           {"hash": "ha", "tree": {"rule": "alpha", "operation": "applyCoupon", "pattern": {"kind": "total"}, "assumes": []}},
           {"hash": "hb", "tree": {"rule": "beta", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "min": {"value": 0}, "max": {"ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "min": 0, "max": 100}]}}
         ]}
        """

    Scenario: the logic key of a function, with rules that share an id
      Given these unit hashes:
        """
        [{"unit": "function:paint", "hash": "p1"}, {"unit": "type:Color", "hash": "t1"}, {"unit": "machine:Door", "hash": "d1"}]
        """
      When the logic key input of the function "paint" is made for the model "m2" from these rules:
        """
        [
          {"id": "same", "hash": "h2", "tree": {"rule": "same", "operation": "paint", "assumes": []}},
          {"id": "a-10", "hash": "h3", "tree": {"rule": "a-10", "operation": "paint", "assumes": []}},
          {"id": "same", "hash": "h1", "tree": {"rule": "same", "operation": "paint", "pattern": {"kind": "idempotent"}, "assumes": []}},
          {"id": "a-9", "hash": "h4", "tree": {"rule": "a-9", "operation": "paint", "assumes": []}}
        ]
        """
      Then the logic key input is:
        """
        {"stage": "logic", "prompt": 1, "ports": 1, "model": "m2",
         "reads": {"function:paint": "p1", "machine:Door": "d1", "type:Color": "t1"},
         "rules": [
           {"hash": "h3", "tree": {"rule": "a-10", "operation": "paint", "assumes": []}},
           {"hash": "h4", "tree": {"rule": "a-9", "operation": "paint", "assumes": []}},
           {"hash": "h2", "tree": {"rule": "same", "operation": "paint", "assumes": []}},
           {"hash": "h1", "tree": {"rule": "same", "operation": "paint", "pattern": {"kind": "idempotent"}, "assumes": []}}
         ]}
        """

    Scenario: the logic key of a function with no rules
      Given these unit hashes:
        """
        []
        """
      When the logic key input of the function "alone" is made for the model "" from these rules:
        """
        []
        """
      Then the logic key input is:
        """
        {"stage": "logic", "prompt": 1, "ports": 1, "model": "", "reads": {"function:alone": "missing", "function:missing": "missing"}, "rules": []}
        """

  @id:steps-key
  Rule: The steps key input of a feature is an object: "stage" is "steps"; "prompt" is 1, the prompt version; "model" is the model; "feature" is the feature's text exactly as written; and "contract" is the hash of its contract

    Scenario Outline: the steps key of a feature
      When the steps key input is made for the model "<model>" and the contract hash "<contract>" from this feature text:
        """
        <text>
        """
      Then the steps key input is:
        """
        {"stage": "steps", "prompt": 1, "model": "<model>", "feature": <written>, "contract": "<contract>"}
        """

      Examples:
        | model | contract | text                    | written                      |
        | m1    | c1       | Feature: Carts          | "Feature: Carts"             |
        | m2    |          | Feature: "Quoted" \\ x  | "Feature: \"Quoted\" \\\\ x" |

    Scenario: the steps key of a feature of several lines
      When the steps key input is made for the model "m" and the contract hash "c" from this feature text:
        """
        Feature: Carts

          Rule: Totals are kept
        """
      Then the steps key input is:
        """
        {"stage": "steps", "prompt": 1, "model": "m", "feature": "Feature: Carts\n\n  Rule: Totals are kept", "contract": "c"}
        """

  @id:rule-tree-key
  Rule: The rule tree key input of a rule is an object: "stage" is "rule-tree"; "prompt" is 1, the prompt version; "model" is the model; and "rule" is the rule's hash

    Scenario Outline: the rule tree key of a rule
      When the rule tree key input is made for the model "<model>" from the rule hash "<hash>"
      Then the rule tree key input is:
        """
        {"stage": "rule-tree", "prompt": 1, "model": "<model>", "rule": "<hash>"}
        """

      Examples:
        | model | hash      |
        | m1    | 9f86d081  |
        | m2    | 9f86d081  |
        |       |           |
