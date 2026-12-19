Feature: App parts
  A generated app is made of parts: its route files, type files, logic files, surface files and
  test data files, among others. These rules say which files each part has, where each goes, what
  each holds, and who wrote it: a template, or the model. The first scenario, before the rules,
  checks the parts together, so its steps may call any of the library's functions.

  Shapes, features and rule trees are written as JSON. Unless a scenario says otherwise, the shape
  has the machine CartStatus; the entities Cart and LineItem; the operation applyCoupon on Cart; the
  functions kebabCase, of text, and title, of a Report; and the declared record Report. The features
  are names.feature, with two rules about kebabCase and a scenario outside its rules; reports.feature,
  with a rule about title; and cart/discounts.feature, with a rule about applyCoupon, a rule with no
  tree, a rule about an operation the shape does not have, and a rule about kebabCase. One more rule
  tree names title for a rule no feature has. Unless a scenario says otherwise, the app is the library "names" at version
  "1.0.0", with 50 property runs, there are no bodies, step definitions or stored examples, and the app has no command line.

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

  @id:route-files
  Rule: A service's route files are, for each entity in order, the routes file of the entity at the entity-routes path of its name; then the operations file at the operation-routes path; then the jobs file at the jobs path; then the routes file at the routes path; a template writes each

    Scenario: the route files of a service with two entities
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      When its route files are written
      Then the files are, by path and origin:
        | path                   | origin   |
        | src/http/cart.ts       | template |
        | src/http/line-item.ts  | template |
        | src/http/operations.ts | template |
        | src/http/jobs.ts       | template |
        | src/http/routes.ts     | template |
      And the file "src/http/cart.ts" is the routes file of the entity "Cart"
      And the file "src/http/line-item.ts" is the routes file of the entity "LineItem"
      And the file "src/http/operations.ts" is the operations file
      And the file "src/http/jobs.ts" is the jobs file
      And the file "src/http/routes.ts" is the routes file

    Scenario: a service with no entities still has its operations and routes files
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the shape has no entities
      When its route files are written
      Then the files are, by path and origin:
        | path                   | origin   |
        | src/http/operations.ts | template |
        | src/http/jobs.ts       | template |
        | src/http/routes.ts     | template |
      And the file "src/http/operations.ts" is the operations file
      And the file "src/http/jobs.ts" is the jobs file
      And the file "src/http/routes.ts" is the routes file

  @id:type-files
  Rule: An app's type files are, for a service, or for a library that needs a types module, the types module at the types path and then, for each declared type in order, its declared type file at the declared-type path of its name; a library that needs no types module has none; a template writes each

    Scenario: a library that needs a types module
      When its type files are written
      Then the files are, by path and origin:
        | path                         | origin   |
        | src/types/index.ts           | template |
        | src/types/declared/report.ts | template |
      And the file "src/types/index.ts" is the types module
      And the file "src/types/declared/report.ts" is the declared type file of "Report"

    Scenario: a library that needs no types module has no type files
      Given the shape has no machines
      And the shape has no declared types
      And the shape's only function is "kebabCase"
      When its type files are written
      Then there are no files

    Scenario: a service always has a types module
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the shape has no machines
      And the shape has no declared types
      When its type files are written
      Then the files are, by path and origin:
        | path               | origin   |
        | src/types/index.ts | template |
      And the file "src/types/index.ts" is the types module

  @id:logic-files
  Rule: An app's logic files are, for each callable of its shape in order, operations first, a file at the logic path of its name: for a function, its function file, and for an operation, its logic file, each of the callable, its rules and its body; its body is that of the first body with its name, and the model wrote the file; a callable with no body has the missing body, and a template wrote the file

    Scenario: logic files before the model writes any body
      When its logic files are written
      Then the files are, by path and origin:
        | path                      | origin   |
        | src/logic/apply-coupon.ts | template |
        | src/logic/kebab-case.ts   | template |
        | src/logic/title.ts        | template |
      And the file "src/logic/apply-coupon.ts" is the logic file of "applyCoupon" with its rules and the missing body
      And the file "src/logic/kebab-case.ts" is the function file of "kebabCase" with its rules and the missing body
      And the file "src/logic/title.ts" is the function file of "title" with its rules and the missing body

    Scenario: the first body of a callable is its body
      Given these bodies:
        """
        [
         {"name":"kebabCase","body":"return name;"},
         {"name":"applyCoupon","body":"return {};"},
         {"name":"kebabCase","body":"return '';"},
         {"name":"ghost","body":"return 1;"}
        ]
        """
      When its logic files are written
      Then the files are, by path and origin:
        | path                      | origin   |
        | src/logic/apply-coupon.ts | model    |
        | src/logic/kebab-case.ts   | model    |
        | src/logic/title.ts        | template |
      And the file "src/logic/apply-coupon.ts" is the logic file of "applyCoupon" with its rules and the body "return {};"
      And the file "src/logic/kebab-case.ts" is the function file of "kebabCase" with its rules and the body "return name;"
      And the file "src/logic/title.ts" is the function file of "title" with its rules and the missing body

  @id:surface-files
  Rule: A library's surface files are its index file, with a types module when it needs one and its command line when it has one, at the index path, then, when it has a command line, its command file, of that command line and its shape, at the command path; a service's surface files are its codec file, of its shape and rule trees, at the codec path, its route files, its schema file at the schema path, and its main file, of the app's name, its version, the ports it binds itself, its settings, and whether it has pages, at the main path; then, when it has pages, its page file, of the app's name, at the page path, its screens file, drawn with its own design when it binds design itself, at the screens path, and its screens contract file, of its contract as data, of the app's name and its shape, at the screens-contract path; a service has pages when the client contract of the app's name and its shape has calls; a template writes each

    Scenario: the surface of a library that needs a types module
      When its surface files are written
      Then the files are, by path and origin:
        | path         | origin   |
        | src/index.ts | template |
      And the file "src/index.ts" is the index file with a types module

    Scenario: the surface of a library that needs no types module
      Given the shape has no machines
      And the shape has no declared types
      And the shape's only function is "kebabCase"
      When its surface files are written
      Then the files are, by path and origin:
        | path         | origin   |
        | src/index.ts | template |
      And the file "src/index.ts" is the index file without a types module

    Scenario: the surface of a library with a command line
      Given the app has this command line:
        """
        {"name": "names", "summary": "writes names in kebab case.", "notes": [],
         "commands": [{"name": "kebab", "help": "Write a name in kebab case", "runs": "kebabCase", "options": [{"name": "name", "value": "name"}]}]}
        """
      When its surface files are written
      Then the files are, by path and origin:
        | path           | origin   |
        | src/index.ts   | template |
        | src/command.ts | template |
      And the file "src/index.ts" is the index file with a types module and the command line
      And the file "src/command.ts" is the command file of the app's command line

    Scenario: the surface of a service
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      When its surface files are written
      Then the files are, by path and origin:
        | path                   | origin   |
        | src/http/codec.ts      | template |
        | src/http/cart.ts       | template |
        | src/http/line-item.ts  | template |
        | src/http/operations.ts | template |
        | src/http/jobs.ts       | template |
        | src/http/routes.ts     | template |
        | src/schema.ts          | template |
        | src/main.ts            | template |
        | src/ui/index.html      | template |
        | src/ui/main.ts         | template |
        | src/ui/contract.ts     | template |
      And the file "src/http/codec.ts" is the codec file of the shape and the rule trees
      And the file "src/http/cart.ts" is the routes file of the entity "Cart"
      And the file "src/http/line-item.ts" is the routes file of the entity "LineItem"
      And the file "src/http/operations.ts" is the operations file
      And the file "src/http/jobs.ts" is the jobs file
      And the file "src/http/routes.ts" is the routes file
      And the file "src/schema.ts" is the schema file
      And the file "src/main.ts" is the main file of "shop" at version "2.1.0", with pages
      And the file "src/ui/index.html" is the page file of "shop"
      And the file "src/ui/main.ts" is the screens file drawn with the UI library's design
      And the file "src/ui/contract.ts" is the screens contract file of the contract of "shop" as data

    Scenario: the main file of a service that binds its own logger
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the app binds its own logger
      When its surface files are written
      Then the file "src/main.ts" is the main file of "shop" at version "2.1.0", with pages, which binds its logger itself

    Scenario: the pages of a service that binds its own design
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the app binds its own design
      When its surface files are written
      Then the file "src/main.ts" is the main file of "shop" at version "2.1.0", with pages
      And the file "src/ui/main.ts" is the screens file drawn with the project's own design

    Scenario: a service with no calls has no pages
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the shape has no entities and no operations
      When its surface files are written
      Then the files are, by path and origin:
        | path                   | origin   |
        | src/http/codec.ts      | template |
        | src/http/operations.ts | template |
        | src/http/jobs.ts       | template |
        | src/http/routes.ts     | template |
        | src/schema.ts          | template |
        | src/main.ts            | template |
      And the file "src/main.ts" is the main file of "shop" at version "2.1.0", with no pages

  @id:test-data-files
  Rule: An app's test data files are its calls file at the calls path when its shape has functions, then its value types file at the value-types path when its shape has declared types; a template writes each

    Scenario: a shape with functions and declared types
      When its test data files are written
      Then the files are, by path and origin:
        | path                | origin   |
        | test/calls.ts       | template |
        | test/value-types.ts | template |
      And the file "test/calls.ts" is the calls file
      And the file "test/value-types.ts" is the value types file

    Scenario: a shape with functions and no declared types
      Given the shape has no declared types
      When its test data files are written
      Then the files are, by path and origin:
        | path          | origin   |
        | test/calls.ts | template |
      And the file "test/calls.ts" is the calls file

    Scenario: a shape with declared types and no functions
      Given the shape has no functions
      When its test data files are written
      Then the files are, by path and origin:
        | path                | origin   |
        | test/value-types.ts | template |
      And the file "test/value-types.ts" is the value types file

    Scenario: a shape with neither has no test data files
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      And the shape has no functions
      And the shape has no declared types
      When its test data files are written
      Then there are no files

    Scenario: a service's type, logic, surface and test data files never share a path
      Given the app is the service "shop" at version "2.1.0", with 50 property runs
      When its type, logic, surface and test data files are written
      Then no two files have the same path
