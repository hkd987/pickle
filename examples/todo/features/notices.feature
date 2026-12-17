Feature: Notices of finished todos
  When a todo becomes done, the service makes a notice that says so. The job "announceDone" in the
  shape file starts a new notice each time a todo becomes done, and has it announce that todo's
  title; these rules say what announcing a title does to a notice.

  @id:notice-says-done
  Rule: A notice announcing a todo's title says "Done: " followed by the title

    Scenario: a short title
      Given a notice with an empty message
      When it announces the title "Buy milk"
      Then its message is "Done: Buy milk"

    Scenario: an empty title
      Given a notice with an empty message
      When it announces the title ""
      Then its message is "Done: "

  @id:notice-shortens-titles
  Rule: A notice announcing a title uses at most the title's first 100 characters, counting each Unicode code point as one character

    Scenario: a title of 100 characters is kept whole
      Given a notice with an empty message
      When it announces a title of "x" written 100 times
      Then its message is "Done: " followed by "x" written 100 times

    Scenario: a title of 101 characters loses its last one
      Given a notice with an empty message
      When it announces a title of "x" written 101 times
      Then its message is "Done: " followed by "x" written 100 times

    Scenario: a title of 101 emoji loses its last one, and no emoji is cut in two
      Given a notice with an empty message
      When it announces a title of "👍" written 101 times
      Then its message is "Done: " followed by "👍" written 100 times
