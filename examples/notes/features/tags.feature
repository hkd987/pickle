Feature: Note tags
  A tag marks what a note is about: a word that starts with "#", such as #groceries. Tags let an
  index say which notes belong together.

  @id:tags-in-order
  Rule: A note's tags come from the words of its text, a word being a run of characters that are not white space: a word that starts with "#" followed by a letter from a to z or A to Z, a digit or a hyphen gives a tag, which is those characters up to the first that is none of them, in lower case; each tag is kept once, in the order it first appears

    Scenario: tags in the order they first appear
      When the tags are read from this text:
        """
        Buy milk #shopping and bread #Home, then #shopping again.
        """
      Then the tags are "shopping", "home"

    Scenario: what is not a tag
      When the tags are read from this text:
        """
        # A heading, an email a#b, a lone # and ##two, but #ok-2 counts
        """
      Then the tags are "ok-2"

    Scenario: a text with no tags
      When the tags are read from this text:
        """
        nothing to see
        """
      Then there are no tags
