Feature: The project's pickle.json
  Every project has a pickle.json. It says what the project is called and what kind of app it
  builds, where its feature files and its shape file are, where its profile comes from, its
  settings, the technology words its feature files may use, and how pickle builds it. Pickle reads
  it and says what is wrong with it.

  pickle.json and what pickle reads from it are written as JSON. A problem is a message that starts
  with the key it is about. In these scenarios the technology words are json, yaml and status code.

  Background:
    Given the technology words are:
      """
      ["json", "yaml", "status code"]
      """

  @id:config-object
  Rule: pickle.json must hold a mapping; anything else is refused with the one problem "pickle.json must be a JSON object"

    Scenario Outline: refusing pickle.json that is not a mapping
      When pickle.json holds:
        """
        <value>
        """
      Then pickle.json is refused with:
        """
        ["pickle.json must be a JSON object"]
        """

      Examples:
        | value |
        | [] |
        | [{"schemaVersion": 1, "name": "shop"}] |
        | "shop" |
        | null |
        | 1 |
        | true |

  @id:config-keys
  Rule: pickle.json may hold only the keys $schema, schemaVersion, name, kind, features, shape, profile, adapters, settings, subjectWords and build; every other key is a problem with the message the key and ": unknown key", in the order of its keys; $schema may hold anything

    Scenario Outline: refusing unknown keys
      When pickle.json holds:
        """
        <config>
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | config | problems |
        | {"schemaVersion": 1, "name": "shop", "extra": true} | ["extra: unknown key"] |
        | {"zeta": 1, "schemaVersion": 1, "alpha": 2, "name": "shop"} | ["zeta: unknown key", "alpha: unknown key"] |
        | {"schemaVersion": 1, "name": "shop", "Name": "shop"} | ["Name: unknown key"] |
        | {"schemaVersion": 1, "name": "shop", "": 1} | [": unknown key"] |

    Scenario: $schema may hold anything
      When pickle.json holds:
        """
        {"$schema": {"any": ["thing"]}, "schemaVersion": 1, "name": "shop"}
        """
      Then the config's "name" is:
        """
        "shop"
        """

  @id:config-version
  Rule: pickle.json's schemaVersion must be the number 1; anything else, or none, is a problem with the message "schemaVersion: must be 1"

    Scenario Outline: refusing a schemaVersion other than 1
      When pickle.json holds:
        """
        <config>
        """
      Then pickle.json is refused with:
        """
        ["schemaVersion: must be 1"]
        """

      Examples:
        | config |
        | {"name": "shop"} |
        | {"schemaVersion": 2, "name": "shop"} |
        | {"schemaVersion": "1", "name": "shop"} |
        | {"schemaVersion": null, "name": "shop"} |
        | {"schemaVersion": 0, "name": "shop"} |
        | {"schemaVersion": [1], "name": "shop"} |

    Scenario: 1.0 is the number 1
      When pickle.json holds:
        """
        {"schemaVersion": 1.0, "name": "shop"}
        """
      Then the config's "schemaVersion" is:
        """
        1
        """

  @id:config-name
  Rule: pickle.json's name must be text that starts with a lowercase letter from a to z and goes on with lowercase letters from a to z, digits from 0 to 9 and hyphens; anything else, or none, is a problem with the message "name: must be lowercase letters, digits and hyphens, starting with a letter"

    Scenario Outline: reading a name
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "<name>"}
        """
      Then the config's "name" is:
        """
        "<name>"
        """

      Examples:
        | name |
        | shop |
        | cart-discounts |
        | a |
        | a1- |
        | x--9 |

    Scenario Outline: refusing a name
      When pickle.json holds:
        """
        <config>
        """
      Then pickle.json is refused with:
        """
        ["name: must be lowercase letters, digits and hyphens, starting with a letter"]
        """

      Examples:
        | config |
        | {"schemaVersion": 1} |
        | {"schemaVersion": 1, "name": "Shop"} |
        | {"schemaVersion": 1, "name": "1shop"} |
        | {"schemaVersion": 1, "name": "-shop"} |
        | {"schemaVersion": 1, "name": "shop_x"} |
        | {"schemaVersion": 1, "name": "shop x"} |
        | {"schemaVersion": 1, "name": ""} |
        | {"schemaVersion": 1, "name": "café"} |
        | {"schemaVersion": 1, "name": 3} |
        | {"schemaVersion": 1, "name": null} |

  @id:config-features
  Rule: pickle.json's features, left out, are ["features/**/*.feature"]; otherwise they must be a list of at least one piece of text, kept as listed, or they are a problem with the message "features: must list one or more globs"

    Scenario Outline: reading features
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "features" is:
        """
        <features>
        """

      Examples:
        | config | features |
        | {"schemaVersion": 1, "name": "shop"} | ["features/**/*.feature"] |
        | {"schemaVersion": 1, "name": "shop", "features": ["specs/*.feature"]} | ["specs/*.feature"] |
        | {"schemaVersion": 1, "name": "shop", "features": ["b/**/*.feature", "a.feature"]} | ["b/**/*.feature", "a.feature"] |

    Scenario Outline: refusing features
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "features": <features>}
        """
      Then pickle.json is refused with:
        """
        ["features: must list one or more globs"]
        """

      Examples:
        | features |
        | [] |
        | "features/*.feature" |
        | null |
        | [1] |
        | ["a.feature", null] |
        | {} |

  @id:config-shape
  Rule: pickle.json's shape, left out, is "shape.yaml"; otherwise it must be text that is not empty, or it is a problem with the message "shape: must be the path of the shape file"

    Scenario Outline: reading the shape file's path
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "shape" is:
        """
        <shape>
        """

      Examples:
        | config | shape |
        | {"schemaVersion": 1, "name": "shop"} | "shape.yaml" |
        | {"schemaVersion": 1, "name": "shop", "shape": "model.yaml"} | "model.yaml" |
        | {"schemaVersion": 1, "name": "shop", "shape": "specs/shape.yaml"} | "specs/shape.yaml" |

    Scenario Outline: refusing the shape file's path
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "shape": <shape>}
        """
      Then pickle.json is refused with:
        """
        ["shape: must be the path of the shape file"]
        """

      Examples:
        | shape |
        | "" |
        | null |
        | ["shape.yaml"] |
        | 3 |

  @id:config-kind
  Rule: pickle.json's kind, left out, is service; otherwise it must be service or library, or it is a problem with the message "kind: must be one of service, library"; a library given a profile, null included, is a problem with the message 'profile: a library has no profile, because it does no I/O; leave "profile" out', and its profile is still read; and a library whose adapters are a list that is not empty, whatever it holds, is a problem with the message 'adapters: a library has no ports to bind; leave "adapters" out', even when the adapters have a problem of their own; and a library given settings, null included, is a problem with the message 'settings: a library reads no settings, because it starts no service; leave "settings" out', and its settings are still read; these problems come in that order

    Scenario Outline: reading the kind
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "kind" is:
        """
        "<kind>"
        """

      Examples:
        | config | kind |
        | {"schemaVersion": 1, "name": "shop"} | service |
        | {"schemaVersion": 1, "name": "shop", "kind": "service"} | service |
        | {"schemaVersion": 1, "name": "names", "kind": "library"} | library |

    Scenario Outline: refusing the kind
      When pickle.json holds:
        """
        <config>
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | config | problems |
        | {"schemaVersion": 1, "name": "shop", "kind": "cli"} | ["kind: must be one of service, library"] |
        | {"schemaVersion": 1, "name": "shop", "kind": "Library"} | ["kind: must be one of service, library"] |
        | {"schemaVersion": 1, "name": "shop", "kind": null} | ["kind: must be one of service, library"] |
        | {"schemaVersion": 1, "name": "shop", "kind": ["library"]} | ["kind: must be one of service, library"] |
        | {"schemaVersion": 1, "name": "shop", "kind": "cli", "profile": {"source": "builtin:bun-service"}} | ["kind: must be one of service, library"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "profile": {"source": "builtin:bun-service"}} | ["profile: a library has no profile, because it does no I/O; leave \"profile\" out"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "profile": null} | ["profile: a library has no profile, because it does no I/O; leave \"profile\" out", "profile.source: must be \"builtin:<name>\" or \"path:<folder>\""] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "adapters": ["logger"]} | ["adapters: a library has no ports to bind; leave \"adapters\" out"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "adapters": ["design"]} | ["adapters: a library has no ports to bind; leave \"adapters\" out"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "adapters": ["bogus"]} | ["adapters: a library has no ports to bind; leave \"adapters\" out", "adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "settings": {}} | ["settings: a library reads no settings, because it starts no service; leave \"settings\" out"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "settings": null} | ["settings: a library reads no settings, because it starts no service; leave \"settings\" out", "settings: must map names to strings"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "profile": {"source": "builtin:bun-service"}, "adapters": ["logger"], "settings": {"region": "eu"}} | ["profile: a library has no profile, because it does no I/O; leave \"profile\" out", "adapters: a library has no ports to bind; leave \"adapters\" out", "settings: a library reads no settings, because it starts no service; leave \"settings\" out"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "adapters": []} | [] |

  @id:config-adapters
  Rule: pickle.json's adapters, left out, are none; otherwise they must be a list of text in which each is one of auth, design, events, logger, requests and secrets and none is listed twice, and they are kept as listed; anything else is a problem with the message "adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"

    Scenario Outline: reading adapters
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "adapters" is:
        """
        <adapters>
        """

      Examples:
        | config | adapters |
        | {"schemaVersion": 1, "name": "shop"} | [] |
        | {"schemaVersion": 1, "name": "shop", "adapters": []} | [] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["logger"]} | ["logger"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["secrets", "auth", "logger"]} | ["secrets", "auth", "logger"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["design"]} | ["design"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["events", "requests"]} | ["events", "requests"] |
        | {"schemaVersion": 1, "name": "names", "kind": "library", "adapters": []} | [] |

    Scenario Outline: refusing adapters
      When pickle.json holds:
        """
        <config>
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | config | problems |
        | {"schemaVersion": 1, "name": "shop", "adapters": "logger"} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": null} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": {"logger": true}} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["store"]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["Logger"]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["logger", 1]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["logger", "auth", "logger"]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["requests", "events", "requests"]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |
        | {"schemaVersion": 1, "name": "shop", "adapters": ["design", "Design"]} | ["adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets"] |

  @id:config-settings
  Rule: pickle.json's settings, left out, are none; otherwise they must be a mapping, or they are a problem with the message "settings: must map names to strings"; each setting, in order, whose name is not a letter followed by letters, digits and underscores is a problem with the message "settings.", its name, and ": must be a letter followed by letters, digits and underscores", and then, whose value is not text, a problem with the message "settings.", its name, and ": must be a string"; the settings with neither problem are kept in order, each as its name and its value

    Scenario Outline: reading settings
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "settings" is:
        """
        <settings>
        """

      Examples:
        | config | settings |
        | {"schemaVersion": 1, "name": "shop"} | [] |
        | {"schemaVersion": 1, "name": "shop", "settings": {}} | [] |
        | {"schemaVersion": 1, "name": "shop", "settings": {"region": "eu", "tier": ""}} | [{"name": "region", "value": "eu"}, {"name": "tier", "value": ""}] |

    Scenario Outline: refusing settings
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "settings": <settings>}
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | settings | problems |
        | [] | ["settings: must map names to strings"] |
        | null | ["settings: must map names to strings"] |
        | "eu" | ["settings: must map names to strings"] |
        | {"region": 1, "tier": "x", "zone": null} | ["settings.region: must be a string", "settings.zone: must be a string"] |
        | {"region": {"name": "eu"}} | ["settings.region: must be a string"] |
        | {"__proto__": "x", "1a": "y", "my-region": "z", "_a": 1, "ok_1": "w"} | ["settings.__proto__: must be a letter followed by letters, digits and underscores", "settings.1a: must be a letter followed by letters, digits and underscores", "settings.my-region: must be a letter followed by letters, digits and underscores", "settings._a: must be a letter followed by letters, digits and underscores", "settings._a: must be a string"] |

  @id:config-subject-words
  Rule: pickle.json's subjectWords, left out, are none; otherwise they must be a list of text in which each is one of the technology words, written exactly as the list writes it, and they are kept as listed; anything else is a problem with the message "subjectWords: must list technology words in lower case, from: " and the technology words joined by a comma and a space

    Scenario Outline: reading subject words
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "subjectWords" is:
        """
        <words>
        """

      Examples:
        | config | words |
        | {"schemaVersion": 1, "name": "shop"} | [] |
        | {"schemaVersion": 1, "name": "shop", "subjectWords": []} | [] |
        | {"schemaVersion": 1, "name": "shop", "subjectWords": ["json"]} | ["json"] |
        | {"schemaVersion": 1, "name": "shop", "subjectWords": ["status code", "json", "json"]} | ["status code", "json", "json"] |

    Scenario Outline: refusing subject words
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "subjectWords": <words>}
        """
      Then pickle.json is refused with:
        """
        ["subjectWords: must list technology words in lower case, from: json, yaml, status code"]
        """

      Examples:
        | words |
        | ["JSON"] |
        | ["money"] |
        | ["json", "status  code"] |
        | "json" |
        | null |
        | [1] |
        | {"json": true} |

  @id:config-profile
  Rule: pickle.json's profile, left out, is the built-in profile bun-service; otherwise it is read as a profile, and its problems are pickle.json's

    Scenario Outline: reading the profile
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "profile" is:
        """
        <profile>
        """

      Examples:
        | config | profile |
        | {"schemaVersion": 1, "name": "shop"} | {"kind": "builtin", "name": "bun-service"} |
        | {"schemaVersion": 1, "name": "shop", "profile": {"source": "builtin:lambda"}} | {"kind": "builtin", "name": "lambda"} |
        | {"schemaVersion": 1, "name": "shop", "profile": {"source": "path:profiles/acme"}} | {"kind": "path", "path": "profiles/acme"} |

    Scenario Outline: refusing the profile
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "profile": <profile>}
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | profile | problems |
        | null | ["profile.source: must be \"builtin:<name>\" or \"path:<folder>\""] |
        | {"source": "npm:acme"} | ["profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:"] |
        | {"source": "path:../acme", "version": 2} | ["profile.version: unknown key", "profile.source: a path profile must be a folder inside the repository"] |

  @id:config-build
  Rule: pickle.json's build, left out, is 3 repair retries, the model sonnet, the test model sonnet, 200 property runs and the one target bun-linux-x64; otherwise it is read as build settings, and their problems are pickle.json's

    Scenario Outline: reading the build settings
      When pickle.json holds:
        """
        <config>
        """
      Then the config's "build" is:
        """
        <build>
        """

      Examples:
        | config | build |
        | {"schemaVersion": 1, "name": "shop"} | {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]} |
        | {"schemaVersion": 1, "name": "shop", "build": {}} | {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]} |
        | {"schemaVersion": 1, "name": "shop", "build": {"propertyRuns": 50, "model": "large"}} | {"repairRetries": 3, "model": "large", "testModel": "sonnet", "propertyRuns": 50, "targets": ["bun-linux-x64"]} |

    Scenario Outline: refusing the build settings
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop", "build": <build>}
        """
      Then pickle.json is refused with:
        """
        <problems>
        """

      Examples:
        | build | problems |
        | "fast" | ["build: must be an object"] |
        | null | ["build: must be an object"] |
        | {"repairRetries": 11, "speed": 2} | ["build.speed: unknown key", "build.repairRetries: must be an integer from 0 to 10"] |

  @id:config-problems
  Rule: pickle.json's problems come in this order: its keys', its schemaVersion's, its name's, its features', its shape's, its kind's, its settings', its subjectWords', its profile's, its adapters' and its build's; pickle.json with any problem is refused with all of them

    Scenario: refusing pickle.json with every problem
      When pickle.json holds:
        """
        {"schemaVersion": 2, "name": "Bad Name", "features": [], "shape": "", "extra": true, "profile": {"source": "npm:acme", "other": 1}, "adapters": ["vault"], "settings": {"a": 1}, "subjectWords": ["money"], "build": {"repairRetries": 99, "model": "", "targets": ["amiga"], "unknown": 1}}
        """
      Then pickle.json is refused with:
        """
        ["extra: unknown key", "schemaVersion: must be 1", "name: must be lowercase letters, digits and hyphens, starting with a letter", "features: must list one or more globs", "shape: must be the path of the shape file", "settings.a: must be a string", "subjectWords: must list technology words in lower case, from: json, yaml, status code", "profile.other: unknown key", "profile.source: npm: and git: profiles arrive in version 2; use builtin: or path:", "adapters: must list the ports the project binds itself, each once, from: auth, design, events, logger, requests, secrets", "build.unknown: unknown key", "build.repairRetries: must be an integer from 0 to 10", "build.model: must be a non-empty string", "build.targets: must list one or more of bun-linux-x64, bun-linux-arm64, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64"]
        """

    Scenario: refusing a library with a profile and other problems
      When pickle.json holds:
        """
        {"build": 1, "profile": {"source": "acme"}, "settings": 1, "kind": "library", "name": "A"}
        """
      Then pickle.json is refused with:
        """
        ["schemaVersion: must be 1", "name: must be lowercase letters, digits and hyphens, starting with a letter", "profile: a library has no profile, because it does no I/O; leave \"profile\" out", "settings: a library reads no settings, because it starts no service; leave \"settings\" out", "settings: must map names to strings", "profile.source: must be \"builtin:<name>\" or \"path:<folder>\"", "build: must be an object"]
        """

  @id:config-read
  Rule: pickle.json with no problems is read as its schemaVersion, name, kind, features, shape, profile, adapters, settings, subjectWords and build

    Scenario: reading the least pickle.json
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      Then the config is:
        """
        {"schemaVersion": 1, "name": "shop", "kind": "service", "features": ["features/**/*.feature"], "shape": "shape.yaml", "profile": {"kind": "builtin", "name": "bun-service"}, "adapters": [], "settings": [], "subjectWords": [], "build": {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]}}
        """

    Scenario: reading every key
      When pickle.json holds:
        """
        {"$schema": "./pickle.schema.json", "schemaVersion": 1, "name": "shop", "kind": "service", "features": ["specs/*.feature"], "shape": "model.yaml", "profile": {"source": "path:profiles/acme"}, "adapters": ["logger", "auth"], "settings": {"region": "eu"}, "subjectWords": ["json", "status code"], "build": {"repairRetries": 1, "model": "a", "testModel": "b", "propertyRuns": 50, "targets": ["bun-linux-arm64"]}}
        """
      Then the config is:
        """
        {"schemaVersion": 1, "name": "shop", "kind": "service", "features": ["specs/*.feature"], "shape": "model.yaml", "profile": {"kind": "path", "path": "profiles/acme"}, "adapters": ["logger", "auth"], "settings": [{"name": "region", "value": "eu"}], "subjectWords": ["json", "status code"], "build": {"repairRetries": 1, "model": "a", "testModel": "b", "propertyRuns": 50, "targets": ["bun-linux-arm64"]}}
        """

    Scenario: reading a library
      When pickle.json holds:
        """
        {"schemaVersion": 1, "name": "names", "kind": "library", "subjectWords": ["json"]}
        """
      Then the config is:
        """
        {"schemaVersion": 1, "name": "names", "kind": "library", "features": ["features/**/*.feature"], "shape": "shape.yaml", "profile": {"kind": "builtin", "name": "bun-service"}, "adapters": [], "settings": [], "subjectWords": ["json"], "build": {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]}}
        """
