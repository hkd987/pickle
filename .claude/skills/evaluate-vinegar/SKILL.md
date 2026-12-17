---
name: evaluate-vinegar
description: Measure whether the vinegar plugin (plugins/vinegar) helps an agent write pickle projects, by running headless Claude on the same task with and without it and building what each writes. Use after changing a vinegar skill, before calling a skill change an improvement, or when asked how well vinegar works.
---

# Evaluating vinegar

`bun tools/check-vinegar.ts` proves that every example in the skills is what pickle accepts. It
cannot show that an agent writes better projects with the skills. An A/B run can.

## Set up

Work in the scratchpad, never in the repository.
1. Two throwaway Claude config folders, set with `CLAUDE_CONFIG_DIR`. Each must reach a model the
   way your own `claude` command does. Never copy anything from them into the repository.
2. In the first, install the plugin from this checkout:
   `claude plugin marketplace add <path to this checkout>`, then `claude plugin install vinegar@pickle`.
   Leave the second bare.
3. The installed plugin is a copy. After changing a skill, refresh it:
   `claude plugin uninstall vinegar@pickle`, `claude plugin marketplace update pickle`, then
   `claude plugin install vinegar@pickle`.

## Run

Write one realistic task to a file: a small service in plain words, where the user's numbers and
edge cases matter (rounding, limits, who may call it). End it with "Make sure pickle's own check of
the project passes. Do not run a build." Then, in an empty folder per run:

```sh
CLAUDE_CONFIG_DIR=<config> timeout 900 claude -p "$(cat <task file>)" \
  --allowedTools "Bash Read Write Edit Glob Grep Skill" > <run>.log 2>&1
```

Run the bare config once and the plugin config at least twice, in parallel: one run is not a
result.

## Grade by what pickle says

For each folder: `bun run pickle check --dir <folder>`, then
`bun run pickle build --dir <folder>`. Compare:
- whether the build passed, its rounds, repairs and questions, and its model calls and cost (the
  last lines of the build, or `.pickle/build/report.json`);
- each rule's `read as:` line against what the task asked for: a rule that passes but checks less
  than the task meant is a miss.

## Turn findings into fixes

- **The skill taught something pickle refuses or handles badly.** Fix the skill, and add a block
  to it that pickle must refuse, with the codes after `wrong`, so `bun tools/check-vinegar.ts`
  keeps it fixed.
- **pickle was wrong, not the skill.** Fix pickle, with a test in the package's
  `test/regressions.test.ts`.

Then rerun the runs that failed, with fresh agents, and write the before and after in the commit
message.
