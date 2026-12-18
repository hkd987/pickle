Feature: Rule-tree prompts
  A rule's tree records which function of a library, or which operation of a service, the rule
  constrains, and what its pattern tag and assumptions mean in field paths. Pickle asks the model
  for it in a prompt: instructions, and a task that shows the rule, its scenarios and every
  callable with the field paths the model may use. When the last answer failed the checks, the task
  ends with what went wrong.

  Tasks are written as JSON: the rule, the shape and, when there is one, the repair. Instructions
  and tasks are written as they are. A shape with no operations is a library's.

  @id:rule-tree-instructions
  Rule: A rule-tree prompt's instructions are three sentences, joined by spaces: "You read one business rule from a feature file and record, as JSON, which ", what it constrains, " it constrains and what it claims."; "Use only the ", what it lists, " and field paths listed. Never invent one."; and "Answer with exactly one ```json block and nothing else."; for a library, what it constrains is "function of the library" and what it lists is "functions", and for a service, they are "operation of the service" and "operations"

    Scenario: a library
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]}
        }
        """
      Then its instructions are:
        """
        You read one business rule from a feature file and record, as JSON, which function of the library it constrains and what it claims. Use only the functions and field paths listed. Never invent one. Answer with exactly one ```json block and nothing else.
        """

    Scenario: a service
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]}
        }
        """
      Then its instructions are:
        """
        You read one business rule from a feature file and record, as JSON, which operation of the service it constrains and what it claims. Use only the operations and field paths listed. Never invent one. Answer with exactly one ```json block and nothing else.
        """

    Scenario: a shape with operations and functions is a service
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]}
        }
        """
      Then its instructions are:
        """
        You read one business rule from a feature file and record, as JSON, which operation of the service it constrains and what it claims. Use only the operations and field paths listed. Never invent one. Answer with exactly one ```json block and nothing else.
        """

  @id:rule-tree-task
  Rule: A rule-tree prompt's task is these lines, joined by line breaks: "Rule: " and the rule's text; a line for each of its assumptions, of "Assumes: " and the assumption; "Pattern tag: " and its pattern, or "none" when it has none; "Scenarios:"; its scenario lines with a pad of two spaces; an empty line; for a library, "Functions and the field paths you may use (a function's result is the path output):", and for a service, "Operations and the field paths you may use:"; for each of the shape's callables, "- ", its label and ":", followed by, for each of its signature fields, four spaces, the field's path, " (", the words in a prompt of its type, "): " and the field's words; an empty line; "Money is a whole number of cents: 50.00 is 5000."; an empty line; "Answer with this JSON object:"; "{"; two spaces, '"operation": "<the ', "function" for a library or "operation" for a service, and ' the rule constrains>",'; two spaces, '"pattern": ', "null" when the rule has no pattern and otherwise its pattern's form, and ","; the five lines shown below, which close the object and say what its assumes and ambiguities hold; and, when the task has a repair, the repair's lines for "answer"

    Scenario: a library rule with no pattern and no assumptions
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]}
        }
        """
      Then its task is:
        """
        Rule: Kebab case joins the words with hyphens
        Pattern tag: none
        Scenarios:
          Scenario: two words
            When the name "a b" is written in kebab case
            Then it is "a-b"

        Functions and the field paths you may use (a function's result is the path output):
        - words (a function):
            input.name (text): the name
            output (list of text): the result
        - kebabCase (a function):
            input.name (text): the name
            output (text): the result
        - decode (a function):
            input.value (any JSON value): the value
            output (result<Report, text>): the result
        - area (a function):
            input.figure (Figure): the figure
            output (int): the result
        - keysOf (a function):
            input.value (any JSON value): the value
            output (list of text): the result
        - parseCount (a function):
            input.digits (text): the digits
            output (result<int, text>): the result

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the function the rule constrains>",
          "pattern": null,
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].
        """

    Scenario: a rule with a pattern, an assumption and an outline
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]}
        }
        """
      Then its task is:
        """
        Rule: Kebab case of a name in kebab case is the same name
        Assumes: The name has at most twenty letters
        Pattern tag: idempotent
        Scenarios:
          Scenario Outline: stable names
            When the name "<name>" is written in kebab case twice
            Then both are "<kebab>"
            Examples:
              | name | kebab |
              | a b | a-b |
              | x\|y | x\|y |
              | back\\slash | back\\slash |

        Functions and the field paths you may use (a function's result is the path output):
        - words (a function):
            input.name (text): the name
            output (list of text): the result
        - kebabCase (a function):
            input.name (text): the name
            output (text): the result
        - decode (a function):
            input.value (any JSON value): the value
            output (result<Report, text>): the result
        - area (a function):
            input.figure (Figure): the figure
            output (int): the result
        - keysOf (a function):
            input.value (any JSON value): the value
            output (list of text): the result
        - parseCount (a function):
            input.digits (text): the digits
            output (result<int, text>): the result

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the function the rule constrains>",
          "pattern": {"kind": "idempotent"},
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].
        """

    Scenario: a service rule, with the repair of an answer that failed
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "repair": {"previous":"```json\n{\"operation\": \"kebab\"}\n```","failures":["operation \"kebab\" is not a function of the library","the pattern is missing"]}
        }
        """
      Then its task is:
        """
        Rule: A coupon never makes the total negative and never raises it
        Assumes: The percent is between 0 and 100
        Pattern tag: bounds
        Scenarios:
          Scenario: ten percent off
            Given a cart with a total of 50.00
            When a coupon for 10 percent is applied
            Then the total is 45.00

        Operations and the field paths you may use:
        - applyCoupon (acts on one Cart):
            input.cart.total (money): the cart's total before
            input.cart.status (CartStatus: one of 'open' | 'paid'): the cart's status before
            input.percent (int): the percent
            output.total (money): the total after
        - quote:
            input.amount (money): the amount
            output.fee (money): the resulting fee
            output.tax (money): the resulting tax

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the operation the rule constrains>",
          "pattern": {"kind": "bounds", "on": "<output path>", "min": {"value": <integer>} or {"ref": "<path>"}, "max": {"value": <integer>} or {"ref": "<path>"}} (give min, max or both),
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].

        Your previous answer failed the checks:
        ```
        ```json
        {"operation": "kebab"}
        ```
        ```

        The failures, each found by a deterministic check:
        - operation "kebab" is not a function of the library
        - the pattern is missing

        Fix every failure. Change only what the failures require.
        """

    Scenario: a function rule, in a shape with operations and functions
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"decode-reports","text":"A report decodes from an object with its title and, if it has one, its pages","assumes":[],"level":"standard","scenarios":[{"name":"a short report","line":6,"steps":[{"keyword":"When","text":"the object {\"title\": \"Q1\"} is decoded","line":7},{"keyword":"Then","text":"the report is titled \"Q1\"","line":8}],"examples":[]}],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]}
        }
        """
      Then its task is:
        """
        Rule: A report decodes from an object with its title and, if it has one, its pages
        Pattern tag: none
        Scenarios:
          Scenario: a short report
            When the object {"title": "Q1"} is decoded
            Then the report is titled "Q1"

        Operations and the field paths you may use:
        - applyCoupon (acts on one Cart):
            input.cart.total (money): the cart's total before
            input.cart.status (CartStatus: one of 'open' | 'paid'): the cart's status before
            input.percent (int): the percent
            output.total (money): the total after
        - quote:
            input.amount (money): the amount
            output.fee (money): the resulting fee
            output.tax (money): the resulting tax
        - words (a function):
            input.name (text): the name
            output (list of text): the result
        - kebabCase (a function):
            input.name (text): the name
            output (text): the result
        - decode (a function):
            input.value (any JSON value): the value
            output (result<Report, text>): the result
        - area (a function):
            input.figure (Figure): the figure
            output (int): the result
        - keysOf (a function):
            input.value (any JSON value): the value
            output (list of text): the result
        - parseCount (a function):
            input.digits (text): the digits
            output (result<int, text>): the result

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the operation the rule constrains>",
          "pattern": null,
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].
        """

    Scenario: a rule with two assumptions has a line for each
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100","The total is at most 1000.00"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]}
        }
        """
      Then its task is:
        """
        Rule: A coupon never makes the total negative and never raises it
        Assumes: The percent is between 0 and 100
        Assumes: The total is at most 1000.00
        Pattern tag: bounds
        Scenarios:
          Scenario: ten percent off
            Given a cart with a total of 50.00
            When a coupon for 10 percent is applied
            Then the total is 45.00

        Operations and the field paths you may use:
        - applyCoupon (acts on one Cart):
            input.cart.total (money): the cart's total before
            input.cart.status (CartStatus: one of 'open' | 'paid'): the cart's status before
            input.percent (int): the percent
            output.total (money): the total after
        - quote:
            input.amount (money): the amount
            output.fee (money): the resulting fee
            output.tax (money): the resulting tax

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the operation the rule constrains>",
          "pattern": {"kind": "bounds", "on": "<output path>", "min": {"value": <integer>} or {"ref": "<path>"}, "max": {"value": <integer>} or {"ref": "<path>"}} (give min, max or both),
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].
        """

    Scenario: a shape with no callables
      When the rule-tree prompt is written for this task:
        """
        {
         "rule": {"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[],"types":[]}
        }
        """
      Then its task is:
        """
        Rule: Kebab case joins the words with hyphens
        Pattern tag: none
        Scenarios:

        Functions and the field paths you may use (a function's result is the path output):

        Money is a whole number of cents: 50.00 is 5000.

        Answer with this JSON object:
        {
          "operation": "<the function the rule constrains>",
          "pattern": null,
          "assumes": [{"on": "<input path>", "ref": "<input path>", "min": <integer>, "max": <integer>}],
          "ambiguities": []
        }
        "assumes" records the rule's Assumes: lines only, each as a range on one numeric input path (min, max or both); when a line bounds that path by another numeric input, "ref" names the other input's path and min and max count from its value, so "at most the total plus 3" is "max": 3 with "ref" naming the total; otherwise leave "ref" out; use [] when there are none.
        "ambiguities" lists questions for the person who wrote the rule, only when the rule can honestly be read in two ways that change the answer; otherwise [].
        """
