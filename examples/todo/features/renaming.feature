Feature: Renaming todos
  A person keeps a list of things to do, and renames a todo as plans change.

  @id:rename-trims-title
  Rule: Renaming an open todo gives it the new title, with the white space at both ends removed

    Scenario: a new title
      Given an open todo titled "Buy milk"
      When it is renamed to "Buy oat milk"
      Then its title is "Buy oat milk"

    Scenario: white space around the new title is dropped
      Given an open todo titled "Call Ada"
      When it is renamed to:
        """
            Call Grace
        """
      Then its title is "Call Grace"

  @id:rename-needs-words
  Rule: A new title that is empty once the white space at both ends is removed leaves the title as it was

    Scenario: an empty title
      Given an open todo titled "Water plants"
      When it is renamed to ""
      Then its title is "Water plants"

    Scenario: a title that is only a line break
      Given an open todo titled "Water plants"
      When it is renamed to:
        """


        """
      Then its title is "Water plants"

  @id:finished-todo-keeps-title
  Rule: A todo that is done or archived keeps its title when it is renamed

    Scenario: renaming a done todo
      Given a done todo titled "File taxes"
      When it is renamed to "File taxes again"
      Then its title is "File taxes"

    Scenario: renaming an archived todo
      Given an archived todo titled "Old plan"
      When it is renamed to "New plan"
      Then its title is "Old plan"
