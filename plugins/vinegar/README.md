# vinegar

It takes vinegar to make pickles. vinegar is a Claude Code plugin that teaches an agent to write
the inputs of [pickle](https://github.com/hkd987/pickle).

pickle is a compiler. It builds a verified TypeScript service or library on Bun from two kinds of
file:
- A feature file holds rules, sentences that must always hold, each with scenarios that show it.
- The shape file, `shape.yaml`, says what exists: a service's records and operations, or a
  library's functions and types.

## Install

In Claude Code:

```sh
/plugin marketplace add hkd987/pickle
/plugin install vinegar@pickle
```

Or from a shell: `claude plugin marketplace add hkd987/pickle`, then
`claude plugin install vinegar@pickle`.

To try the skills as they are in a checkout of pickle, for one session only, start Claude Code with
`claude --plugin-dir plugins/vinegar`.

## Skills

| Skill | Use it to |
| --- | --- |
| `/vinegar:features` | write, review or fix feature files: rules, assumptions, refusals, patterns, scenarios and tags |
| `/vinegar:shape` | write or fix the shape file: a service's entities, machines, operations and jobs, or a library's functions, types, ports and command line |
| `/vinegar:new-project` | start a pickle project from a description of what it should do, or from a service you already run |
| `/vinegar:build` | check and build a project, run what it builds, and work out why a build failed |

Claude also picks a skill without the slash command, when the task matches what the skill is for.

## Run pickle

pickle is not published as a package yet. Run it from a checkout of the pickle repository, with
[Bun](https://bun.sh):

```sh
bun run pickle check --dir path/to/project             # every problem; no build, no model
bun run pickle build --dir path/to/project             # a dev build
bun run pickle build --release --dir path/to/project   # a release build, with no model
```

A model is the language model that writes code. A dev build asks one only for what the project's
cache, `.pickle/cache`, does not hold yet. A release build reads the cache alone. The `build` skill
says more.

## The skills are checked against pickle

pickle's `bun run check` runs before every push and in CI. It holds the skills to pickle itself:
- Each example feature file, shape file and `pickle.json` is read by pickle's own loader. It must
  have exactly the problems its block lists, which is none unless it says otherwise.
- Each example adapter module type-checks against pickle's runtime.
- Each route a skill names is one pickle writes for that skill's example shapes.
- The word lists and problem codes are pickle's own, and every problem code pickle reports is
  explained in a reference.
- Each skill's front matter and size are checked, and so are the plugin and marketplace manifests.
  When the `claude` command is installed, `claude plugin validate --strict` checks them too.

So an example that pickle would refuse fails the check.
