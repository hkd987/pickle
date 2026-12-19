Feature: App rules and contracts
  An app's logic files show each operation and function the rules about it, and its step
  definitions are written from its contract in words. These rules say which rules are about a
  callable, and which contract the steps of each feature see.

  Shapes, features and rule trees are written as JSON. Unless a scenario says otherwise, the shape
  has the machine CartStatus; the entities Cart and LineItem; the operation applyCoupon on Cart; the
  functions kebabCase, of text, and title, of a Report; and the declared record Report. The features
  are names.feature, with two rules about kebabCase and a scenario outside its rules; reports.feature,
  with a rule about title; and cart/discounts.feature, with a rule about applyCoupon, a rule with no
  tree, a rule about an operation the shape does not have, and a rule about kebabCase. One more rule
  tree names title for a rule no feature has.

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

  @id:rules-of
  Rule: A callable's rules are the rules of every feature, in order, whose rule tree names the callable; a rule's tree is the first rule tree, in order, with its id, and a rule with no tree names nothing

    Scenario: the rules about a function, from every feature in order
      When the rules of the function "kebabCase" are found
      Then the rule ids are:
        """
        [
         "kebab-is-stable",
         "kebab-is-lower",
         "kebab-in-cart"
        ]
        """

    Scenario: the rules about an operation
      When the rules of the operation "applyCoupon" are found
      Then the rule ids are:
        """
        [
         "discount-never-negative"
        ]
        """

    Scenario: only the first tree of a rule counts
      Given a tree for the rule "title-is-kept" naming "kebabCase" comes before the others
      And a tree for the rule "kebab-in-cart" naming "title" comes after the others
      When the rules of the function "title" are found
      Then the rule ids are:
        """
        []
        """

    Scenario: a later tree of a rule does not take it from the callable its first tree names
      Given a tree for the rule "title-is-kept" naming "kebabCase" comes before the others
      And a tree for the rule "kebab-in-cart" naming "title" comes after the others
      When the rules of the function "kebabCase" are found
      Then the rule ids are:
        """
        [
         "kebab-is-stable",
         "kebab-is-lower",
         "title-is-kept",
         "kebab-in-cart"
        ]
        """

    Scenario: a rule with no tree is about nothing until a tree names a callable
      Given a tree for the rule "untreed" naming "applyCoupon" comes after the others
      When the rules of the operation "applyCoupon" are found
      Then the rule ids are:
        """
        [
         "discount-never-negative",
         "untreed"
        ]
        """

    Scenario: a tree for a rule that no feature has adds no rule
      When the rules of the function "title" are found
      Then the rule ids are:
        """
        [
         "title-is-kept"
        ]
        """

  @id:contract-text
  Rule: An app's contract in words is, for a library, the library contract in words of its name and shape, and for a service, the service contract in words of its name and shape

    Scenario: the contract of a library
      When the contract in words of the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        - `title(report: Report)` returns text.

        ## Types

        - `Report` is an object {"title": text}.
        """

    Scenario: the contract of a service
      When the contract in words of the service "shop" is written
      Then the text is these lines, each followed by a line break:
        """
        # shop: public surface

        Every request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.
        Every route needs a signed-in caller unless it is marked public.
        Errors: 400 {"error": "invalid-request", "problems": [...]}, 401 {"error": "unauthenticated"}, 404 {"error": "not-found"},
        409 {"error": "transition-not-allowed", "field", "from", "to"}, 422 {"error": "precondition-failed", "unmet": [...]}.
        Record ids are positive whole numbers assigned by the service; read them from the reply that created the record.

        ## Routes

        - `POST /carts`: Create a Cart. Body: {"total": money}. Reply: 201 with the Cart {"id": int, "total": money, "status": one of open | paid}.
        - `GET /carts`: List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Cart, ...], "next": int or null}.
        - `GET /carts/:id`: Read one Cart. Reply: 200 with the Cart {"id": int, "total": money, "status": one of open | paid}; 404 when there is none.
        - `POST /carts/:id/status`: Move status to another state. Allowed: open -> paid. New records start as open. Body: {"to": one of open | paid}. Reply: 200 with the updated Cart; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /line-items` (public): Create a LineItem. Body: {"qty": int}. Reply: 201 with the LineItem {"id": int, "qty": int}.
        - `GET /line-items` (public): List LineItem records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [LineItem, ...], "next": int or null}.
        - `GET /line-items/:id` (public): Read one LineItem. Reply: 200 with the LineItem {"id": int, "qty": int}; 404 when there is none.
        - `POST /carts/:id/apply-coupon`: Operation applyCoupon on one Cart; it changes total. Body: {"percent": int}. Reply: 200 with {"cart": the updated Cart}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        """

  @id:steps-contract
  Rule: The contract one feature's step definitions see is, for a service, the app's contract in words; for a library, the contract in words of the app's shape with only the functions the feature sees, only the ports that those functions list, in the shape's order, and only the declared types that those functions' parameter types and output types, and those ports' parameter types and output types, reach, as the reachable types give them; a feature sees every function when it has a scenario outside its rules or a rule with no rule tree, and otherwise the functions that the trees of its rules name, in the shape's order; a rule's tree is the first rule tree with its id

    Scenario: a feature sees only the functions its rules are about, and the types they reach
      When the contract the steps of the feature "features/reports.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `title(report: Report)` returns text.

        ## Types

        - `Report` is an object {"title": text}.
        """

    Scenario: a feature about a workflow sees the ports it lists, and the types they reach
      Given this shape:
        """
        {"machines": [], "entities": [], "operations": [],
         "functions": [
          {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false,"ports":["clock"]},
          {"kind":"function","name":"title","params":[{"name":"report","type":{"kind":"named","name":"Report"}}],"output":{"kind":"scalar","scalar":"text"},"uses":[],"internal":false,"ports":["files"]}
         ],
         "ports": [
          {"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"named","name":"Stamp"},"optional":false}]},
          {"name":"files","methods":[{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"named","name":"Report"},"optional":true},{"name":"save","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}},{"name":"page","type":{"kind":"named","name":"Page"}}],"optional":false}]}
         ],
         "types": [
          {"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]},
          {"kind":"record","name":"Stamp","fields":[{"name":"at","type":{"kind":"scalar","scalar":"int"},"optional":false}]},
          {"kind":"record","name":"Page","fields":[{"name":"body","type":{"kind":"scalar","scalar":"text"},"optional":false}]}
         ]}
        """
      When the contract the steps of the feature "features/reports.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.
        A workflow calls the library's ports: `await world.run('<workflow>', [<arguments in order>])` runs it on fake ports and returns its result; `world.call` cannot run one.
        `world.answer('<port>', '<method>', <answer>)` sets what a method answers: calls take the answers set in order, and the last one repeats.
        `world.answer('<port>', '<method>', <answer>, [<arguments in order>])` answers only calls with exactly those arguments, ahead of the others.
        A method that may answer nothing answers nothing until an answer is set, and null as its answer is nothing; a call to a method that must answer, with no answer set, or an answer of the wrong type, fails the scenario as a broken test.
        `world.calls('<port>', '<method>')` returns the arguments of each call the workflows made to the method, in order, each as an array.

        ## Functions

        - `title(report: Report)` returns text. A workflow: it calls `files`.

        ## Ports

        - `files.read(path: text)` answers Report, or nothing.
        - `files.save(path: text, page: Page)` answers nothing.

        ## Types

        - `Report` is an object {"title": text}.
        - `Page` is an object {"body": text}.
        """

    Scenario: a function that reaches no declared type brings none
      Given a tree for the rule "untreed" naming "applyCoupon" comes after the others
      When the contract the steps of the feature "features/cart/discounts.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        """

    Scenario: only the first tree of a rule counts
      Given a tree for the rule "title-is-kept" naming "kebabCase" comes before the others
      When the contract the steps of the feature "features/reports.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        """

    Scenario: a feature with a scenario outside its rules sees every function
      When the contract the steps of the feature "features/names.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        - `title(report: Report)` returns text.

        ## Types

        - `Report` is an object {"title": text}.
        """

    Scenario: a feature with a rule that has no tree sees every function
      When the contract the steps of the feature "features/cart/discounts.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        - `title(report: Report)` returns text.

        ## Types

        - `Report` is an object {"title": text}.
        """

    Scenario: a declared type that no function reaches is left out, even when the feature sees every function
      Given the shape's only function is "kebabCase"
      When the contract the steps of the feature "features/names.feature" see in the library "names" is written
      Then the text is these lines, each followed by a line break:
        """
        # names: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `kebabCase(name: text)` returns text.
        """

    Scenario: a service's feature sees the whole contract
      When the contract the steps of the feature "features/reports.feature" see in the service "shop" is written
      Then the text is these lines, each followed by a line break:
        """
        # shop: public surface

        Every request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.
        Every route needs a signed-in caller unless it is marked public.
        Errors: 400 {"error": "invalid-request", "problems": [...]}, 401 {"error": "unauthenticated"}, 404 {"error": "not-found"},
        409 {"error": "transition-not-allowed", "field", "from", "to"}, 422 {"error": "precondition-failed", "unmet": [...]}.
        Record ids are positive whole numbers assigned by the service; read them from the reply that created the record.

        ## Routes

        - `POST /carts`: Create a Cart. Body: {"total": money}. Reply: 201 with the Cart {"id": int, "total": money, "status": one of open | paid}.
        - `GET /carts`: List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Cart, ...], "next": int or null}.
        - `GET /carts/:id`: Read one Cart. Reply: 200 with the Cart {"id": int, "total": money, "status": one of open | paid}; 404 when there is none.
        - `POST /carts/:id/status`: Move status to another state. Allowed: open -> paid. New records start as open. Body: {"to": one of open | paid}. Reply: 200 with the updated Cart; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /line-items` (public): Create a LineItem. Body: {"qty": int}. Reply: 201 with the LineItem {"id": int, "qty": int}.
        - `GET /line-items` (public): List LineItem records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [LineItem, ...], "next": int or null}.
        - `GET /line-items/:id` (public): Read one LineItem. Reply: 200 with the LineItem {"id": int, "qty": int}; 404 when there is none.
        - `POST /carts/:id/apply-coupon`: Operation applyCoupon on one Cart; it changes total. Body: {"percent": int}. Reply: 200 with {"cart": the updated Cart}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        """
