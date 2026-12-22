Feature: Writing accepted pieces again
  Accepted code stays when a project moves to another model (docs/adr/0024), so a person who wants
  the current model's own version of a piece asks for it: pickle build --rewrite logic/double. A
  piece is a rule's tree, a body or a feature's step definitions, named by its file in the cache
  without its ending. pickle has the cache port set the file aside: the build then finds nothing
  there, and asks the model for the piece as if it were new. When the build passes, the new piece is
  written over the entry; when it fails, the build command has the port put the entry back, so a
  build that fails loses nothing.

  In these scenarios the cache port lists the files a step gives, in that order, and records each
  file it is told to set aside.

  @id:set-aside
  Rule: Setting aside the pieces that a rewrite text names, for a build that is a release or not, takes as pieces the text's parts between commas, each with the white space at its two ends removed, leaving out empty parts and any part that came before; with no pieces, it gives 0 and asks the cache port nothing; otherwise, for a release, it is refused with the reason "a release build asks no model, so it cannot rewrite anything", and asks the cache port nothing; otherwise, when a piece does not start with "rule-trees/", "logic/" or "steps/", or the piece followed by ".json" is not a file the cache port lists, it is refused for the first such piece, with the reason 'the cache holds no "', the piece, '" to rewrite: name a piece by its file in .pickle/cache, such as logic/double', and sets nothing aside; and otherwise it has the cache port set aside, for each piece in order, the piece followed by ".json", and gives how many pieces there are

    Scenario Outline: the pieces a text names are set aside
      Given the cache port lists these files:
        """
        ["examples/double-it.json", "logic/double.json", "logic/twice.json", "rule-trees/double-it.json", "steps/billing-double.json"]
        """
      When the pieces of "<text>" are set aside for a dev build
      Then it gives <count>
      And the files set aside are <files>

      Examples:
        | text                                                    | count | files                                                                        |
        | logic/double                                            | 1     | ["logic/double.json"]                                                        |
        | steps/billing-double,rule-trees/double-it, logic/twice  | 3     | ["steps/billing-double.json", "rule-trees/double-it.json", "logic/twice.json"] |
        | ,logic/double, ,logic/double,                           | 1     | ["logic/double.json"]                                                        |

    Scenario Outline: a text that names no piece asks the cache nothing
      When the pieces of "<text>" are set aside for a <mode> build
      Then it gives 0
      And the cache port was asked nothing

      Examples:
        | text | mode    |
        |      | dev     |
        |      | release |
        | , ,  | release |

    Scenario: a release build asks no model, so it rewrites nothing
      Given the cache port lists these files:
        """
        ["logic/double.json"]
        """
      When the pieces of "logic/double" are set aside for a release build
      Then it is refused with the reason:
        """
        a release build asks no model, so it cannot rewrite anything
        """
      And the cache port was asked nothing

    Scenario Outline: a piece the cache does not hold is refused, and nothing is set aside
      Given the cache port lists these files:
        """
        ["examples/double-it.json", "logic/double.json"]
        """
      When the pieces of "logic/double,<piece>,logic/none" are set aside for a dev build
      Then it is refused with the reason:
        """
        the cache holds no "<piece>" to rewrite: name a piece by its file in .pickle/cache, such as logic/double
        """
      And the files set aside are []

      Examples:
        | piece              |
        | logic/twice        |
        | double             |
        | logic/double.json  |
        | logic/Double       |
        | examples/double-it |
