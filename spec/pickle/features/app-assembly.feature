Feature: App assembly
  A generated app is made of parts. These rules say which check files and feature files an app has,
  its project files, and how the parts make the whole app. The first scenario, before the rules,
  checks the whole app, so its steps may call any of the library's functions.

  Shapes, features and rule trees are written as JSON. Unless a scenario says otherwise, the shape
  has the machine CartStatus; the entities Cart and LineItem; the operation applyCoupon on Cart; the
  functions kebabCase, of text, and title, of a Report; and the declared record Report. The features
  are names.feature, with two rules about kebabCase and a scenario outside its rules; reports.feature,
  with a rule about title; and cart/discounts.feature, with a rule about applyCoupon, a rule with no
  tree, a rule about an operation the shape does not have, and a rule about kebabCase. One more rule
  tree names title for a rule no feature has. Unless a scenario says otherwise, the app is the library "names" at version
  "1.0.0", with 50 property runs, and there are no bodies, step definitions or stored examples.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"},
        {"name":"LineItem","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"}
       ],
       "functions": [
        {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false},
        {"kind":"function","name":"title","params":[{"name":"report","type":{"kind":"named","name":"Report"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false}
       ],
       "types": [
        {"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]}
       ]}
      """
    And these features:
      """
      [
       {"file":"features/names.feature","name":"Names","source":"Feature: Names\n\n  @id:kebab-is-stable @prove\n  Rule: Kebab case is stable\n\n  @id:kebab-is-lower\n  Rule: Kebab case is lower case\n\n  Scenario: a loose scenario\n","rules":[{"id":"kebab-is-stable","text":"Kebab case is stable","assumes":[],"level":"proved","scenarios":[],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},{"id":"kebab-is-lower","text":"Kebab case is lower case","assumes":[],"level":"standard","scenarios":[],"feature":"features/names.feature","location":{"file":"features/names.feature","line":7}}],"scenarios":[{"name":"a loose scenario","line":9,"steps":[],"examples":[]}],"background":[]},
       {"file":"features/reports.feature","name":"Reports","source":"Feature: Reports\n\n  @id:title-is-kept @prove\n  Rule: A title is kept\n","rules":[{"id":"title-is-kept","text":"A title is kept","assumes":[],"level":"standard","scenarios":[],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}}],"scenarios":[],"background":[]},
       {"file":"features/cart/discounts.feature","name":"Discounts","source":"Feature: Discounts\n\n  @id:discount-never-negative @prove\n  Rule: A discount never makes the total negative\n\n  @id:untreed @prove\n  Rule: A rule with no tree\n\n  @id:ghostly @prove\n  Rule: A rule about an operation the shape does not have\n\n  @id:kebab-in-cart\n  Rule: Kebab case in a cart\n","rules":[{"id":"discount-never-negative","text":"A discount never makes the total negative","assumes":[],"level":"proved","scenarios":[],"feature":"features/cart/discounts.feature","location":{"file":"features/cart/discounts.feature","line":4}},{"id":"untreed","text":"A rule with no tree","assumes":[],"level":"proved","scenarios":[],"feature":"features/cart/discounts.feature","location":{"file":"features/cart/discounts.feature","line":7}},{"id":"ghostly","text":"A rule about an operation the shape does not have","assumes":[],"level":"proved","scenarios":[],"feature":"features/cart/discounts.feature","location":{"file":"features/cart/discounts.feature","line":10}},{"id":"kebab-in-cart","text":"Kebab case in a cart","assumes":[],"level":"standard","scenarios":[],"feature":"features/cart/discounts.feature","location":{"file":"features/cart/discounts.feature","line":13}}],"scenarios":[],"background":[]}
      ]
      """
    And these rule trees:
      """
      [
       {"rule":"kebab-is-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]},
       {"rule":"kebab-is-lower","operation":"kebabCase","assumes":[]},
       {"rule":"title-is-kept","operation":"title","assumes":[]},
       {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"total"},"assumes":[{"on":"input.percent","min":0,"max":100}]},
       {"rule":"ghostly","operation":"ghost","assumes":[]},
       {"rule":"kebab-in-cart","operation":"kebabCase","assumes":[]},
       {"rule":"orphan","operation":"title","assumes":[]}
      ]
      """
    And the app is the library "names" at version "1.0.0", with 50 property runs
    And no bodies, step definitions or stored examples

  @id:check-files
  Rule: An app's check files are, for each rule of every feature in order whose rule tree names one of the shape's callables that is not a workflow, a file at the check path of the rule's id: for a function, its function check file, and for an operation, its check file, each of the rule, its tree as checked among the app's rule trees against the shape, the shape, the first of the shape's callables with the name its tree names, its settings and its stored examples; its settings are the rule's seed and the app's property runs; its stored examples are those of the first stored examples for its id, or none; a rule's tree is the first rule tree with its id; a template writes each

    Scenario: the check files of an app with no stored examples
      When its check files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | test/checks/kebab-is-stable.check.ts         | template |
        | test/checks/kebab-is-lower.check.ts          | template |
        | test/checks/title-is-kept.check.ts           | template |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/kebab-in-cart.check.ts           | template |
      And the file "test/checks/kebab-is-stable.check.ts" is the function check file of the rule "kebab-is-stable" with its tree, the function "kebabCase", seed 504229155, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/kebab-is-lower.check.ts" is the function check file of the rule "kebab-is-lower" with its tree, the function "kebabCase", seed 2396899173, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/title-is-kept.check.ts" is the function check file of the rule "title-is-kept" with its tree, the function "title", seed 4112969067, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/discount-never-negative.check.ts" is the check file of the rule "discount-never-negative" with its tree, the operation "applyCoupon", seed 679987063, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/kebab-in-cart.check.ts" is the function check file of the rule "kebab-in-cart" with its tree, the function "kebabCase", seed 2830938467, 50 runs and these examples:
        """
        []
        """

    Scenario: a check replays the first stored examples of its rule, and runs as often as the app says
      Given the app is the library "names" at version "1.0.0", with 7 property runs
      And these stored examples:
        """
        [
         {"rule":"kebab-is-stable","examples":[{"name":"A"}]},
         {"rule":"discount-never-negative","examples":[{"percent":5}]},
         {"rule":"kebab-is-stable","examples":[{"name":"B"}]},
         {"rule":"nobody","examples":[1]}
        ]
        """
      When its check files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | test/checks/kebab-is-stable.check.ts         | template |
        | test/checks/kebab-is-lower.check.ts          | template |
        | test/checks/title-is-kept.check.ts           | template |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/kebab-in-cart.check.ts           | template |
      And the file "test/checks/kebab-is-stable.check.ts" is the function check file of the rule "kebab-is-stable" with its tree, the function "kebabCase", seed 504229155, 7 runs and these examples:
        """
        [
         {"name":"A"}
        ]
        """
      And the file "test/checks/kebab-is-lower.check.ts" is the function check file of the rule "kebab-is-lower" with its tree, the function "kebabCase", seed 2396899173, 7 runs and these examples:
        """
        []
        """
      And the file "test/checks/title-is-kept.check.ts" is the function check file of the rule "title-is-kept" with its tree, the function "title", seed 4112969067, 7 runs and these examples:
        """
        []
        """
      And the file "test/checks/discount-never-negative.check.ts" is the check file of the rule "discount-never-negative" with its tree, the operation "applyCoupon", seed 679987063, 7 runs and these examples:
        """
        [
         {"percent":5}
        ]
        """
      And the file "test/checks/kebab-in-cart.check.ts" is the function check file of the rule "kebab-in-cart" with its tree, the function "kebabCase", seed 2830938467, 7 runs and these examples:
        """
        []
        """

    Scenario: only the first tree of a rule counts
      Given a tree for the rule "kebab-in-cart" naming "ghost" comes before the others
      And a tree for the rule "untreed" naming "title" comes after the others
      When its check files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | test/checks/kebab-is-stable.check.ts         | template |
        | test/checks/kebab-is-lower.check.ts          | template |
        | test/checks/title-is-kept.check.ts           | template |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/untreed.check.ts                 | template |
      And the file "test/checks/kebab-is-stable.check.ts" is the function check file of the rule "kebab-is-stable" with its tree, the function "kebabCase", seed 504229155, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/kebab-is-lower.check.ts" is the function check file of the rule "kebab-is-lower" with its tree, the function "kebabCase", seed 2396899173, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/title-is-kept.check.ts" is the function check file of the rule "title-is-kept" with its tree, the function "title", seed 4112969067, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/discount-never-negative.check.ts" is the check file of the rule "discount-never-negative" with its tree, the operation "applyCoupon", seed 679987063, 50 runs and these examples:
        """
        []
        """
      And the file "test/checks/untreed.check.ts" is the function check file of the rule "untreed" with its tree, the function "title", seed 2424140182, 50 runs and these examples:
        """
        []
        """

    Scenario: a rule about an operation is checked on the assumptions of every rule about it
      Given these rule trees:
        """
        [
         {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"total"},"assumes":[]},
         {"rule":"untreed","operation":"applyCoupon","assumes":[{"on":"input.percent","min":0,"max":100}]}
        ]
        """
      When its check files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/untreed.check.ts                 | template |
      And the file "test/checks/discount-never-negative.check.ts" is the check file of the rule "discount-never-negative" with the tree {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"total"},"assumes":[{"on":"input.percent","min":0,"max":100}]}, the operation "applyCoupon", seed 679987063, 50 runs and these examples:
        """
        []
        """

    Scenario: a rule about a workflow has no check file, since its scenarios check it
      Given this shape:
        """
        {"machines": [
          {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}
         ],
         "entities": [
          {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"},
          {"name":"LineItem","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
         ],
         "operations": [
          {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"}
         ],
         "functions": [
          {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false},
          {"kind":"function","name":"title","params":[{"name":"report","type":{"kind":"named","name":"Report"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false,"ports":["files"]}
         ],
         "types": [
          {"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]}
         ],
         "ports": [
          {"name":"files","methods":[{"name":"read","params":[],"output":{"kind":"scalar","scalar":"text"},"optional":false}]}
         ]}
        """
      When its check files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | test/checks/kebab-is-stable.check.ts         | template |
        | test/checks/kebab-is-lower.check.ts          | template |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/kebab-in-cart.check.ts           | template |

  @id:feature-files
  Rule: An app's feature files are, for each feature in order, its copy for Leadline at the feature path of its file, with its proved rules, written by a template; then, when there are step definitions for its file, the source of the first of them at the steps path of its file, written by the model; a feature's proved rules are, for each of its rules in order whose level is proved and whose rule tree names one of the shape's callables, the rule's line and the name its tree names; a rule's tree is the first rule tree with its id

    Scenario: the feature files before the model writes any steps
      When its feature files are written
      Then the files are, by path and origin:
        | path                            | origin   |
        | features/names.feature          | template |
        | features/reports.feature        | template |
        | features/cart/discounts.feature | template |
      And the file "features/names.feature" is the copy for Leadline of the feature "features/names.feature" with these proved rules:
        """
        [
         {"line":4,"operation":"kebabCase"}
        ]
        """
      And the file "features/reports.feature" is the copy for Leadline of the feature "features/reports.feature" with these proved rules:
        """
        []
        """
      And the file "features/cart/discounts.feature" is the copy for Leadline of the feature "features/cart/discounts.feature" with these proved rules:
        """
        [
         {"line":4,"operation":"applyCoupon"}
        ]
        """

    Scenario: the first step definitions of a feature are its steps
      Given these step definitions:
        """
        [
         {"feature":"features/names.feature","source":"export const steps = [];"},
         {"feature":"features/cart/discounts.feature","source":"export const steps = [1];"},
         {"feature":"features/names.feature","source":"export const steps = [2];"},
         {"feature":"features/ghost.feature","source":"export const steps = [3];"}
        ]
        """
      When its feature files are written
      Then the files are, by path and origin:
        | path                               | origin   |
        | features/names.feature             | template |
        | test/steps/names.steps.ts          | model    |
        | features/reports.feature           | template |
        | features/cart/discounts.feature    | template |
        | test/steps/cart-discounts.steps.ts | model    |
      And the file "features/names.feature" is the copy for Leadline of the feature "features/names.feature" with these proved rules:
        """
        [
         {"line":4,"operation":"kebabCase"}
        ]
        """
      And the file "test/steps/names.steps.ts" is "export const steps = [];"
      And the file "features/reports.feature" is the copy for Leadline of the feature "features/reports.feature" with these proved rules:
        """
        []
        """
      And the file "features/cart/discounts.feature" is the copy for Leadline of the feature "features/cart/discounts.feature" with these proved rules:
        """
        [
         {"line":4,"operation":"applyCoupon"}
        ]
        """
      And the file "test/steps/cart-discounts.steps.ts" is "export const steps = [1];"

  @id:project-files
  Rule: An app's project files are the same four files for a library and a service, which differ only in what three of them hold, and then, for a service with a client, a fifth: its contract as pretty JSON at the contract-json path, which is the library contract of its name and shape for a library, and the service contract of its name and shape for a service; its contract in words at the contract-md path; the compiler settings file of its kind at the tsconfig path; the module boundaries file at the architecture path, which is that of a library for a library, and that of a service for a service, with a client when the client contract of its name and shape has calls; and, for a service with a client, the client file of that client contract at the client path; a template writes each

    Scenario: the project files of a library
      When its project files are written
      Then the files are, by path and origin:
        | path              | origin   |
        | contract.json     | template |
        | contract.md       | template |
        | tsconfig.json     | template |
        | architecture.json | template |
      And the file "contract.json" is the library contract of "names" as pretty JSON
      And the file "contract.md" is the library contract in words of "names"
      And the file "tsconfig.json" is the compiler settings file of a library
      And the file "architecture.json" is the module boundaries file of a library

    Scenario: the project files of a service
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      When its project files are written
      Then the files are, by path and origin:
        | path                | origin   |
        | contract.json       | template |
        | contract.md         | template |
        | tsconfig.json       | template |
        | architecture.json   | template |
        | src/client/index.ts | template |
      And the file "contract.json" is the service contract of "shop" as pretty JSON
      And the file "contract.md" is the service contract in words of "shop"
      And the file "tsconfig.json" is the compiler settings file of a service
      And the file "architecture.json" is the module boundaries file of a service with a client
      And the file "src/client/index.ts" is the client file of the client contract of "shop"

    Scenario: the project files of a service with no calls, which has no client
      Given the app is the service "tick" at version "1.0.0", with 50 property runs
      And the shape has no entities and no operations
      When its project files are written
      Then the files are, by path and origin:
        | path              | origin   |
        | contract.json     | template |
        | contract.md       | template |
        | tsconfig.json     | template |
        | architecture.json | template |
      And the file "architecture.json" is the module boundaries file of a service with no client

  @id:generate-app
  Rule: An app's files are its type files, logic files, surface files, test data files, check files, feature files and project files, in that order, then sorted by path, comparing UTF-16 code units, files with the same path keeping their order

    Scenario: the files of a library
      Given these bodies:
        """
        [
         {"name":"kebabCase","body":"return name;"}
        ]
        """
      And these step definitions:
        """
        [
         {"feature":"features/names.feature","source":"export const steps = [];"}
        ]
        """
      And these stored examples:
        """
        [
         {"rule":"kebab-is-stable","examples":[{"name":"A"}]}
        ]
        """
      When the app's files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | architecture.json                            | template |
        | contract.json                                | template |
        | contract.md                                  | template |
        | features/cart/discounts.feature              | template |
        | features/names.feature                       | template |
        | features/reports.feature                     | template |
        | src/index.ts                                 | template |
        | src/logic/apply-coupon.ts                    | template |
        | src/logic/kebab-case.ts                      | model    |
        | src/logic/title.ts                           | template |
        | src/types/declared/report.ts                 | template |
        | src/types/index.ts                           | template |
        | test/calls.ts                                | template |
        | test/checks/discount-never-negative.check.ts | template |
        | test/checks/kebab-in-cart.check.ts           | template |
        | test/checks/kebab-is-lower.check.ts          | template |
        | test/checks/kebab-is-stable.check.ts         | template |
        | test/checks/title-is-kept.check.ts           | template |
        | test/steps/names.steps.ts                    | model    |
        | test/value-types.ts                          | template |
        | tsconfig.json                                | template |
      And the files are its type, logic, surface, test data, check, feature and project files, in that order, sorted by path

    Scenario: the files of a service
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the shape has no functions
      And the shape has no declared types
      And these bodies:
        """
        [
         {"name":"applyCoupon","body":"return {};"}
        ]
        """
      When the app's files are written
      Then the files are, by path and origin:
        | path                                         | origin   |
        | architecture.json                            | template |
        | contract.json                                | template |
        | contract.md                                  | template |
        | features/cart/discounts.feature              | template |
        | features/names.feature                       | template |
        | features/reports.feature                     | template |
        | src/client/index.ts                          | template |
        | src/http/cart.ts                             | template |
        | src/http/codec.ts                            | template |
        | src/http/jobs.ts                             | template |
        | src/http/line-item.ts                        | template |
        | src/http/operations.ts                       | template |
        | src/http/routes.ts                           | template |
        | src/logic/apply-coupon.ts                    | model    |
        | src/main.ts                                  | template |
        | src/schema.ts                                | template |
        | src/types/index.ts                           | template |
        | src/ui/contract.ts                           | template |
        | src/ui/index.html                            | template |
        | src/ui/main.ts                               | template |
        | test/checks/discount-never-negative.check.ts | template |
        | tsconfig.json                                | template |
      And the files are its type, logic, surface, test data, check, feature and project files, in that order, sorted by path

    Scenario: two features with the same file keep their order
      Given these features:
        """
        [
         {"file":"features/same.feature","name":"First","source":"Feature: First\n","rules":[],"scenarios":[],"background":[]},
         {"file":"features/same.feature","name":"Second","source":"Feature: Second\n","rules":[],"scenarios":[],"background":[]}
        ]
        """
      When the app's files are written
      Then the files are, by path and origin:
        | path                         | origin   |
        | architecture.json            | template |
        | contract.json                | template |
        | contract.md                  | template |
        | features/same.feature        | template |
        | features/same.feature        | template |
        | src/index.ts                 | template |
        | src/logic/apply-coupon.ts    | template |
        | src/logic/kebab-case.ts      | template |
        | src/logic/title.ts           | template |
        | src/types/declared/report.ts | template |
        | src/types/index.ts           | template |
        | test/calls.ts                | template |
        | test/value-types.ts          | template |
        | tsconfig.json                | template |
      And the files are its type, logic, surface, test data, check, feature and project files, in that order, sorted by path

    Scenario: an app whose features have different files never writes a path twice
      Given these bodies:
        """
        [
         {"name":"kebabCase","body":"return name;"}
        ]
        """
      And these step definitions:
        """
        [
         {"feature":"features/names.feature","source":"export const steps = [];"}
        ]
        """
      When the app's files are written
      Then no two files have the same path
