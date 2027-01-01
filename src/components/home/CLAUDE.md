# src/components/home — the offseason home page (ADR-0135)

Bare `/` in the MLB winter, and only the winter after `HOME_SEASON` (`src/lib/home.js`). `GameSelect`
draws `HomeLanding` in place of the slate; while it is still deciding, `HomeLandingShell` holds the
room. Every other address, today's own dated one included, keeps the slate and its offseason page.

- **Words live in `copy.js`, nowhere else.** Voice: a 1990s sports desk. Names and numbers first,
  active verbs, the wit left in the fact. No em dashes, slogans, "not X but Y" or rhetorical questions.
- **Numbers live in `src/lib/data/home-findings.json`**, written by the hand-run
  `scripts/home/gen-home-findings.mjs`. Never type a number the file holds without the test that
  ties them (`test/home-landing.test.js`).
- **No payroll or salary claim.**
- The hero (`ClutchHero.jsx`) is one season's bases-loaded, two-out, down-one at-bats; `turnStory.js`
  writes each sentence. Not a chain of teammates: Gary took that off the splash.
- The featured chains (the "Settle an argument" row, `/teammates`) are in `src/lib/teammates/featured.js`; `/teammates?a=&an=&b=&bn=` opens a pair.
- An open page (ADR-0034): no SealBox. Styles: `src/styles/home/`, imported by `HomeLanding.jsx`.
