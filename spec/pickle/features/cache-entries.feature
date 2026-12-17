Feature: What a cache entry gives back
  The cache keeps each model output that passed the gates under a key: a hash of everything the
  output was made from. An entry gives back its output only for the key it was made for, so a
  build never reuses an output made from something that has since changed. A rule's stored
  examples, the counterexamples its property once found, are kept only while the signature of its
  function or operation is the same.

  Entries, keys, lists and examples are written as JSON. An entry that is missing is written as
  null.

  @id:cached-text
  Rule: The cached text of an entry, for a key and a field, is the entry's value of that field when the entry is an object whose "key" is exactly that key and that value is text; otherwise there is none, because "There is no cache entry." when the entry is not an object, "The cache entry was made for another key." when its "key" is not exactly that key, and otherwise "The cache entry has no text " followed by the field's name and a full stop

    Scenario: an entry made for the key
      When the "body" of this entry is read for the key "k1":
        """
        {"key": "k1", "operation": "applyCoupon", "body": "return input.total;"}
        """
      Then the cached text is "return input.total;"

    Scenario: an entry made for another key
      When the "body" of this entry is read for the key "k2":
        """
        {"key": "k1", "body": "return input.total;"}
        """
      Then there is no cached text, because "The cache entry was made for another key."

    Scenario: a missing entry
      When the "body" of this entry is read for the key "k1":
        """
        null
        """
      Then there is no cached text, because "There is no cache entry."

    Scenario Outline: an entry that is not an object
      When the "source" of this entry is read for the key "k1":
        """
        <entry>
        """
      Then there is no cached text, because "There is no cache entry."

      Examples:
        | entry                          |
        | [{"key": "k1", "source": "x"}] |
        | "k1"                           |
        | 3                              |

    Scenario Outline: an entry without the text
      When the "source" of this entry is read for the key "k1":
        """
        <entry>
        """
      Then there is no cached text, because "The cache entry has no text source."

      Examples:
        | entry                                |
        | {"key": "k1"}                        |
        | {"key": "k1", "source": 3}           |
        | {"key": "k1", "source": null}        |
        | {"key": "k1", "source": ["a", "b"]}  |
        | {"key": "k1", "body": "return 1;"}   |

    Scenario: an empty text is still text
      When the "source" of this entry is read for the key "k1":
        """
        {"key": "k1", "source": ""}
        """
      Then the cached text is ""

    Scenario: an entry with no key is made for no key
      When the "body" of this entry is read for the key "":
        """
        {"body": "return 1;"}
        """
      Then there is no cached text, because "The cache entry was made for another key."

  @id:cached-examples
  Rule: The cached examples of an entry, for a signature, are the entry's "examples" when the entry is an object whose "signature" is exactly that signature and whose "examples" are a list; otherwise there are none

    Scenario: examples stored for the same signature
      When the examples of this entry are read for the signature "sig-1":
        """
        {"rule": "never-negative", "signature": "sig-1", "examples": [{"percent": 5}, {"percent": 100}]}
        """
      Then the cached examples are [{"percent": 5}, {"percent": 100}]

    Scenario Outline: no examples to give back
      When the examples of this entry are read for the signature "sig-1":
        """
        <entry>
        """
      Then the cached examples are []

      Examples:
        | entry                                                 |
        | {"rule": "r", "signature": "sig-2", "examples": [1]}  |
        | {"rule": "r", "examples": [1]}                        |
        | {"rule": "r", "signature": "sig-1", "examples": 1}    |
        | {"rule": "r", "signature": "sig-1"}                   |
        | null                                                  |
        | [{"signature": "sig-1", "examples": [1]}]             |

  @id:with-example
  Rule: A list of examples with one more example is the list as it is when an example in it has the same canonical text as the new one, and otherwise the list with the new example added at the end

    Scenario Outline: adding an example
      When the example <example> is added to the examples <examples>
      Then the examples are <result>

      Examples:
        | examples                       | example                | result                                               |
        | []                             | {"percent": 5}         | [{"percent": 5}]                                     |
        | [{"percent": 5}]               | {"percent": 100}       | [{"percent": 5}, {"percent": 100}]                   |
        | [{"percent": 5}]               | {"percent": 5}         | [{"percent": 5}]                                     |
        | [{"a": 1, "b": 2}]             | {"b": 2, "a": 1}       | [{"a": 1, "b": 2}]                                   |
        | [{"a": [1, 2]}]                | {"a": [2, 1]}          | [{"a": [1, 2]}, {"a": [2, 1]}]                       |
        | [1, "1"]                       | 1                      | [1, "1"]                                             |
        | [null]                         | false                  | [null, false]                                        |
