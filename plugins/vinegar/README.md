# vinegar

It takes vinegar to make pickles. vinegar is a Claude Code plugin that teaches an agent to write the
inputs of [pickle](https://github.com/hkd987/pickle): the feature files that say what must be true,
and the shape file that says what data and operations exist. Pickle compiles them into a verified
TypeScript service or library.

## Install

In Claude Code:

```sh
/plugin marketplace add hkd987/pickle
/plugin install vinegar@pickle
```

Or from a shell: `claude plugin marketplace add hkd987/pickle`, then
`claude plugin install vinegar@pickle`.

## Skills

| skill                  | use it to                                                              |
| ---------------------- | ---------------------------------------------------------------------- |
| `/vinegar:features`    | write, review or fix feature files: rules, scenarios, tags, patterns   |
| `/vinegar:shape`       | write the shape file: entities, machines, operations, functions, types |
| `/vinegar:new-project` | start a pickle project from a description of what it should do       |
| `/vinegar:build`       | check and build a project, and read what a failed build says           |

Claude also picks the right skill without the slash command when the work calls for it.

## Pickle itself

Pickle is not published as a package yet. Run it from a checkout of the pickle repository:

```sh
bun run pickle check --dir path/to/project   # every problem, with no build and no model
bun run pickle build --dir path/to/project   # a dev build, which asks a model for what is not cached
```

Every example in these skills is checked by pickle itself in pickle's own `bun run check`, so an
example that pickle would refuse cannot be published.
