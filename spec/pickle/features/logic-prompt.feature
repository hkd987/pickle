Feature: Logic prompts
  The model writes the body of each operation of a service and each function of a library. Pickle
  asks for a body in a prompt: instructions, and a task that shows the signature the template fixes,
  the types the body may use, the functions it may call, the rules it must satisfy with their
  scenarios, and what the body must and must not do. A workflow's body is asynchronous, and reaches
  the outside world only through the ports it is given. When the last body failed the checks, the task
  ends with what went wrong.

  Tasks are written as JSON: the operation or function, the shape, the types module as one text,
  each rule with its tree, each function the body may call with its rules, and, when there is one,
  the repair. Functions, rules and lines are written as JSON too; instructions and tasks are written
  as they are.

  @id:helper-lines
  Rule: A body's helper lines are none when it may call no function; otherwise they are a line of "These functions are already imported by name, and are not in the types module: call each by its bare name, as ", the first function's name, "(...), never as T.", the first function's name again, "(...). The body must call every one of them: an import it never calls fails the type check.", then, when any of them is a workflow, " A workflow among them is asynchronous: await it, and give it your own ports first, as await ", the name of the first workflow among them and "(ports, ...).", and then " Each satisfies its rules:"; then for each function, "- " and its signature, followed by, for each of its rules, four spaces, the rule's id, ": " and its text; and an empty line

    Scenario: no functions to call
      When the helper lines are written for these functions and their rules:
        """
        []
        """
      Then the lines are:
        """
        []
        """

    Scenario: one function with its rule
      When the helper lines are written for these functions and their rules:
        """
        [
         {"fn":{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},"rules":[{"id":"words-split","text":"Words split at spaces","assumes":[],"level":"standard","scenarios":[{"name":"a long name","line":22,"steps":[{"keyword":"When","text":"this name is split:","line":23,"docString":"first line\n\n  indented"},{"keyword":"Then","text":"there are 3 words","line":28}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":20}}]}
        ]
        """
      Then the lines are:
        """
        [
         "These functions are already imported by name, and are not in the types module: call each by its bare name, as words(...), never as T.words(...). The body must call every one of them: an import it never calls fails the type check. Each satisfies its rules:",
         "- words(name: string): readonly string[]",
         "    words-split: Words split at spaces",
         ""
        ]
        """

    Scenario: two functions, the first named in the example
      When the helper lines are written for these functions and their rules:
        """
        [
         {"fn":{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},"rules":[{"id":"decode-reports","text":"A report decodes from an object with its title and, if it has one, its pages","assumes":[],"level":"standard","scenarios":[{"name":"a short report","line":6,"steps":[{"keyword":"When","text":"the object {\"title\": \"Q1\"} is decoded","line":7},{"keyword":"Then","text":"the report is titled \"Q1\"","line":8}],"examples":[]}],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}},{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}}]},
         {"fn":{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},"rules":[]}
        ]
        """
      Then the lines are:
        """
        [
         "These functions are already imported by name, and are not in the types module: call each by its bare name, as decode(...), never as T.decode(...). The body must call every one of them: an import it never calls fails the type check. Each satisfies its rules:",
         "- decode(value: T.Json): T.Result<T.Report, string>",
         "    decode-reports: A report decodes from an object with its title and, if it has one, its pages",
         "    kebab-joins: Kebab case joins the words with hyphens",
         "- words(name: string): readonly string[]",
         ""
        ]
        """

    Scenario: a workflow among the functions
      When the helper lines are written for these functions and their rules:
        """
        [{"fn":{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},"rules":[{"id":"count-lists","text":"Count gives the length of the list","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":12}}]},{"fn":{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},"rules":[{"id":"tick-reads","text":"A tick reads the clock","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":16}}]}]
        """
      Then the lines are:
        """
        [
         "These functions are already imported by name, and are not in the types module: call each by its bare name, as count(...), never as T.count(...). The body must call every one of them: an import it never calls fails the type check. A workflow among them is asynchronous: await it, and give it your own ports first, as await tick(ports, ...). Each satisfies its rules:",
         "- count(names: readonly string[]): number",
         "    count-lists: Count gives the length of the list",
         "- tick(ports: Pick<T.Ports, 'clock'>): Promise<number>",
         "    tick-reads: A tick reads the clock",
         ""
        ]
        """

  @id:logic-rule-lines
  Rule: A body's rule lines are, for each of the task's rules and its tree, numbered from 1: the number, ". ", the rule's id, ": " and its text; a line for each of its assumptions, of three spaces, "Assumes: " and the assumption; three spaces, "Checked as: " and the tree as checked among the trees of the task's rules against the task's shape, restated against the task's shape; three spaces and "Examples, run by calling the function directly:" when the task is a function's that lists no ports, three spaces and "Examples, run by calling the workflow on fake ports:" when it is a workflow's, or three spaces and "Examples, run end to end through the service:" when it is an operation's; and the rule's scenario lines with a pad of five spaces

    Scenario: a function's two rules
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},"tree":{"rule":"kebab-joins","operation":"kebabCase","assumes":[]}},{"rule":{"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},"tree":{"rule":"kebab-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "1. kebab-joins: Kebab case joins the words with hyphens",
         "   Checked as: For any call to kebab case, the rule's scenarios must pass.",
         "   Examples, run by calling the function directly:",
         "     Scenario: two words",
         "       When the name \"a b\" is written in kebab case",
         "       Then it is \"a-b\"",
         "2. kebab-stable: Kebab case of a name in kebab case is the same name",
         "   Assumes: The name has at most twenty letters",
         "   Checked as: For any call to kebab case, calling it again on its result gives the same result.",
         "   Examples, run by calling the function directly:",
         "     Scenario Outline: stable names",
         "       When the name \"<name>\" is written in kebab case twice",
         "       Then both are \"<kebab>\"",
         "       Examples:",
         "         | name | kebab |",
         "         | a b | a-b |",
         "         | x\\|y | x\\|y |",
         "         | back\\\\slash | back\\\\slash |"
        ]
        """

    Scenario: an operation's rule, with its assumption
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponInput = { readonly percent: number };\n\n",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "1. coupon-bounds: A coupon never makes the total negative and never raises it",
         "   Assumes: The percent is between 0 and 100",
         "   Checked as: For any call to apply coupon where the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart's total before.",
         "   Examples, run end to end through the service:",
         "     Scenario: ten percent off",
         "       Given a cart with a total of 50.00",
         "       When a coupon for 10 percent is applied",
         "       Then the total is 45.00"
        ]
        """

    Scenario: a rule with two assumptions has a line for each
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100","The total is at most 1000.00"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "1. coupon-bounds: A coupon never makes the total negative and never raises it",
         "   Assumes: The percent is between 0 and 100",
         "   Assumes: The total is at most 1000.00",
         "   Checked as: For any call to apply coupon where the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart's total before.",
         "   Examples, run end to end through the service:",
         "     Scenario: ten percent off",
         "       Given a cart with a total of 50.00",
         "       When a coupon for 10 percent is applied",
         "       Then the total is 45.00"
        ]
        """

    Scenario: a rule about an operation is checked on the assumptions of every rule about it
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}},{"rule":{"id":"coupon-refused","text":"A coupon for more than 100 percent is refused","assumes":[],"level":"standard","scenarios":[{"name":"too much off","line":14,"steps":[{"keyword":"When","text":"a coupon for 101 percent is applied","line":15},{"keyword":"Then","text":"the coupon is refused","line":16}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":13}},"tree":{"rule":"coupon-refused","operation":"applyCoupon","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "1. coupon-bounds: A coupon never makes the total negative and never raises it",
         "   Assumes: The percent is between 0 and 100",
         "   Checked as: For any call to apply coupon where the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart's total before.",
         "   Examples, run end to end through the service:",
         "     Scenario: ten percent off",
         "       Given a cart with a total of 50.00",
         "       When a coupon for 10 percent is applied",
         "       Then the total is 45.00",
         "2. coupon-refused: A coupon for more than 100 percent is refused",
         "   Checked as: For any call to apply coupon where the percent is at least 0 and at most 100, the rule's scenarios must pass.",
         "   Examples, run end to end through the service:",
         "     Scenario: too much off",
         "       When a coupon for 101 percent is applied",
         "       Then the coupon is refused"
        ]
        """

    Scenario: no rules
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then the lines are:
        """
        []
        """

    Scenario: a workflow's rule
      When the rule lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]}],"types":[],"ports":[{"name":"files","methods":[{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false},{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"optional":true}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]},
         "types": "",
         "rules": [{"rule":{"id":"index-counts","text":"The index counts the files in a folder","assumes":[],"level":"standard","scenarios":[{"name":"three files","line":6,"steps":[{"keyword":"Given","text":"the folder \"notes\" holds 3 files","line":7},{"keyword":"When","text":"the folder \"notes\" is indexed","line":8},{"keyword":"Then","text":"the count is 3","line":9}],"examples":[]}],"feature":"features/index.feature","location":{"file":"features/index.feature","line":4}},"tree":{"rule":"index-counts","operation":"index","assumes":[]}}],
         "helpers": [{"fn":{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},"rules":[{"id":"count-lists","text":"Count gives the length of the list","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":12}}]},{"fn":{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},"rules":[{"id":"tick-reads","text":"A tick reads the clock","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":16}}]}]
        }
        """
      Then the lines are:
        """
        [
         "1. index-counts: The index counts the files in a folder",
         "   Checked as: For any call to index, the rule's scenarios must pass.",
         "   Examples, run by calling the workflow on fake ports:",
         "     Scenario: three files",
         "       Given the folder \"notes\" holds 3 files",
         "       When the folder \"notes\" is indexed",
         "       Then the count is 3"
        ]
        """

  @id:logic-types-lines
  Rule: A body's types lines are, for an operation, "These types are already defined in the types module (do not redeclare or import anything):", three backticks and "ts", the task's types text with the white space at both of its ends removed, three backticks, and an empty line; for a function that does not use the types module, none; and for a function that uses it, "The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:", three backticks and "ts", the types text of the task's shape as the function views it, with the white space at both of its ends removed, three backticks, and an empty line

    Scenario: an operation shows the task's types text
      When the types lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponInput = { readonly percent: number };\n\n",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "These types are already defined in the types module (do not redeclare or import anything):",
         "```ts",
         "export type ApplyCouponInput = { readonly percent: number };",
         "```",
         ""
        ]
        """

    Scenario: a function that does not use the types module
      When the types lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},"tree":{"rule":"kebab-joins","operation":"kebabCase","assumes":[]}},{"rule":{"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},"tree":{"rule":"kebab-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        []
        """

    Scenario: a function that uses the types module sees only its own view of it
      When the types lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"decode-reports","text":"A report decodes from an object with its title and, if it has one, its pages","assumes":[],"level":"standard","scenarios":[{"name":"a short report","line":6,"steps":[{"keyword":"When","text":"the object {\"title\": \"Q1\"} is decoded","line":7},{"keyword":"Then","text":"the report is titled \"Q1\"","line":8}],"examples":[]}],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}},"tree":{"rule":"decode-reports","operation":"decode","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:",
         "```ts",
         "// Generated by pickle from the shape file. Do not edit: change the shape file instead.\n\n/** Any JSON value. */\nexport type Json = string | number | boolean | null | readonly Json[] | JsonObject;\nexport interface JsonObject {\n  readonly [key: string]: Json;\n}\n\n/** Whether a value is a JSON object: not null and not a list. */\nexport function isObject(value: unknown): value is JsonObject {\n  return typeof value === 'object' && value !== null && !Array.isArray(value);\n}\n\n/** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */\nexport function isJsonArray(value: Json | undefined): value is readonly Json[] {\n  return Array.isArray(value);\n}\n\n/** A value, or the reason it could not be produced. */\nexport type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };\n\nexport function ok<T>(value: T): { readonly ok: true; readonly value: T } {\n  return { ok: true, value };\n}\n\nexport function err<E>(error: E): { readonly ok: false; readonly error: E } {\n  return { ok: false, error };\n}\n\nexport type Report = {\n  readonly title: string;\n  readonly pages?: number;\n};",
         "```",
         ""
        ]
        """

    Scenario: a function of a union
      When the types lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"area-of-figures","text":"A circle's area is three times its radius squared, and a square's is its side squared","assumes":[],"level":"standard","scenarios":[{"name":"a circle","line":6,"steps":[{"keyword":"When","text":"the area of a circle of radius 2 is found","line":7},{"keyword":"Then","text":"it is 12","line":8}],"examples":[]}],"feature":"features/figures.feature","location":{"file":"features/figures.feature","line":4}},"tree":{"rule":"area-of-figures","operation":"area","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:",
         "```ts",
         "// Generated by pickle from the shape file. Do not edit: change the shape file instead.\n\nexport type Figure =\n  | { readonly kind: 'circle'; readonly radius: number }\n  | { readonly kind: 'square'; readonly side: number };",
         "```",
         ""
        ]
        """

  @id:logic-result-lines
  Rule: A body's result lines are, for an operation, "- Return an object literal with exactly these fields: ", the names of its output fields separated by ", ", and ".", followed, when it refuses, by "- When a rule says the request is refused, return { refused: '", its first reason, "' } in place of those fields, with one of these reasons: ", each of its reasons between single quotes, separated by ", ", ". Nothing is saved for a refused request."; and for a function, "- Return a value of type ", the TypeScript type of its output, written with the namespace "T." when the function uses the types module and with no namespace when it does not, and "."; then "- Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof." when the names its signature's types need from the types module include "Json"; "- Build results with T.ok(value) and T.err(error)." when they include "Result"; and "- Tell a union's variants apart with a switch on its kind field, and handle every variant." when a declared type of the shape as the function views it is a union

    Scenario: an operation that changes a field
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponInput = { readonly percent: number };\n\n",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return an object literal with exactly these fields: total."
        ]
        """

    Scenario: an operation with two outputs
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "",
         "rules": [{"rule":{"id":"quote-fee","text":"A quote's fee is a tenth of the amount, rounded down","assumes":[],"level":"standard","scenarios":[{"name":"a fee","line":15,"steps":[{"keyword":"When","text":"a quote for 10.00 is asked for","line":16},{"keyword":"Then","text":"the fee is 1.00","line":17}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":13}},"tree":{"rule":"quote-fee","operation":"quote","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return an object literal with exactly these fields: fee, tax."
        ]
        """

    Scenario: an operation that may refuse
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"operation","name":"redeem","on":"Cart","input":[{"name":"cost","type":{"kind":"scalar","scalar":"money"}}],"changes":["total"],"output":[],"refuses":["notEnoughPoints","cartPaid"],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"redeem","on":"Cart","input":[{"name":"cost","type":{"kind":"scalar","scalar":"money"}}],"changes":["total"],"output":[],"refuses":["notEnoughPoints","cartPaid"],"access":"authenticated"}],"functions":[],"types":[]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return an object literal with exactly these fields: total.",
         "- When a rule says the request is refused, return { refused: 'notEnoughPoints' } in place of those fields, with one of these reasons: 'notEnoughPoints', 'cartPaid'. Nothing is saved for a refused request."
        ]
        """

    Scenario: a function of text
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},"tree":{"rule":"kebab-joins","operation":"kebabCase","assumes":[]}},{"rule":{"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},"tree":{"rule":"kebab-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type string."
        ]
        """

    Scenario: a function of a list
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type readonly string[]."
        ]
        """

    Scenario: a function of any JSON value, with a result
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"decode-reports","text":"A report decodes from an object with its title and, if it has one, its pages","assumes":[],"level":"standard","scenarios":[{"name":"a short report","line":6,"steps":[{"keyword":"When","text":"the object {\"title\": \"Q1\"} is decoded","line":7},{"keyword":"Then","text":"the report is titled \"Q1\"","line":8}],"examples":[]}],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}},"tree":{"rule":"decode-reports","operation":"decode","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type T.Result<T.Report, string>.",
         "- Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof.",
         "- Build results with T.ok(value) and T.err(error)."
        ]
        """

    Scenario: a function of a union
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"area-of-figures","text":"A circle's area is three times its radius squared, and a square's is its side squared","assumes":[],"level":"standard","scenarios":[{"name":"a circle","line":6,"steps":[{"keyword":"When","text":"the area of a circle of radius 2 is found","line":7},{"keyword":"Then","text":"it is 12","line":8}],"examples":[]}],"feature":"features/figures.feature","location":{"file":"features/figures.feature","line":4}},"tree":{"rule":"area-of-figures","operation":"area","assumes":[]}}],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type number.",
         "- Tell a union's variants apart with a switch on its kind field, and handle every variant."
        ]
        """

    Scenario: a function of any JSON value, with no result
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type readonly string[].",
         "- Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof."
        ]
        """

    Scenario: a function with a result, of no JSON value
      When the result lines are written for this task:
        """
        {
         "operation": {"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then the lines are:
        """
        [
         "- Return a value of type T.Result<number, string>.",
         "- Build results with T.ok(value) and T.err(error)."
        ]
        """

  @id:logic-instructions
  Rule: A logic prompt's instructions are, for an operation or a function that lists no ports, the same three sentences shown below, and for a workflow, the four sentences shown below for a workflow, each joined by spaces

    Scenario: for a function
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},"tree":{"rule":"kebab-joins","operation":"kebabCase","assumes":[]}},{"rule":{"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},"tree":{"rule":"kebab-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]}}],
         "helpers": [{"fn":{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},"rules":[{"id":"words-split","text":"Words split at spaces","assumes":[],"level":"standard","scenarios":[{"name":"a long name","line":22,"steps":[{"keyword":"When","text":"this name is split:","line":23,"docString":"first line\n\n  indented"},{"keyword":"Then","text":"there are 3 words","line":28}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":20}}]}]
        }
        """
      Then its instructions are:
        """
        You write the body of one TypeScript function that implements business rules exactly. The function is pure: its result depends only on its input. Deterministic checks run every rule against your code: type checks, a lint, property tests over many inputs, and the scenarios. Answer with exactly one ```ts block that holds only the statements of the function body.
        """

    Scenario: for an operation
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponInput = { readonly percent: number };\n\n",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then its instructions are:
        """
        You write the body of one TypeScript function that implements business rules exactly. The function is pure: its result depends only on its input. Deterministic checks run every rule against your code: type checks, a lint, property tests over many inputs, and the scenarios. Answer with exactly one ```ts block that holds only the statements of the function body.
        """

    Scenario: for a workflow
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]}],"types":[],"ports":[{"name":"files","methods":[{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false},{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"optional":true}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]},
         "types": "",
         "rules": [{"rule":{"id":"index-counts","text":"The index counts the files in a folder","assumes":[],"level":"standard","scenarios":[{"name":"three files","line":6,"steps":[{"keyword":"Given","text":"the folder \"notes\" holds 3 files","line":7},{"keyword":"When","text":"the folder \"notes\" is indexed","line":8},{"keyword":"Then","text":"the count is 3","line":9}],"examples":[]}],"feature":"features/index.feature","location":{"file":"features/index.feature","line":4}},"tree":{"rule":"index-counts","operation":"index","assumes":[]}}],
         "helpers": [{"fn":{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},"rules":[{"id":"count-lists","text":"Count gives the length of the list","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":12}}]},{"fn":{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},"rules":[{"id":"tick-reads","text":"A tick reads the clock","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":16}}]}]
        }
        """
      Then its instructions are:
        """
        You write the body of one asynchronous TypeScript function that implements business rules exactly. The function is a workflow: it reaches the outside world only by awaiting the methods of the ports it is given. Deterministic checks run every rule against your code: type checks, a lint, and the scenarios, on fake ports. Answer with exactly one ```ts block that holds only the statements of the function body.
        """

  @id:logic-task
  Rule: A logic prompt's task is these lines, joined by line breaks: "Write the body of:"; an empty line; three backticks and "ts"; "export async function " for a workflow, or else "export function ", then the signature and " {"; two spaces and "// your statements"; "}"; three backticks; an empty line; the task's types lines; its helper lines; "The rules the function must satisfy, every one:"; its rule lines; an empty line; "Requirements:"; the requirement about money shown below; its result lines; the six requirements shown below that follow them, which for a workflow are the six shown below for a workflow; and, when the task has a repair, the repair's lines for "body"; the signature is, for a function, its signature, and for an operation, its name, "(input: ", its input type, "): " and its result type

    Scenario: a function that may call another
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"kebab-joins","text":"Kebab case joins the words with hyphens","assumes":[],"level":"standard","scenarios":[{"name":"two words","line":6,"steps":[{"keyword":"When","text":"the name \"a b\" is written in kebab case","line":7},{"keyword":"Then","text":"it is \"a-b\"","line":8}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":4}},"tree":{"rule":"kebab-joins","operation":"kebabCase","assumes":[]}},{"rule":{"id":"kebab-stable","text":"Kebab case of a name in kebab case is the same name","assumes":["The name has at most twenty letters"],"level":"standard","scenarios":[{"name":"stable names","line":13,"steps":[{"keyword":"When","text":"the name \"<name>\" is written in kebab case twice","line":14},{"keyword":"Then","text":"both are \"<kebab>\"","line":15}],"examples":[{"header":["name","kebab"],"rows":[["a b","a-b"],["x|y","x|y"],["back\\slash","back\\slash"]]}]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":11},"pattern":"idempotent"},"tree":{"rule":"kebab-stable","operation":"kebabCase","pattern":{"kind":"idempotent"},"assumes":[]}}],
         "helpers": [{"fn":{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},"rules":[{"id":"words-split","text":"Words split at spaces","assumes":[],"level":"standard","scenarios":[{"name":"a long name","line":22,"steps":[{"keyword":"When","text":"this name is split:","line":23,"docString":"first line\n\n  indented"},{"keyword":"Then","text":"there are 3 words","line":28}],"examples":[]}],"feature":"features/names.feature","location":{"file":"features/names.feature","line":20}}]}]
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export function kebabCase(name: string): string {
          // your statements
        }
        ```

        These functions are already imported by name, and are not in the types module: call each by its bare name, as words(...), never as T.words(...). The body must call every one of them: an import it never calls fails the type check. Each satisfies its rules:
        - words(name: string): readonly string[]
            words-split: Words split at spaces

        The rules the function must satisfy, every one:
        1. kebab-joins: Kebab case joins the words with hyphens
           Checked as: For any call to kebab case, the rule's scenarios must pass.
           Examples, run by calling the function directly:
             Scenario: two words
               When the name "a b" is written in kebab case
               Then it is "a-b"
        2. kebab-stable: Kebab case of a name in kebab case is the same name
           Assumes: The name has at most twenty letters
           Checked as: For any call to kebab case, calling it again on its result gives the same result.
           Examples, run by calling the function directly:
             Scenario Outline: stable names
               When the name "<name>" is written in kebab case twice
               Then both are "<kebab>"
               Examples:
                 | name | kebab |
                 | a b | a-b |
                 | x\|y | x\|y |
                 | back\\slash | back\\slash |

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return a value of type string.
        - Handle every input the types allow, and never throw.
        - No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.
        """

    Scenario: a workflow that may call a function and another workflow
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":["count","tick"],"internal":false,"ports":["files","clock"]}],"types":[],"ports":[{"name":"files","methods":[{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false},{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"optional":true}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]},
         "types": "",
         "rules": [{"rule":{"id":"index-counts","text":"The index counts the files in a folder","assumes":[],"level":"standard","scenarios":[{"name":"three files","line":6,"steps":[{"keyword":"Given","text":"the folder \"notes\" holds 3 files","line":7},{"keyword":"When","text":"the folder \"notes\" is indexed","line":8},{"keyword":"Then","text":"the count is 3","line":9}],"examples":[]}],"feature":"features/index.feature","location":{"file":"features/index.feature","line":4}},"tree":{"rule":"index-counts","operation":"index","assumes":[]}}],
         "helpers": [{"fn":{"kind":"function","name":"count","params":[{"name":"names","type":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true},"rules":[{"id":"count-lists","text":"Count gives the length of the list","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":12}}]},{"fn":{"kind":"function","name":"tick","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":true,"ports":["clock"]},"rules":[{"id":"tick-reads","text":"A tick reads the clock","assumes":[],"level":"standard","scenarios":[],"feature":"features/index.feature","location":{"file":"features/index.feature","line":16}}]}]
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export async function index(ports: Pick<T.Ports, 'files' | 'clock'>, dir: string): Promise<number> {
          // your statements
        }
        ```

        The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:
        ```ts
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** The port files: the code that imports the library provides it. */
        export interface Files {
          list(dir: string): Promise<readonly string[]>;
          read(path: string): Promise<string | undefined>;
        }

        /** The port clock: the code that imports the library provides it. */
        export interface Clock {
          now(): Promise<number>;
        }

        /** Every port of the library: a workflow is given the ports it lists. */
        export interface Ports {
          readonly files: Files;
          readonly clock: Clock;
        }
        ```

        These functions are already imported by name, and are not in the types module: call each by its bare name, as count(...), never as T.count(...). The body must call every one of them: an import it never calls fails the type check. A workflow among them is asynchronous: await it, and give it your own ports first, as await tick(ports, ...). Each satisfies its rules:
        - count(names: readonly string[]): number
            count-lists: Count gives the length of the list
        - tick(ports: Pick<T.Ports, 'clock'>): Promise<number>
            tick-reads: A tick reads the clock

        The rules the function must satisfy, every one:
        1. index-counts: The index counts the files in a folder
           Checked as: For any call to index, the rule's scenarios must pass.
           Examples, run by calling the workflow on fake ports:
             Scenario: three files
               Given the folder "notes" holds 3 files
               When the folder "notes" is indexed
               Then the count is 3

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return a value of type number.
        - Handle every input the types allow and every answer the ports may give, and never throw.
        - Reach the outside world only by awaiting the methods of your ports, as await ports.<port>.<method>(...). No imports, no other I/O, no Date, no Math.random, no console, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.
        """

    Scenario: a function whose last body failed
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [{"rule":{"id":"decode-reports","text":"A report decodes from an object with its title and, if it has one, its pages","assumes":[],"level":"standard","scenarios":[{"name":"a short report","line":6,"steps":[{"keyword":"When","text":"the object {\"title\": \"Q1\"} is decoded","line":7},{"keyword":"Then","text":"the report is titled \"Q1\"","line":8}],"examples":[]}],"feature":"features/reports.feature","location":{"file":"features/reports.feature","line":4}},"tree":{"rule":"decode-reports","operation":"decode","assumes":[]}}],
         "helpers": [],
         "repair": {"previous":"```ts\nreturn T.ok(value);\n```","failures":["line 1: Argument of type Json is not assignable to parameter of type Report."]}
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export function decode(value: T.Json): T.Result<T.Report, string> {
          // your statements
        }
        ```

        The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:
        ```ts
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** Any JSON value. */
        export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
        export interface JsonObject {
          readonly [key: string]: Json;
        }

        /** Whether a value is a JSON object: not null and not a list. */
        export function isObject(value: unknown): value is JsonObject {
          return typeof value === 'object' && value !== null && !Array.isArray(value);
        }

        /** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */
        export function isJsonArray(value: Json | undefined): value is readonly Json[] {
          return Array.isArray(value);
        }

        /** A value, or the reason it could not be produced. */
        export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

        export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
          return { ok: true, value };
        }

        export function err<E>(error: E): { readonly ok: false; readonly error: E } {
          return { ok: false, error };
        }

        export type Report = {
          readonly title: string;
          readonly pages?: number;
        };
        ```

        The rules the function must satisfy, every one:
        1. decode-reports: A report decodes from an object with its title and, if it has one, its pages
           Checked as: For any call to decode, the rule's scenarios must pass.
           Examples, run by calling the function directly:
             Scenario: a short report
               When the object {"title": "Q1"} is decoded
               Then the report is titled "Q1"

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return a value of type T.Result<T.Report, string>.
        - Read a JSON object's keys with brackets, value['key']. Tell JSON values apart with T.isObject(value), T.isJsonArray(value) and typeof.
        - Build results with T.ok(value) and T.err(error).
        - Handle every input the types allow, and never throw.
        - No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.

        Your previous body failed the checks:
        ```
        ```ts
        return T.ok(value);
        ```
        ```

        The failures, each found by a deterministic check:
        - line 1: Argument of type Json is not assignable to parameter of type Report.

        Fix every failure. Change only what the failures require.
        """

    Scenario: an operation
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},{"kind":"operation","name":"quote","input":[{"name":"amount","type":{"kind":"scalar","scalar":"money"}}],"changes":[],"output":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"tax","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponInput = { readonly percent: number };\n\n",
         "rules": [{"rule":{"id":"coupon-bounds","text":"A coupon never makes the total negative and never raises it","assumes":["The percent is between 0 and 100"],"level":"proved","scenarios":[{"name":"ten percent off","line":7,"steps":[{"keyword":"Given","text":"a cart with a total of 50.00","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the total is 45.00","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4},"pattern":"bounds"},"tree":{"rule":"coupon-bounds","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.percent","min":0,"max":100}]}}],
         "helpers": []
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput {
          // your statements
        }
        ```

        These types are already defined in the types module (do not redeclare or import anything):
        ```ts
        export type ApplyCouponInput = { readonly percent: number };
        ```

        The rules the function must satisfy, every one:
        1. coupon-bounds: A coupon never makes the total negative and never raises it
           Assumes: The percent is between 0 and 100
           Checked as: For any call to apply coupon where the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart's total before.
           Examples, run end to end through the service:
             Scenario: ten percent off
               Given a cart with a total of 50.00
               When a coupon for 10 percent is applied
               Then the total is 45.00

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return an object literal with exactly these fields: total.
        - Handle every input the types allow, and never throw.
        - No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.
        """

    Scenario: an operation that may refuse
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"refuses":["cartPaid"],"access":"authenticated"},
         "shape": {"machines":[{"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}],"entities":[{"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated"}],"operations":[{"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"refuses":["cartPaid"],"access":"authenticated"}],"functions":[],"types":[]},
         "types": "\n\nexport type ApplyCouponRefusal = { readonly refused: 'cartPaid' };\n\n",
         "rules": [{"rule":{"id":"coupon-on-paid-cart","text":"A coupon on a paid cart is refused","assumes":[],"level":"standard","scenarios":[{"name":"a paid cart","line":7,"steps":[{"keyword":"Given","text":"a paid cart","line":8},{"keyword":"When","text":"a coupon for 10 percent is applied","line":9},{"keyword":"Then","text":"the coupon is refused because the cart is paid","line":10}],"examples":[]}],"feature":"features/cart.feature","location":{"file":"features/cart.feature","line":4}},"tree":{"rule":"coupon-on-paid-cart","operation":"applyCoupon","assumes":[]}}],
         "helpers": []
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export function applyCoupon(input: ApplyCouponInput): ApplyCouponOutput | ApplyCouponRefusal {
          // your statements
        }
        ```

        These types are already defined in the types module (do not redeclare or import anything):
        ```ts
        export type ApplyCouponRefusal = { readonly refused: 'cartPaid' };
        ```

        The rules the function must satisfy, every one:
        1. coupon-on-paid-cart: A coupon on a paid cart is refused
           Checked as: For any call to apply coupon, the rule's scenarios must pass.
           Examples, run end to end through the service:
             Scenario: a paid cart
               Given a paid cart
               When a coupon for 10 percent is applied
               Then the coupon is refused because the cart is paid

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return an object literal with exactly these fields: total.
        - When a rule says the request is refused, return { refused: 'cartPaid' } in place of those fields, with one of these reasons: 'cartPaid'. Nothing is saved for a refused request.
        - Handle every input the types allow, and never throw.
        - No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.
        """

    Scenario: a function with no rules
      When the logic prompt is written for this task:
        """
        {
         "operation": {"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
         "shape": {"entities":[],"machines":[],"operations":[],"functions":[{"kind":"function","name":"words","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":true},{"kind":"function","name":"kebabCase","params":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"text"},"uses":["words"],"internal":false},{"kind":"function","name":"decode","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"area","params":[{"name":"figure","type":{"kind":"named","name":"Figure"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},{"kind":"function","name":"keysOf","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false},{"kind":"function","name":"parseCount","params":[{"name":"digits","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Report","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"pages","type":{"kind":"scalar","scalar":"int"},"optional":true}]},{"kind":"union","name":"Figure","variants":[{"name":"circle","fields":[{"name":"radius","type":{"kind":"scalar","scalar":"int"},"optional":false}]},{"name":"square","fields":[{"name":"side","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}]},
         "types": "",
         "rules": [],
         "helpers": []
        }
        """
      Then its task is:
        """
        Write the body of:

        ```ts
        export function area(figure: T.Figure): number {
          // your statements
        }
        ```

        The types module is already imported as T (`import * as T from '../types/index.ts'`): write T.<name> only for the names declared in it below, and import nothing else. It holds:
        ```ts
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        export type Figure =
          | { readonly kind: 'circle'; readonly radius: number }
          | { readonly kind: 'square'; readonly side: number };
        ```

        The rules the function must satisfy, every one:

        Requirements:
        - Money is a whole number of cents (50.00 is 5000). Money and int results must be whole numbers: round exactly as the rules say, with Math.floor, Math.ceil or Math.round.
        - Return a value of type number.
        - Tell a union's variants apart with a switch on its kind field, and handle every variant.
        - Handle every input the types allow, and never throw.
        - No imports, no I/O, no Date, no Math.random, no console, no async, no classes, no global state.
        - No `any`, no type assertions (`as`), no non-null assertions (`!`), no @ts- comments.
        - Build an object whose keys you compute with Object.fromEntries, never by assigning obj[key] = value.
        - Machine fields hold state names as strings, such as input.cart.status === 'paid'.
        - Lists may hold thousands of items: to find items by a key inside a loop, build a Map once before the loop, rather than search a list on each pass.
        """
