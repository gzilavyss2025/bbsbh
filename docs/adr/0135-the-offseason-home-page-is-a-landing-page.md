# The offseason home page is a landing page about the reports

**Status:** Accepted (Gary, 2026-12-31: "Build on version 4").
**Date:** 2027-01-01

## Context

In the winter bare `/` was the empty slate with the offseason page in it: a record of the season, a
calendar, free agents, transactions. It served a reader who already knew the site. It showed almost
nothing of the 41 standalone reports, which are what a new reader cannot get elsewhere.

## Decision

1. **Bare `/` in the MLB winter is a landing page** (`src/components/home/`). One finding per
   section, each with a door to its report; Gameday is one section near the foot.
2. **The slate keeps every other address.** Today's dated address (`/01012027`) is the old winter
   page with its level ladder, and "Games" and "Winter calendar" open it. In that winter the ladder's
   MLB stop and the "today" control go there too, not to `/`. There is no new route.
3. **Findings are computed, not typed.** `scripts/home/gen-home-findings.mjs` works them out from the
   reports' own committed files into `src/lib/data/home-findings.json`. It is hand-run, once a year.
4. **It shows only in the winter it is about, and the date alone decides** (`inHomeWinter`,
   `src/lib/home.js`): from November 1 of `HOME_SEASON` to `HOME_UNTIL`, the first spring game. It
   waits for no feed, so it draws at once and Back lands where the reader was. If nobody reruns the
   generator, next winter shows the plain offseason page. If the page cannot load, the slate does.
5. **The words have one file and one voice.** `src/components/home/copy.js`: a 1990s sports desk.
   Names and numbers first, no slogans, no em dashes. `test/home-landing.test.js` holds the numbers in
   the words to the findings.
6. **The hero is the 14 hitters who came up with the bases loaded, two outs and the home club down
   one** in the 9th or later (Gary, 2027-01-01). It replaced a chain of teammates from Ruth to Ohtani,
   which he did not want as the splash. Each card tells its own at-bat and opens that inning.
7. **No payroll or salary finding** (Gary does not trust that data yet).

It is an open page (ADR-0034), not one of the four scoring surfaces, so it may print results.

## Consequences

- Each November: rerun the generator, rewrite `copy.js`, replace the two Gameday screens in
  `public/home/`, and move `HOME_SEASON` and `HOME_UNTIL`. The generator stops if the top comeback has changed.
- "Fifth best" for Judge's 162 games is a hand count. No file holds it.
