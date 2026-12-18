Feature: Reading a rule tree back in words
  Before pickle builds from a rule tree, it reads the tree back in plain words, so the spec owner
  can confirm that pickle understood the rule. Each assumption a tree makes about its inputs is
  read back too, and a generated app reports an unmet assumption with the same words.

  Shapes, rule trees and assumptions are written as JSON. Amounts are whole numbers: for a field of
  type money, a number of cents. Unless a scenario says otherwise, the shape is this: the entity
  Cart, with the fields total (money) and status (the machine CartStatus); the operations
  applyCoupon, splitBill and suspend; and the functions kebabCase and score.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated"}],
        "machines": [{"name": "CartStatus", "states": ["open", "suspended"], "initial": "open", "transitions": [{"from": "open", "to": "suspended"}], "requires": []}],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "people", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "remainder", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
          {"kind": "operation", "name": "suspend", "on": "Cart", "input": [], "changes": ["status"], "output": [], "access": "authenticated"}
        ],
        "functions": [
          {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "score", "params": [{"name": "hitCount", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}
        ],
        "types": []
      }
      """

  @id:restate-amounts
  Rule: An amount for a field of type money is written in dollars: a minus sign when it is below zero, then its whole dollars, a point, and its cents as two digits; an amount for any other field is written as JavaScript's String writes the number

    Scenario Outline: writing amounts
      When the assumption <assumption> about "<operation>" is read
      Then it reads "<words>"

      Examples:
        | assumption                              | operation   | words                                    |
        | {"on": "input.cart.total", "min": 0}    | applyCoupon | the cart's total before is at least 0.00  |
        | {"on": "input.cart.total", "min": 5}    | applyCoupon | the cart's total before is at least 0.05  |
        | {"on": "input.cart.total", "min": 150}  | applyCoupon | the cart's total before is at least 1.50  |
        | {"on": "input.cart.total", "min": 1999} | applyCoupon | the cart's total before is at least 19.99 |
        | {"on": "input.cart.total", "max": -150} | applyCoupon | the cart's total before is at most -1.50  |
        | {"on": "input.cart.total", "max": -7}   | applyCoupon | the cart's total before is at most -0.07  |
        | {"on": "input.cart.total", "max": 123456789} | applyCoupon | the cart's total before is at most 1234567.89 |
        | {"on": "input.percent", "min": 150}     | applyCoupon | the percent is at least 150               |
        | {"on": "input.percent", "min": -3}      | applyCoupon | the percent is at least -3                |
        | {"on": "input.hitCount", "max": 10}     | score       | the hit count is at most 10               |

  @id:restate-assumption
  Rule: An assumption reads as the words of the field it is on in the signature of the operation or function, or its path when the signature has no field with that path, then " is ", then "at least " and its min, when it has one, and "at most " and its max, when it has one, joined by " and "; a path the signature does not have is taken to be an int; when the assumption has a ref, its min and its max each read instead as the words of the ref, found the same way as the words of the field, then nothing when the amount is zero, " plus " and the amount when it is above zero, or " minus " and the amount with its minus sign left off when it is below zero, each amount written for the field the assumption is on

    Scenario Outline: reading an assumption
      When the assumption <assumption> about "<operation>" is read
      Then it reads "<words>"

      Examples:
        | assumption                                           | operation   | words                                                      |
        | {"on": "input.percent", "min": 0, "max": 100}        | applyCoupon | the percent is at least 0 and at most 100                  |
        | {"on": "input.cart.total", "min": 0, "max": 10000}   | applyCoupon | the cart's total before is at least 0.00 and at most 100.00 |
        | {"on": "input.people", "min": 1}                     | splitBill   | the people is at least 1                                   |
        | {"on": "output.discount", "max": 250}                | applyCoupon | the resulting discount is at most 2.50                     |
        | {"on": "input.unknown", "max": 300}                  | applyCoupon | input.unknown is at most 300                               |
        | {"on": "input.total", "min": 100}                    | splitBill   | the total is at least 1.00                                 |
        | {"on": "input.people", "ref": "input.total", "max": 0} | splitBill | the people is at most the total                            |
        | {"on": "input.cart.total", "ref": "input.percent", "min": -150, "max": 250} | applyCoupon | the cart's total before is at least the percent minus 1.50 and at most the percent plus 2.50 |
        | {"on": "input.percent", "ref": "input.cart.total", "min": 3, "max": -7} | applyCoupon | the percent is at least the cart's total before plus 3 and at most the cart's total before minus 7 |
        | {"on": "input.percent", "ref": "input.unknown", "min": 0} | applyCoupon | the percent is at least input.unknown                    |
        | {"on": "input.people", "ref": "input.total", "min": 1, "max": 180143985094819} | splitBill | the people is at least the total plus 1 and at most the total plus 180143985094819 |

    Scenario: an assumption with no min and no max
      When the assumption {"on": "input.percent"} about "applyCoupon" is read
      Then it reads "the percent is "

  @id:restate-call
  Rule: A rule tree is read back for the operation or function it names, looked for among the shape's operations and then among its functions; a tree that names neither reads 'The rule names an unknown operation "', the name, and '".'; otherwise the reading starts "For any call to " and the name as words, then, when the tree has assumptions, " where " and each assumption read back, joined by ", and "

    Scenario Outline: naming the call
      When the rule tree <tree> is read back
      Then it reads "<words>"

      Examples:
        | tree                                                                                                                  | words                                                                                                                 |
        | {"rule": "r", "operation": "applyCoupon", "assumes": []}                                                              | For any call to apply coupon, the rule's scenarios must pass.                                                         |
        | {"rule": "r", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 0}]}                             | For any call to apply coupon where the percent is at least 0, the rule's scenarios must pass.                         |
        | {"rule": "r", "operation": "applyCoupon", "assumes": [{"on": "input.percent", "min": 0}, {"on": "input.cart.total", "max": 500}]} | For any call to apply coupon where the percent is at least 0, and the cart's total before is at most 5.00, the rule's scenarios must pass. |
        | {"rule": "r", "operation": "kebabCase", "assumes": []}                                                                | For any call to kebab case, the rule's scenarios must pass.                                                           |
        | {"rule": "r", "operation": "nope", "assumes": [], "pattern": {"kind": "total"}}                                       | The rule names an unknown operation "nope".                                                                           |

  @id:restate-scenarios
  Rule: A rule tree with no pattern reads back as the call, then ", the rule's scenarios must pass."

    Scenario: a rule checked by its scenarios alone
      When the rule tree {"rule": "r", "operation": "splitBill", "assumes": []} is read back
      Then it reads "For any call to split bill, the rule's scenarios must pass."

  @id:restate-bounds
  Rule: A bounds pattern reads back as the call, ", ", the words of the field it is on, " is ", then "at least " and its min, when it has one, and "at most " and its max, when it has one, joined by " and ", and "."; a bound that is a value is written as an amount for the field the pattern is on, and a bound that is a reference as the words of the field it names, or its path when the signature has no field with that path

    Scenario Outline: reading bounds back
      When the rule tree {"rule": "r", "operation": "applyCoupon", "pattern": <pattern>, "assumes": []} is read back
      Then it reads "<words>"

      Examples:
        | pattern                                                                                               | words                                                                                         |
        | {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": 0}}                         | For any call to apply coupon, the total after is at least 0.00.                               |
        | {"kind": "bounds", "on": "output.total", "max": {"kind": "ref", "ref": "input.cart.total"}}            | For any call to apply coupon, the total after is at most the cart's total before.             |
        | {"kind": "bounds", "on": "output.total", "min": {"kind": "value", "value": -150}, "max": {"kind": "ref", "ref": "input.cart.total"}} | For any call to apply coupon, the total after is at least -1.50 and at most the cart's total before. |
        | {"kind": "bounds", "on": "input.percent", "max": {"kind": "value", "value": 100}}                      | For any call to apply coupon, the percent is at most 100.                                     |
        | {"kind": "bounds", "on": "output.total", "min": {"kind": "ref", "ref": "input.gone"}}                  | For any call to apply coupon, the total after is at least input.gone.                         |
        | {"kind": "bounds", "on": "output.gone", "min": {"kind": "value", "value": 250}}                        | For any call to apply coupon, output.gone is at least 250.                                    |

    Scenario: bounds read back after the assumptions
      When the rule tree {"rule": "r", "operation": "applyCoupon", "pattern": {"kind": "bounds", "on": "output.discount", "max": {"kind": "ref", "ref": "input.cart.total"}}, "assumes": [{"on": "input.percent", "min": 0, "max": 100}]} is read back
      Then it reads "For any call to apply coupon where the percent is at least 0 and at most 100, the resulting discount is at most the cart's total before."

  @id:restate-monotonic
  Rule: A monotonic pattern reads back as the call, ", a larger ", the words of the field it reads in without a "the " that starts them, " never gives a ", "smaller" when the direction is increasing and "larger" when it is decreasing, " ", the words of the field it is on without a "the " that starts them, and "."

    Scenario Outline: reading a monotonic pattern back
      When the rule tree {"rule": "r", "operation": "<operation>", "pattern": {"kind": "monotonic", "in": "<in>", "on": "<on>", "direction": "<direction>"}, "assumes": []} is read back
      Then it reads "<words>"

      Examples:
        | operation   | in               | on              | direction  | words                                                                           |
        | splitBill   | input.total      | output.share    | increasing | For any call to split bill, a larger total never gives a smaller resulting share. |
        | splitBill   | input.people     | output.share    | decreasing | For any call to split bill, a larger people never gives a larger resulting share. |
        | applyCoupon | input.cart.total | output.discount | increasing | For any call to apply coupon, a larger cart's total before never gives a smaller resulting discount. |
        | score       | input.hitCount   | output          | increasing | For any call to score, a larger hit count never gives a smaller result.         |
        | score       | input.gone       | output          | increasing | For any call to score, a larger input.gone never gives a smaller result.        |

  @id:restate-idempotent
  Rule: An idempotent pattern reads back as the call and then, for a function, ", calling it again on its result gives the same result.", and for an operation, ", doing it a second time changes nothing more."

    Scenario Outline: reading an idempotent pattern back
      When the rule tree {"rule": "r", "operation": "<operation>", "pattern": {"kind": "idempotent"}, "assumes": []} is read back
      Then it reads "<words>"

      Examples:
        | operation | words                                                                    |
        | kebabCase | For any call to kebab case, calling it again on its result gives the same result. |
        | suspend   | For any call to suspend, doing it a second time changes nothing more.    |

  @id:restate-conservation
  Rule: A conservation pattern reads back as the call, ", ", the words of the fields it goes to joined by " plus ", " equals ", the words of the fields it comes from joined by " plus ", and "."

    Scenario Outline: reading a conservation pattern back
      When the rule tree {"rule": "r", "operation": "splitBill", "pattern": {"kind": "conservation", "from": <from>, "to": <to>}, "assumes": []} is read back
      Then it reads "<words>"

      Examples:
        | from                        | to                                    | words                                                                                             |
        | ["input.total"]             | ["output.share", "output.remainder"]  | For any call to split bill, the resulting share plus the resulting remainder equals the total.    |
        | ["input.total", "input.people"] | ["output.share"]                  | For any call to split bill, the resulting share equals the total plus the people.                 |

  @id:restate-total
  Rule: A total pattern reads back as the call, then ", it returns a valid result and never fails."

    Scenario: reading a total pattern back
      When the rule tree {"rule": "r", "operation": "score", "pattern": {"kind": "total"}, "assumes": [{"on": "input.hitCount", "min": 0}]} is read back
      Then it reads "For any call to score where the hit count is at least 0, it returns a valid result and never fails."
