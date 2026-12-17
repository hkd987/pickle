Feature: A round of repair
  A dev build writes every unit, runs the gates, and sends each failing unit back to the model with
  its failures, round after round, until nothing fails or the repairs allowed are spent. A release
  build never repairs: it runs the gates once.

  A function's failure can be the fault of a function it uses. So a failing function waits while a
  function it uses is failing too, and goes back to the model only once those pass. Two functions
  that use each other cannot wait for each other, or neither would ever go back: a function never
  waits for one that can reach it back through the functions they use. spec/tla/BuildLoop.tla
  models this, and found that a cycle which waited on itself spent every round.

  Attributions, uses, blame and lists are written as JSON. Rounds are counted from 0.

  @id:round-ends
  Rule: A round ends the build when nothing failed, with no logic, steps or internal failures; when anything internal failed; in a release build; or when the round has reached the number of repairs allowed

    Scenario Outline: when a round ends the build
      When round <round> of a <mode> build that allows <retries> repairs has this attribution:
        """
        <attribution>
        """
      Then the round <ends>

      Examples:
        | round | mode    | retries | attribution                                                                                                         | ends             |
        | 0     | dev     | 3       | {"logic": [], "steps": [], "internal": [], "counterexamples": [], "blamed": []}                                      | ends the build   |
        | 0     | dev     | 3       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}  | does not end it  |
        | 0     | dev     | 3       | {"logic": [], "steps": [{"unit": "a.feature", "failures": ["x"]}], "internal": [], "counterexamples": [], "blamed": []} | does not end it |
        | 0     | dev     | 3       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": ["y"], "counterexamples": [], "blamed": []} | ends the build |
        | 0     | release | 3       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}  | ends the build   |
        | 2     | dev     | 3       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}  | does not end it  |
        | 3     | dev     | 3       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}  | ends the build   |
        | 0     | dev     | 0       | {"logic": [{"unit": "score", "failures": ["x"]}], "steps": [], "internal": [], "counterexamples": [], "blamed": []}  | ends the build   |

  @id:waits-for
  Rule: A failing function waits for each function it uses, in the order it lists them, that is failing too and cannot reach it back; a function reaches another when it is that function, or when one of the functions it uses reaches it; a name with no uses listed uses nothing

    Scenario Outline: what a failing function waits for
      When the function <name> fails, the functions <failing> fail, and the functions use these:
        """
        [
          {"name": "readShape", "uses": ["readEntity", "readOwned", "readJob"]},
          {"name": "readEntity", "uses": ["readField"]},
          {"name": "readField", "uses": []},
          {"name": "readOwned", "uses": ["readShape"]},
          {"name": "readJob", "uses": ["readField", "readJob"]},
          {"name": "describe", "uses": ["describe", "readField", "readField"]}
        ]
        """
      Then it waits for <waits>

      Examples:
        | name       | failing                                              | waits                         |
        | readShape  | ["readEntity", "readOwned", "readJob", "readField"]  | ["readEntity", "readJob"]     |
        | readShape  | ["readField"]                                        | []                            |
        | readEntity | ["readShape", "readField"]                           | ["readField"]                 |
        | readOwned  | ["readShape"]                                        | []                            |
        | readJob    | ["readJob", "readField"]                             | ["readField"]                 |
        | describe   | ["describe", "readField"]                            | ["readField", "readField"]    |
        | readField  | ["readShape"]                                        | []                            |
        | unknown    | ["readShape"]                                        | []                            |

    Scenario: a function that uses one that is not listed waits for it while it fails
      When the function total fails, the functions ["tax"] fail, and the functions use these:
        """
        [{"name": "total", "uses": ["tax"]}]
        """
      Then it waits for ["tax"]

  @id:blame-after
  Rule: After a round, the blame keeps each entry, and for each scenario blamed on the steps, or on the logic of a unit that went back to the model, the entry for its key becomes that party, changed where it stands or added at the end

    Scenario: scenarios blamed in a round
      When these scenarios were blamed, and the units ["applyCoupon"] went back to the model:
        """
        [
          {"key": "coupons:7", "party": "logic", "unit": "applyCoupon"},
          {"key": "coupons:12", "party": "logic", "unit": "score"},
          {"key": "carts:3", "party": "steps", "unit": "features/carts.feature"},
          {"key": "coupons:20", "party": "steps", "unit": "features/coupons.feature"}
        ]
        """
      And the blame was [{"key": "coupons:20", "party": "logic"}, {"key": "coupons:12", "party": "steps"}]
      Then the blame is [{"key": "coupons:20", "party": "steps"}, {"key": "coupons:12", "party": "steps"}, {"key": "coupons:7", "party": "logic"}, {"key": "carts:3", "party": "steps"}]

    Scenario: a logic that waited is not blamed
      When these scenarios were blamed, and the units [] went back to the model:
        """
        [{"key": "coupons:7", "party": "logic", "unit": "applyCoupon"}]
        """
      And the blame was []
      Then the blame is []

  @id:repair-line
  Rule: A repair line is "  repair: ", the party, " for ", the unit, ": " and the first line of the unit's first failure, which is all of it before its first line feed, cut to its first 200 characters and "..." when it is longer than 200 characters, then " (and ", the number of failures after the first and " more)" when there are any

    Scenario: a unit with one failure
      When the logic for applyCoupon goes back to the model with the failures ["line 4: Type 'string' is not assignable to type 'number'."]
      Then the line is:
        """
          repair: logic for applyCoupon: line 4: Type 'string' is not assignable to type 'number'.
        """

    Scenario: a unit with three failures, the first on two lines
      When the steps for features/coupons.feature goes back to the model with the failures ["Scenario \"a big coupon\": failed.\nexpected 5", "b", "c"]
      Then the line is:
        """
          repair: steps for features/coupons.feature: Scenario "a big coupon": failed. (and 2 more)
        """

    Scenario: a first line that is too long
      When the logic for score goes back to the model with a first failure of 201 letters x and no others
      Then the line is two spaces, "repair: logic for score: ", 200 letters x and "..."

    Scenario: a first line that just fits
      When the logic for score goes back to the model with a first failure of 200 letters x and no others
      Then the line is two spaces, "repair: logic for score: " and 200 letters x

    Scenario: a unit with no failures
      When the logic for score goes back to the model with the failures []
      Then the line is two spaces and "repair: logic for score: "

  @id:wait-line
  Rule: A wait line is "  wait: logic for ", the function, " until ", the functions it waits for joined by ", ", and " pass"

    Scenario: a function that waits for two others
      When readShape waits for ["readEntity", "readJob"]
      Then the wait line is:
        """
          wait: logic for readShape until readEntity, readJob pass
        """
