Feature: Wordings
  Rule ids must match Leadline's exactly, so Leadline words the texts of the feature files: it
  normalizes a text, gives the normalized text a slug, says whether the text is a rule id, and reads
  the Assumes: lines the text holds. Pickle lists the texts to ask Leadline about, and reads its
  answers as data.

  Parsed feature files, texts and wordings are written as JSON. A wording has the text, its
  normalized form, the slug, whether the text is a rule id, and the assumptions.

  @id:wording-texts-order
  Rule: The texts to ask Leadline about are, for each feature file in the order given: its name; the texts of its background steps; for each of its rules, the rule's name, its description, the value of each of its tags that starts with "@id:", without those four characters, and, for each of the rule's scenarios, the scenario's name and the texts of its steps; then, for each scenario outside a rule, its name and the texts of its steps

    Scenario: listing the texts of one feature file
      When the texts to word are listed for these feature files:
        """
        [{"file": "features/carts.feature", "source": "Feature: Carts", "name": "Carts", "tags": [{"name": "@id:ignored", "line": 1}],
          "background": [{"keyword": "Given ", "text": "an open cart", "line": 3}, {"keyword": "And ", "text": "a coupon", "line": 4, "docString": "not a text"}],
          "rules": [{"name": "Totals  are kept", "line": 7, "tags": [{"name": "@id:totals", "line": 6}, {"name": "@prove", "line": 6}, {"name": "@id", "line": 6}, {"name": "@id:", "line": 6}, {"name": "@ID:upper", "line": 6}],
                     "description": "  Assumes: the total is positive",
                     "scenarios": [{"name": "keeping", "line": 9, "tags": [{"name": "@id:scenario", "line": 8}], "steps": [{"keyword": "Then ", "text": "the total is kept", "line": 10}],
                                    "examples": [{"header": ["a"], "rows": [["1"]]}]}]}],
          "scenarios": [{"name": "loose", "line": 12, "tags": [], "steps": [{"keyword": "When ", "text": "a cart is paid", "line": 13}]}]}]
        """
      Then the texts are:
        """
        ["Carts", "an open cart", "a coupon", "Totals  are kept", "  Assumes: the total is positive", "totals", "", "keeping", "the total is kept", "loose", "a cart is paid"]
        """

    Scenario: listing the texts of feature files in the order given
      When the texts to word are listed for these feature files:
        """
        [{"file": "features/z.feature", "source": "", "name": "Zed", "tags": [], "background": [], "rules": [], "scenarios": [{"name": "last", "line": 2, "tags": [], "steps": []}]},
         {"file": "features/a.feature", "source": "", "name": "Ay", "tags": [], "background": [], "rules": [{"name": "A rule", "line": 2, "tags": [], "description": "", "scenarios": []}], "scenarios": []}]
        """
      Then the texts are:
        """
        ["Zed", "last", "Ay", "A rule", ""]
        """

    Scenario: listing the texts of no feature files
      When the texts to word are listed for these feature files:
        """
        []
        """
      Then the texts are:
        """
        []
        """

  @id:wording-texts-once
  Rule: Each text to ask Leadline about is listed once, where it first comes; texts that differ only in white space or case are different texts

    Scenario: listing a repeated text once
      When the texts to word are listed for these feature files:
        """
        [{"file": "features/a.feature", "source": "", "name": "same", "tags": [], "background": [{"keyword": "Given ", "text": "same", "line": 2}, {"keyword": "Given ", "text": "Same", "line": 3}, {"keyword": "Given ", "text": "same ", "line": 4}],
          "rules": [{"name": "r", "line": 6, "tags": [{"name": "@id:r", "line": 5}], "description": "", "scenarios": [{"name": "r", "line": 7, "tags": [], "steps": [{"keyword": "Then ", "text": "", "line": 8}]}]},
                    {"name": "r", "line": 10, "tags": [], "description": "", "scenarios": []}],
          "scenarios": []},
         {"file": "features/a.feature", "source": "", "name": "same", "tags": [], "background": [], "rules": [], "scenarios": [{"name": "new", "line": 2, "tags": [], "steps": []}]}]
        """
      Then the texts are:
        """
        ["same", "Same", "same ", "r", "", "new"]
        """

  @id:wording-of-text
  Rule: Leadline's wording of a text is the first wording given whose text is exactly that text; when none is, the text is worded as itself: normalized as itself, with itself as its slug, not a rule id, and with no assumptions

    Scenario Outline: looking up the wording of a text
      Given these wordings:
        """
        [{"text": "Totals  are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []},
         {"text": "totals-kept", "normalized": "totals-kept", "slug": "totals-kept", "isRuleId": true, "assumes": []},
         {"text": "Totals  are kept", "normalized": "second", "slug": "second", "isRuleId": true, "assumes": ["second"]},
         {"text": "Assumes: x", "normalized": "Assumes: x", "slug": "assumes-x", "isRuleId": false, "assumes": ["x"]}]
        """
      When the wording of <text> is looked up
      Then the wording is <wording>

      Examples:
        | text               | wording                                                                                                     |
        | "Totals  are kept" | {"text": "Totals  are kept", "normalized": "Totals are kept", "slug": "totals-kept", "isRuleId": false, "assumes": []} |
        | "totals-kept"      | {"text": "totals-kept", "normalized": "totals-kept", "slug": "totals-kept", "isRuleId": true, "assumes": []}         |
        | "Assumes: x"       | {"text": "Assumes: x", "normalized": "Assumes: x", "slug": "assumes-x", "isRuleId": false, "assumes": ["x"]}         |
        | "Totals are kept"  | {"text": "Totals are kept", "normalized": "Totals are kept", "slug": "Totals are kept", "isRuleId": false, "assumes": []} |
        | "totals  are kept" | {"text": "totals  are kept", "normalized": "totals  are kept", "slug": "totals  are kept", "isRuleId": false, "assumes": []} |
        | ""                 | {"text": "", "normalized": "", "slug": "", "isRuleId": false, "assumes": []}                                 |
        | " Assumes: x"      | {"text": " Assumes: x", "normalized": " Assumes: x", "slug": " Assumes: x", "isRuleId": false, "assumes": []}  |

    Scenario: looking up a text when there are no wordings
      Given these wordings:
        """
        []
        """
      When the wording of "a-rule" is looked up
      Then the wording is {"text": "a-rule", "normalized": "a-rule", "slug": "a-rule", "isRuleId": false, "assumes": []}
