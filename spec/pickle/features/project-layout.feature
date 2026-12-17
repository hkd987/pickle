Feature: Where a build keeps its files
  A build keeps everything it writes inside the project's .pickle folder. The cache, which holds
  every model output that passed the gates, is committed; the generated app, the report, the files
  sent back to the model and the releases are not.

  Paths and lists of parts are written as JSON.

  @id:joined-path
  Rule: A joined path is the parts that are not empty, in their order, joined by a slash, with every run of two or more slashes in the result made one slash

    Scenario Outline: joining parts
      When the parts <parts> are joined
      Then the path is <path>

      Examples:
        | parts                   | path            |
        | ["/a/", "/b", "", "c"]  | "/a/b/c"        |
        | ["a", "b"]              | "a/b"           |
        | []                      | ""              |
        | ["", ""]                | ""              |
        | ["/p", ".pickle/cache"] | "/p/.pickle/cache" |
        | ["a//b", "c/"]          | "a/b/c/"        |
        | ["/"]                   | "/"             |
        | ["/", "/"]              | "/"             |
        | ["a", "/"]              | "a/"            |

  @id:project-layout
  Rule: The layout of a project's folder has the folder as its root, and as its cache, build, app, report, rejected and releases the folder joined with ".pickle/cache", ".pickle/build", ".pickle/build/app", ".pickle/build/report.json", ".pickle/build/rejected" and ".pickle/releases"

    Scenario: a project's folder
      When the layout of the folder "/p" is found
      Then the layout is:
        """
        {"root": "/p", "cache": "/p/.pickle/cache", "build": "/p/.pickle/build", "app": "/p/.pickle/build/app",
         "report": "/p/.pickle/build/report.json", "rejected": "/p/.pickle/build/rejected", "releases": "/p/.pickle/releases"}
        """

    Scenario: a folder that ends in a slash keeps it as its root
      When the layout of the folder "/home/ada/shop/" is found
      Then the layout is:
        """
        {"root": "/home/ada/shop/", "cache": "/home/ada/shop/.pickle/cache", "build": "/home/ada/shop/.pickle/build",
         "app": "/home/ada/shop/.pickle/build/app", "report": "/home/ada/shop/.pickle/build/report.json",
         "rejected": "/home/ada/shop/.pickle/build/rejected", "releases": "/home/ada/shop/.pickle/releases"}
        """

    Scenario: the folder pickle runs in
      When the layout of the folder "" is found
      Then the layout is:
        """
        {"root": "", "cache": ".pickle/cache", "build": ".pickle/build", "app": ".pickle/build/app",
         "report": ".pickle/build/report.json", "rejected": ".pickle/build/rejected", "releases": ".pickle/releases"}
        """

  @id:cache-file
  Rule: The cache file of a unit is its path inside the cache folder: for a rule tree, "rule-trees/", the rule's id and ".json"; for logic, "logic/", the name of its function or operation in kebab case and ".json"; for steps, "steps/", the slug of its feature file and ".json"; and for a rule's stored examples, "examples/", the rule's id and ".json"

    Scenario Outline: the cache file of each kind of unit
      When the cache file of the <kind> unit "<name>" is found
      Then the cache file is "<file>"

      Examples:
        | kind      | name                            | file                          |
        | rule-tree | never-negative                  | rule-trees/never-negative.json |
        | logic     | applyCoupon                     | logic/apply-coupon.json       |
        | logic     | HTTPServer                      | logic/http-server.json        |
        | logic     | greet                           | logic/greet.json              |
        | steps     | features/discounts.feature      | steps/discounts.json          |
        | steps     | features/cart/discounts.feature | steps/cart-discounts.json     |
        | examples  | never-negative                  | examples/never-negative.json  |
