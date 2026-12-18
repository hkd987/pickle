Feature: Steps prompts
  The model writes the step definitions of each feature file, which test the app the way the
  feature says: a library by calling its functions, a service through its public HTTP surface.
  Pickle asks for them in a prompt: instructions, and a task that shows the feature file, the app's
  contract in words, the testing types the steps are written against, the form of the module, and
  what the steps must and must not do. The model never sees the implementation, so a test cannot be
  bent to fit the code. When the last module failed the checks, the task ends with what went wrong.

  Tasks are written as JSON: the kind of app, the feature, the contract, the testing types and, when
  there is one, the repair. Lines are written as JSON too; instructions and tasks are written as
  they are.

  @id:steps-surface
  Rule: How a steps prompt says the tests reach the app is the surface of its kind of app: for a library, the instructions, the heading of the contract, the example lines and the requirement lines shown below for a library; and for a service, those shown below for a service

    Scenario: a library
      When the testing surface of a "library" is written
      Then its instructions are:
        """
        You write Cucumber step definitions in TypeScript that test a library only by calling its functions.
        """
      And its contract heading is "The library:"
      And its example lines are:
        """
        [
         "    keyword: 'When',",
         "    expression: 'the name {string} is written in camel case',",
         "    run: async (world, args) => {",
         "      world.remember('result', world.call('camelCase', [args.text(0)]));",
         "    },"
        ]
        """
      And its requirement lines are:
        """
        [
         "- Call the library's functions with world.call(name, [arguments in order]); it returns the result. Keep values between steps with world.remember and world.recall.",
         "- When the library has workflows, run one with await world.run(name, [arguments in order]) after setting what its ports answer with world.answer, and check what it asked of them with world.calls.",
         "- Check outcomes with world.expectEqual. The library has no routes: never use world.request.",
         "- A text argument written as \"\" in a step is the empty string.",
         "- Read a field of a JSON value with world.get(value, 'a.b'), world.number or world.text; index a JsonValue yourself only after narrowing it to an object or a list.",
         "- Import nothing except `import type` from '@pickle/runtime': it gives types only, so write any helper you need, such as a guard that tells JSON objects from lists, in the module itself. No timers, no randomness, no global state."
        ]
        """

    Scenario: a service
      When the testing surface of a "service" is written
      Then its instructions are:
        """
        You write Cucumber step definitions in TypeScript that test a web service only through its public HTTP surface.
        """
      And its contract heading is "The service:"
      And its example lines are:
        """
        [
         "    keyword: 'Given',",
         "    expression: 'a cart with a total of {float}',",
         "    run: async (world, args) => {",
         "      // ...",
         "    },"
        ]
        """
      And its requirement lines are:
        """
        [
         "- Amounts written in steps are dollars, and the service uses cents: convert with world.cents(args.number(0)).",
         "- Each scenario starts with an empty service. Create records through the routes, and keep their ids with world.remember and world.recall.",
         "- Check outcomes with world.expectStatus and world.expectEqual. Read stored state back through GET routes when a step is about what is stored.",
         "- Read a field of a JSON value with world.get(value, 'a.b'), world.number or world.text; index a JsonValue yourself only after narrowing it to an object or a list.",
         "- Import nothing except `import type` from '@pickle/runtime': it gives types only, so write any helper you need, such as a guard that tells JSON objects from lists, in the module itself. No fetch, no timers, no randomness, no global state."
        ]
        """

  @id:steps-instructions
  Rule: A steps prompt's instructions are three sentences, joined by spaces: the instructions of the surface of the task's kind of app; "You never see the implementation: test what the feature file says."; and "Answer with exactly one ```ts block that holds the whole module."

    Scenario: for a library
      When the steps prompt is written for this task:
        """
        {
         "kind": "library",
         "feature": {"file":"features/names.feature","name":"Names","source":"\nFeature: Names\n\n  Rule: Kebab case joins the words with hyphens\n\n    Scenario: two words\n      When the name \"a b\" is written in kebab case\n      Then it is \"a-b\"\n\n","rules":[{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}}],"scenarios":[],"background":[]},
         "contract": "\n# names: functions\n\n- `kebabCase(name: text)` returns text.\n\n",
         "api": "\nexport interface World {\n  call(name: string, args: readonly unknown[]): unknown;\n}\n"
        }
        """
      Then its instructions are:
        """
        You write Cucumber step definitions in TypeScript that test a library only by calling its functions. You never see the implementation: test what the feature file says. Answer with exactly one ```ts block that holds the whole module.
        """

    Scenario: for a service
      When the steps prompt is written for this task:
        """
        {
         "kind": "service",
         "feature": {"file":"features/cart.feature","name":"Cart","source":"Feature: Cart","rules":[{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"}],"scenarios":[],"background":[]},
         "contract": "# cart: routes",
         "api": "export interface World {}"
        }
        """
      Then its instructions are:
        """
        You write Cucumber step definitions in TypeScript that test a web service only through its public HTTP surface. You never see the implementation: test what the feature file says. Answer with exactly one ```ts block that holds the whole module.
        """

  @id:steps-task
  Rule: A steps prompt's task is these lines, joined by line breaks: "The feature file (", the feature's file and "):"; three backticks and "gherkin"; the feature's source with the white space at both of its ends removed; three backticks; an empty line; the heading of the contract of the surface of the task's kind of app; the task's contract with the white space at both of its ends removed; an empty line; the line shown below that introduces the testing types; three backticks and "ts"; the task's testing types with the white space at both of its ends removed; three backticks; an empty line; the six lines shown below that open the form of the module; the surface's example lines; the four lines shown below that close the form, the last of them empty; "Requirements:"; the three requirements shown below that come first; the surface's requirement lines, as they are; the two requirements shown below that come last; and, when the task has a repair, the repair's lines for "module"

    Scenario: a library, whose texts lose the white space at their ends
      When the steps prompt is written for this task:
        """
        {
         "kind": "library",
         "feature": {"file":"features/names.feature","name":"Names","source":"\nFeature: Names\n\n  Rule: Kebab case joins the words with hyphens\n\n    Scenario: two words\n      When the name \"a b\" is written in kebab case\n      Then it is \"a-b\"\n\n","rules":[{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}}],"scenarios":[],"background":[]},
         "contract": "\n# names: functions\n\n- `kebabCase(name: text)` returns text.\n\n",
         "api": "\nexport interface World {\n  call(name: string, args: readonly unknown[]): unknown;\n}\n"
        }
        """
      Then its task is:
        """
        The feature file (features/names.feature):
        ```gherkin
        Feature: Names

          Rule: Kebab case joins the words with hyphens

            Scenario: two words
              When the name "a b" is written in kebab case
              Then it is "a-b"
        ```

        The library:
        # names: functions

        - `kebabCase(name: text)` returns text.

        The testing API, from '@pickle/runtime' (types only):
        ```ts
        export interface World {
          call(name: string, args: readonly unknown[]): unknown;
        }
        ```

        Write a module in this form:
        ```ts
        import type { StepDefinition } from '@pickle/runtime';

        export const steps: readonly StepDefinition[] = [
          {
            keyword: 'When',
            expression: 'the name {string} is written in camel case',
            run: async (world, args) => {
              world.remember('result', world.call('camelCase', [args.text(0)]));
            },
          },
        ];
        ```

        Requirements:
        - Every step of every scenario, Background included, must match exactly one definition. Steps are matched by their text only; And and But steps are matched like any other.
        - Expressions are Cucumber expressions: {int}, {float}, {string} (a quoted string) and {word}. Read arguments with args.int(i), args.number(i) and args.text(i), counting from 0.
        - Use the values a scenario gives as they are written, and compare with exactly the outcome it expects: never reshape an input, never leave out or change any part of an outcome before comparing it, and never accept a second reading of an expected value. Table cells and Scenario Outline values arrive already unescaped.
        - Call the library's functions with world.call(name, [arguments in order]); it returns the result. Keep values between steps with world.remember and world.recall.
        - When the library has workflows, run one with await world.run(name, [arguments in order]) after setting what its ports answer with world.answer, and check what it asked of them with world.calls.
        - Check outcomes with world.expectEqual. The library has no routes: never use world.request.
        - A text argument written as "" in a step is the empty string.
        - Read a field of a JSON value with world.get(value, 'a.b'), world.number or world.text; index a JsonValue yourself only after narrowing it to an object or a list.
        - Import nothing except `import type` from '@pickle/runtime': it gives types only, so write any helper you need, such as a guard that tells JSON objects from lists, in the module itself. No timers, no randomness, no global state.
        - Read a JSON object's keys with brackets, value['key']: the type checker rejects value.key on an index signature such as JsonFields.
        - No `any`, no type assertions, no non-null assertions, no @ts- comments.
        """

    Scenario: a service, with the repair of a module that failed
      When the steps prompt is written for this task:
        """
        {
         "kind": "service",
         "feature": {"file":"features/cart.feature","name":"Cart","source":"Feature: Cart","rules":[{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"}],"scenarios":[],"background":[]},
         "contract": "# cart: routes",
         "api": "export interface World {}",
         "repair": {"previous":"export const steps = [];","failures":["features/cart.feature:8: undefined step \"a cart with a total of 50.00\""]}
        }
        """
      Then its task is:
        """
        The feature file (features/cart.feature):
        ```gherkin
        Feature: Cart
        ```

        The service:
        # cart: routes

        The testing API, from '@pickle/runtime' (types only):
        ```ts
        export interface World {}
        ```

        Write a module in this form:
        ```ts
        import type { StepDefinition } from '@pickle/runtime';

        export const steps: readonly StepDefinition[] = [
          {
            keyword: 'Given',
            expression: 'a cart with a total of {float}',
            run: async (world, args) => {
              // ...
            },
          },
        ];
        ```

        Requirements:
        - Every step of every scenario, Background included, must match exactly one definition. Steps are matched by their text only; And and But steps are matched like any other.
        - Expressions are Cucumber expressions: {int}, {float}, {string} (a quoted string) and {word}. Read arguments with args.int(i), args.number(i) and args.text(i), counting from 0.
        - Use the values a scenario gives as they are written, and compare with exactly the outcome it expects: never reshape an input, never leave out or change any part of an outcome before comparing it, and never accept a second reading of an expected value. Table cells and Scenario Outline values arrive already unescaped.
        - Amounts written in steps are dollars, and the service uses cents: convert with world.cents(args.number(0)).
        - Each scenario starts with an empty service. Create records through the routes, and keep their ids with world.remember and world.recall.
        - Check outcomes with world.expectStatus and world.expectEqual. Read stored state back through GET routes when a step is about what is stored.
        - Read a field of a JSON value with world.get(value, 'a.b'), world.number or world.text; index a JsonValue yourself only after narrowing it to an object or a list.
        - Import nothing except `import type` from '@pickle/runtime': it gives types only, so write any helper you need, such as a guard that tells JSON objects from lists, in the module itself. No fetch, no timers, no randomness, no global state.
        - Read a JSON object's keys with brackets, value['key']: the type checker rejects value.key on an index signature such as JsonFields.
        - No `any`, no type assertions, no non-null assertions, no @ts- comments.

        Your previous module failed the checks:
        ```
        export const steps = [];
        ```

        The failures, each found by a deterministic check:
        - features/cart.feature:8: undefined step "a cart with a total of 50.00"

        Fix every failure. Change only what the failures require.
        """
