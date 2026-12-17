Feature: Steps the model would see folded
  The logic prompt shows each scenario of a rule with every step's text as Leadline words it, and
  Leadline's wording folds runs of white space. A step whose text that changes, such as one that
  quotes two spaces, would be shown to the model as a step that is not the one that runs, so pickle
  warns about it before a build.

  Features and wordings are written as JSON. A wording's normalized text is how the model is shown
  the text; in these examples, the wording given for a text folds its runs of spaces into one.

  @id:folded-step
  Rule: The folded steps of the parsed features, given the wordings, are a warning for each step of a scenario inside a rule whose normalized text, in Leadline's wording of the step's text among the wordings, is not exactly the step's text; each warning has the code "folded-step", the message 'Step "', the step's text, '" is shown to the model as "', the normalized text and '", with its white space folded. Write a value whose white space matters in a doc string.', and the feature's file and the step's line as its location; the warnings follow the order of the features, then of their rules, their scenarios and their steps; steps in a background are never folded steps

    Scenario: a step that quotes two spaces
      When the folded steps are found in these features:
        """
        [{"file": "features/names.feature", "source": "", "name": "Names", "tags": [], "background": [],
          "rules": [{"name": "Names are trimmed", "line": 3, "tags": [], "description": "", "scenarios": [
            {"name": "trimming", "line": 5, "tags": [], "steps": [
              {"keyword": "When ", "text": "the name \"a  b\" is trimmed", "line": 6},
              {"keyword": "Then ", "text": "the name is \"a b\"", "line": 7}
            ]}
          ]}]}]
        """
      And with these wordings:
        """
        [{"text": "the name \"a  b\" is trimmed", "normalized": "the name \"a b\" is trimmed", "slug": "the-name-a-b-is-trimmed", "isRuleId": false, "assumes": []},
         {"text": "the name is \"a b\"", "normalized": "the name is \"a b\"", "slug": "the-name-is-a-b", "isRuleId": false, "assumes": []}]
        """
      Then the problems are:
        """
        [{"severity": "warning", "code": "folded-step",
          "message": "Step \"the name \"a  b\" is trimmed\" is shown to the model as \"the name \"a b\" is trimmed\", with its white space folded. Write a value whose white space matters in a doc string.",
          "location": {"file": "features/names.feature", "line": 6}}]
        """

    Scenario: a step with no wording given is shown as written
      When the folded steps are found in these features:
        """
        [{"file": "features/a.feature", "source": "", "name": "A", "tags": [], "background": [],
          "rules": [{"name": "R", "line": 3, "tags": [], "description": "", "scenarios": [
            {"name": "s", "line": 5, "tags": [], "steps": [{"keyword": "Given ", "text": "two  spaces", "line": 6}]}
          ]}]}]
        """
      And with these wordings:
        """
        []
        """
      Then the problems are:
        """
        []
        """

    Scenario: a background step is never a folded step
      When the folded steps are found in these features:
        """
        [{"file": "features/a.feature", "source": "", "name": "A", "tags": [],
          "background": [{"keyword": "Given ", "text": "two  spaces", "line": 4}],
          "rules": []}]
        """
      And with these wordings:
        """
        [{"text": "two  spaces", "normalized": "two spaces", "slug": "two-spaces", "isRuleId": false, "assumes": []}]
        """
      Then the problems are:
        """
        []
        """

    Scenario: warnings in the order of features, rules, scenarios and steps
      When the folded steps are found in these features:
        """
        [{"file": "features/b.feature", "source": "", "name": "B", "tags": [], "background": [],
          "rules": [
            {"name": "R1", "line": 3, "tags": [], "description": "", "scenarios": [
              {"name": "s1", "line": 5, "tags": [], "steps": [{"keyword": "Given ", "text": "x  1", "line": 6}, {"keyword": "Then ", "text": "x  2", "line": 7}]},
              {"name": "s2", "line": 9, "tags": [], "steps": [{"keyword": "Given ", "text": "x  3", "line": 10}]}
            ]},
            {"name": "R2", "line": 12, "tags": [], "description": "", "scenarios": [
              {"name": "s3", "line": 14, "tags": [], "steps": [{"keyword": "Given ", "text": "x  4", "line": 15}]}
            ]}
          ]},
         {"file": "features/a.feature", "source": "", "name": "A", "tags": [], "background": [],
          "rules": [{"name": "R", "line": 3, "tags": [], "description": "", "scenarios": [
            {"name": "s", "line": 5, "tags": [], "steps": [{"keyword": "Given ", "text": "x  5", "line": 6}]}
          ]}]}]
        """
      And with these wordings:
        """
        [{"text": "x  1", "normalized": "x 1", "slug": "x-1", "isRuleId": false, "assumes": []},
         {"text": "x  2", "normalized": "x 2", "slug": "x-2", "isRuleId": false, "assumes": []},
         {"text": "x  3", "normalized": "x 3", "slug": "x-3", "isRuleId": false, "assumes": []},
         {"text": "x  4", "normalized": "x 4", "slug": "x-4", "isRuleId": false, "assumes": []},
         {"text": "x  5", "normalized": "x 5", "slug": "x-5", "isRuleId": false, "assumes": []}]
        """
      Then the locations of the problems are:
        """
        [{"file": "features/b.feature", "line": 6}, {"file": "features/b.feature", "line": 7}, {"file": "features/b.feature", "line": 10},
         {"file": "features/b.feature", "line": 15}, {"file": "features/a.feature", "line": 6}]
        """
