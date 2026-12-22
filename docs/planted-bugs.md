# Planted bugs

`bun tools/plant-bugs.ts` breaks the examples' logic on purpose and lists what the gates miss. It is
a way to find rules whose scenarios say too little. It is a report, not a gate: `bun run check` does
not run it, and it never fails a build.

It builds each example as a release. Then it changes one small thing at a time in each logic body: a
comparison turned round, a number one off, a check left out. It runs the scenarios and the property
checks against each break. A break the type check refuses is not counted. All six examples take
about 40 seconds on four cores. Name project folders to try only those.

## What it found, December 2026

| example | rules | breaks | noticed by a scenario | noticed by nothing |
| --- | --- | --- | --- | --- |
| hello | 1 | 2 | 2 | 0 |
| lending | 3 | 11 | 10 | 1 |
| notes | 7 | 117 | 95 | 22 |
| pilot | 3 | 30 | 19 | 11 |
| team-tracker | 13 | 19 | 19 | 0 |
| todo | 8 | 33 | 32 | 1 |
| total | 35 | 212 | 177 | 35 |

**No property check noticed any break.** Only one rule in the examples has a pattern with something
to check, the pilot's `discount-never-negative`. Its body limits the result twice, so one small
break cannot push it out of range. A larger break by hand does fail that check. The other rules'
property checks show only that a call returns a result of its declared type.

### Rules none of whose scenarios noticed a break

| rule | why |
| --- | --- |
| todo, `archive-leaves-unfinished` | **A gap.** See the first item below. |
| notes, `index-writes-nothing` | The rule says something never happens, and no break here adds anything. A write added by hand fails its scenario. |
| team-tracker, `only-a-lead-moves` | A template enforces roles, so there is no logic to break. |

### Breaks that change what the app does, and nothing noticed

Reading all 35 by hand leaves 12 that matter. The other 23 give the same result for every input the
app accepts.
- **todo, archiving an open todo (1 break).** The broken service answers 409 where it should answer
  200. The step that archives never looks at the reply, and the next step reads back a todo that is
  still open. So the scenario passes.
- **notes, a title from an empty or one-letter heading (4).** One scenario means to cover a heading
  with nothing after it. The space after its `#` is missing in the feature file, so it tests another
  line. No scenario has a heading of one letter either.
- **notes, a note at the root, such as `/plans.md` (2).** No scenario has one.
- **notes, `list` with no folder given (3).** The rule says it lists `.`, and no scenario tries it.
- **pilot, a coupon of 0 percent (1), and a cart of one cent (1).** No scenario tries either.

These are gaps in the scenarios. The code in each example is right today. What is missing is
anything to stop a later body from being wrong there.

## What a gate would need

- **Set aside breaks that change nothing.** They are two thirds of what went unnoticed. A gate that
  failed on every unnoticed break would refuse four of the six examples, three of them for real gaps
  and one, lending, for none. Running the body and the broken body on the same random inputs, which
  the property checks already make, would find most of these without a model.
- **Notice a refusal nobody looked at.** When a `When` step's request is refused and no step reads
  that reply, the scenario should fail. That would have caught the todo gap, and it needs no planted
  bug.
- **Add things as well as change them.** A rule that says something never happens needs a break that
  makes it happen, such as an extra write.
- **Run only the scenarios that reach the broken function.** The build report lists what each one
  reached. Pickle's own spec has 350 functions, so trying every scenario on every break would take
  far too long there.
