Feature: Check files
  Each rule that has a rule tree gets a property check, written by template from the tree: it says
  what inputs to make, what the output must look like, which property to test, which stored
  examples to replay first, and how to call the operation or function. A library also gets a calls
  file, through which its scenarios call its functions. These rules say how each is written. A line
  break is a line feed.

  Shapes, fields, types, ranges, assumptions, rule trees and rules are written as JSON. Unless a
  scenario says otherwise, the shape has the machines CartStatus and light; the entity Cart; the
  operations applyCoupon on Cart, splitBill on its own, and touch, on an entity the shape does not
  have; the functions keep, parse and ready; and the declared types Color, Report, Step, Memo and
  Nothing.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]},
        {"name":"light","states":["off","on"],"initial":"off","transitions":[],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total","status"],"output":[{"name":"discount","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [
        {"kind":"function","name":"keep","params":[{"name":"value","type":{"kind":"json"}},{"name":"times","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
        {"kind":"function","name":"parse","params":[{"name":"text","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}},"uses":[],"internal":false},
        {"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}
       ],
       "types": [
        {"kind":"enum","name":"Color","values":["red","blue"]},
        {"kind":"record","name":"Report","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":false},{"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"steps","type":{"kind":"list","of":{"kind":"named","name":"Step"}},"optional":false},{"name":"light","type":{"kind":"machine","machine":"light"},"optional":false}]},
        {"kind":"union","name":"Step","variants":[{"name":"add","fields":[{"name":"amount","type":{"kind":"scalar","scalar":"int"},"optional":false},{"name":"by","type":{"kind":"named","name":"Report"},"optional":true}]},{"name":"memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"record":"Memo"},{"name":"stop","fields":[]}]},
        {"kind":"record","name":"Memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"tag":"memo"},
        {"kind":"record","name":"Nothing","fields":[]}
       ]}
      """
    And these rules:
      """
      [
       {"id":"discount-never-negative","text":"A discount never makes the cart's total negative","assumes":["the cart total is zero or greater"],"pattern":"bounds","level":"proved","scenarios":[],"feature":"features/discounts.feature","location":{"file":"features/discounts.feature","line":5}},
       {"id":"keep-is-stable","text":"Keeping a value twice keeps the same value","assumes":[],"level":"standard","scenarios":[],"feature":"features/keep.feature","location":{"file":"features/keep.feature","line":3}}
      ]
      """

  @id:path-ref
  Rule: A path's reference is "[", the parts of the path between its dots, each quoted, separated by ", ", and "]"

    Scenario Outline: the reference of a path
      When the reference of the path "<path>" is written
      Then the reference is "<ref>"

      Examples:
        | path             | ref                        |
        | input.cart.total | ['input', 'cart', 'total'] |
        | total            | ['total']                  |
        |                  | ['']                       |
        | a..b             | ['a', '', 'b']             |
        | .x.              | ['', 'x', '']              |

  @id:property-spec
  Rule: The property a rule tree asks for is "{ kind: 'total' }" when it has no pattern; for bounds, "{ kind: 'bounds', on: ", the bounded path's reference, then ", min: " and the minimum when it has one, then ", max: " and the maximum when it has one, and " }", a bound being "{ value: ", its value in decimal, and " }", or "{ ref: ", the reference of the path it names, and " }"; for monotonic, "{ kind: 'monotonic', in: ", the reference of the path it varies, ", on: ", the reference of the path it watches, ", direction: '", its direction, and "' }"; for idempotent on a function, "{ kind: 'idempotent-function', param: ", the function's idempotent parameter quoted, and " }"; for idempotent on an operation, "{ kind: 'idempotent', entity: '", the parameter name of the entity it is on, or nothing when it is on none, "', changes: [", its changes quoted and separated by ", ", and "] }"; for conservation, "{ kind: 'conservation', from: [", the references of its from paths, "], to: [", the references of its to paths, each separated by ", ", and "] }"; and for total, "{ kind: 'total' }"

    Scenario: a bound by value and a bound by reference
      When the property of this rule tree is written for the operation "applyCoupon":
        """
        {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100},{"on":"input.percent","max":50}]}
        """
      Then the property is:
        """
        { kind: 'bounds', on: ['output', 'total'], min: { value: 0 }, max: { ref: ['input', 'cart', 'total'] } }
        """

    Scenario: a bound with only a maximum
      When the property of this rule tree is written for the operation "splitBill":
        """
        {"rule":"share-small","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"value","value":-3}},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'bounds', on: ['output', 'share'], max: { value: -3 } }
        """

    Scenario: a tree with no pattern
      When the property of this rule tree is written for the operation "applyCoupon":
        """
        {"rule":"percent-off","operation":"applyCoupon","assumes":[]}
        """
      Then the property is:
        """
        { kind: 'total' }
        """

    Scenario: monotonic
      When the property of this rule tree is written for the operation "applyCoupon":
        """
        {"rule":"more-off","operation":"applyCoupon","pattern":{"kind":"monotonic","in":"input.percent","on":"output.discount","direction":"increasing"},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'monotonic', in: ['input', 'percent'], on: ['output', 'discount'], direction: 'increasing' }
        """

    Scenario: idempotent, for an operation on an entity
      When the property of this rule tree is written for the operation "applyCoupon":
        """
        {"rule":"pay-once","operation":"applyCoupon","pattern":{"kind":"idempotent"},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'idempotent', entity: 'cart', changes: ['total', 'status'] }
        """

    Scenario: idempotent, for an operation on its own
      When the property of this rule tree is written for the operation "splitBill":
        """
        {"rule":"split-once","operation":"splitBill","pattern":{"kind":"idempotent"},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'idempotent', entity: '', changes: [] }
        """

    Scenario: idempotent, for a function
      When the property of this rule tree is written for the function "keep":
        """
        {"rule":"keep-is-stable","operation":"keep","pattern":{"kind":"idempotent"},"assumes":[{"on":"input.times","min":1}]}
        """
      Then the property is:
        """
        { kind: 'idempotent-function', param: 'times' }
        """

    Scenario: conservation
      When the property of this rule tree is written for the operation "splitBill":
        """
        {"rule":"money-kept","operation":"splitBill","pattern":{"kind":"conservation","from":["input.total"],"to":["output.share","output.rest"]},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'conservation', from: [['input', 'total']], to: [['output', 'share'], ['output', 'rest']] }
        """

    Scenario: total
      When the property of this rule tree is written for the function "keep":
        """
        {"rule":"always-answers","operation":"keep","pattern":{"kind":"total"},"assumes":[]}
        """
      Then the property is:
        """
        { kind: 'total' }
        """

  @id:check-header
  Rule: A check file's header is three lines: "// Generated by pickle from rule ", the rule's id between double quotes, then " (@pattern:", its pattern and ")" when it has one, then ". Do not edit: change the rule instead."; "// " and the rule's text; and "// Read back: " and the tree restated

    Scenario: the header of a rule with a pattern
      When the check header of the rule "discount-never-negative" is written with this rule tree:
        """
        {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100},{"on":"input.percent","max":50}]}
        """
      Then the lines are:
        """
        [
         "// Generated by pickle from rule \"discount-never-negative\" (@pattern:bounds). Do not edit: change the rule instead.",
         "// A discount never makes the cart's total negative",
         "// Read back: For any call to apply coupon where the cart's total before is at least 0.00, and the percent is at least 0 and at most 100, and the percent is at most 50, the total after is at least 0.00 and at most the cart's total before."
        ]
        """

    Scenario: the header of a rule with no pattern
      When the check header of the rule "keep-is-stable" is written with this rule tree:
        """
        {"rule":"keep-is-stable","operation":"keep","pattern":{"kind":"idempotent"},"assumes":[{"on":"input.times","min":1}]}
        """
      Then the lines are:
        """
        [
         "// Generated by pickle from rule \"keep-is-stable\". Do not edit: change the rule instead.",
         "// Keeping a value twice keeps the same value",
         "// Read back: For any call to keep where the times is at least 1, calling it again on its result gives the same result."
        ]
        """

  @id:examples-text
  Rule: A check's examples are written "[", then each example as a line break, four spaces, its canonical JSON and ",", then, when there are any, a line break and two spaces, and "]"

    Scenario: two examples
      When these examples are written for a check:
        """
        [{"percent":5,"cart":{"total":0,"status":"open","note":""}},{"z":[1,"two"],"a":null}]
        """
      Then the text is:
        """
        [
            {"cart":{"note":"","status":"open","total":0},"percent":5},
            {"a":null,"z":[1,"two"]},
          ]
        """

    Scenario: no examples
      When these examples are written for a check:
        """
        []
        """
      Then the text is:
        """
        []
        """

  @id:check-file
  Rule: An operation's check file is the check file's header; "import type { RuleCheck } from '@pickle/runtime';"; "import { ", its name, " } from '../../src/logic/", its name in kebab case, ".ts';"; "import type { ", its input type, ", ", its output type, then, when it refuses, ", " and its refusal type, " } from '../../src/types/index.ts';"; an empty line; "export const check: RuleCheck<", its input type, ", ", its result type, "> = {"; "  rule: " and the rule's id quoted; "  text: " and the rule's text quoted; "  operation: " and its name quoted; "  seed: " and the seed; "  runs: " and the runs; "  input: " and its input spec with the tree's assumptions, exactly as the input spec writes it; "  output: { kind: 'object', fields: {", a line break, for each of its output fields four spaces, its name, ": ", the spec of its type with no range and ",", separated by line breaks, a line break and "  } }"; "  property: " and the tree's property; "  examples: " and the examples; when it refuses, "  refuses: [", each of its reasons quoted, separated by ", ", and "]"; when the tree has an assumption with a ref, "  assumes: (input) => " and the conditions of the tree's assumptions that have a ref, in order, joined by " && "; "  call: " and its name; each of those from rule to call followed by ","; then "};" and an empty line; all joined by line breaks

    Scenario: the check file of a rule on an operation
      Given this rule tree:
        """
        {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100},{"on":"input.percent","max":50}]}
        """
      And these examples:
        """
        [{"percent":5,"cart":{"total":0,"status":"open","note":""}}]
        """
      When the check file of the rule "discount-never-negative" is written for the operation "applyCoupon" with the seed 42 and 300 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "discount-never-negative" (@pattern:bounds). Do not edit: change the rule instead.
        // A discount never makes the cart's total negative
        // Read back: For any call to apply coupon where the cart's total before is at least 0.00, and the percent is at least 0 and at most 100, and the percent is at most 50, the total after is at least 0.00 and at most the cart's total before.
        import type { RuleCheck } from '@pickle/runtime';
        import { applyCoupon } from '../../src/logic/apply-coupon.ts';
        import type { ApplyCouponInput, ApplyCouponOutput } from '../../src/types/index.ts';

        export const check: RuleCheck<ApplyCouponInput, ApplyCouponOutput> = {
          rule: 'discount-never-negative',
          text: 'A discount never makes the cart\'s total negative',
          operation: 'applyCoupon',
          seed: 42,
          runs: 300,
          input: { kind: 'object', fields: {
            cart: { kind: 'object', fields: {
              total: { kind: 'money', min: 0, max: 1000000000 },
              status: { kind: 'enum', values: ['open', 'paid'] },
              note: { kind: 'text' },
            } },
            percent: { kind: 'int', min: 0, max: 50 },
          } },
          output: { kind: 'object', fields: {
            total: { kind: 'money', min: -1000000000, max: 1000000000 },
            status: { kind: 'enum', values: ['open', 'paid'] },
            discount: { kind: 'money', min: -1000000000, max: 1000000000 },
          } },
          property: { kind: 'bounds', on: ['output', 'total'], min: { value: 0 }, max: { ref: ['input', 'cart', 'total'] } },
          examples: [
            {"cart":{"note":"","status":"open","total":0},"percent":5},
          ],
          call: applyCoupon,
        };
        """

    Scenario: an operation with no output fields and no examples
      Given this rule tree:
        """
        {"rule":"percent-off","operation":"touch","assumes":[]}
        """
      And these examples:
        """
        []
        """
      When the check file of the rule "keep-is-stable" is written for the operation "touch" with the seed -7 and 1 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to touch, the rule's scenarios must pass.
        import type { RuleCheck } from '@pickle/runtime';
        import { touch } from '../../src/logic/touch.ts';
        import type { TouchInput, TouchOutput } from '../../src/types/index.ts';

        export const check: RuleCheck<TouchInput, TouchOutput> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'touch',
          seed: -7,
          runs: 1,
          input: { kind: 'object', fields: {

          } },
          output: { kind: 'object', fields: {

          } },
          property: { kind: 'total' },
          examples: [],
          call: touch,
        };
        """

    Scenario: the check file of a rule on an operation that may refuse
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Account","fields":[{"name":"balance","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"redeem","on":"Account","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":["balance"],"output":[],"refuses":["notEnoughPoints","closed"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      And this rule tree:
        """
        {"rule":"keep-is-stable","operation":"redeem","assumes":[{"on":"input.cost","min":1}]}
        """
      And these examples:
        """
        []
        """
      When the check file of the rule "keep-is-stable" is written for the operation "redeem" with the seed 42 and 300 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to redeem where the cost is at least 1, the rule's scenarios must pass.
        import type { RuleCheck } from '@pickle/runtime';
        import { redeem } from '../../src/logic/redeem.ts';
        import type { RedeemInput, RedeemOutput, RedeemRefusal } from '../../src/types/index.ts';

        export const check: RuleCheck<RedeemInput, RedeemOutput | RedeemRefusal> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'redeem',
          seed: 42,
          runs: 300,
          input: { kind: 'object', fields: {
            account: { kind: 'object', fields: {
              balance: { kind: 'int', min: -1000000, max: 1000000 },
            } },
            cost: { kind: 'int', min: 1, max: 1000000 },
          } },
          output: { kind: 'object', fields: {
            balance: { kind: 'int', min: -1000000, max: 1000000 },
          } },
          property: { kind: 'total' },
          examples: [],
          refuses: ['notEnoughPoints', 'closed'],
          call: redeem,
        };
        """

    Scenario: the check file of a rule that bounds one input by another
      Given this rule tree:
        """
        {"rule":"keep-is-stable","operation":"splitBill","assumes":[{"on":"input.ways","min":1},{"on":"input.ways","ref":"input.total","max":0},{"on":"input.total","ref":"input.ways","min":-5,"max":5}]}
        """
      And these examples:
        """
        []
        """
      When the check file of the rule "keep-is-stable" is written for the operation "splitBill" with the seed 42 and 300 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to split bill where the ways is at least 1, and the ways is at most the total, and the total is at least the ways minus 0.05 and at most the ways plus 0.05, the rule's scenarios must pass.
        import type { RuleCheck } from '@pickle/runtime';
        import { splitBill } from '../../src/logic/split-bill.ts';
        import type { SplitBillInput, SplitBillOutput } from '../../src/types/index.ts';

        export const check: RuleCheck<SplitBillInput, SplitBillOutput> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'splitBill',
          seed: 42,
          runs: 300,
          input: { kind: 'object', fields: {
            total: { kind: 'money', min: -1000000000, max: 1000000000 },
            ways: { kind: 'int', min: 1, max: 1000000 },
          } },
          output: { kind: 'object', fields: {
            share: { kind: 'money', min: -1000000000, max: 1000000000 },
          } },
          property: { kind: 'total' },
          examples: [],
          assumes: (input) => input.ways <= input.total && input.total >= input.ways - 5 && input.total <= input.ways + 5,
          call: splitBill,
        };
        """

  @id:function-check-file
  Rule: A function's check file is the check file's header; "import type { RuleCheck } from '@pickle/runtime';"; "import { ", its name, " } from '../../src/logic/", its name in kebab case, ".ts';"; then "import type { ", the names its parameters' types and its output's type need from the types module, separated by ", ", and " } from '../../src/types/index.ts';" when they need any; "import { VALUE_TYPES } from '../value-types.ts';" when the shape declares types; an empty line; "export const check: RuleCheck<", its arguments' type, ", ", its output's type in TypeScript with no prefix, "> = {"; "  rule: " and the rule's id quoted; "  text: " and the rule's text quoted; "  operation: " and its name quoted; "  seed: " and the seed; "  runs: " and the runs; "  input: " and its parameters spec with the tree's assumptions, padded by two spaces; "  output: " and the spec of its output's type with no range; "  property: " and the tree's property; "  examples: " and the examples; "  types: VALUE_TYPES" when the shape declares types; when the tree has an assumption with a ref, "  assumes: (input) => " and the conditions of the tree's assumptions that have a ref, in order, joined by " && "; "  call: " and its call arrow; each of those from rule to call followed by ","; then "};" and an empty line; all joined by line breaks

    Scenario: the check file of a rule on a function, in a shape that declares types
      Given this rule tree:
        """
        {"rule":"keep-is-stable","operation":"keep","pattern":{"kind":"idempotent"},"assumes":[{"on":"input.times","min":1}]}
        """
      And these examples:
        """
        [{"value":1,"times":2}]
        """
      When the check file of the rule "keep-is-stable" is written for the function "keep" with the seed 42 and 300 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to keep where the times is at least 1, calling it again on its result gives the same result.
        import type { RuleCheck } from '@pickle/runtime';
        import { keep } from '../../src/logic/keep.ts';
        import type { Json } from '../../src/types/index.ts';
        import { VALUE_TYPES } from '../value-types.ts';

        export const check: RuleCheck<{ readonly value: Json; readonly times: number }, number> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'keep',
          seed: 42,
          runs: 300,
          input: { kind: 'object', fields: {
            value: { kind: 'json' },
            times: { kind: 'int', min: 1, max: 1000000 },
          } },
          output: { kind: 'int', min: -1000000, max: 1000000 },
          property: { kind: 'idempotent-function', param: 'times' },
          examples: [
            {"times":2,"value":1},
          ],
          types: VALUE_TYPES,
          call: (input) => keep(input.value, input.times),
        };
        """

    Scenario: a function whose types need nothing from the types module, in a shape that declares none
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}],"types":[]}
        """
      And this rule tree:
        """
        {"rule":"always-answers","operation":"ready","pattern":{"kind":"total"},"assumes":[]}
        """
      And these examples:
        """
        []
        """
      When the check file of the rule "keep-is-stable" is written for the function "ready" with the seed 0 and 10 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to ready, it returns a valid result and never fails.
        import type { RuleCheck } from '@pickle/runtime';
        import { ready } from '../../src/logic/ready.ts';

        export const check: RuleCheck<Readonly<Record<string, never>>, boolean> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'ready',
          seed: 0,
          runs: 10,
          input: { kind: 'object', fields: {} },
          output: { kind: 'bool' },
          property: { kind: 'total' },
          examples: [],
          call: () => ready(),
        };
        """

    Scenario: the check file of a rule on a function that bounds one parameter by another
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"clamp","params":[{"name":"low","type":{"kind":"scalar","scalar":"int"}},{"name":"high","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[]}
        """
      And this rule tree:
        """
        {"rule":"keep-is-stable","operation":"clamp","pattern":{"kind":"total"},"assumes":[{"on":"input.low","ref":"input.high","max":0}]}
        """
      And these examples:
        """
        []
        """
      When the check file of the rule "keep-is-stable" is written for the function "clamp" with the seed 0 and 10 runs
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from rule "keep-is-stable". Do not edit: change the rule instead.
        // Keeping a value twice keeps the same value
        // Read back: For any call to clamp where the low is at most the high, it returns a valid result and never fails.
        import type { RuleCheck } from '@pickle/runtime';
        import { clamp } from '../../src/logic/clamp.ts';

        export const check: RuleCheck<{ readonly low: number; readonly high: number }, number> = {
          rule: 'keep-is-stable',
          text: 'Keeping a value twice keeps the same value',
          operation: 'clamp',
          seed: 0,
          runs: 10,
          input: { kind: 'object', fields: {
            low: { kind: 'int', min: -1000000, max: 1000000 },
            high: { kind: 'int', min: -1000000, max: 1000000 },
          } },
          output: { kind: 'int', min: -1000000, max: 1000000 },
          property: { kind: 'total' },
          examples: [],
          assumes: (input) => input.low <= input.high,
          call: (input) => clamp(input.low, input.high),
        };
        """

  @id:workflow-lines
  Rule: A library's workflow lines are none when its shape declares no ports; otherwise they are, for each function that lists ports, in order, "const run_", its name, ": WorkflowCall<", its arguments' type, ", ", its output's type in TypeScript with no prefix, ", Ports> = {", then "  name: " and its name quoted, "  params: [", its parameters' names quoted and separated by ", ", and "]", "  ports: [", the ports it lists quoted and separated by ", ", and "]", "  input: " and its parameters spec with no assumptions, padded by two spaces, "  output: " and the spec of its output's type with no range, "  types: VALUE_TYPES" when the shape declares types, and "  run: " and its call arrow, each followed by ",", then "};" and an empty line; then "/** Every workflow of the library, as scenarios run them. */"; "export const workflows: readonly WorkflowCall[] = [", "run_" and each such function's name, separated by ", ", and "];"; an empty line; "/** Every port of the library, as scenarios fake them. */"; "export const ports: readonly PortSpec[] = ["; for each port, in order, "  { name: ", its name quoted and ", methods: [", then for each of its methods "    { name: ", its name quoted, ", params: [", its parameters' names quoted and separated by ", ", "]", then ", output: " and the spec of its output's type with no range when it has an output, then ", optional: ", true when it may answer nothing and false otherwise, and " },", then "  ] },"; and "];"

    Scenario: the workflow lines of a library with no ports
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}],"types":[]}
        """
      When the workflow lines are written
      Then there are no lines

    Scenario: the calls file of a library with workflows and ports
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"title","params":[{"name":"note","type":{"kind":"named","name":"Note"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false},{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"named","name":"Note"}},"uses":["title"],"internal":false,"ports":["files","clock"]},{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]}],"types":[{"kind":"record","name":"Note","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]}],"ports":[{"name":"files","methods":[{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"named","name":"Note"},"optional":true},{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false},{"name":"write","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}},{"name":"note","type":{"kind":"named","name":"Note"}}],"optional":false}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]}
        """
      When the calls file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { FunctionCall, PortSpec, WorkflowCall } from '@pickle/runtime';
        import type { Note, Ports } from '../src/types/index.ts';
        import { title } from '../src/logic/title.ts';
        import { index } from '../src/logic/index.ts';
        import { tick } from '../src/logic/tick.ts';
        import { VALUE_TYPES } from './value-types.ts';

        const call_title: FunctionCall<{ readonly note: Note }, string> = {
          name: 'title',
          params: ['note'],
          input: { kind: 'object', fields: {
            note: { kind: 'ref', name: 'Note' },
          } },
          output: { kind: 'text' },
          types: VALUE_TYPES,
          call: (input) => title(input.note),
        };

        /** Every function of the library, as scenarios call them. */
        export const calls: readonly FunctionCall[] = [call_title];

        const run_index: WorkflowCall<{ readonly dir: string }, readonly Note[], Ports> = {
          name: 'index',
          params: ['dir'],
          ports: ['files', 'clock'],
          input: { kind: 'object', fields: {
            dir: { kind: 'text' },
          } },
          output: { kind: 'list', of: { kind: 'ref', name: 'Note' } },
          types: VALUE_TYPES,
          run: (ports, input) => index(ports, input.dir),
        };

        const run_tick: WorkflowCall<Readonly<Record<string, never>>, number, Ports> = {
          name: 'tick',
          params: [],
          ports: ['clock'],
          input: { kind: 'object', fields: {} },
          output: { kind: 'int', min: -1000000, max: 1000000 },
          types: VALUE_TYPES,
          run: (ports) => tick(ports),
        };

        /** Every workflow of the library, as scenarios run them. */
        export const workflows: readonly WorkflowCall[] = [run_index, run_tick];

        /** Every port of the library, as scenarios fake them. */
        export const ports: readonly PortSpec[] = [
          { name: 'files', methods: [
            { name: 'read', params: ['path'], output: { kind: 'ref', name: 'Note' }, optional: true },
            { name: 'list', params: ['dir'], output: { kind: 'list', of: { kind: 'text' } }, optional: false },
            { name: 'write', params: ['path', 'note'], optional: false },
          ] },
          { name: 'clock', methods: [
            { name: 'now', params: [], output: { kind: 'int', min: -1000000, max: 1000000 }, optional: false },
          ] },
        ];
        """

  @id:calls-file
  Rule: A calls file is the header of a file generated from "the shape file"; "import type { FunctionCall, PortSpec, WorkflowCall } from '@pickle/runtime';" when the shape declares ports, or else "import type { FunctionCall } from '@pickle/runtime';"; "import type { ", the names the types of all the functions' parameters and outputs need from the types module, with "Ports" among them when the shape declares ports, sorted in order of their UTF-16 code units and separated by ", ", and " } from '../src/types/index.ts';" when there are any; for each function, "import { ", its name, " } from '../src/logic/", its name in kebab case, and ".ts';"; "import { VALUE_TYPES } from './value-types.ts';" when the shape declares types; an empty line; for each function that lists no ports, "const call_", its name, ": FunctionCall<", its arguments' type, ", ", its output's type in TypeScript with no prefix, "> = {", then "  name: " and its name quoted, "  params: [", its parameters' names quoted and separated by ", ", and "]", "  input: " and its parameters spec with no assumptions, padded by two spaces, "  output: " and the spec of its output's type with no range, "  types: VALUE_TYPES" when the shape declares types, and "  call: " and its call arrow, each followed by ",", then "};" and an empty line; "/** Every function of the library, as scenarios call them. */"; "export const calls: readonly FunctionCall[] = [", "call_" and the name of each function that lists no ports, separated by ", ", and "];"; then, when the shape declares ports, an empty line and its workflow lines; and an empty line; all joined by line breaks

    Scenario: the calls file of a shape that declares types
      When the calls file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { FunctionCall } from '@pickle/runtime';
        import type { Json, Report, Result } from '../src/types/index.ts';
        import { keep } from '../src/logic/keep.ts';
        import { parse } from '../src/logic/parse.ts';
        import { ready } from '../src/logic/ready.ts';
        import { VALUE_TYPES } from './value-types.ts';

        const call_keep: FunctionCall<{ readonly value: Json; readonly times: number }, number> = {
          name: 'keep',
          params: ['value', 'times'],
          input: { kind: 'object', fields: {
            value: { kind: 'json' },
            times: { kind: 'int', min: -1000000, max: 1000000 },
          } },
          output: { kind: 'int', min: -1000000, max: 1000000 },
          types: VALUE_TYPES,
          call: (input) => keep(input.value, input.times),
        };

        const call_parse: FunctionCall<{ readonly text: string }, Result<Report, readonly string[]>> = {
          name: 'parse',
          params: ['text'],
          input: { kind: 'object', fields: {
            text: { kind: 'text' },
          } },
          output: { kind: 'result', value: { kind: 'ref', name: 'Report' }, error: { kind: 'list', of: { kind: 'text' } } },
          types: VALUE_TYPES,
          call: (input) => parse(input.text),
        };

        const call_ready: FunctionCall<Readonly<Record<string, never>>, boolean> = {
          name: 'ready',
          params: [],
          input: { kind: 'object', fields: {} },
          output: { kind: 'bool' },
          types: VALUE_TYPES,
          call: () => ready(),
        };

        /** Every function of the library, as scenarios call them. */
        export const calls: readonly FunctionCall[] = [call_keep, call_parse, call_ready];
        """

    Scenario: the calls file of a shape with one function and no declared types
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}],"types":[]}
        """
      When the calls file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { FunctionCall } from '@pickle/runtime';
        import { ready } from '../src/logic/ready.ts';

        const call_ready: FunctionCall<Readonly<Record<string, never>>, boolean> = {
          name: 'ready',
          params: [],
          input: { kind: 'object', fields: {} },
          output: { kind: 'bool' },
          call: () => ready(),
        };

        /** Every function of the library, as scenarios call them. */
        export const calls: readonly FunctionCall[] = [call_ready];
        """
