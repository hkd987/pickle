Feature: The profile and build settings in pickle.json
  pickle.json may say where the project's profile comes from: a profile built into pickle, or a
  folder in the repository. It may also say how pickle builds the project: how often it repairs a
  failing unit, which models write the code and the tests, how many runs each property gets, and
  which platforms a release binary is built for. Pickle reads each and says what is wrong with it.

  Profiles, build settings and what pickle reads from them are written as JSON. A problem is a
  message that starts with the key it is about.

  @id:profile-source
  Rule: A profile must be a mapping whose source is text; anything else is the one problem 'profile.source: must be "builtin:<name>" or "path:<folder>"', and gives no profile; keys other than source are each a problem with the message "profile.", the key, and ": unknown key", in the order of its keys, before the problems of its source; a profile with problems gives no profile

    Scenario Outline: refusing a profile without a source
      When the profile is read from:
        """
        <value>
        """
      Then no profile is read
      And the profile problems are:
        """
        ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""]
        """

      Examples:
        | value |
        | "builtin:bun-service" |
        | null |
        | [] |
        | {} |
        | {"source": 3} |
        | {"source": null} |
        | {"other": 1} |

    Scenario Outline: refusing a profile with unknown keys
      When the profile is read from:
        """
        <value>
        """
      Then no profile is read
      And the profile problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"source": "builtin:bun-service", "other": 1, "extra": 2} | ["profile.other: unknown key", "profile.extra: unknown key"] |
        | {"version": 2, "source": "npm:acme"} | ["profile.version: unknown key", "profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"] |
        | {"source": "path:/abs", "Source": "x"} | ["profile.Source: unknown key", "profile.source: a path profile must be a folder inside the repository"] |

  @id:profile-builtin
  Rule: A source that starts with "builtin:" names a profile built into pickle: the rest of the source

    Scenario Outline: reading a built-in profile
      When the profile is read from:
        """
        {"source": "<source>"}
        """
      Then the profile is:
        """
        {"kind": "builtin", "name": "<name>"}
        """
      And the profile problems are:
        """
        []
        """

      Examples:
        | source | name |
        | builtin:bun-service | bun-service |
        | builtin:lambda | lambda |
        | builtin: |  |
        | builtin:path:acme | path:acme |

  @id:profile-path
  Rule: A source that starts with "path:" names a folder in the repository: the rest of the source; a folder that is empty, starts with "/", or has ".." as one of the parts that "/" separates is a problem with the message "profile.source: a path profile must be a folder inside the repository"

    Scenario Outline: reading a folder profile
      When the profile is read from:
        """
        {"source": "<source>"}
        """
      Then the profile is:
        """
        {"kind": "path", "path": "<path>"}
        """
      And the profile problems are:
        """
        []
        """

      Examples:
        | source | path |
        | path:profiles/acme | profiles/acme |
        | path:a/..b | a/..b |
        | path:./acme | ./acme |
        | path:acme.. | acme.. |
        | path:builtin:x | builtin:x |

    Scenario Outline: refusing a folder outside the repository
      When the profile is read from:
        """
        {"source": "<source>"}
        """
      Then no profile is read
      And the profile problems are:
        """
        ["profile.source: a path profile must be a folder inside the repository"]
        """

      Examples:
        | source |
        | path: |
        | path:/abs |
        | path:../acme |
        | path:a/../b |
        | path:a/.. |
        | path:.. |

  @id:profile-later
  Rule: A source that starts with "npm:" or "git:" is a problem with the message "profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"; any other source is a problem with the message 'profile.source: must be "builtin:<name>" or "path:<folder>"'

    Scenario Outline: refusing other sources
      When the profile is read from:
        """
        {"source": "<source>"}
        """
      Then no profile is read
      And the profile problems are:
        """
        <problems>
        """

      Examples:
        | source | problems |
        | npm:acme | ["profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"] |
        | git:github.com/acme/profile | ["profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"] |
        | npm: | ["profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"] |
        | acme | ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""] |
        | Builtin:acme | ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""] |
        |  | ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""] |

    Scenario: a source is read as written, white space and all
      When the profile is read from:
        """
        {"source": " builtin:acme"}
        """
      Then no profile is read
      And the profile problems are:
        """
        ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""]
        """

  @id:build-keys
  Rule: Build settings must be a mapping; anything else is the one problem "build: must be an object", and gives none; keys other than repairRetries, model, testModel, propertyRuns and targets are each a problem with the message "build.", the key, and ": unknown key", in the order of its keys; the problems come in this order: the unknown keys', then those of repairRetries, model, testModel, propertyRuns and targets; build settings with problems give none

    Scenario Outline: refusing build settings that are not a mapping
      When the build settings are read from:
        """
        <value>
        """
      Then no build settings are read
      And the build problems are:
        """
        ["build: must be an object"]
        """

      Examples:
        | value |
        | "fast" |
        | null |
        | [] |
        | 3 |

    Scenario: refusing build settings with many problems
      When the build settings are read from:
        """
        {"targets": [], "unknown": 1, "testModel": 2, "propertyRuns": 5, "repairRetries": 99, "model": "", "speed": "high"}
        """
      Then no build settings are read
      And the build problems are:
        """
        ["build.unknown: unknown key", "build.speed: unknown key", "build.repairRetries: must be an integer from 0 to 10", "build.model: must be a non-empty string", "build.testModel: must be a non-empty string", "build.propertyRuns: must be an integer from 10 to 100000", "build.targets: must list one or more of bun-linux-x64, bun-linux-arm64, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64"]
        """

  @id:build-numbers
  Rule: repairRetries, left out, is 3, and propertyRuns, left out, is 200; otherwise repairRetries must be a whole number from 0 to 10 and propertyRuns one from 10 to 100000, or it is a problem with the message "build.", the key, ": must be an integer from ", the least, " to ", and the most

    Scenario Outline: reading the numbers
      When the build settings are read from:
        """
        <value>
        """
      Then the build settings are:
        """
        {"repairRetries": <retries>, "model": "sonnet", "testModel": "sonnet", "propertyRuns": <runs>, "targets": ["bun-linux-x64"]}
        """
      And the build problems are:
        """
        []
        """

      Examples:
        | value | retries | runs |
        | {} | 3 | 200 |
        | {"repairRetries": 0} | 0 | 200 |
        | {"repairRetries": 10, "propertyRuns": 10} | 10 | 10 |
        | {"propertyRuns": 100000} | 3 | 100000 |
        | {"repairRetries": 2.0} | 2 | 200 |
        | {"propertyRuns": 1e3} | 3 | 1000 |

    Scenario Outline: refusing the numbers
      When the build settings are read from:
        """
        <value>
        """
      Then no build settings are read
      And the build problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"repairRetries": -1} | ["build.repairRetries: must be an integer from 0 to 10"] |
        | {"repairRetries": 11} | ["build.repairRetries: must be an integer from 0 to 10"] |
        | {"repairRetries": 1.5} | ["build.repairRetries: must be an integer from 0 to 10"] |
        | {"repairRetries": "3"} | ["build.repairRetries: must be an integer from 0 to 10"] |
        | {"repairRetries": null} | ["build.repairRetries: must be an integer from 0 to 10"] |
        | {"propertyRuns": 9} | ["build.propertyRuns: must be an integer from 10 to 100000"] |
        | {"propertyRuns": 100001} | ["build.propertyRuns: must be an integer from 10 to 100000"] |
        | {"propertyRuns": [200]} | ["build.propertyRuns: must be an integer from 10 to 100000"] |

  @id:build-models
  Rule: model and testModel, left out, are each sonnet; otherwise each must be text that is not empty, or it is a problem with the message "build.", the key, and ": must be a non-empty string"

    Scenario Outline: reading the models
      When the build settings are read from:
        """
        <value>
        """
      Then the build settings are:
        """
        {"repairRetries": 3, "model": "<model>", "testModel": "<testModel>", "propertyRuns": 200, "targets": ["bun-linux-x64"]}
        """

      Examples:
        | value | model | testModel |
        | {} | sonnet | sonnet |
        | {"model": "large"} | large | sonnet |
        | {"testModel": "small"} | sonnet | small |
        | {"testModel": "a b"} | sonnet | a b |

    Scenario: a model that is only white space is not empty
      When the build settings are read from:
        """
        {"model": " "}
        """
      Then the build settings are:
        """
        {"repairRetries": 3, "model": " ", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]}
        """

    Scenario Outline: refusing the models
      When the build settings are read from:
        """
        <value>
        """
      Then no build settings are read
      And the build problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"model": ""} | ["build.model: must be a non-empty string"] |
        | {"testModel": null} | ["build.testModel: must be a non-empty string"] |
        | {"model": 3} | ["build.model: must be a non-empty string"] |
        | {"model": ["a"], "testModel": ""} | ["build.model: must be a non-empty string", "build.testModel: must be a non-empty string"] |

  @id:build-targets
  Rule: targets, left out, are bun-linux-x64; otherwise they must be a list of at least one of bun-linux-x64, bun-linux-arm64, bun-darwin-x64, bun-darwin-arm64 and bun-windows-x64, kept as listed, or they are a problem with the message "build.targets: must list one or more of " and those five joined by a comma and a space

    Scenario Outline: reading the targets
      When the build settings are read from:
        """
        {"targets": <targets>}
        """
      Then the build settings are:
        """
        {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": <targets>}
        """

      Examples:
        | targets |
        | ["bun-linux-arm64"] |
        | ["bun-darwin-arm64", "bun-windows-x64"] |
        | ["bun-linux-x64", "bun-linux-x64"] |
        | ["bun-windows-x64", "bun-darwin-x64", "bun-linux-arm64", "bun-darwin-arm64", "bun-linux-x64"] |

    Scenario Outline: refusing the targets
      When the build settings are read from:
        """
        {"targets": <targets>}
        """
      Then no build settings are read
      And the build problems are:
        """
        ["build.targets: must list one or more of bun-linux-x64, bun-linux-arm64, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64"]
        """

      Examples:
        | targets |
        | [] |
        | ["amiga"] |
        | "bun-linux-x64" |
        | null |
        | ["bun-linux-x64", 3] |
        | ["BUN-LINUX-X64"] |
