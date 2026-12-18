Feature: The inputs a rule is checked on
  A rule's property is checked on random inputs that keep to the rule's assumptions. A service
  refuses a request outside any assumption that a rule makes about its operation, before the logic
  runs, so the logic of an operation never sees such a request; the property of each rule about an
  operation keeps to the assumptions of every rule about it. A library checks no assumptions when
  it is called, so a rule about a function keeps to its own assumptions alone.

  Shapes and rule trees are written as JSON. Amounts are whole numbers: for a field of type money,
  a number of cents. Unless a scenario says otherwise, the shape is this: the entity Cart, with the
  field total (money); the operations applyCoupon, on Cart, and splitBill; and the function score.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}],
        "machines": [],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "people", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"}
        ],
        "functions": [
          {"kind": "function", "name": "score", "params": [{"name": "hitCount", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}
        ],
        "types": []
      }
      """

  @id:tree-as-checked
  Rule: A rule tree as checked, among a list of rule trees, is the tree itself unless the first of the shape's callables with the name it names is an operation; then it is the tree with, as its assumptions, those of each tree in the list that names that operation, in the list's order, and then the tree's own, leaving out each assumption on the same field, with the same ref, the same min and the same max, as an earlier one, where two of them are the same when both are left out or both are given and equal

    Scenario: a rule with no assumptions is checked on those of the other rules about its operation
      When the rule tree {"rule": "refuses-no-people", "operation": "splitBill", "assumes": []} is taken as checked among these rule trees:
        """
        [
         {"rule": "share-rounds-up", "operation": "splitBill", "assumes": [{"on": "input.total", "min": 0}, {"on": "input.people", "min": 1}]},
         {"rule": "refuses-no-people", "operation": "splitBill", "assumes": []}
        ]
        """
      Then the rule tree as checked is {"rule": "refuses-no-people", "operation": "splitBill", "assumes": [{"on": "input.total", "min": 0}, {"on": "input.people", "min": 1}]}

    Scenario: an assumption that two rules make is kept once, where it first comes
      When the rule tree {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.total", "min": 0}, {"on": "input.people", "min": 1}]} is taken as checked among these rule trees:
        """
        [
         {"rule": "a", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1}]},
         {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.total", "min": 0}, {"on": "input.people", "min": 1}]}
        ]
        """
      Then the rule tree as checked is {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1}, {"on": "input.total", "min": 0}]}

    Scenario: assumptions on one field with other limits are all kept
      When the rule tree {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1, "max": 20}]} is taken as checked among these rule trees:
        """
        [
         {"rule": "a", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1}, {"on": "input.people", "max": 20}]},
         {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1, "max": 20}]}
        ]
        """
      Then the rule tree as checked is {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "min": 1}, {"on": "input.people", "max": 20}, {"on": "input.people", "min": 1, "max": 20}]}

    Scenario: assumptions that differ only in what bounds them are all kept
      When the rule tree {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "ref": "input.total", "max": 0}]} is taken as checked among these rule trees:
        """
        [
         {"rule": "a", "operation": "splitBill", "assumes": [{"on": "input.people", "max": 0}, {"on": "input.people", "ref": "input.total", "max": 0}]},
         {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "ref": "input.total", "max": 0}]}
        ]
        """
      Then the rule tree as checked is {"rule": "b", "operation": "splitBill", "assumes": [{"on": "input.people", "max": 0}, {"on": "input.people", "ref": "input.total", "max": 0}]}

    Scenario: the rules of other operations add nothing
      When the rule tree {"rule": "b", "operation": "splitBill", "assumes": []} is taken as checked among these rule trees:
        """
        [
         {"rule": "c", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 0, "max": 100}]},
         {"rule": "b", "operation": "splitBill", "assumes": []}
        ]
        """
      Then the rule tree as checked is {"rule": "b", "operation": "splitBill", "assumes": []}

    Scenario: a tree that is not in the list keeps its own assumptions, after those of the list
      When the rule tree {"rule": "x", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.cart.total", "max": 100000}]} is taken as checked among these rule trees:
        """
        [
         {"rule": "c", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 0, "max": 100}]}
        ]
        """
      Then the rule tree as checked is {"rule": "x", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "min": 0, "max": 100}, {"on": "input.cart.total", "max": 100000}]}

    Scenario: a rule about a function keeps its own assumptions alone
      When the rule tree {"rule": "s", "operation": "score", "assumes": [{"on": "input.hitCount", "min": 0}]} is taken as checked among these rule trees:
        """
        [
         {"rule": "t", "operation": "score", "assumes": [{"on": "input.hitCount", "max": 10}]},
         {"rule": "s", "operation": "score", "assumes": [{"on": "input.hitCount", "min": 0}]}
        ]
        """
      Then the rule tree as checked is {"rule": "s", "operation": "score", "assumes": [{"on": "input.hitCount", "min": 0}]}

    Scenario: a tree that names nothing in the shape is kept as it is
      When the rule tree {"rule": "g", "operation": "ghost", "assumes": []} is taken as checked among these rule trees:
        """
        [
         {"rule": "h", "operation": "ghost", "assumes": [{"on": "input.x", "min": 1}]},
         {"rule": "g", "operation": "ghost", "assumes": []}
        ]
        """
      Then the rule tree as checked is {"rule": "g", "operation": "ghost", "assumes": []}
