Feature: Rule blocks
  Pickle reads each Rule: block of a feature file into a rule: its id, its text, the assumptions it
  makes, its pattern and assurance level, and its scenarios, with the problems found in it. Texts
  are worded by Leadline, so that rule ids match Leadline's exactly.

  Parsed rules, tags, wordings, rules and problems are written as JSON. Unless a scenario says
  otherwise: the rule is in the feature file "features/carts.feature", which has no tags and is
  otherwise empty; there are no wordings, so each text is worded as itself; and there are no
  technology words and no subject words.

  Background:
    Given the feature file "features/carts.feature"

  @id:rule-block-read
  Rule: A Rule: block is read as its id, its text, its assumptions, its pattern when it has one, its level, its scenarios, each read, the path of its feature file, and its location, which is that path and the line of the Rule: line; its text is Leadline's normalized wording of its name, and its assumptions are those of Leadline's wording of its description

    Scenario: reading a Rule: block
      Given these wordings:
        """
        [{"text": " Totals  are kept ", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "  Assumes: the total is positive\n  Assumes: the cart is open", "normalized": "-", "slug": "-", "isRuleId": false, "assumes": ["the total is positive", "the cart is open"]},
         {"text": "keeping  it", "normalized": "keeping it", "slug": "keeping-it", "isRuleId": false, "assumes": []},
         {"text": "the total  is kept", "normalized": "the total is kept", "slug": "-", "isRuleId": false, "assumes": []}]
        """
      When this rule is read:
        """
        {"name": " Totals  are kept ", "line": 7, "tags": [{"name": "@pattern:bounds", "line": 6}, {"name": "@prove", "line": 6}, {"name": "@slow", "line": 6}],
         "description": "  Assumes: the total is positive\n  Assumes: the cart is open",
         "scenarios": [{"name": "keeping  it", "line": 10, "tags": [{"name": "@id:x", "line": 9}], "steps": [{"keyword": " Then ", "text": "the total  is kept", "line": 11, "docString": " as  is "}],
                        "examples": [{"header": ["a"], "rows": [["1"], ["2"]]}]}]}
        """
      Then the rule is:
        """
        {"id": "totals-kept", "text": "Totals are kept", "assumes": ["the total is positive", "the cart is open"], "pattern": "bounds", "level": "proved",
         "scenarios": [{"name": "keeping it", "line": 10, "steps": [{"keyword": "Then", "text": "the total is kept", "line": 11, "docString": " as  is "}], "examples": [{"header": ["a"], "rows": [["1"], ["2"]]}]}],
         "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 7}}
        """
      And the problems are:
        """
        []
        """

    Scenario: reading a Rule: block with no pattern and no wordings
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": [], "description": "Assumes: nothing",
         "scenarios": [{"name": "keeping", "line": 4, "tags": [], "steps": []}]}
        """
      Then the rule is:
        """
        {"id": "Totals are kept", "text": "Totals are kept", "assumes": [], "level": "standard",
         "scenarios": [{"name": "keeping", "line": 4, "steps": [], "examples": []}],
         "feature": "features/carts.feature", "location": {"file": "features/carts.feature", "line": 3}}
        """
      And the problems are:
        """
        []
        """

  @id:rule-block-id
  Rule: A rule's id is the value of its first tag that starts with "@id:", without those four characters, exactly as written; a rule with no such tag takes as its id the slug of Leadline's wording of its name

    Scenario Outline: choosing a rule's id
      Given these wordings:
        """
        [{"text": "Totals  are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "Totals are kept", "normalized": "Totals are kept", "slug": "wrong", "isRuleId": false, "assumes": []},
         {"text": "fee-cap", "normalized": "fee-cap", "slug": "fee-cap", "isRuleId": true, "assumes": []}]
        """
      When this rule is read:
        """
        {"name": "Totals  are kept", "line": 3, "tags": <tags>, "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the rule's id is <id>

      Examples:
        | tags                                                               | id                  |
        | []                                                                 | "totals-kept"       |
        | [{"name": "@id:fee-cap", "line": 2}]                               | "fee-cap"           |
        | [{"name": "@id:Not An Id", "line": 2}]                             | "Not An Id"         |
        | [{"name": "@id:", "line": 2}]                                      | ""                  |
        | [{"name": "@slow", "line": 2}, {"name": "@id:b", "line": 2}, {"name": "@id:a", "line": 2}] | "b" |
        | [{"name": "@id", "line": 2}, {"name": "@ID:x", "line": 2}]         | "totals-kept"       |

  @id:rule-block-bad-ids
  Rule: A rule with more than one tag that starts with "@id:" has the error several-ids, with the message "Rule ", the rule's text in double quotes, and " has more than one @id tag."; a rule with exactly one, whose value Leadline's wording says is not a rule id, has the error bad-id, with the message "@id:", the value, and " must be lowercase words joined by hyphens."; both are at the rule's location

    Scenario Outline: refusing a rule's id tags
      Given these wordings:
        """
        [{"text": "fee-cap", "normalized": "fee-cap", "slug": "fee-cap", "isRuleId": true, "assumes": []},
         {"text": "Fee_Cap", "normalized": "Fee_Cap", "slug": "fee-cap", "isRuleId": false, "assumes": []}]
        """
      When this rule is read:
        """
        {"name": "Fees are capped", "line": 3, "tags": <tags>, "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | tags                                                                   | problems |
        | [{"name": "@id:fee-cap", "line": 2}]                                   | [] |
        | [{"name": "@id:Fee_Cap", "line": 2}]                                   | [{"severity": "error", "code": "bad-id", "message": "@id:Fee_Cap must be lowercase words joined by hyphens.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@id:unworded", "line": 2}]                                  | [{"severity": "error", "code": "bad-id", "message": "@id:unworded must be lowercase words joined by hyphens.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@id:fee-cap", "line": 2}, {"name": "@id:fee-cap", "line": 2}] | [{"severity": "error", "code": "several-ids", "message": "Rule \"Fees are capped\" has more than one @id tag.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@id:Fee_Cap", "line": 2}, {"name": "@id:x", "line": 2}]     | [{"severity": "error", "code": "several-ids", "message": "Rule \"Fees are capped\" has more than one @id tag.", "location": {"file": "features/carts.feature", "line": 3}}] |

  @id:rule-block-pattern
  Rule: A rule's pattern is the value of its tag that starts with "@pattern:", without those nine characters, when it has exactly one such tag and the value is one of bounds, conservation, round-trip, idempotent, monotonic and total; a rule with more than one such tag has no pattern and the error several-patterns, with the message "Rule ", the rule's text in double quotes, and " has more than one @pattern tag."; a rule whose one such tag has any other value has no pattern and the error unknown-pattern, with the message "Unknown pattern ", the value in double quotes, and "; use one of: bounds, conservation, round-trip, idempotent, monotonic, total."; both are at the rule's location

    Scenario Outline: reading a rule's pattern tags
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": <tags>, "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the rule's pattern is <pattern>
      And the problems are:
        """
        <problems>
        """

      Examples:
        | tags                                                                         | pattern       | problems |
        | []                                                                           | none          | [] |
        | [{"name": "@pattern:bounds", "line": 2}]                                     | "bounds"      | [] |
        | [{"name": "@pattern:round-trip", "line": 2}]                                 | "round-trip"  | [] |
        | [{"name": "@pattern:total", "line": 2}, {"name": "@slow", "line": 2}]        | "total"       | [] |
        | [{"name": "@pattern:Bounds", "line": 2}]                                     | none          | [{"severity": "error", "code": "unknown-pattern", "message": "Unknown pattern \"Bounds\"; use one of: bounds, conservation, round-trip, idempotent, monotonic, total.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@pattern:", "line": 2}]                                           | none          | [{"severity": "error", "code": "unknown-pattern", "message": "Unknown pattern \"\"; use one of: bounds, conservation, round-trip, idempotent, monotonic, total.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@pattern:bounds", "line": 2}, {"name": "@pattern:bounds", "line": 2}] | none      | [{"severity": "error", "code": "several-patterns", "message": "Rule \"Totals are kept\" has more than one @pattern tag.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@pattern:shiny", "line": 2}, {"name": "@pattern:total", "line": 2}] | none        | [{"severity": "error", "code": "several-patterns", "message": "Rule \"Totals are kept\" has more than one @pattern tag.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@patterns:bounds", "line": 2}]                                    | none          | [] |

  @id:rule-block-level
  Rule: A rule with a tag that is exactly "@prove" is proved, and any other rule is standard; a proved rule with no tag that starts with "@pattern:" has the error prove-needs-pattern, with the message "Rule ", the rule's text in double quotes, and " is tagged @prove but has no @pattern tag; a proof needs one.", at the rule's location

    Scenario Outline: reading a rule's level
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": <tags>, "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the rule's level is "<level>"
      And the problems are:
        """
        <problems>
        """

      Examples:
        | tags                                                                    | level    | problems |
        | []                                                                      | standard | [] |
        | [{"name": "@prove", "line": 2}, {"name": "@pattern:total", "line": 2}]  | proved   | [] |
        | [{"name": "@Prove", "line": 2}]                                         | standard | [] |
        | [{"name": "@proven", "line": 2}]                                        | standard | [] |
        | [{"name": "@prove", "line": 2}]                                         | proved   | [{"severity": "error", "code": "prove-needs-pattern", "message": "Rule \"Totals are kept\" is tagged @prove but has no @pattern tag; a proof needs one.", "location": {"file": "features/carts.feature", "line": 3}}] |
        | [{"name": "@prove", "line": 2}, {"name": "@pattern:shiny", "line": 2}]  | proved   | [{"severity": "error", "code": "unknown-pattern", "message": "Unknown pattern \"shiny\"; use one of: bounds, conservation, round-trip, idempotent, monotonic, total.", "location": {"file": "features/carts.feature", "line": 3}}] |

  @id:rule-block-proves
  Rule: A rule with a tag that starts with "@proves:", or in a feature file with such a tag, has the error proves-tag, with the message "Rule ", the rule's text in double quotes, and " has a @proves tag. Leave it out: the compiler binds each rule to its code.", at the rule's location

    Scenario Outline: refusing a @proves tag on a rule
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": <tags>, "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the problem codes are <codes>

      Examples:
        | tags                                                                   | codes            |
        | [{"name": "@proves:applyCoupon", "line": 2}]                           | ["proves-tag"]   |
        | [{"name": "@proves:", "line": 2}, {"name": "@proves:a", "line": 2}]    | ["proves-tag"]   |
        | [{"name": "@proves", "line": 2}]                                       | []               |

    Scenario: refusing a @proves tag on the feature file
      Given the feature file's tags are:
        """
        [{"name": "@slow", "line": 1}, {"name": "@proves:applyCoupon", "line": 1}]
        """
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": [], "description": "", "scenarios": [{"name": "s", "line": 4, "tags": [], "steps": []}]}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "proves-tag", "message": "Rule \"Totals are kept\" has a @proves tag. Leave it out: the compiler binds each rule to its code.", "location": {"file": "features/carts.feature", "line": 3}}]
        """

  @id:rule-block-no-scenario
  Rule: A rule with no scenario has the warning no-scenario, with the message "Rule ", the rule's text in double quotes, and " has no scenario, so no end-to-end test checks it.", at the rule's location

    Scenario: warning about a rule with no scenario
      When this rule is read:
        """
        {"name": "Totals are kept", "line": 3, "tags": [], "description": "", "scenarios": []}
        """
      Then the problems are:
        """
        [{"severity": "warning", "code": "no-scenario", "message": "Rule \"Totals are kept\" has no scenario, so no end-to-end test checks it.", "location": {"file": "features/carts.feature", "line": 3}}]
        """

  @id:rule-block-technology
  Rule: A rule's texts must not name a technology: its text and each of its assumptions, at the rule's line, and each of its scenarios' names and step texts, as read, at their own lines, are searched for a technology word that is not a subject word, and each text that has one is the error names-technology, with the message: the word as the text writes it, in double quotes, then " names a technology. Describe what the business needs; the profile decides how."

    Scenario: refusing technology words in a rule's texts
      Given the technology words:
        """
        ["sql", "json", "status code"]
        """
      And these wordings:
        """
        [{"text": "Assumes: x", "normalized": "Assumes: x", "slug": "-", "isRuleId": false, "assumes": ["SQL is up", "all is well", "the Json is valid"]},
         {"text": "the status   code is kept", "normalized": "the status code is kept", "slug": "-", "isRuleId": false, "assumes": []}]
        """
      When this rule is read:
        """
        {"name": "Carts are stored in sql", "line": 3, "tags": [], "description": "Assumes: x",
         "scenarios": [{"name": "a json body", "line": 5, "tags": [], "steps": [{"keyword": "Then ", "text": "the status   code is kept", "line": 6}, {"keyword": "And ", "text": "nothing is wrong", "line": 7}]}]}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "names-technology", "message": "\"sql\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 3}},
         {"severity": "error", "code": "names-technology", "message": "\"SQL\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 3}},
         {"severity": "error", "code": "names-technology", "message": "\"Json\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 3}},
         {"severity": "error", "code": "names-technology", "message": "\"json\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 5}},
         {"severity": "error", "code": "names-technology", "message": "\"status code\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 6}}]
        """

    Scenario: allowing the subject words in a rule's texts
      Given the technology words:
        """
        ["sql", "json"]
        """
      And the subject words:
        """
        ["json"]
        """
      When this rule is read:
        """
        {"name": "Canonical JSON sorts keys", "line": 3, "tags": [], "description": "",
         "scenarios": [{"name": "sorting json", "line": 5, "tags": [], "steps": [{"keyword": "Then ", "text": "the sql is not run", "line": 6}]}]}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "names-technology", "message": "\"sql\" names a technology. Describe what the business needs; the profile decides how.", "location": {"file": "features/carts.feature", "line": 6}}]
        """

  @id:rule-block-problem-order
  Rule: A rule's problems come in this order: proves-tag; several-patterns or unknown-pattern; prove-needs-pattern; several-ids or bad-id; no-scenario; then each names-technology error, in the order of the texts: the rule's text, its assumptions, then each scenario's name followed by its step texts

    Scenario: ordering a rule's problems
      Given the technology words:
        """
        ["sql"]
        """
      And the feature file's tags are:
        """
        [{"name": "@proves:x", "line": 1}]
        """
      When this rule is read:
        """
        {"name": "Kept in sql", "line": 3, "tags": [{"name": "@id:a", "line": 2}, {"name": "@prove", "line": 2}, {"name": "@id:b", "line": 2}], "description": "", "scenarios": []}
        """
      Then the problem codes are ["proves-tag", "prove-needs-pattern", "several-ids", "no-scenario", "names-technology"]
