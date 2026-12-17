Feature: Note titles
  A note is a Markdown file. Its title is its first heading, so that a list of notes reads well
  without opening them, and its file name when it has no heading.

  @id:title-from-heading
  Rule: A note's title is the text after "# " on its first line that starts with "# " and has more than white space after it, with the white space at both ends of that text removed; a note with no such line is titled by its file name: the part of its path after the last "/", without a ".md" ending

    Scenario: the first heading names the note
      When the title of the note "notes/shop.md" is read from this text:
        """
        Some words before the heading.
        # Groceries
        # A later heading
        """
      Then the title is "Groceries"

    Scenario: a heading's own white space is not part of the title
      When the title of the note "notes/shop.md" is read from this text:
        """
        #    Spaced   out
        """
      Then the title is:
        """
        Spaced   out
        """

    Scenario: smaller headings and empty headings do not count
      When the title of the note "notes/2024/plans.md" is read from this text:
        """
        ## A smaller heading
        #
        #nospace
        """
      Then the title is "plans"

    Scenario Outline: a note with no heading is titled by its file name
      When the title of the note "<path>" is read from this text:
        """
        no heading here
        """
      Then the title is "<title>"

      Examples:
        | path                 | title          |
        | notes/plans.md       | plans          |
        | plans.md             | plans          |
        | a/b/c/Zoë's list.md  | Zoë's list     |
        | notes/readme.txt     | readme.txt     |
        | notes/.md            |                |
