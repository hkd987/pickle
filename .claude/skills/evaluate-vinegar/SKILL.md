---
name: evaluate-vinegar
description: Measure whether the vinegar plugin (plugins/vinegar) helps an agent write pickle projects, by running headless Claude on the same task with and without it and building what each writes. Use after changing a vinegar skill, before calling a skill change an improvement, or when asked how well vinegar works.
---

# Evaluating vinegar

`bun tools/check-vinegar.ts` proves that every example in the skills is what pickle accepts. It
cannot show that an agent writes better projects with the skills. An A/B run can.

## Set up

Work in the scratchpad, never in the repository. Use your own `claude` command and its own
settings for both arms; never copy credentials or a config folder to make another.
1. **Load vinegar for one arm only**, from this checkout: `--plugin-dir <checkout>/plugins/vinegar`
   loads it for that run alone, and always the skills as they are in the working tree. The other
   arm runs without the flag.
2. **Give each run a clean environment.** A `claude` started from inside a Claude Code session
   inherits that session's variables and could report into it. Unset every variable whose name
   starts with `CLAUDE` or `CCR_`, and keep the rest, the proxy settings among them:
   `UNSET=$(env | cut -d= -f1 | grep -E '^(CLAUDE|CCR_)' | sed 's/^/-u /' | tr '\n' ' ')`.
3. **Give both arms the same `pickle` command**: a script on `PATH` that runs
   `bun <checkout>/packages/cli/src/bin.ts "$@"`, so neither has to find the CLI.

## Run

Write one realistic task to a file: a small service or library in plain words, where the user's
numbers and edge cases matter (rounding, limits, who may call it). Say that the `pickle` command is
installed, and end with "Make sure pickle's own check of the project passes. Do not run a build."
Then, in an empty folder per run:

```sh
timeout 900 env $UNSET claude -p "$(cat <task file>)" \
  --allowedTools "Bash Read Write Edit Glob Grep Skill" [--plugin-dir <checkout>/plugins/vinegar] \
  > <run>.log 2>&1
```

Run the bare arm once and the vinegar arm at least twice, in parallel: one run is not a result.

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
