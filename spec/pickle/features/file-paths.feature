Feature: App file paths
  A generated app is a folder of files. These rules say where each file goes in the folder, the
  seed each property check runs with, and the body an operation or a function has until the model
  writes one.

  @id:file-path
  Rule: A file's path in the app folder is, by its kind: types, "src/types/index.ts"; declared-type, "src/types/declared/", its name in kebab case and ".ts"; logic, "src/logic/", its name in kebab case and ".ts"; index, "src/index.ts"; calls, "test/calls.ts"; value-types, "test/value-types.ts"; codec, "src/http/codec.ts"; entity-routes, "src/http/", its entity in kebab case and ".ts"; operation-routes, "src/http/operations.ts"; jobs, "src/http/jobs.ts"; routes, "src/http/routes.ts"; schema, "src/schema.ts"; main, "src/main.ts"; command, "src/command.ts"; check, "test/checks/", its rule and ".check.ts"; steps, "test/steps/", its feature's slug and ".steps.ts"; feature, "features/" and its file, less one leading "features/"; contract-json, "contract.json"; contract-md, "contract.md"; tsconfig, "tsconfig.json"; architecture, "architecture.json"; client, "src/client/index.ts"; page, "src/ui/index.html"; screens, "src/ui/main.ts"; and screens-contract, "src/ui/contract.ts"

    Scenario Outline: the path of a file of a kind with nothing more to it
      When the path of the "<kind>" file is written
      Then the path is "<path>"

      Examples:
        | kind             | path                   |
        | types            | src/types/index.ts     |
        | index            | src/index.ts           |
        | calls            | test/calls.ts          |
        | value-types      | test/value-types.ts    |
        | codec            | src/http/codec.ts      |
        | operation-routes | src/http/operations.ts |
        | jobs             | src/http/jobs.ts       |
        | routes           | src/http/routes.ts     |
        | schema           | src/schema.ts          |
        | main             | src/main.ts            |
        | command          | src/command.ts         |
        | contract-json    | contract.json          |
        | contract-md      | contract.md            |
        | tsconfig         | tsconfig.json          |
        | architecture     | architecture.json      |
        | client           | src/client/index.ts    |
        | page             | src/ui/index.html      |
        | screens          | src/ui/main.ts         |
        | screens-contract | src/ui/contract.ts     |

    Scenario Outline: the path of a file of a kind with a name, an entity, a rule, a feature or a file
      When the path of the "<kind>" file with <field> "<value>" is written
      Then the path is "<path>"

      Examples:
        | kind          | field   | value                           | path                                         |
        | declared-type | name    | HTTPServer                      | src/types/declared/http-server.ts            |
        | declared-type | name    | Report                          | src/types/declared/report.ts                 |
        | logic         | name    | applyCoupon                     | src/logic/apply-coupon.ts                    |
        | logic         | name    | kebabCase                       | src/logic/kebab-case.ts                      |
        | entity-routes | entity  | LineItem                        | src/http/line-item.ts                        |
        | entity-routes | entity  | Cart                            | src/http/cart.ts                             |
        | check         | rule    | discount-never-negative         | test/checks/discount-never-negative.check.ts |
        | steps         | feature | features/cart/discounts.feature | test/steps/cart-discounts.steps.ts           |
        | steps         | feature | features/names.feature          | test/steps/names.steps.ts                    |
        | feature       | file    | features/cart/discounts.feature | features/cart/discounts.feature              |
        | feature       | file    | extra/notes.feature             | features/extra/notes.feature                 |
        | feature       | file    | features/features/x.feature     | features/features/x.feature                  |

  @id:seed-of
  Rule: A rule's seed is the 32-bit FNV-1a hash of its id: the hash starts at 2166136261; for each UTF-16 code unit of the id in order, the hash becomes the exclusive or of the hash and the code unit, then that times 16777619, keeping its low 32 bits; the seed is the hash read as an unsigned 32-bit integer

    Scenario Outline: the seed of a rule
      When the seed of the rule "<rule>" is written
      Then the seed is <seed>

      Examples:
        | rule                                 | seed       |
        |                                      | 2166136261 |
        | a                                    | 3826002220 |
        | kebab-is-stable                      | 504229155  |
        | discount-never-negative              | 679987063  |
        | é                                    | 1812687940 |
        | 🙂                                   | 2368824094 |
        | a-rule-whose-id-has-many-words-in-it | 2184392099 |

  @id:missing-body
  Rule: The body of an operation or a function that the model has not written yet is "throw new Error('not generated yet');"

    Scenario: the missing body
      When the missing body is written
      Then the body is "throw new Error('not generated yet');"
