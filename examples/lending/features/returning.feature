Feature: Returning tools
  A member brings a borrowed tool back and says how many days they kept it. Each loan is for a
  number of days; a tool kept longer costs a late fee for each day past them. These rules are the
  old service's POST /loans/:id/return, read from its giveBack function. Only giving a loan back
  changes its status and its late fee: the shape file closes Loan.status, so no route sets it.
  A late fee must fit in its field, whose limit is 2^53 - 1 cents, so the days kept is at most the
  loan's days plus 180,143,985,094,819, the most days past them whose fee fits. The old service takes
  more, and charges a fee past 2^53 - 1 cents, where a JavaScript number no longer holds every whole
  number.

  @id:back-on-time
  Rule: Giving back a loan that is out, kept for no more days than the loan's days, makes it returned with a late fee of 0.00
    Assumes: the days kept is at least 0
    Assumes: the days kept is at most the loan's days plus 180,143,985,094,819

    Scenario: back a day early
      Given a loan for 7 days that is out
      When it is given back after 6 days
      Then the loan is returned
      And its late fee is 0.00

    Scenario: back on its last day
      Given a loan for 7 days that is out
      When it is given back after 7 days
      Then the loan is returned
      And its late fee is 0.00

    Scenario: back the day it was lent
      Given a loan for 1 day that is out
      When it is given back after 0 days
      Then the loan is returned
      And its late fee is 0.00

  @id:back-late @prove @pattern:total
  Rule: Giving back a loan that is out, kept for more days than the loan's days, makes it returned with a late fee of 0.50 for each day kept past the loan's days
    Assumes: the days kept is at least 0
    Assumes: the days kept is at most the loan's days plus 180,143,985,094,819

    Scenario: one day late
      Given a loan for 7 days that is out
      When it is given back after 8 days
      Then the loan is returned
      And its late fee is 0.50

    Scenario: three days late
      Given a loan for 14 days that is out
      When it is given back after 17 days
      Then the loan is returned
      And its late fee is 1.50

    Scenario: a month late
      Given a loan for 28 days that is out
      When it is given back after 58 days
      Then the loan is returned
      And its late fee is 15.00

  @id:back-twice
  Rule: Giving back a loan that is already returned is refused as already returned, and the loan keeps the late fee it was given

    Scenario: a loan given back before, late
      Given a loan for 7 days that was returned with a late fee of 1.00
      When it is given back after 9 days
      Then giving it back is refused because it is already returned
      And its late fee is 1.00
