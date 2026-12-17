Feature: Technology words
  Feature files say what the business needs in its own words; the profile decides how. So pickle
  refuses a feature file that names a technology, such as a database or a data format, unless the
  project is about that technology: the project's subject words, from its settings file, may be
  used.

  Texts, words and the word found are written as JSON. Unless a scenario says otherwise, there are
  no subject words.

  @id:technology-word-list
  Rule: The technology words are a fixed list of thirty-one words and phrases, given in order by the scenario below

    Scenario: listing the technology words
      When the technology words are listed
      Then they are:
        """
        ["sql", "sqlite", "postgres", "postgresql", "mysql", "mongodb", "database", "http", "https", "api", "endpoint", "json", "xml", "yaml", "graphql", "url", "typescript", "javascript", "bun", "nodejs", "react", "docker", "kubernetes", "redis", "kafka", "jwt", "oauth", "status code", "request body", "response body", "query string"]
        """

  @id:technology-word-form
  Rule: Only a technology word made of the lowercase letters a to z and the digits 0 to 9, in one or more groups joined by single spaces, can be found in a text; any other word in the list, such as an empty one, one with another character, one with a space at either end, or one with two spaces in a row, is never found

    Scenario Outline: finding only words of letters, digits and single spaces
      Given the technology words <words>
      When the technology word is found in <text>
      Then the word found is <found>

      Examples:
        | words              | text                  | found          |
        | ["status code"]    | "the status code"     | "status code"  |
        | ["2fa"]            | "with 2fa on"         | "2fa"          |
        | ["", "a"]          | "a"                   | "a"            |
        | [""]               | "a b"                 | ""             |
        | ["c++"]            | "c++ is fast"         | ""             |
        | ["Json"]           | "Json"                | ""             |
        | [" api"]           | "the api"             | ""             |
        | ["api "]           | "the api"             | ""             |
        | ["status  code"]   | "status  code"        | ""             |
        | ["full-text"]      | "full-text"           | ""             |
        | ["café"]           | "café"                | ""             |
        | ["full-text", "a"] | "full-text a"         | "a"            |

  @id:technology-word-spelling
  Rule: A technology word is found where the text spells it with each letter in either case, using only the 26 letters a to z, so that the long s and the Kelvin sign match no letter; each digit as written; and each space between its groups as one or more white space characters, as JavaScript's regular expressions mean white space

    Scenario Outline: spelling a technology word in a text
      Given the technology words <words>
      When the technology word is found in <text>
      Then the word found is <found>

      Examples:
        | words           | text                  | found                 |
        | ["json"]        | "Some JSON here"      | "JSON"                |
        | ["json"]        | "jSoN"                | "jSoN"                |
        | ["json"]        | "jſon"                | ""                    |
        | ["kafka"]       | "\u212Aafka"          | ""                    |
        | ["kafka"]       | "Kafka"               | "Kafka"               |
        | ["web3"]        | "WEB3"                | "WEB3"                |
        | ["status code"] | "Status\tCode"        | "Status\tCode"        |
        | ["status code"] | "status\u00a0code"    | "status\u00a0code"    |
        | ["status code"] | "status \\n\t code"   | "status \\n\t code"   |
        | ["status code"] | "statuscode"          | ""                    |
        | ["status code"] | "status_code"         | ""                    |
        | ["json"]        | "\uff4a\uff53\uff4f\uff4e" | ""               |

  @id:technology-word-alone
  Rule: A technology word is found only where it stands alone: the character just before it, if there is one, and the character just after it, if there is one, are neither a letter a to z in either case, nor a digit 0 to 9, nor an underscore

    Scenario Outline: finding a technology word only where it stands alone
      Given the technology words <words>
      When the technology word is found in <text>
      Then the word found is <found>

      Examples:
        | words    | text                 | found  |
        | ["json"] | "json"               | "json" |
        | ["json"] | "jsonl"              | ""     |
        | ["json"] | "my_json"            | ""     |
        | ["json"] | "json2"              | ""     |
        | ["json"] | "2json"              | ""     |
        | ["json"] | "(json)"             | "json" |
        | ["json"] | "json-schema"        | "json" |
        | ["json"] | "éjson"              | "json" |
        | ["json"] | "jsonſ"              | "json" |
        | ["api"]  | "the API's shape"    | "API"  |
        | ["api"]  | "apis and an api"    | "api"  |

  @id:technology-word-search
  Rule: Searching a text for technology words starts at its start; at the first place where any technology word is found, the first of the words, in the order given, that is found there is taken, and the search goes on just after it

    Scenario Outline: taking the first word found at the first place
      Given the technology words <words>
      And the subject words <subjects>
      When the technology word is found in <text>
      Then the word found is <found>

      Examples:
        | words                      | subjects  | text            | found          |
        | ["sql", "sqlite"]          | []        | "sqlite"        | "sqlite"       |
        | ["status", "status code"]  | []        | "status code"   | "status"       |
        | ["status code", "status"]  | []        | "status code"   | "status code"  |
        | ["code", "status code"]    | []        | "status code"   | "status code"  |
        | ["a b", "b c"]             | []        | "a b c"         | "a b"          |
        | ["a b", "b c"]             | ["a b"]   | "a b c"         | ""             |
        | ["b c", "a b"]             | ["a b"]   | "a b c"         | ""             |
        | ["a b", "c"]               | ["a b"]   | "a b c"         | "c"            |

  @id:technology-word-subject
  Rule: The technology word found in a text is the first word taken, as the text writes it, whose form with its letters in lower case and each run of white space as one space is not one of the subject words, as they are written; it is empty text when there is none

    Scenario Outline: skipping the subject words
      Given the technology words <words>
      And the subject words <subjects>
      When the technology word is found in <text>
      Then the word found is <found>

      Examples:
        | words                      | subjects                  | text                                  | found        |
        | ["json", "typescript"]     | ["json"]                  | "Write the JSON as TypeScript would"  | "TypeScript" |
        | ["json", "typescript"]     | ["json", "typescript"]    | "Write the JSON as TypeScript would"  | ""           |
        | ["status code"]            | ["status code"]           | "The Status  Code is kept"            | ""           |
        | ["status code"]            | ["status code"]           | "status\tcode"                        | ""           |
        | ["status code"]            | ["Status Code"]           | "status code"                         | "status code" |
        | ["api"]                    | []                        | "no words here"                       | ""           |
        | ["api", "url"]             | ["api"]                   | "api url api"                         | "url"        |
        | []                         | []                        | "anything at all"                     | ""           |
        | ["api"]                    | ["api"]                   | ""                                    | ""           |
