Feature: JSON text
  Pickle writes JSON in two forms. Canonical JSON is the form it hashes: equal values always give
  the same text. Pretty JSON is the form of the files people review and diff.

  Values are written as JSON.stringify writes them: strings and keys in double quotes with JSON's
  escapes, and numbers in JavaScript's shortest form, so -0 is written 0 and 1e21 is written 1e+21.
  Object keys are sorted by their UTF-16 code units, so "10" comes before "9", upper case before
  lower case, and an emoji before a letter like "ﬁ". JSON.stringify would put keys that look like
  whole numbers first.

  In the examples, a value is written as JSON, and \n in a cell is a line break.

  @id:canonical-json
  Rule: Canonical JSON writes a value with no whitespace between its parts and with the keys of every object in order of their UTF-16 code units; strings, keys and numbers are written as JSON.stringify writes them

    Scenario Outline: writing canonical JSON
      When this value is written as canonical JSON:
        """
        <value>
        """
      Then the text is:
        """
        <text>
        """

      Examples:
        | value                                 | text                            |
        | null                                  | null                            |
        | true                                  | true                            |
        | false                                 | false                           |
        | 0                                     | 0                               |
        | -0                                    | 0                               |
        | 1.50                                  | 1.5                             |
        | -12                                   | -12                             |
        | 1e21                                  | 1e+21                           |
        | 1E-7                                  | 1e-7                            |
        | 123456789012345678901234567890        | 1.2345678901234568e+29          |
        | ""                                    | ""                              |
        | "plain"                               | "plain"                         |
        | "say \"hi\""                          | "say \"hi\""                    |
        | "a\\\\b"                              | "a\\\\b"                        |
        | "tab\there"                           | "tab\there"                     |
        | "line\\nbreak"                        | "line\\nbreak"                  |
        | "\u00e9t\u00e9"                       | "été"                           |
        | "\u001f"                              | "\u001f"                        |
        | "\ud800"                              | "\ud800"                        |
        | "\ud83d\ude00"                        | "😀"                            |
        | []                                    | []                              |
        | {}                                    | {}                              |
        | [ 1, [ 2, {} ], "x" ]                 | [1,[2,{}],"x"]                  |
        | [[[]]]                                | [[[]]]                          |
        | {"b": 1, "a": [true, null]}           | {"a":[true,null],"b":1}         |
        | {"b": {"d": 1, "c": 2}, "a": 0}       | {"a":0,"b":{"c":2,"d":1}}       |
        | [{"z": 1, "y": 2}, {"x": [{"w": 3, "v": 4}]}] | [{"y":2,"z":1},{"x":[{"v":4,"w":3}]}] |
        | {"10": 1, "9": 2, "a": 3}             | {"10":1,"9":2,"a":3}            |
        | {"é": 1, "z": 2, "Z": 3, "_": 4}      | {"Z":3,"_":4,"z":2,"é":1}       |
        | {"ﬁ": 1, "😀": 2}                     | {"😀":2,"ﬁ":1}                  |
        | {"b": 1, "": 2}                       | {"":2,"b":1}                    |
        | {"a b": "c d", "a": " "}              | {"a":" ","a b":"c d"}           |
        | {"__proto__": 1, "constructor": 2}    | {"__proto__":1,"constructor":2} |
        | {"x\"y": 1}                           | {"x\"y":1}                      |

  @id:pretty-json
  Rule: Pretty JSON writes each item of a list that is not empty, and each key of an object that is not empty, on a line of its own, indented two spaces more than the line the list or object starts on, with a comma after every item but the last; a key is followed by a colon and a space; an empty list is written [] and an empty object {}; keys are in the order canonical JSON uses; strings, keys and numbers are written as JSON.stringify writes them; and the text ends with a line break

    Scenario Outline: writing a value that takes one line as pretty JSON
      When this value is written as pretty JSON:
        """
        <value>
        """
      Then the text is these lines, then a line break:
        """
        <text>
        """

      Examples:
        | value          | text           |
        | null           | null           |
        | -0             | 0              |
        | 1e21           | 1e+21          |
        | "say \"hi\""   | "say \"hi\""   |
        | "\u00e9"       | "é"            |
        | []             | []             |
        | {}             | {}             |
        | [[]]           | [\n  []\n]     |
        | {"a": {}}      | {\n  "a": {}\n} |

    Scenario: writing a list as pretty JSON
      When this value is written as pretty JSON:
        """
        [1, "two", null, [3, 4], {"b": false, "a": true}]
        """
      Then the text is these lines, then a line break:
        """
        [
          1,
          "two",
          null,
          [
            3,
            4
          ],
          {
            "a": true,
            "b": false
          }
        ]
        """

    Scenario: writing nested objects as pretty JSON
      When this value is written as pretty JSON:
        """
        {"name": "pickle", "build": {"propertyRuns": 300, "models": []}, "10": "ten", "9": "nine"}
        """
      Then the text is these lines, then a line break:
        """
        {
          "10": "ten",
          "9": "nine",
          "build": {
            "models": [],
            "propertyRuns": 300
          },
          "name": "pickle"
        }
        """

    Scenario: writing deeply nested values as pretty JSON
      When this value is written as pretty JSON:
        """
        {"a": [{"b": [[], {}, [{"c": "line\nbreak"}]]}]}
        """
      Then the text is these lines, then a line break:
        """
        {
          "a": [
            {
              "b": [
                [],
                {},
                [
                  {
                    "c": "line\nbreak"
                  }
                ]
              ]
            }
          ]
        }
        """
