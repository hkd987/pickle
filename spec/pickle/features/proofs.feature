Feature: Proofs
  A rule tagged @prove asks for more than its scenarios and its property check: a proof that it
  holds for every input. Once the gate loop has passed, a build asks the prover port about each such
  rule and the operation or function its tree names. For each one the prover gives a verdict, with
  its reason in words: proved on a model of the function, proved on the function's code, refuted,
  or not proved. The command line binds Leadline, which proves a rule on a model of the function
  and re-checks the proofs committed with the project without asking a model, so a release build
  asks it too.

  A rule the prover refuted fails, whatever its scenarios found. Every rule that passed is reported
  with its assurance: proved on the model or on the code when the prover proved it so, and checked
  otherwise.

  @id:proof-targets
  Rule: The proof targets of a project's rules, for the trees the tree units have, are, for each rule at the proved level that a tree is for, in the order of the rules, the rule's id and the operation that tree names; a rule at the standard level, and one that no tree is for, is not a target

    Scenario: the rules at the proved level that have a tree
      Given the trees:
        """
        [{"rule": "never-raises", "operation": "total", "assumes": []},
         {"rule": "percent-off", "operation": "applyCoupon", "assumes": []},
         {"rule": "never-negative", "operation": "applyCoupon", "assumes": []}]
        """
      When the proof targets are found for these rules:
        """
        [{"id": "never-negative", "text": "never-negative text", "assumes": [], "level": "proved", "scenarios": [], "feature": "features/discounts.feature", "location": {"file": "features/discounts.feature", "line": 4}},
         {"id": "percent-off", "text": "percent-off text", "assumes": [], "level": "standard", "scenarios": [], "feature": "features/discounts.feature", "location": {"file": "features/discounts.feature", "line": 9}},
         {"id": "never-raises", "text": "never-raises text", "assumes": [], "level": "proved", "scenarios": [], "feature": "features/discounts.feature", "location": {"file": "features/discounts.feature", "line": 14}},
         {"id": "no-tree", "text": "no-tree text", "assumes": [], "level": "proved", "scenarios": [], "feature": "features/discounts.feature", "location": {"file": "features/discounts.feature", "line": 19}}]
        """
      Then the targets are:
        """
        [{"rule": "never-negative", "operation": "applyCoupon"}, {"rule": "never-raises", "operation": "total"}]
        """

    Scenario: no rule at the proved level
      Given the trees:
        """
        [{"rule": "percent-off", "operation": "applyCoupon", "assumes": []}]
        """
      When the proof targets are found for these rules:
        """
        [{"id": "percent-off", "text": "percent-off text", "assumes": [], "level": "standard", "scenarios": [], "feature": "features/discounts.feature", "location": {"file": "features/discounts.feature", "line": 9}}]
        """
      Then the targets are:
        """
        []
        """

  @id:proven-reports
  Rule: Rule reports with their proofs are each report, in order, with, when a proof is for its rule's id, the first such proof as its proof, and with the verdict failed when that proof refuted the rule and its own verdict otherwise; then, when that verdict is verified, the report has an assurance: proved-on-model when its proof proved the rule on the model, proved-on-code when its proof proved it on the code, and checked otherwise; a report whose verdict is not verified has no assurance

    Scenario: a rule proved on the model, and one with no proof
      Given the proofs:
        """
        [{"rule": "never-negative", "outcome": "proved-on-model", "reason": "the proof in .leadline/evidence/applyCoupon/never-negative checks"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified"},
         {"id": "percent-off", "text": "percent-off text", "level": "standard", "operation": "applyCoupon", "scenarios": [], "verdict": "verified"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified",
          "proof": {"rule": "never-negative", "outcome": "proved-on-model", "reason": "the proof in .leadline/evidence/applyCoupon/never-negative checks"}, "assurance": "proved-on-model"},
         {"id": "percent-off", "text": "percent-off text", "level": "standard", "operation": "applyCoupon", "scenarios": [], "verdict": "verified", "assurance": "checked"}]
        """

    Scenario: a rule proved on the code
      Given the proofs:
        """
        [{"rule": "never-negative", "outcome": "proved-on-code", "reason": "proved on the code"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified",
          "proof": {"rule": "never-negative", "outcome": "proved-on-code", "reason": "proved on the code"}, "assurance": "proved-on-code"}]
        """

    Scenario: a refuted rule fails, though its scenarios passed
      Given the proofs:
        """
        [{"rule": "never-negative", "outcome": "refuted", "reason": "a total of 0.01 with a percent of 101 gives -0.01"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon",
          "scenarios": [{"feature": "features/discounts.feature", "scenario": "a full discount", "line": 9, "status": "passed"}], "verdict": "verified"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon",
          "scenarios": [{"feature": "features/discounts.feature", "scenario": "a full discount", "line": 9, "status": "passed"}], "verdict": "failed",
          "proof": {"rule": "never-negative", "outcome": "refuted", "reason": "a total of 0.01 with a percent of 101 gives -0.01"}}]
        """

    Scenario: a rule the prover could not prove is checked
      Given the proofs:
        """
        [{"rule": "never-negative", "outcome": "not-proved", "reason": "no proof of it is committed"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified",
          "proof": {"rule": "never-negative", "outcome": "not-proved", "reason": "no proof of it is committed"}, "assurance": "checked"}]
        """

    Scenario: rules that did not pass have no assurance, even when proved
      Given the proofs:
        """
        [{"rule": "never-negative", "outcome": "proved-on-model", "reason": "the proof checks"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "failed"},
         {"id": "percent-off", "text": "percent-off text", "level": "standard", "scenarios": [], "verdict": "not-built"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "failed",
          "proof": {"rule": "never-negative", "outcome": "proved-on-model", "reason": "the proof checks"}},
         {"id": "percent-off", "text": "percent-off text", "level": "standard", "scenarios": [], "verdict": "not-built"}]
        """

    Scenario: only the first proof for a rule counts
      Given the proofs:
        """
        [{"rule": "percent-off", "outcome": "refuted", "reason": "another rule"},
         {"rule": "never-negative", "outcome": "not-proved", "reason": "first"},
         {"rule": "never-negative", "outcome": "refuted", "reason": "second"}]
        """
      When these rule reports are given those proofs:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified"}]
        """
      Then the reports are:
        """
        [{"id": "never-negative", "text": "never-negative text", "level": "proved", "operation": "applyCoupon", "scenarios": [], "verdict": "verified",
          "proof": {"rule": "never-negative", "outcome": "not-proved", "reason": "first"}, "assurance": "checked"}]
        """

  @id:proof-failures
  Rule: The failure lines of proofs are, for each proof that refuted its rule, in order, "rule ", the rule's id, ": the prover refuted it: " and the proof's reason

    Scenario: only refuted rules give a line
      When the failure lines are taken of these proofs:
        """
        [{"rule": "never-negative", "outcome": "refuted", "reason": "a total of 0.01 with a percent of 101 gives -0.01"},
         {"rule": "percent-off", "outcome": "proved-on-model", "reason": "the proof checks"},
         {"rule": "never-raises", "outcome": "not-proved", "reason": "no proof of it is committed"},
         {"rule": "paid-keeps-total", "outcome": "refuted", "reason": "a paid cart of 20.00 gives 18.00"}]
        """
      Then the lines are:
        """
        ["rule never-negative: the prover refuted it: a total of 0.01 with a percent of 101 gives -0.01",
         "rule paid-keeps-total: the prover refuted it: a paid cart of 20.00 gives 18.00"]
        """

    Scenario: no proofs
      When the failure lines are taken of these proofs:
        """
        []
        """
      Then the lines are:
        """
        []
        """
