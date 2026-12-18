Feature: Editing comments
  Members comment on tasks. A comment links to its task and to the member who wrote it, and its
  author edits its message to correct it.

  @id:edit-trims-message
  Rule: Editing a comment gives it the new message, with the white space at both ends removed

    Scenario: a new message
      Given a comment saying "Shipped on Monday"
      When it is edited to say "Shipped on Tuesday"
      Then it says "Shipped on Tuesday"

    Scenario: white space around the new message is dropped
      Given a comment saying "Needs review"
      When it is edited to say:
        """
            Reviewed by Bo
        """
      Then it says "Reviewed by Bo"

  @id:edit-needs-words
  Rule: A new message that is empty once the white space at both ends is removed leaves the comment as it was

    Scenario: an empty message
      Given a comment saying "Blocked on design"
      When it is edited to say ""
      Then it says "Blocked on design"
