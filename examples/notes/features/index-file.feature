Feature: The index file
  A folder's index is kept in its own note, index.md, so that it can be read like any other note.
  Writing it is a workflow that uses the indexing workflow; index.md is left out of the index, so
  writing it again gives the same file.

  @id:index-file
  Rule: Writing a folder's index writes the folder's index to the path of the folder, "/" and "index.md", as the line "# Index", an empty line, and for each note of the index, in order, a line of "- [", its title, "](", the part of its path after the last "/", ")" and then, for each of its tags, " #" and the tag; each line followed by a line break; the result is the number of notes written

    Scenario: writing the index
      Given the folder "notes" lists "b.md", "a.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        #fruit
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit #yellow
        """
      When the index of the folder "notes" is written
      Then 2 notes were written
      And "notes/index.md" was written as these lines, each followed by a line break:
        """
        # Index

        - [Apples](a.md) #fruit
        - [b](b.md) #fruit #yellow
        """

    Scenario: an empty folder still gets an index
      Given the folder "empty" lists nothing
      When the index of the folder "empty" is written
      Then 0 notes were written
      And "empty/index.md" was written as these lines, each followed by a line break:
        """
        # Index

        """

    Scenario: the index is written once
      Given the folder "notes" lists "a.md"
      And reading "notes/a.md" answers:
        """
        # A
        """
      When the index of the folder "notes" is written
      Then exactly one file was written
