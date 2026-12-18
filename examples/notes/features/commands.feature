Feature: The notes command line
  The library can also be run as the command notes. Its shape file's command names two commands:
  `notes index` writes a folder's index, and `notes list` shows the notes in it. Each command runs a
  workflow whose parameters are its options and whose result is the exit code. A workflow shows what
  it did through the terminal port: each text it shows is a line of its own.

  pickle writes the command line itself from the shape file: reading the arguments, the help, and
  the mistakes, such as an unknown option. So these rules are only about what the two workflows do.
  The scenarios run them as a shell would, through the command line, on fake ports.

  @id:index-command
  Rule: Running the index command for a folder, "." when the folder is empty text, writes the folder's index and shows "Indexed ", the number of notes written, " note" when that number is 1 and " notes" otherwise, " in ", the folder, "/index.md" and "."; with dry run it writes nothing and shows "Would index ", the number of notes in the folder's index, " note" or " notes" in the same way, " in ", the folder, "/index.md" and "."; either way the exit code is 0

    Scenario: indexing a folder
      Given the folder "notes" lists "a.md", "b.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit
        """
      When the command line is run with "index --dir notes"
      Then it exits with 0
      And "notes/index.md" was written
      And the terminal shows "Indexed 2 notes in notes/index.md."

    Scenario: a dry run writes nothing
      Given the folder "notes" lists "a.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        """
      When the command line is run with "index --dir notes --dry-run"
      Then it exits with 0
      And no file is written
      And the terminal shows "Would index 1 note in notes/index.md."

    Scenario: the current folder, when no folder is given
      Given the folder "." lists nothing
      When the command line is run with "index"
      Then it exits with 0
      And "./index.md" was written
      And the terminal shows "Indexed 0 notes in ./index.md."

  @id:list-command
  Rule: Running the list command for a folder, "." when the folder is empty text, shows a line for each note in the folder's index, in order, that has the tag, or for every note when the tag is empty text: its path, ": ", its title and, for each of its tags, " #" and the tag; it writes nothing; when it shows no note it shows "No notes." and the exit code is 1, and otherwise the exit code is 0

    Scenario: listing every note of a folder
      Given the folder "notes" lists "a.md", "b.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        Crisp. #fruit
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit #yellow
        """
      When the command line is run with "list --dir notes"
      Then it exits with 0
      And no file is written
      And the terminal shows these lines, in order:
        """
        notes/a.md: Apples #fruit
        notes/b.md: b #fruit #yellow
        """

    Scenario: listing the notes with a tag
      Given the folder "notes" lists "a.md", "b.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        Crisp. #fruit
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit #yellow
        """
      When the command line is run with "list --dir notes --tag yellow"
      Then it exits with 0
      And no file is written
      And the terminal shows these lines, in order:
        """
        notes/b.md: b #fruit #yellow
        """

    Scenario: options in any order
      Given the folder "notes" lists "a.md", "b.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        Crisp. #fruit
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit #yellow
        """
      When the command line is run with "list --tag fruit --dir notes"
      Then it exits with 0
      And no file is written
      And the terminal shows these lines, in order:
        """
        notes/a.md: Apples #fruit
        notes/b.md: b #fruit #yellow
        """

    Scenario: no note has the tag
      Given the folder "notes" lists "a.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        """
      When the command line is run with "list --dir notes --tag red"
      Then it exits with 1
      And the terminal shows "No notes."
