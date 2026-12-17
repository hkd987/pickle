Feature: Indexing a folder of notes
  The index of a folder lists its notes with their titles and tags. Indexing is a workflow: it asks
  the files port for the folder's names and for each note's text, and changes nothing.

  @id:index-lists-notes
  Rule: The index of a folder holds a note for each name the folder lists that ends in ".md", except "index.md", in the order of the names' UTF-16 code units; a note's path is the folder, "/" and its name, and its title and tags are those of the text that reading its path answers; a name whose reading answers nothing is left out

    Scenario: indexing a folder
      Given the folder "notes" lists "b.md", "index.md", "photo.png", "a.md"
      And reading "notes/a.md" answers:
        """
        # Apples
        Crisp. #fruit
        """
      And reading "notes/b.md" answers:
        """
        bananas #fruit #yellow
        """
      When the folder "notes" is indexed
      Then the index is:
        """
        [{"path": "notes/a.md", "title": "Apples", "tags": ["fruit"]},
         {"path": "notes/b.md", "title": "b", "tags": ["fruit", "yellow"]}]
        """
      And the files read are "notes/a.md", "notes/b.md", in that order

    Scenario: a note that cannot be read is left out
      Given the folder "notes" lists "gone.md", "kept.md"
      And reading "notes/kept.md" answers:
        """
        kept #here
        """
      When the folder "notes" is indexed
      Then the index is:
        """
        [{"path": "notes/kept.md", "title": "kept", "tags": ["here"]}]
        """

    Scenario: an empty folder
      Given the folder "notes" lists nothing
      When the folder "notes" is indexed
      Then the index is:
        """
        []
        """
      And no file is read

  @id:index-writes-nothing
  Rule: Indexing a folder writes no file

    Scenario: indexing writes nothing
      Given the folder "notes" lists "a.md"
      And reading "notes/a.md" answers:
        """
        # A
        """
      When the folder "notes" is indexed
      Then no file is written
