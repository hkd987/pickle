Feature: Schedules
  A scheduled job says when it runs with a cron expression, in UTC. Pickle reads the expression when
  it checks the shape file, so the generated service holds the values each field allows and never
  parses cron itself. A field's values are listed in increasing order, each once, and an empty list
  allows any value. Weekdays run from 0, Sunday, to 6.

  Schedules and problems are written as JSON. A problem is a phrase that the shape file's checks
  place after where the schedule is.

  @id:schedule-fields
  Rule: A schedule's fields are the runs of characters in its text that are neither spaces nor tabs, in order; five fields are, in order, the minute, hour, day, month and weekday fields, and a five-field schedule's seconds are [0], so it runs at the start of each minute it allows; six fields are the second field and then those five; any other number of fields is the one problem "must have five fields (minute hour day month weekday) or six (second minute hour day month weekday)", and gives no schedule

    Scenario Outline: counting a schedule's fields
      When the schedule "<text>" is read
      Then the schedule is:
        """
        <schedule>
        """
      And the problems are:
        """
        []
        """

      Examples:
        | text              | schedule |
        | * * * * *         | {"text": "* * * * *", "seconds": [0], "minutes": [], "hours": [], "days": [], "months": [], "weekdays": []} |
        | 0 * * * * *       | {"text": "0 * * * * *", "seconds": [0], "minutes": [], "hours": [], "days": [], "months": [], "weekdays": []} |
        | * * * * * *       | {"text": "* * * * * *", "seconds": [], "minutes": [], "hours": [], "days": [], "months": [], "weekdays": []} |
        | 5 4 3 2 1 0       | {"text": "5 4 3 2 1 0", "seconds": [5], "minutes": [4], "hours": [3], "days": [2], "months": [1], "weekdays": [0]} |

    Scenario Outline: a schedule with the wrong number of fields
      When the schedule "<text>" is read
      Then no schedule is given
      And the problems are:
        """
        ["must have five fields (minute hour day month weekday) or six (second minute hour day month weekday)"]
        """

      Examples:
        | text            |
        |                 |
        | * * * *         |
        | * * * * * * *   |
        | @hourly         |

    Scenario Outline: runs of spaces and tabs separate fields, and the text is kept as given
      When the schedule written as this JSON is read:
        """
        <text>
        """
      Then the schedule is:
        """
        <schedule>
        """

      Examples:
        | text                    | schedule |
        | "0\t*\t*\t*\t*"          | {"text": "0\t*\t*\t*\t*", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []} |
        | "  30   6 * *  1  "     | {"text": "  30   6 * *  1  ", "seconds": [0], "minutes": [30], "hours": [6], "days": [], "months": [], "weekdays": [1]} |

  @id:schedule-field-values
  Rule: A field allows values from its least to its most: the second and minute fields 0 to 59, the hour field 0 to 23, the day field 1 to 31, the month field 1 to 12, and the weekday field 0 to 7, where 7 is read as 0, Sunday; a field that is exactly "*" gives the empty list; any other field is parts separated by commas, each part a number N, which allows N; a range A-B, which allows A to B; a step */S, which allows the least, then every S-th value after it up to the most; or a stepped range A-B/S, which allows A, then every S-th value after it up to B; a number is one or more of the digits 0 to 9, read in base ten; the field gives every value its parts allow, each once, in increasing order

    Scenario Outline: reading a field's values
      When the schedule "<text>" is read
      Then the schedule's <field> are <values>

      Examples:
        | text                      | field    | values                            |
        | 0,15,30,45 * * * *        | minutes  | [0, 15, 30, 45]                   |
        | 45,0,15,30,15 * * * *     | minutes  | [0, 15, 30, 45]                   |
        | */15 * * * *              | minutes  | [0, 15, 30, 45]                   |
        | 10-20/5 * * * *           | minutes  | [10, 15, 20]                      |
        | 10-21/5 * * * *           | minutes  | [10, 15, 20]                      |
        | 0 9-11,13 * * *           | hours    | [9, 10, 11, 13]                   |
        | 0 */7 * * *               | hours    | [0, 7, 14, 21]                    |
        | 0 0 */10 * *              | days     | [1, 11, 21, 31]                   |
        | 0 0 1 */4 *               | months   | [1, 5, 9]                         |
        | 0 0 * * 1-5               | weekdays | [1, 2, 3, 4, 5]                   |
        | 0 0 * * 5-7               | weekdays | [0, 5, 6]                         |
        | 0 0 * * 7,0               | weekdays | [0]                               |
        | 0 0 * * 0-7               | weekdays | [0, 1, 2, 3, 4, 5, 6]             |
        | 0 0 * * */3               | weekdays | [0, 3, 6]                         |
        | 0 0 * * 6-6               | weekdays | [6]                               |
        | 007 * * * *               | minutes  | [7]                               |
        | 0 0 * * */90              | weekdays | [0]                               |
        | */20 0 * * * *            | seconds  | [0, 20, 40]                       |

  @id:schedule-field-problems
  Rule: Each field has at most one problem, the first of these that applies: a part of any other form, which is the problem "the ", the field's name, ' field "', the field as written, '" must be "*", or numbers, ranges a-b and steps */n or a-b/n, separated by commas'; a number N or an end of a range outside the field's least and most, the first such in the order written, which is the problem "the ", the field's name, " field allows ", its least, " to ", its most, ", not ", N; a range whose start is greater than its end, the first such, which is the problem "the ", the field's name, " field has the range ", the range as written, ", which runs backwards"; and a step S of 0, which is the problem "the ", the field's name, " field has a step of 0"; a field's name is second, minute, hour, day, month or weekday

    Scenario Outline: refusing a field
      When the schedule "<text>" is read
      Then no schedule is given
      And the problems are:
        """
        <problems>
        """

      Examples:
        | text                | problems |
        | 61 * * * *          | ["the minute field allows 0 to 59, not 61"] |
        | 0 24 * * *          | ["the hour field allows 0 to 23, not 24"] |
        | 0 0 0 * *           | ["the day field allows 1 to 31, not 0"] |
        | 0 0 * 13 *          | ["the month field allows 1 to 12, not 13"] |
        | 0 0 * * 8           | ["the weekday field allows 0 to 7, not 8"] |
        | 60 0 * * * *        | ["the second field allows 0 to 59, not 60"] |
        | 0 5-70,80 * * *     | ["the hour field allows 0 to 23, not 70"] |
        | 30-10 * * * *       | ["the minute field has the range 30-10, which runs backwards"] |
        | */0 * * * *         | ["the minute field has a step of 0"] |
        | 1-5/0 * * * *       | ["the minute field has a step of 0"] |
        | MON * * * *         | ["the minute field \"MON\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 0 0 * * MON-FRI     | ["the weekday field \"MON-FRI\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 1,,2 * * * *        | ["the minute field \"1,,2\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | -1 * * * *          | ["the minute field \"-1\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 1-2-3 * * * *       | ["the minute field \"1-2-3\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 5/2 * * * *         | ["the minute field \"5/2\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | ** * * * *          | ["the minute field \"**\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | *,5 * * * *         | ["the minute field \"*,5\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 1.5 * * * *         | ["the minute field \"1.5\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 90,x * * * *        | ["the minute field \"90,x\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"] |
        | 90-80,*/0 * * * *   | ["the minute field allows 0 to 59, not 90"] |
        | 50-40,*/0 * * * *   | ["the minute field has the range 50-40, which runs backwards"] |

  @id:schedule-date
  Rule: When the day field gives some days and the weekday field gives the empty list, at least one of those days must fall in a month the month field allows, or in any month when it gives the empty list, or the schedule has the problem "no date matches its day and month fields"; a month has days up to 31, except April, June, September and November, which have 30, and February, which has 29; when the weekday field gives some weekdays, a day that matches either field is allowed, so some date always matches

    Scenario Outline: checking that some date matches
      When the schedule "<text>" is read
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | text              | problems |
        | 0 0 31 * *        | [] |
        | 0 0 29 2 *        | [] |
        | 0 0 30 2 *        | ["no date matches its day and month fields"] |
        | 0 0 31 4,6,9,11 * | ["no date matches its day and month fields"] |
        | 0 0 30,31 2 *     | ["no date matches its day and month fields"] |
        | 0 0 31 4,5 *      | [] |
        | 0 0 30 2 1        | [] |
        | 0 0 * 2 *         | [] |

  @id:schedule-read
  Rule: A schedule's problems come in this order: that of its number of fields, then each field's, in the order second, minute, hour, day, month and weekday, then that no date matches, which is checked only when its fields have no problems; a schedule with a problem gives none; otherwise the schedule has its text as given and the values of each of its fields

    Scenario: a schedule with a problem in several fields
      When the schedule "0 99 */0 13 MON" is read
      Then no schedule is given
      And the problems are:
        """
        ["the hour field allows 0 to 23, not 99", "the day field has a step of 0", "the month field allows 1 to 12, not 13", "the weekday field \"MON\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas"]
        """

    Scenario: a six-field schedule with a problem in its seconds, whose date is not checked
      When the schedule "99 0 0 30 2 *" is read
      Then no schedule is given
      And the problems are:
        """
        ["the second field allows 0 to 59, not 99"]
        """

    Scenario: a schedule with every field restricted
      When the schedule "0 30 6 1,15 1-6 1-5" is read
      Then the schedule is:
        """
        {"text": "0 30 6 1,15 1-6 1-5", "seconds": [0], "minutes": [30], "hours": [6], "days": [1, 15], "months": [1, 2, 3, 4, 5, 6], "weekdays": [1, 2, 3, 4, 5]}
        """
      And the problems are:
        """
        []
        """
