Feature: Names
  Pickle turns the names in a shape file into the names of generated code and paths, and checks
  that the shape file writes each name in the right form. Letters here are the unaccented letters
  from a to z and from A to Z; digits are 0 to 9.

  @id:words
  Rule: A name splits into lowercase words: at every character that is not a letter or digit, which is dropped; between a lowercase letter or digit and an uppercase letter after it; and, in a run of two or more uppercase letters that a lowercase letter follows, before the run's last uppercase letter

    Scenario Outline: splitting a name into words
      When the name "<name>" is split into words
      Then the words are "<words>"

      Examples:
        | name                    | words                   |
        | applyCoupon             | apply coupon            |
        | ApplyCoupon             | apply coupon            |
        | apply-coupon            | apply coupon            |
        | discount_never_negative | discount never negative |
        | CartItem                | cart item               |
        | HTTPServer              | http server             |
        | getHTTPResponseCode     | get http response code  |
        | aBC                     | a bc                    |
        | aBCd                    | a b cd                  |
        | ABCDef                  | abc def                 |
        | AAbBBc                  | a ab b bc               |
        | cartItem2               | cart item2              |
        | item2Box                | item2 box               |
        | 2ndPlace                | 2nd place               |
        | A1B                     | a1 b                    |
        | --a  b--                | a b                     |
        | über.café               | ber caf                 |
        | ---                     |                         |
        |                         |                         |

  @id:camel-case
  Rule: Camel case joins the words of a name with nothing between them, keeping the first word as it is and starting every later word with its first character in upper case

    Scenario Outline: writing a name in camel case
      When the name "<name>" is written in camel case
      Then the result is "<result>"

      Examples:
        | name         | result      |
        | apply-coupon | applyCoupon |
        | ApplyCoupon  | applyCoupon |
        | applyCoupon  | applyCoupon |
        | HTTPServer   | httpServer  |
        | a_b_c        | aBC         |
        | page 2nd     | page2nd     |
        | --           |             |

  @id:pascal-case
  Rule: Pascal case joins the words of a name with nothing between them, starting every word with its first character in upper case

    Scenario Outline: writing a name in pascal case
      When the name "<name>" is written in pascal case
      Then the result is "<result>"

      Examples:
        | name         | result      |
        | applyCoupon  | ApplyCoupon |
        | cart_status  | CartStatus  |
        | HTTPServer   | HttpServer  |
        | x            | X           |
        | 2nd-place    | 2ndPlace    |
        |              |             |

  @id:kebab-case
  Rule: Kebab case joins the words of a name with hyphens

    Scenario Outline: writing a name in kebab case
      When the name "<name>" is written in kebab case
      Then the result is "<result>"

      Examples:
        | name           | result         |
        | applyCoupon    | apply-coupon   |
        | CartItem       | cart-item      |
        | HTTPServer     | http-server    |
        | discount_rules | discount-rules |
        | __             |                |

  @id:kebab-case-is-stable @pattern:idempotent
  Rule: Writing a kebab-case name in kebab case again changes nothing

    Scenario: kebab case twice
      When the name "Apply Coupon" is written in kebab case twice
      Then the result is "apply-coupon"

  @id:snake-case
  Rule: Snake case joins the words of a name with underscores

    Scenario Outline: writing a name in snake case
      When the name "<name>" is written in snake case
      Then the result is "<result>"

      Examples:
        | name        | result       |
        | CartStatus  | cart_status  |
        | applyCoupon | apply_coupon |
        | HTTPServer  | http_server  |
        | a-b         | a_b          |
        |             |              |

  @id:snake-case-is-stable @pattern:idempotent
  Rule: Writing a snake-case name in snake case again changes nothing

    Scenario: snake case twice
      When the name "CartStatus" is written in snake case twice
      Then the result is "cart_status"

  @id:plural
  Rule: The plural of a word that ends in y after any character other than a lowercase a, e, i, o or u replaces that y with ies; otherwise a word that ends in s, x, z, ch or sh adds es; any other word adds s

    Scenario Outline: the plural of a word
      When the plural of "<word>" is taken
      Then the result is "<plural>"

      Examples:
        | word     | plural     |
        | cart     | carts      |
        | box      | boxes      |
        | class    | classes    |
        | quiz     | quizes     |
        | church   | churches   |
        | wish     | wishes     |
        | category | categories |
        | day      | days       |
        | key      | keys       |
        | y        | ys         |
        | 2y       | 2ies       |
        | Ay       | Aies       |
        | BOX      | BOXs       |
        | cartY    | cartYs     |
        |          | s          |

  @id:collection-path
  Rule: The collection path of an entity joins the words of its name with hyphens, with the last word made plural; a name with no words gives items

    Scenario Outline: the collection path of an entity
      When the collection path of "<entity>" is taken
      Then the result is "<path>"

      Examples:
        | entity     | path         |
        | Cart       | carts        |
        | CartItem   | cart-items   |
        | Address    | addresses    |
        | Category   | categories   |
        | HTTPServer | http-servers |
        | --         | items        |
        |            | items        |

  @id:camel-names
  Rule: A name is in camel case when it starts with a lowercase letter and every other character is a letter or a digit

    Scenario Outline: checking for camel case
      When the name "<name>" is checked for camel case
      Then the answer is <answer>

      Examples:
        | name         | answer |
        | applyCoupon  | yes    |
        | a            | yes    |
        | a1B2         | yes    |
        | ApplyCoupon  | no     |
        | apply-coupon | no     |
        | apply_coupon | no     |
        | 1abc         | no     |
        | café         | no     |
        |              | no     |

  @id:pascal-names
  Rule: A name is in pascal case when it starts with an uppercase letter and every other character is a letter or a digit

    Scenario Outline: checking for pascal case
      When the name "<name>" is checked for pascal case
      Then the answer is <answer>

      Examples:
        | name       | answer |
        | CartItem   | yes    |
        | X          | yes    |
        | HTTP2      | yes    |
        | cartItem   | no     |
        | Cart Item  | no     |
        | Cart_Item  | no     |
        |            | no     |

  @id:state-names
  Rule: A name is a state name when it starts with a lowercase letter and every other character is a lowercase letter, a digit or an underscore

    Scenario Outline: checking a state name
      When the name "<name>" is checked as a state name
      Then the answer is <answer>

      Examples:
        | name       | answer |
        | open       | yes    |
        | in_review  | yes    |
        | step_2     | yes    |
        | a_         | yes    |
        | InReview   | no     |
        | inReview   | no     |
        | in-review  | no     |
        | _open      | no     |
        | 2nd        | no     |
        |            | no     |

  @id:reserved-names
  Rule: A name is reserved when, ignoring letter case, it is one of the words that generated code uses itself, which are exactly the reserved words in the examples below

    Scenario Outline: checking whether a name is reserved
      When the name "<name>" is checked for being reserved
      Then the answer is <answer>

      Examples: the reserved words
        | name      | answer |
        | id        | yes    |
        | input     | yes    |
        | output    | yes    |
        | result    | yes    |
        | error     | yes    |
        | type      | yes    |
        | class     | yes    |
        | function  | yes    |
        | return    | yes    |
        | default   | yes    |
        | new       | yes    |
        | delete    | yes    |
        | import    | yes    |
        | export    | yes    |
        | const     | yes    |
        | let       | yes    |
        | var       | yes    |
        | this      | yes    |
        | null      | yes    |
        | undefined | yes    |
        | true      | yes    |
        | false     | yes    |
        | void      | yes    |
        | typeof    | yes    |
        | problems  | yes    |
        | source    | yes    |
        | row       | yes    |
        | rows      | yes    |
        | body      | yes    |
        | fields    | yes    |
        | record    | yes    |
        | request   | yes    |
        | raw       | yes    |
        | ports     | yes    |
        | tx        | yes    |
        | unmet     | yes    |
        | broken    | yes    |
        | updated   | yes    |
        | items     | yes    |

      Examples: other names, and letter case
        | name      | answer |
        | ID        | yes    |
        | Type      | yes    |
        | PROBLEMS  | yes    |
        | total     | no     |
        | ids       | no     |
        | item      | no     |
        | in put    | no     |
        |           | no     |

  @id:keywords
  Rule: A name is a keyword when it is a word that JavaScript in strict mode does not allow as the name of a variable or parameter, exactly as written, letter case included; the keywords are exactly those in the examples below

    Scenario Outline: checking whether a name is a keyword
      When the name "<name>" is checked for being a keyword
      Then the answer is <answer>

      Examples: the keywords
        | name       | answer |
        | arguments  | yes    |
        | await      | yes    |
        | break      | yes    |
        | case       | yes    |
        | catch      | yes    |
        | class      | yes    |
        | const      | yes    |
        | continue   | yes    |
        | debugger   | yes    |
        | default    | yes    |
        | delete     | yes    |
        | do         | yes    |
        | else       | yes    |
        | enum       | yes    |
        | eval       | yes    |
        | export     | yes    |
        | extends    | yes    |
        | false      | yes    |
        | finally    | yes    |
        | for        | yes    |
        | function   | yes    |
        | if         | yes    |
        | implements | yes    |
        | import     | yes    |
        | in         | yes    |
        | instanceof | yes    |
        | interface  | yes    |
        | let        | yes    |
        | new        | yes    |
        | null       | yes    |
        | package    | yes    |
        | private    | yes    |
        | protected  | yes    |
        | public     | yes    |
        | return     | yes    |
        | static     | yes    |
        | super      | yes    |
        | switch     | yes    |
        | this       | yes    |
        | throw      | yes    |
        | true       | yes    |
        | try        | yes    |
        | typeof     | yes    |
        | var        | yes    |
        | void       | yes    |
        | while      | yes    |
        | with       | yes    |
        | yield      | yes    |

      Examples: words that may name a variable
        | name       | answer |
        | type       | no     |
        | async      | no     |
        | of         | no     |
        | get        | no     |
        | set        | no     |
        | from       | no     |
        | undefined  | no     |
        | value      | no     |
        | Class      | no     |
        | IF         | no     |
        | classes    | no     |
        | in_        | no     |
        | constructor | no     |
        |            | no     |
