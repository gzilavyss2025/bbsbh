# scripts — the generator catalog

One entry per `scripts/gen-*.mjs` (plus the two non-generator scripts that ride
the same crons, and the asset/off-app scripts), grouped by cadence: what it
writes, where the data comes from, and the traps particular to it.

This is tier-3 reference (root `CLAUDE.md`'s doc tiers) — it loads when you are
pointed at it, not on every session. **`scripts/CLAUDE.md` carries the rules
that govern this directory and is the file to read first.** It was split out of
that file when the catalog had grown to two thirds of a document every session
touching `scripts/` pays for in full; `docs/api/static-data.md` is the same
split on the other side, documenting each READER of the files below.

**A generator that runs on a cron must be listed under the cron that runs it,
and a generator listed under no cron must say what runs it instead.** That is
not tidiness. Two generators here were written for the nightly batch, said so
in their own headers, and were never added to the workflow — one of them served
a twenty-three-day-old postseason-odds snapshot to the Team hub the whole time,
with nothing on screen to say so. A date-keyed file rots quietly. This catalog
is where that becomes visible.

## The statsapi client (every script's one door)

A generator in `scripts/` and a research script in `.scratch/` reach
`statsapi.mlb.com` through `getJson(path)` in `scripts/lib/statsapi.mjs`, and
through nothing else (#1116). `npm run lint` runs `check-statsapi-client.mjs`,
which fails a file that names the host or `STATSAPI_BASE` outside the client. A
new generator imports the client and does not write a `fetch`, a retry loop or a
sleep of its own.

- **Path, not URL.** `getJson('/api/v1/teams?sportId=1')`. To RECORD an address
  in an output, use `statsapiUrl(path)`.
- **One retry policy.** 3 tries, with a pause of 2000 ms x attempt. It retries a
  network error, HTTP 429 and HTTP 5xx, and it throws at once on any other 4xx.
  The mechanism is `scripts/lib/net/retry.mjs`. To change a number, change it in
  the client, with the reason in the PR.
- **Timeout is opt-in.** `getJson(path, { timeoutMs })` aborts a try that has not
  answered, and the abort is retried like a network error. `warm-previews.mjs`
  and the three generators that used the browser client keep their old 8 s and
  15 s caps this way.
- **A DNS failure names the sandbox.** When `ENOTFOUND` or `EAI_AGAIN` outlasts
  the retries, the error says the Claude Code Bash sandbox blocks statsapi and
  to rerun with the sandbox off.
- **Many people at once: `getPeople(ids, { hydrate, fields, size, concurrency, onError })`.**
  It chunks the ids, calls `/api/v1/people`, and returns the rows flat. A failed call
  throws; give `onError` to skip it instead. Never hand-chunk `personIds=`.
- **No concurrency limit in the client.** `scripts/lib/concurrency.mjs` stays
  beside it. Its pool turns a failed item into `null`, which a client must not
  do for every caller, and each generator sizes its own pool.
- **Files that keep the host** sit in the guard's `ALLOWLIST`, each with a
  reason. `check-feed-shape-drift.mjs` re-fetches each fixture from the URL
  recorded in its manifest.

## Nightly-cron generators (`update-nightly-data.yml`)

Precomputed because they're too heavy (COST) to build on a page load. Normally you
don't run these by hand.

- `research/gen-research-store.mjs` → Vercel Blob `research/v1/` (NOT `public/data`), the /research
  store (#2234): one pitch-level month shard per month of a season from Savant's daily
  CSV, plus `index.json`. Nightly with `--recent` (step "Research store" in
  `update-nightly-data.yml`, `finals` gate; stamp `public/data/research-store.json`), and by
  hand through `.github/workflows/research-store.yml` for a backfill. Reads only days before
  today (US Pacific); a month that comes back smaller than the stored one is refused.
  Layout, the two runs and the guards: `docs/research-store.md`.
- `wire/gen-notable-players.mjs` → `public/data/notable-players.json` — two id lists for the
  winter wire's major/minor rule (`src/api/transactions/major.js`): `star` (4+ WAR in one
  of the last three seasons, or an All-Star or award in the last five) and `notable`
  (300+ games, 150+ pitching appearances, or a top-100 prospect). Reads `war.json`,
  `war-history/`, `all-star-rosters.json`, `awards-history.json` and
  `top-prospects.json`; fetches only career games, for every player in MLB in the last
  three seasons (about 22 batched calls). Refuses to write an empty list.
- `wire/gen-espn-deals.mjs` → `public/data/espn-deals.json` — this winter's reported
  contract terms, keyed by MLB player id, from ESPN's free-agency tracker story (an
  undocumented `content.core.api.espn.com` endpoint; `STORY_ID` changes each winter). The
  parse (`lib/espn/deals-parse.mjs`) keeps single-player signings and extensions and only
  facts: years, dollars, date, and contract mechanics in our words, never ESPN's sentences.
  Names match the free-agent class, then the club's 40-man, then statsapi's name search;
  an ambiguous name is dropped. Rebuilt whole each night. Any failure, fewer than 5
  matches, or a story untouched for 120 days keeps the last file and exits 0.
- `gen-war.mjs` → `public/data/war.json` — season WAR per player, from
  `statsapi.mlb.com`'s own `stats=sabermetrics` stat type (undocumented but
  first-party, same domain the rest of the app depends on; needs
  `playerPool=ALL` or it silently drops everyone below the qualified-only
  threshold), plus parallel `wrc` (wRC+) and `fld` (season fielding runs) maps
  on the same keys. This is MLB Advanced Media's OWN calculation — not a mirror
  of FanGraphs' fWAR or Baseball-Reference's bWAR, though a full-league diff
  against the prior FanGraphs-scraped file found correlation 0.998 and mean
  absolute difference ~0.04 WAR. Label it "WAR (MLB calc)" in the UI. The two
  extra maps were the removed Lineup Strength grade's inputs (it needed a bat
  and a glove SEPARATELY) and are unread today; they cost no extra request, and
  `.scratch/lineup-strength/` records why the WAR total can't be decomposed
  after the fact. The template for the build-time-fetch pattern; see
  `docs/data-enrichment.md` §5. App reads it via `src/api/war.js`.

> **A PR that adds a generator ships the generator's committed output alongside
> it.** The surface it feeds has to work on the first deploy; the nightly cron
> keeps that data fresh, it never creates it. Run the backfill locally, commit
> the result with the code, and report the sweep's runtime and the output's size
> in the PR body so the committed data is reviewable rather than just present. A
> generator merged with an empty surface waiting for its first cron is a feature
> that ships broken and looks finished.
- `gen-top-free-agents.mjs` → `public/data/top-free-agents.json` — the MLB offseason
  home page's "Top free agents" block: six unsigned major leaguers per group (SP, RP,
  CL by `freeAgentRole`, C, IF, OF, DH, and across all), by WAR, each with the player hover card's four season stats.
  **Runs directly after `gen-war.mjs` and is gated on it**: it ranks on that `war.json`
  and takes the class season from it, so a mismatch writes empty groups and the block
  hides. A signing drops out of the pool and the next night's run moves the next best
  up. Ranking and card logic are imported from `src/api/free-agents/freeAgents.js`.
  It reads season and career stats for the whole unsigned pool, since a pitcher's role
  must be known before he is ranked in it. First run (2026-11-10): ~2 s, 9 KB, 42 players.
- `gen-milb-alumni.mjs` → `public/data/milb-alumni/{teamId}.json` — for each of the
  ~120 current farm clubs, the six big-league players who came through it, ranked
  by career WAR ("Made The Show", the last card on a MiLB team's Overview).
  **Runs directly after `gen-war.mjs` and depends on it**: the ranking is summed
  from `war.json` + the committed `war-history/` shards, so this generator makes
  no WAR request of its own and a statsapi outage can't break it. That career sum
  reached back only to 2010 until `gen-war-history.mjs` took its window to 1901,
  which understated every pre-2010 debut; the next nightly run corrects the
  ranking on its own. Stints come from the
  PLAYER side — `/people/{id}/stats?stats=yearByYear&sportId={11,12,13,14,16}`,
  one call per sport because a comma list silently returns zero stat groups — and
  are filtered to current affiliates via `affiliates.json`.
  **Two traps.** A stint under `MIN_GAMES` (20) is dropped, because a rehab
  assignment is a minor-league stint: unfiltered, Nashville's top three alumni
  are three-game cameos by Yelich, Sonny Gray and Semien, above the Chapman and
  Olson who actually played there. And the `/people` enrichment call needs
  `hydrate=currentTeam` — without it the endpoint answers 200 with name, number
  and position present and the club silently blank, which is what the first run
  shipped. Incremental: `scripts/data/milb-alumni-scan.json` carries each
  player's scanned stints, and only a new player, a stale season, or someone
  whose bus-league career could still be moving is re-scanned. Shards carry no
  `generatedAt` on purpose — 120 committed files on a nightly cron must not all
  churn on a timestamp. App reads it via `fetchMilbAlumni` in `src/api/team/fetch.js`.
- `gen-rehab.mjs` → `public/data/rehab.json` — the league-wide Rehab Assignments
  list. A 40-day league scan finds the candidates; each candidate's WHOLE feed then
  decides his stint through `rehabListRow` / `openRehabStint` in
  `src/api/rehab/policy.js` — the one stint rule (start, end, same-day tie, 30-day
  cap) that `person.js`'s `detectRehabAssignment` also calls (#1362). Then each is
  verified against his game log + club's schedule; that 7-club-games rule stays here.
- `gen-nuggets.mjs` → `public/data/nuggets/{season}.json` + `nuggets/index.json` — the nugget store (#2809,
  ADR-0129): the first day each player's regular-season total met a threshold (`src/lib/nuggets/thresholds.js`),
  with the count that day and the anchor `src/lib/anchors/pick.js` chose, frozen. Two season-totals calls, then one
  game log per new crosser; append-only, so a second run adds nothing and a backfill is the same code on a missing
  file (about 5 s for 2026). Pure half `scripts/lib/nuggets/nuggets.mjs`, tested in `test/nuggets-pure.test.js`.
  `index.json` carries the stamp. A crossing dated today (US Pacific) waits for the next run; a failed game log
  holds its threshold and exits non-zero. Gated on `finals`. App reads it via `src/api/nuggets/nuggets.js`.
- `gen-tensest.mjs` → `public/data/tensest.json` + `scripts/data/tensest-state.json` — the season's tense
  at-bats by MLB's own leverage index (`leverageIndex` on each `winProbability` play): every play at or above `LI_FLOOR`
  (4) as one flat list, `plays`, each with its park from the schedule game (`vid`, `vn`; not the home club's, because
  of neutral sites), postseason included (#2981). One feed per game, 2,400+ games a season, so it is incremental: the
  state file lists the games already read, a nightly run reads only new Final games and merges their tense plays in
  (`scripts/lib/tensest/tensest.mjs` `mergePlays`, tested in `test/tensest-slices.test.js`). A file without `plays`
  rebuilds the season (about 90 seconds in a container). A game that errors stays off the list and is retried. The
  page ranks and slices the list itself (`src/api/tensest/slices.js`). App reads it via `src/api/tensest/tensest.js`.
  It also writes `public/data/tensest-clips.json` (each tense play's last-pitch playId, for the ▶; a game
  with rows and no ids is re-read once for its ids alone) and `public/data/tensest-cutoffs.json`: the season's leverage edges for the Pressure meter's 10 bars
  (bands 20/40/55/70/80/88/93/97/99, #2939), from a histogram of every play's LI (0.01 buckets, 0–9.99) that the state
  file carries as `hist` (`scripts/lib/tensest/cutoffs.mjs`, tested in `test/tensest-cutoffs.test.js`). A state file
  with no `hist` rebuilds the season from scratch. Both files are restamped every run, even with no new game, so
  the freshness guard sees the step ran; the nightly commit drops a stamp-only change (#3001).
- `gen-umpires.mjs` → `public/data/umpires/{season}/{personId}.json` + `umpires/seasons.json`
  — each MLB + AAA umpire's season game log, ONE FILE PER UMPIRE (readers want one man;
  the league-wide file hit 3.2 MB). A season store (ADR-0086): a run rebuilds only its
  own season's folder, and a run with no Final game yet writes nothing, so the
  pages keep last season all winter. Full rebuild of that folder, sweeping stale shards, from a season scan per level
  (`/api/v1/schedule?...&hydrate=officials,team`, one each for sportId 1 + 11)
  re-indexed by umpire id, each row tagged `level` + `gameType`. AAA rides along
  because the same umpires shuttle between the levels (shared personIds); AA and below
  stay out (thinner officials data + no pitch tracking for the accuracy companion). Sweeps regular season + postseason + the All-Star Game
  (`gameType=R,F,D,L,W,A`) so six-man crews (Left/Right Field, ASG + postseason) and
  variable MiLB crews (two/three-man) all land in the log; `UMP_LABELS` maps every
  role incl. LF/RF, and `selectOfficials` (`src/api/select.js`) mirrors it for the
  live crew card.
- `gen-umpire-accuracy.mjs` → `umpire-accuracy/{season}/umpire-accuracy-summary.json`
  (aggregates, the ranking pool) + `umpire-accuracy/{season}/{personId}.json` (one man's
  rows, and this job's own merge base — no archive file) + `umpire-accuracy/seasons.json`
  + `umpire-accuracy/all/umpire-accuracy-summary.json` (every season, summed from rows).
  A season store (ADR-0086, #1200): each row goes to its game's season folder, so the
  first 2027 game never adds onto 2026, and a run with no scored game writes nothing
  — COMPANION to `umpires.json`: each plate umpire's season called-pitch
  accuracy + zone tendencies. Needs each game's live feed (per-pitch `pX/pZ` vs the strike
  zone), so unlike `gen-umpires.mjs`'s one-call rebuild this is a feed fetch PER GAME, too
  costly to redo nightly. Runs APPEND-ONLY/incremental like `gen-game-notes.mjs`: each
  run sweeps a small trailing window of finals and merges per-game rows in, deduped
  by gamePk. Each row also carries a 3×3 zone grid (`cellCalled`/`cellStrikeCall`/
  `cellMiss`, `cellIndex`) that feeds the app's zone map (perceived-zone shading +
  over-league-average miss overlay); a schema change means a one-time `--since`
  backfill so old rows gain the grid. Nightly cron uses the default trailing window;
  a one-time season backfill is `--since=YYYY-MM-DD [--until=…]`. Covers MLB + AAA
  (sportId 1 + 11 — every AAA park feeds Hawk-Eye coordinates; AA/below carry none
  and score to null). The two levels stay SEPARATE (different regime + peer pool):
  the per-umpire aggregate splits into `season` (MLB) + `seasonAAA`, each row carries
  a `level`, and `--sports=1,11` restricts the sweep (its use: `--since=… --sports=11`
  backfills a newly-added level alone without re-fetching the others' immutable rows).
  Also splits by game CONTEXT (`gameType=R,F,D,L,W,A`): only regular-season rows feed
  the ranked `season`/`seasonAAA`; postseason (F/D/L/W) rolls up into a separate
  unranked `seasonPost`; the All-Star Game (A) counts toward no aggregate (per-game
  figure only). Each row also carries `consistent`/`consistentCalled` (agreement with
  the umpire's OWN game-fitted zone — `src/lib/euz.js`'s kernel-density Estimated
  Umpire Zone) and `favorAway`/`favorHome`/season `favorMagnitude` (run-expectancy
  swing of each missed call — `src/lib/runExpectancy.js`, reading the table
  `gen-run-expectancy.mjs` builds; degrades to null before that table exists). App
  reads it via `src/api/umpires.js`. Full write-up: `.scratch/umpire-accuracy/plan.md`
  + `.scratch/umpire-accuracy/consistency-favor-scope.md`.
- `gen-run-expectancy.mjs` → `public/data/run-expectancy.json` — a base(8)×outs(3)×
  count(12) = 288-state run-expectancy table (RE288), averaged over real MLB
  regular-season play-by-play. **Hand-run, NOT on the nightly cron** (run expectancy
  is a slow-moving league constant, unlike per-game accuracy): `node
  scripts/gen-run-expectancy.mjs --seasons=2024,2025` (defaults to the last 2
  complete seasons). Walks each Final game's `liveData.plays.allPlays` — including
  the top-level stolen-base/caught-stealing/pickoff/wild-pitch/passed-ball/balk plays
  interleaved with real plate appearances — to reconstruct base occupancy + outs,
  verified against a real 5–14 game (runs-per-half matched `linescore.innings[]`
  exactly on all 17 halves). Each pitch tags its PRE-pitch `(baseMask, outs, balls,
  strikes)` state (note: `playEvents[].count` is the count AFTER that pitch, an
  off-by-one caught during verification) with the half-inning's remaining runs.
  Writes both the 288-bucket table and a 24-bucket base/out-only RE24 fallback for
  thin per-count buckets (`src/lib/runExpectancy.js`'s `lookupRE`). Consumed by
  `gen-umpire-accuracy.mjs` (nightly season favor) and, live, `src/api/umpireFavor.js`
  (the box score's reveal-only per-game favor card). Full write-up:
  `.scratch/umpire-accuracy/consistency-favor-scope.md` §2.
- `gen-run-expectancy.mjs` **era mode** → `public/data/run-expectancy-eras/{decade}s.json`
  — the same RE288 + RE24 table, one file per decade, for 1960 to 2023 (play-by-play
  covers 0 of 6 sampled games for 1901-1940, 3 of 6 for 1950, 6 of 6 from 1960). It
  never writes `run-expectancy.json`. **Hand-run, NOT on a cron.** Prompt 12b's overnight
  session runs it, one decade at a time, on the PR branch titled "Run values by era".
  Two steps. `--era-sweep --seasons=1980,1981,...` sweeps each season (4 requests at
  once) and writes `.scratch/run-expectancy-eras/season-YYYY.json`, sums only, never
  feeds, and skips a season whose file exists. Those checkpoints are COMMITTED, because
  a cloud container is lost when its session ends. `--era-aggregate --decade=1980` merges
  a decade's checkpoints and exits 1, writing nothing, if a season has none. A sweep that
  has a failed feed fetch (after the client's retries) exits 1 and writes no checkpoint, because
  a re-run skips a season whose file exists; a feed with no plays is counted in the checkpoint's
  `noPlays` and is fine. Cancelled games (120 in 2001) are not scheduled games. Decades:
  2020s = 2020-2023 (2020 counts as a normal season), 2010s, 2000s, 1990s, 1980s, 1970s,
  1960s. **Pitch lists before 1990 are partial** (about 1.5 pitches per plate appearance, not 3.9;
  sampled July 1960/70/80 and the 1985 sweep): the pre-pitch count is wrong there, so use `re24`
  for those decades and distrust the 288 `states`. Cost: about 140,600 games, one decade about 1 hour
  (1985: 2,103 games in 3.7 min, so about 40 min for ten seasons). Pure parts:
  `scripts/lib/run-expectancy/eras.mjs`. Reader helper: `lookupEraRE` in
  `src/lib/runExpectancy.js`.
  **Era `re24` is per play** (#1611) for 1960-1989, which were re-swept after that change.
  1990-2023 are still per pitch, so the mix across decades stays unless those are also
  re-swept. `lookupEraRE` reads the per-count cells from 1990 on, and uses `re24` only as
  the thin-cell fallback. No screen reads the era tables yet.
- `gen-minors-leaders.mjs` → `public/data/minors-leaders.json` — the combined
  ALL-MINORS leaderboard (every farmhand's totals SUMMED across levels). Eight
  full-level stat pulls (~4,700 players). Stores PRE-RANKED top rows per category, so
  the file stays ~150KB and the leader-relative qualifier's floor is baked in.
  **NOT self-contained** — imports the app's own `combineToPool` (`statsLevels.js`) +
  `computeLeaders` (`team/leaders.js`), the same code the live `org` board uses, to
  stay in lockstep. It then tags each ranked entry with `fromLevel`/`toLevel` — the
  level a season BEGAN at and the level it ENDED at (`lib/level-path.mjs`, issue
  #1122). `levels` is a Set sorted by level, so it says which levels a season
  touched and nothing about the order: a demotion reads there exactly like a
  promotion. The two ends say which. They cost one season row per level plus ~96
  trimmed `stats=byDateRange` pulls (a dozen half-month windows x four levels x two
  groups, ~47KB each with `fields=`), and only a player who changed level carries
  them. The minor levels' offseason page reads them for its promotions list, and
  leaves an entry off when they are absent rather than falling back to `levels`.
  **It will not overwrite a season with an empty one**: it names
  the calendar year it runs in, so the first nightly run of January asks four
  levels for a season nobody has played and gets nothing — written out, that board
  would sit there until April, through the whole winter the leaders page and the
  minor levels' offseason page both read it (ADR-0079). An empty pool is treated
  as "nothing new to say"; the file keeps the last season it had, and rolls over
  on its own once the new one has games in it.
- `gen-milb-pool.mjs` → `public/data/milb-pool/{11,12,13,14}.json` — 120 CHECKED
  games per minor level from the most recent season that is over, for the
  offseason page's picked-game card (ADR-0080). One schedule call per level with
  `hydrate=linescore` says which games were PLAYED (never the status string: all
  1,980 rows of a High-A season say "Final"), then one trimmed feed per candidate
  — 17KB against 686KB — gates it on what the scoring flow needs: every play
  placed in an inning, nine in both batting orders, a pitcher a side. It stores no
  score, no winner and **no inning count**, and `test/milb-pool.test.js` asserts
  that of the committed files by vocabulary rather than by trust. The pool is
  FROZEN per season — a completed season's games do not change, so the scan runs
  once and every run after it only re-joins the reason line against
  `top-prospects.json`, `minors-leaders.json` and `milb-alumni/`, with no network
  at all (hence its `check-data-freshness.mjs` exception: unchanged is healthy
  here). `--rebuild` forces the scan; `--level=13` narrows it. The roster ids that
  make the nightly re-join free live in `scripts/data/milb-pool-scan.json`.
- `gen-wild-rides.mjs` → `public/data/wild-rides/{season}.json` (the four lists, top 15 each, a few
  KB) and `{season}-shapes.json` (every game as a row plus a 24-character PAA shape word, for Draw).
  Each Final game's `/winProbability` is read once (`RIDE_FIELDS`) and kept as a summary in
  `scripts/data/wild-rides-scan.json`; no line or play is stored, because the page reads the one game
  picked client-direct. Story, headline and shape logic is imported from `src/lib/wildrides/`, never
  copied. Nightly, gated on finals. `--season=`, `--rescan`.
- `gen-long-at-bats.mjs` → `public/data/long-at-bats/{season}.json` — every plate
  appearance of an MLB regular season that took **12 pitches or more**, for the offseason
  page's notebook note (ADR-0081). The postseason is counted **beside** it under `post`
  (the same shape, its own denominator, never summed in; ADR-0104). The schedule call asks
  for `R,F,D,L,W` (`ALL_GAME_TYPES`), a game's scope comes from its `gameType`, and `post`
  exists only once a postseason game is on file. The scan file is unchanged. The nightly run
  reads the whole season's schedule, so it adds postseason games by itself; no hand run is
  needed for the season in play. A CENSUS, so every played game has to be read:
  one `playByPlay?fields=…` call each, 28KB against 555KB untrimmed, because
  `pitchIndex`'s LENGTH is the at-bat's pitch count and the pitch events
  themselves never come down the wire. That makes it the cheapest feed sweep in
  the nightly batch by a factor of twenty. Incremental (`scripts/data/long-at-bats-scan.json`
  holds the per-game tallies) and keyed on the SEASON, so a January run keeps
  filling the season the page still names rather than opening an empty new year
  (the #1122 trap). A postponed game with `abstractGameState: "Final"` exists at
  MLB too, so the schedule is hydrated with `linescore` and the game's own innings
  decide whether it was played. Stores **no result, no inning and no score** — a
  twelve-pitch at-bat is a length — and `test/long-at-bats.test.js` asserts that
  of the committed file by vocabulary. `--rescan` re-ingests every game;
  `--season=2026` pins the year.
- `gen-outfield-outs.mjs` → `public/data/outfield-outs/{season}.json` — every regular-season
  team-game in which the batting club made **no out to an outfielder** (issue #2976, "Kept it in
  the infield"). Each qualifier stores gamePk, date, the batting club's id, the opponent's id and
  the OF-hit count. Each season also stores the near-miss count (exactly one OF out), the team-game
  total and the excluded counts. No score, winner or inning. The classifier is
  `scripts/lib/outfield/outfield-outs.mjs`, tested in `test/outfield-outs.test.js`. Decisions:
  - Only plate appearances count. A caught stealing or pickoff is a runner out, not a batted ball.
  - The fielder is the **first credit on the batter's own runner entry**, not the play's first
    credit. A runner doubled off or thrown out by an outfielder sits on another runner's entry, so it
    cannot change who fielded the batter's ball. Without a credit, `hitData.location` on the last
    playEvent with hitData is the fallback.
  - `field_error` is neither an out nor an OF hit. A home run is allowed and counts as neither.
  - Empty feed: a Final game with no plate appearance is excluded whole (632457, 746577, 823490).
  - Coverage: a team-game is excluded when fewer than 90% of its balls in play name a fielder.
    Excluded team-games are counted, not guessed at.
  Nightly: the season in play, reading only unseen games (about 15 a night). A first run over
  2021–2026 is about 14.6k calls at concurrency 20; `--from=2021 --to=2026` runs that backfill.
  Incremental, with the scan at `scripts/data/outfield-outs-scan.json`. The default season is
  `fetchSeasonInPlay()`, not the calendar year (#1465).
- `gen-notable.mjs` → `public/data/notable/{nohitters,cycles,tripleplays,immaculate,fourhr,fourstraight,sixdp,firstpitch,itpslam}.json` — the
  games behind the "Notable games" shelf (`.scratch/old-games`, D4; ADR-0101). Every
  row has a gamePk, the date, the game type, both clubs (id, the abbreviation and name of
  THAT season, and the final score, D5) and the kind's own fields: a no-hitter names the side
  that threw it and its pitchers in order, with `shortened` and `lost` when true (D8); a cycle
  names the player and his side; a triple play names the fielding side. AL and NL games only
  (D6), regular season and postseason (D13). The reader is `src/api/notable/notable.js`
  (`docs/api/static-data.md`), behind the box score's feat label; the shelf has no page yet. **The nightly run refreshes only the season in play**
  (`lib/time/season-in-play.mjs`), about 70 calls plus the play-by-play reads below. **The full history, 1901 to now, is a hand
  run**: `node scripts/gen-notable.mjs --from=1901 --to=2025` (the space form,
  `--from 1901 --to 2025`, works too). `--season=Y` runs one season, `--out=DIR` writes to DIR
  for a measuring run. The spine is one schedule call per season (game types `R,F,D,L,W`,
  linescore and team hydrated); a game counts only when `detailedState` is `Final` or
  `Completed Early`, once for each gamePk, and only when both clubs were in the AL or NL.
  No-hitters: a 0-hit side in that map, plus one fielded box score each for the pitchers.
  Triple plays: each club's fielding game log, one call for the regular season and one for each
  postseason type the club played (the log takes one `gameType` at a time). Cycles:
  `sports/1/players`, then batched `people` hydrates of 100 with `gameType=[R,F,D,L,W]`.
  Rarity flags (#2968): each swept cycle row gets `natural` and each triple play row `unassisted`,
  from one `playByPlay` call per game (`lib/notable/flags.mjs`, detectors shared with
  `src/api/notable/rarityCount.js`). A game with no play-by-play (most before 1950) gets no flag.
  Immaculate innings (#2968, `lib/notable/immaculate.mjs`): one `playByPlay` call per game from
  `IMMACULATE_FLOOR` on (earlier feeds hold made-up minimal counts, not pitches), about 2,400
  calls a season; floor 2001. The nightly run re-reads the last 3 days before the file's `through`
  and every game after it, replacing those rows; a hand run (`--season`, `--from`, `--to`) reads
  every game and replaces those seasons' rows. A game with
  no pitch sequences past the floor is logged, never counted.
  Four-homer games (#2968, `fourhr.json`): a player's game line with 4 or more home runs, read off
  the same `people` hitting logs as the cycles (no extra call); whole seasons, from 1901.
  Four straight home runs (#2968, `lib/notable/fourstraight.mjs`, `fourstraight.json`): each club's
  hitting game log (one call per club and game type), then one `playByPlay` call per game where a
  club hit 4 or more; whole seasons, from `FOURSTRAIGHT_FLOOR` (the first season whose four-homer
  club games all have plays, 1967). A candidate with no plays past the floor is logged, never counted.
  The nightly run re-reads every candidate of the season in play: about 30 logs and up to 400 games.
  Six-plus double plays (#2968, `sixdp.json`): a club's fielding game line with 6 or more
  `doublePlays`, read off the same fielding logs as the triple plays (no extra call); one row per
  gamePk and fielding side, whole seasons, from 1901.
  A home run on a first MLB pitch (#2968, `firstpitch.json`, `lib/notable/rarity/firstpitch.mjs`): each
  player's first game of the season with a plate appearance, read off his hitting log; when it holds a
  home run, that game's play-by-play (first plate appearance one pitch, a homer), and for a player who
  debuted earlier his year-by-year line (no plate appearance before). Whole seasons, from 2001 (real
  pitch sequences); about 16 log calls plus a play-by-play call for each candidate, roughly 100 a
  season.
  Inside-the-park grand slams (#2968, `itpslam.json`, `lib/notable/rarity/itpslam.mjs`): the same
  hitting logs (`rarity/logs.mjs`); a game where a player homered and drove in 4 or more is read
  play by play (about 300 a season), and a home run with 4 RBI whose play text says
  inside-the-park is a row. Whole seasons, from 2001 (the play text names them in every season since).
  Each run REPLACES every row of each season it swept, in every file (immaculate.json re-reads a window on the nightly run; a corrected
  upstream row must not leave a ghost row), and writes after each season.
  `scripts/notable-seed.json` holds the hand-seeded additions (D3: the 2023-08-18 triple play
  that only the box score text holds); a seed row for a season a run did not sweep waits, and
  a row whose gamePk is not a played AL or NL game of its season fails the run. **No
  `generatedAt`:** each file's `coverage` block (seasons swept, the date the data runs through,
  leagues, game types) is its own clock. The pure half is `scripts/lib/notable/`;
  `test/notable.test.js` reads the committed files and fails on any key off the allowlist
  (`ALLOWED_KEYS` in `lib/notable/merge.mjs`).
  **The Retrosheet cross-check** is a second mode of the same file, a hand run that **writes
  nothing** (ADR-0100). It reports each no-hitter and triple play where Retrosheet and the
  index disagree. A person reads the report, and a person edits `scripts/notable-seed.json`
  for a true miss (D3). Cycles are out: Retrosheet has no cycle list (`cycles.zip` is a copy
  of `3HR.zip`). *Download* each list into its own new, empty folder OUTSIDE the repo, and
  unzip it there: `node scripts/lib/open-data/download.mjs https://www.retrosheet.org/downloads/nohitters.zip DIR`
  and the same for `tripleplays.zip`. Only `gameinfo.csv` and `teamstats.csv` are read. *Run*:
  `node scripts/gen-notable.mjs --check-retrosheet --nohitters=DIR --tripleplays=DIR [--index=DIR] [--report=FILE]`.
  Either list may be left out. `--index` defaults to `public/data/notable`. `--report` writes
  the JSON, and a path inside the repo is refused. Exit 0 when the inputs parse, whatever the
  labels say; exit 1 for a missing file or a lost column. *Matching* needs no team-code table:
  the same official date and the same away and home runs (either game of a doubleheader day),
  and the same side. The index's `side` is the club that DID the feat, so a no-hitter's side is
  the club that threw it, which is the club WITHOUT the 0 hits. Every Retrosheet game gets
  one label, and the API is called (one schedule call for each date, cached) only for a game
  the index does not explain:
  `matched` (an index row of the same kind matches), `side-differs` (the game matches, the
  side does not), `out-of-scope-type` (Retrosheet says exhibition or All-Star; also an API
  game with two AL or NL clubs and a game type the index does not keep), `season-not-swept`
  (the season is not in the index's coverage block, so every game before 1901 lands here),
  `dropped-league` (the API has a game with that date and score, and a club was not in the AL
  or NL that season, D6), `not-in-api` (the API has no played game with that date and score:
  Federal League games (D7), and a Negro league game the API scores differently), `missed`
  (the API has a played AL or NL game with that date and score, and the index does not hold
  it: a **seed candidate**). A `missed` row can be a score coincidence with an unrelated game
  (the join has no club check), so check the clubs on both sides of the line before you seed
  it. `index-only` lists the index rows, in a season both sources cover, that Retrosheet does
  not hold; it is not an error. Code: `lib/notable/retro-{check,report,run}.mjs`; tests:
  `test/notable-retro-check.test.js`.
- `gen-youngest-regulars.mjs` → `public/data/youngest-regulars/{11,12,13,14}.json` —
  how old each minor league's regulars were, for the same note one level down.
  Four small calls per level: one `/league` for the three leagues, one
  `/stats?leagueId=` each for every hitter who took a plate appearance there, and
  one `/people` batch for the regulars' birth dates. A regular is 250+ PA **in the
  one league**, summed across clubs first; age is taken on June 30, which is what
  statsapi's own integer season `age` reports. A league under 20 regulars ships no
  note rather than a thin one. Why age and not a rate board: a playing-time floor
  at a single level selects for the players nobody promoted, so a rate board there
  would rank the league's best seasons and be a list of who stayed —
  `research.md` §7's trap, and the reason #1078 names age. `--level=13` narrows
  it; `--season=2026` pins the year.
- `gen-former-teammates.mjs` → `public/data/former-teammates/{a}-{b}.json` (ids
  ascending; one file per MATCHUP, which is what a game view reads) plus an `index.json`
  that holds the run's `generatedAt` for the freshness guard (no shard carries a stamp,
  #1145) — for each upcoming
  matchup (MLB + MiLB + winter ball), pairs of players on the two OPPOSING clubs once teammates. Two players are teammates iff their careers
  share a (teamId, season) pair — a year-by-year pull PER MiLB level per player.
  Scopes to the next few days' slate, skips Rookie/complex ball
  (sportId 16), reuses `person.js`'s REHAB_CAP idea to drop a rehab cameo. App reads
  it via `src/api/formerTeammates.js`. **Winter ball (issue #1171):** the sweep
  includes sportId 17, filtered to the four leagues that ship (`WINTER_LEAGUE_IDS`;
  the same call also returns Liga Roberto Clemente and the Australian league). A
  winter stint never counts as a shared (team, season) — only MLB and AAA/AA/A+/A
  do — and the org-ties fallback is off for a winter game, because every winter
  club reports the Commissioner's Office (org 11) as its parent. **Row cap:** a
  shard keeps its top 100 rows by score at EVERY level, so a Dominican game between
  two 60-man rosters (about 170 pairs) stays under the 40 KB hot-path ceiling. The
  pure rules live in `scripts/lib/former-teammates.mjs`
  (`test/former-teammates.test.js`). Each minor-league `shared` club entry carries `orgId`: its
  season-accurate parent org (omitted when unknown, and on an MLB club).
- `gen-career-matchups.mjs` → `public/data/career-matchups.json` — for each
  upcoming GAME (MLB or MiLB), how every batter on a club has fared in his
  career against the OPPOSING club's probable starting pitcher. Keyed by
  gamePk, not by team pair: a three-game series is the same two clubs behind
  three different starters and a doubleheader is two in one day, neither of
  which a team-pair key can represent. Costly for the same reason
  `gen-former-teammates.mjs` is: statsapi's `vsPlayerTotal` takes exactly one
  `sportId` per call (a comma-list 400s, and it rejects a comma-list of
  `opposingPlayerId` too), so a pair is one call per level checked. `levelsFor`
  bounds that — an MLB game checks MLB only (measured across a real slate's
  starter pairs: every pair with any history had it at MLB, none had MiLB-only
  history, so the four extra calls bought nothing), a MiLB game also checks one
  level down, which is where "they last faced off in A+" actually lives.
  **Do not "simplify" this to one call per batter with `opposingTeamId`** —
  `stats=vsPlayer&opposingTeamId={id}` returns a batter's whole career book vs
  a franchise in ONE request and looks perfect, but filters by the uniform the
  pitcher was WEARING AT THE TIME rather than by who is on that staff today;
  measured against a real PIT@MIL card it found 41 of 141 pairs and 140 of 495
  plate appearances, and undercounts the pairs it does return. The generator
  header records the full numbers. Also spoiler-sensitive in a way its sibling
  generators aren't: `vsPlayerTotal` for the CURRENT season already reflects
  tonight's plate appearances the moment they happen, so this data can ONLY be
  safely computed before that night's games are played — the nightly cron
  timing itself is the spoiler guard, not extra code. App reads it via
  `src/api/careerMatchups.js`.
- `gen-vs-team-splits.mjs` → `public/data/vs-team-splits/` — for every MLB
  active-roster player, his career line vs each opposing club + the last meeting's
  line. The API's vs-team splits carry no game granularity, so it sweeps each
  player's whole MLB game log season by season. Self-contained; MLB only. ~3MB, out
  of the PWA precache, **SHARDED BY THE PLAYER'S OWN CLUB** (`index.json` + one
  `{teamId}.json`, written together); read via `src/api/vsTeamSplits.js`.
- `gen-game-notes.mjs` → `public/data/game-notes/{teamId}.json` (one file per club,
  and its own merge base) — each club's pre-game "Game Notes" PDF links. **APPEND-ONLY**: the source feed
  (dapi.mlbinfra.com) only lists a club's last ~10 games, so the job MERGES new links
  and never drops old ones (the img.mlbstatic.com PDF stays live forever, keeping a
  game reachable after mlb.com de-lists it). The twist vs. the other generators,
  which regenerate from scratch. Self-contained; MLB only; kept OUT of the PWA
  precache (grows each game day). App reads it via `src/api/game/notes.js`.
- `gen-callouts.mjs` → `callouts/{MMDDYYYY}/{gamePk}.json` — every team-record,
  starter-record, hitter-split, and situational callout. Covers MLB + the four
  full-season MiLB levels (each MiLB person-stats fetch must carry the level's
  `sportId` or the API silently returns the empty MLB line); career-derived families
  + standings splits stay MLB-only. A date is ~1 MB across ~76 files, out of
  precache; a page reads one. Also reads the LOCAL `public/data/fouls/{season}/fouls.json`
  (the season `fouls/seasons.json` names) for two
  MLB-only keys — `foulSpoilers` (top-10 foul-per-game hitters on the clubs) and
  `foulRate.perPitch` (league baseline) — skipped gracefully if that file is
  absent. A date older than ~10 days MOVES from `public/` to
  `scripts/data/callouts-archive/{MMDDYYYY}/` (committed, never shipped), so the
  bundle behind every night's Margin Notes is kept. See `docs/callouts.md` + ADR-0014;
  extend this pipeline, don't build a parallel path.
  An LCS or World Series game's file also gets a `series` block for the series
  primer (`seriesBlock.js`, reader `seriesBlockFor` in `docs/api/static-data.md`).
  It goes into TODAY's files (the run's `asOf` date, written the night before), not
  tomorrow's: the run starts before tonight's games, so tomorrow's block would be
  short a game. The step reads the bracket's skeleton and results
  (`src/api/postseason/fetch.js`) and cuts them at today with `deriveBracket`. Then
  it reads three things for each counted game: the box score, the feed pruned to
  the whiff and venue fields, and `winProbability` pruned to about 4 KB. A failed
  box score read drops only that series' block. To check a past slate by hand, run
  the generator for that date and then for the day after (`2025-11-01`, then
  `2025-11-02`). Then delete the new `callouts/` folders and any folder a run moved
  into the call-out archive (`callouts-archive/` in the bbsbh-state repo, ADR-0128),
  and never commit or push either one.
- `gen-fouls.mjs` → `fouls/{season}/fouls.json` (league, for `/fouls`) + `fouls/{season}/league.json`
  (the league side of a player card; both cut by `scripts/lib/fouls/leagueFiles.mjs`) +
  `fouls/{season}/{NN}.json` (`personId % 100`, for the player card) + `fouls/seasons.json`
  + `fouls/all/` (the same two league files, every season summed from rows). A season store (ADR-0086,
  #1200): `season` leads every foul table's key, the dump splits by season
  (`bySeason`, `fouls-<season>.sql` frozen), a run writes only the seasons it ingested
  a game for, and `--backfill-team-pitch-types [--season=]` wipes one season. Season foul-ball aggregates (per batter/pitcher/team,
  two-strike fouls, single-game highs, league by-inning + by-pitch-type rates). SQLite-backed
  (`fouls` group, ADR-0021) APPEND-ONLY incremental sweep of Final MLB games'
  live feeds like `gen-umpire-accuracy.mjs` (`--days` trailing window;
  `--since`/`--until` backfill with checkpoints); `foul_ingested_games` is the
  idempotency guard. Each run also takes up to 50 older Final games of the season that
  are not in the ledger (the schedule starts on January 1), so a failed fetch comes back
  (#2024, `scripts/lib/fouls/sweep.mjs`). A failed game goes into `foul_failed_games`;
  the run exits non-zero only when the same game fails twice in a row. `--dry-run` lists
  the Finals that are not in the ledger. Imports `FOUL_CODES`/`pitchCallCode` from
  `src/api/playbyplay.js` so live (`derive.js`) and precomputed tallies can't
  drift; two-strike detection carries the PRE-pitch count forward across
  non-PA plays (the `count`-is-post-pitch off-by-one). App reads it via
  `src/api/fouls.js` (Foul Tracker page, player-page card). The MLB postseason is
  swept too, kept BESIDE the regular season by a `scope` key (`R`/`P`, ADR-0102): the
  files gain a `post` key only once a postseason game is on file, and no reader sums it
  in. Backfill old postseason games by hand with `--since=<first postseason date>`.
  FOULS BY COUNT (#1881) and PER GAME (#1914), from `scripts/lib/fouls/`: each batter row gains
  `byCount` (12 cells, `balls * 3 + strikes`: PAs in the count, fouls and swings thrown from
  it, and how those PAs ended, credited to every count they were in) and the league block gains
  `byCount` and `medianBestPaFouls` (the middle best at-bat of hitters with 300+ PA). Per-game
  PITCHER cells (#1993): each pitcher row gains the same `byCount` from his side (the pitches he
  threw from each count; the PAs he finished, as the pitcher of record, as foul_pitcher_totals
  has them), in table `foul_pitcher_counts`; a row shows it only when the cells' `pitches` (an extra cell
  array, only here) add up to his season `pitches`, which every game adds. A failed feed puts the
  pitcher cells back with the totals. Per-game
  `[pitches, fouls, whiffs]` go to `fouls/{season}/{NN}.games.json`, a second shard set
  because a busy bucket's per-game rows alone outweigh the bucket. Both ride new tables
  (`foul_batter_counts`, `foul_batter_games`): the nightly sweep fills them for new games, and
  `--rebuild-counts=<season>` wipes both (and the pitcher cells) for the season, plus that season's batter and pitcher
  totals, and re-reads every ingested game of it, both scopes (the same rows it wipes), so the
  totals and the cells come from the same feeds. If a feed fails, the totals go back as they were. It exits non-zero and names any game whose feed
  failed; run it again, and commit only after a clean run. Until it has run, a batter row
  has no `byCount` and the reader gives `null`.
- `gen-comeback-wins.mjs` → `public/data/comeback-wins.json` — per-team,
  per-season COMEBACK counts that form a RATE: for each Final game BOTH sides'
  minimum win prob is bucketed, so whichever side fell below 10/20/30% counts an
  ATTEMPT (`att10/att20/att30`) and, if it won, a comeback WIN (`sub10/sub20/
  sub30`) — the club's claw-back rate is `sub/att`, `sub <= att`, both pairs
  nested. SQLite-backed (`comeback-wins` group, ADR-0021) APPEND-ONLY incremental
  sweep of newly-Final MLB games like `gen-umpire-accuracy.mjs`
  (`--days` trailing window / backfill); `comeback_ingested_games` is the
  idempotency guard. Both minimums come from the MLB-only `/winProbability`
  endpoint (home share directly; away = `100 − home max`). A schema change (the
  `att*` columns) needed a one-time `--rebuild` (wipe both tables, re-sweep) since
  old rows carried no attempts. The MLB postseason (`R,F,D,L,W`) sits BESIDE the
  regular season (ADR-0094): `comeback_win_totals` has `scope` `'R'`/`'P'` in its
  key (DEFAULT `'R'`, so no rebuild), the export keeps `byTeamId` as regular season
  and adds `post.byTeamId`, and the league baseline stays regular season. Postseason
  backfill: the nightly window is 3 days, so older October games need a hand run
  with `--days=<n>` (2026: run on 2026-10-06 with `--days=14`, 17 games, 12 clubs). App reads it via `src/api/comebackWins.js` (Team
  Page's "Comeback wins" card — team rate vs. the pooled MLB average).
- `gen-abs-challenges.mjs` → `public/data/abs/{season}/abs-challenges.json`
  (regular season), `abs-challenges-post.json` and `abs-challenges-all.json` (#1514:
  the postseason beside it, never blended; `abs_ingested_games.scope`, set by the sweep
  and by `--recheck` from the schedule's `gameType`, ADR-0094's 2026-10-06 addendum),
  **`abs/{season}/abs-challenges-post-games.json`** (#1769: one entry per postseason game,
  each player's challenges added over roles, for the series page's ABS card; one season only,
  no `all/` copy; `buildPostGamesExport`, `scripts/lib/abs/postgames.mjs`), **`abs/{season}/abs-exposure.json`** and
  **`abs/{season}/abs-exposure-clubs-{mlb,aaa}.json`**, plus `abs/seasons.json` and the
  same files over every season in `abs/all/`. A season store (ADR-0086, #1200):
  each file is cut from its own season's rows (`buildExport`'s `season` filter), a
  file is rewritten only when its content changes, the season comes from the
  schedule game, `--exposure` reads the newest season on file (or `--season`),
  and `--rebuild` needs `--season` and clears only that one. **The written report is
  `docs/abs-challenges.md`: the answer to each of the seven questions
  `/abs-challenges` asks, with the numbers and every caveat.** Every ABS
  (Automated Ball-Strike) CHALLENGE of the season, at both levels that run the
  system: MLB (sportId 1, 2026 is its first season) and Triple-A (sportId 11,
  which has run it for several). SQLite-backed (`abs-challenges` group,
  ADR-0021), APPEND-ONLY incremental sweep of newly-played games like
  `gen-comeback-wins.mjs`: `--days` trailing window nightly,
  `--since=2026-03-26` for the one-time backfill (Opening Day — there is no
  history before it), `--sports=1,11` to restrict a level, `--export-only` to
  re-derive every split with no re-sweep, `--rebuild` for a schema change.
  `--backfill-calls --season=YYYY` fills `abs_game_calls` (the calls each
  batter and catcher could have challenged, per game) for ledger games that have
  none: it refetches those feeds, and a failed fetch is retried on the next run.
  A game with nobody found gets a sentinel row (`team_id` 0, `player_id` 0). A
  frozen season needs `REFREEZE=1`. New games write these rows in the ordinary sweep.
  A game is admitted on `codedGameState === 'F'` alone (`isPlayedGame` in
  `scripts/lib/abs/rows.mjs`), which takes a game shortened by rain and leaves
  out a cancelled one — the old abstract-Final rule put 23 never-played
  Triple-A games on the denominator. `--recheck` is the one mode short of
  `--rebuild` that REMOVES anything: it re-reads the schedule over a window and
  evicts games already on file that are no longer coded F, which is how a
  swept game that is later suspended or cancelled gets back out. The nightly
  job runs it over a fortnight before each sweep.
  `--recheck` DOES TWO JOBS off that one call. Its schedule request carries
  `&hydrate=linescore`, so the same row that settles `codedGameState` also
  carries `currentInning`, `innings[].home.runs` and `scheduledInnings` — the
  three columns (`final_inning`, `bottom_played`, `scheduled_innings`) the
  CHANCES DENOMINATOR needs, at no extra request and no refetched feed. It
  UPDATEs them on every surviving game, never touching a challenge row, and
  prints how many games are still without a length (0 today). The ordinary
  sweep writes the same three off the feed it already holds. The whole season
  backfilled in two calls; there is deliberately no `--backfill-innings` mode,
  because it would be a second pass over identical rows (ADR-0075).
  A CHANCE is one half-inning a club played while it still held a challenge,
  derived in `scripts/lib/abs/chances.mjs`. Both clubs are exposed in every
  half-inning, so a played half offers two. THE HALF IS THE UNIT, not the
  inning: `replayBank` records what a club holds entering each half (`atHalf`),
  because a club that spends its last challenge in the top of the seventh could
  not have argued in the bottom of it. Read per inning the denominator
  over-counts by 0.62% at MLB and 0.80% at Triple-A, concentrated in the late
  innings the finding is measured across. It matters because the raw count
  by inning misleads twice — not every game reaches the ninth, and a club that
  has lost two cannot ask at all — and correcting for both INVERTS the answer:
  MLB runs 10.21 challenges per 100 chances in the first against 21.35 in the
  ninth, while the share won falls 61.2% to 40.5%. The role cut rides the same
  CLUB denominator so the three roles add back up to the club figure; a role's
  own half of the chances would sum to twice it.
  `scheduled_innings` is not optional. Extras begin at `scheduled_innings + 1`
  — the tenth in every MLB game and the EIGHTH in the 171 seven-inning
  Triple-A doubleheader games on file, 22 of which went past the seventh. A
  replay handed a length but not a scheduled length calls a club unarmed in
  the 8th 15 times on the season, when the rule has just re-armed it.
  THE CHALLENGE BANK is modelled in `scripts/lib/abs/bank.mjs`: two issued, one
  kept per overturn, and — the rule nothing else in the repo recorded — a club
  that has run out is armed again at the start of each EXTRA inning. 54
  club-games carry a third failed challenge, every one in extras and none in
  regulation, and one Triple-A club-game reached five, which rules out a single
  top-up. `gameData.absChallenges.remaining` is NOT a usable check on this: it
  equals `max(0, 2 - usedFailed)` on 342 of 342 club-sides, so it cannot tell a
  topped-up club from an empty one. Every `--export-only` instead runs
  `auditBank` over all rows on file and prints any club-game the model cannot
  pay for; it prints none today, and a row appearing there means MLB moved the
  rule. The replay is fed EVERY challenge, not only the lost ones: a club has
  to hold one to ask at all and an overturn refunds it, so `L L W` and `W L L`
  are the same failure count and different nights. Two Triple-A club-games are
  the first shape and cannot be paid for — 815094 team 102 and 816599 team 416,
  checked row by row against their feeds, with the other club in each game
  coming out legal — so they are named in `TOLERATED` rather than floored away.
  THREE FILES COME OUT OF EVERY RUN, and the split is a size decision each
  time.
  `abs-challenges.json` (250 KB) is what `/abs-challenges` fetches;
  `abs-exposure.json` (418 KB) is the per-player DENOMINATOR list, read by the
  page's "How often is normal" section through
  `src/api/around-the-game/absExposure.js` and fetched only by that page. Folded into the report file they took it from 198 KB to
  895 KB — 369 KB for the list itself and 321 KB for ten exposure fields on
  every one of 1,553 `byPlayer` rows — on a file every visitor downloads whole
  and shows none of it on. So `byPlayer` carries a player's CHALLENGE totals
  only, `abs-exposure.json` carries every denominator and every rate, and the
  board that comes to need them (issues #1063, #1066, #1069) fetches its own
  file. IT SHIPS ONE ROW PER PLAYER-SEASON, folded across clubs — a man traded
  in July clears a 200-plate-appearance floor on his season, not on either half
  of it — so `team_id`, which the sweep's own rows carry, does not survive the
  fold. The team-hub card needs it back, which is what the THIRD file is:
  `abs-exposure-clubs-{level}.json`, the same sweep cut by `team_id`, 733 MLB
  rows against the fold's 659 and 93 KB against its 418. It ships counts and
  denominators and NO rates (the one exception: per man, `resultsBatter` and
  `resultsCatcher` strings, one character a challenge, with `wonBatter`,
  `wonCatcher`, `strikesSeen` and `ballsReceived`) — `per1000Pitches` prints as eleven significant
  figures, and three a row was 210 KB of a first draft that came out at 465.
  ONE FILE PER LEVEL, named for the level lowercased: `EXPOSURE_CLUB_LEVELS` is
  `['MLB', 'AAA']` and the writer loops it, so a club's hub tab never carries
  the other level's 128 KB. `docs/abs-challenges.md` §6 has the coverage
  measurement that decided Triple-A was worth drawing.
  A man with no opportunity at all is dropped rather than shipped as
  nulls: 1,963 of the 3,521 on a fullSeason roster are pitchers who never
  batted and never caught, and a nought divides to no rate exactly as a null
  does. The rule and the reasoning are ADR-0076.
  `--exposure` IS THE ONE FETCH THIS JOB MAKES THAT IS NOT A GAME, and it
  fills the third table, `abs_player_exposure`: one row per player per club,
  from one `rosterType=fullSeason` call a club a level (~60 calls) with the
  season's hitting and fielding splits hydrated onto each person. It is the
  denominator that turns "he challenged 14 times" into "he challenges once
  every 39 plate appearances"; a catcher's stand-in is INNINGS CAUGHT, because
  nothing in statsapi counts pitches RECEIVED, and the two rates are named
  separately (`per1000Pitches`, `per9Caught`) so no surface can sort them into
  one list. It is a SEASON SNAPSHOT, not an append-only ledger — a player's
  totals grow all year, so a re-run REPLACES a club's rows — **which is why
  the nightly runs it**, after the recheck and the sweep. Left to one manual
  run the denominators freeze while the numerators keep growing, and a rate
  that drifts quietly is worse than one that is missing.
  Three traps, each verified live. A traded player carries one split per club
  PLUS an aggregate that has **no `team` key at all** and is listed FIRST, so
  rows are matched on `split.team.id`. `innings` is written in OUTS — "1020.2"
  is 1020 and two thirds, and a `parseFloat` under-counts every catcher
  (`inningsFromOuts`). And a man's challenges are split BY ROLE before either
  rate is taken: Francisco Alvarez called for 102 reviews, 22 at the plate and
  80 behind it, and dividing all 102 by his pitches seen as a batter put a
  catcher at the top of the "most eager hitter" board. Matched 100% of MLB
  batter/catcher challenge rows and 99.9% of Triple-A; the only players with
  neither denominator are pitchers, correctly.
  `abs_ingested_games` is both the idempotency guard AND the denominator table:
  it carries the two club ids and the plate umpire, so a club or umpire nobody
  challenged still has a games figure. FACTS ONLY in the row table (who
  challenged, what the umpire called, outcome, inning, umpire, run value,
  zone-edge distance); every split — per club, per role, per umpire, call type,
  miss distance, the biggest overturn, the chances denominator, the nights a
  club ran out, the streak boards, the after-a-win control — is derived at
  export time in `scripts/lib/abs/export.mjs`, with the per-game row derivation
  beside it in `scripts/lib/abs/rows.mjs`, the bank replay in `bank.mjs`, the
  chances denominator in `chances.mjs`, the out-of-challenges board in
  `ranout.mjs`, the runs of one outcome in `streaks.mjs`, the after-a-win cuts
  in `momentum.mjs`, and `scripts/lib/abs/index.mjs` as the
  door every caller imports, since a generator does its work at import and
  nothing inside one can be unit-tested (`test/abs-challenges.test.js`).
  THREE OF THOSE CUT THEIR OWN ROWS IN THE EXPORT rather than in the reader,
  which is the one place this pipeline departs from its usual split. The band
  of earliest emptyings, the twelve longest runs a board shows and the biggest
  overturn are all picked here, because shipping all 2,526 emptied club-games
  and all 1,553 men's run lengths costs about 200 KB on a file every visitor to
  `/abs-challenges` downloads whole, to show a few dozen rows. What is NOT cut
  is the shape behind them: the whole distribution of emptying innings and the
  whole distribution of run lengths both ship, for about a kilobyte each, so
  the page can say how many clubs and men tie below the rows on screen. Same
  trade as ADR-0076, one file down.
  Imports rather than re-derives: `selectChallengeState` (`src/api/challenges.js`,
  which knows an ABS review can sit at either the play or the pitch-event level
  and that MLB's older manager's-replay reviews must be excluded on
  `reviewType`), `missEdge` (`src/api/umpireFavor.js`), and `pitchFavor`
  (`src/lib/runExpectancy.js`, against the hand-run `run-expectancy.json` —
  absent, `favor` is null and the run figures degrade rather than reading zero).
  **The trap**: on a SUCCESSFUL challenge the feed rewrites the pitch to the
  CORRECTED call, so the printed call is the umpire's own only when the
  challenge FAILED; `umpireCallFor` flips it back. Getting that wrong puts every
  batter in the catcher's column. App reads it via
  `src/api/around-the-game/absChallenges.js` (the `/abs-challenges` report page).
- `gen-team-records.mjs` → `public/data/team-records/{season}/{teamId}.json` (one
  file per club per season, ~24 KB) — the per-game LEDGER every club's
  situational records are read off, at MLB, the four full-season MiLB levels,
  and Rookie (sportId 16, the complex leagues).
  Feeds the Numbers tab's Records card (`src/api/teamRecords.js`): W-L when
  scoring first, out-hitting the opponent, leading after 7, facing a left-handed
  starter, on a getaway day, by month, by division, plus the season counts that
  aren't records (wins after trailing, sweeps, days in first place, longest
  streak) — each answerable for the full season or either side of the All-Star
  break.
  **The records themselves are not stored.** Each row is raw FACTS (run totals,
  the whole inning line, both starters' lines, the schedule context) and every
  split is derived at EXPORT time, so a new split or a changed definition costs
  `--export-only` and no network at all — the bill `gen-pitch-arsenal.mjs` and
  `gen-comeback-wins.mjs` each paid once, as a `--since` backfill and a
  `--rebuild`. The app derives one more layer at READ time, which is what lets a
  dated (`?d=`) team page apply its own day-before cutoff exactly rather than
  print a season total that looks past it. The scored-by-inning rows are the
  worked example of that bill NOT being paid: the raw inning line was already in
  the ledger, so nineteen new splits cost one `--export-only` run and no
  network. What ships per row is `ib`, a bitmask of the innings the club scored
  in **its own half** (bit n-1 for inning n, capped at 31 bits so the value
  stays positive), plus `ix` when any of that scoring came after the game's
  scheduled length — a separate flag rather than a fixed bit position, because a
  MiLB doubleheader is scheduled for seven innings and its eighth is extra
  baseball. Together they cost about 1.2 KB on a club's ~135-game season file,
  roughly 4.5%. SQLite-backed (`team-records` group,
  ADR-0021), INCREMENTAL: `team_record_ingested_games` is
  the idempotency guard, so a game dated before the window is read once.
  **How corrections reach the ledger (#1466).** statsapi corrects a box score
  after Final (errors, hits, a run now and then). Each run reads again every
  game dated in the last `REREAD_DAYS` (3, in `scripts/lib/records/ingest.mjs`)
  days, and the new rows replace the old ones (`INSERT OR REPLACE`; the mark is
  `INSERT OR IGNORE`, so it does not change). A correction after day 3 needs a
  hand run: `node scripts/gen-team-records.mjs --reingest --since=2026-04-01
  --until=2026-05-01` re-reads every game in the range, on file or not
  (`--reingest` alone uses the 3-day window). Only games that the schedule still
  lists as played are read, and a failed fetch keeps the old row. Cost: the
  schedule calls do not change; the box score and play-by-play calls grow from
  the games that finished to the games of 3 days. `--export-only` does not change
  a fact that the row stores at ingest (the batted-around count) or a
  correction; those need a re-read. #1296 re-ingested 2026 by hand before this. The `team_record_games` table is **seven columns plus a `payload_json`**, not
  thirty-one, and the schema comment says why: `dumpGroup` repeats every column
  NAME on every row, so a six-level season would otherwise have committed
  megabytes of column names.
  **Three calls per game and no more**: the date's schedule (bulk, one per date
  per level, carrying the full linescore), the box score, and a field-pruned
  play-by-play at ~8 KB — the last only for the batted-around count, which no
  other endpoint carries. Pitcher handedness is an EXPORT-time join off one bulk
  `/sports/{id}/players` call per level, same pattern and reasoning as
  `gen-pitch-arsenal.mjs`'s `throws`; an unresolved hand counts in neither the
  vs-RHS nor the vs-LHS row rather than being guessed.
  **The opener split is a second such join, and the only inference here.** A
  planned opener and a starter pulled after five outs are the same shape in the
  feed: statsapi carries no starter/reliever field, and no note or flag marks a
  start as planned short, at any level. Length alone will not separate them —
  over the 2026 MLB season about a quarter of the first-pitcher appearances of
  five outs or fewer belonged to pitchers who start for a living, while the
  next band up (six to eight outs) is majority real starter, which is what
  pins the five-out ceiling where it is. So the pitcher's OWN SEASON at that
  level decides it: `gamesStarted / gamesPlayed >= 0.5` reads as a rotation
  profile and anything below it as relief, off one bulk
  `/stats?stats=season&group=pitching&sportId=` call per level per run. A short
  outing by a relief profile ships as an opener, by a rotation profile as a
  starter who exited early, and a role the join cannot answer ships as NEITHER
  — the general "Starter goes under 6" row still holds that game. Half is a
  judgement call rather than a standard, so it lives as a named constant in
  `scripts/lib/team-records.mjs` and moving it costs `--export-only`.
  Those `gamesStarted` / `gamesPlayed` facts are PERSISTED, in the group's own
  `team_record_pitcher_roles` table, for the only reason that matters here: the
  export rewrites every club file on every run, so one failed response would
  otherwise strip two records from 150 shards at once and nothing about the
  output would look wrong. A level whose refresh fails writes nothing and its
  last good snapshot stands. The refresh rides with a sweep and never with
  `--export-only`; `--export-only --refresh-roles` runs it alone, which is how
  a season's snapshot is first filled and how a failed level is repaired.
  **Ranks (S5, #1107).** Each shard also carries `ranks`: the club's rank among
  its level (same `sportId`) for every split and count, per scope. Scopes are
  Full, Pre- and Post-All-Star (only when `allStarDate` is set) crossed with
  All plus each month the level played, so the half and the month combine.
  `scripts/lib/records/ranks.mjs` runs the app's own `buildRankingIndex` and
  `rankMetric` (`src/api/situationalRecordRankings.js`), so the numbers are the
  `/situational-records` board's. Shape: `{ n, scopes: [key…], m: { metricId:
  [rank per scope] } }`, `n` the level's club count, `0` unranked; `scopes` keys
  are `half` or `half:month` (`rankScopeKey`). It is a field in the shard and not
  a second file so the team page's Records card stays at ONE request; it costs
  about 6 KB raw, 2.1 KB gzip, per MLB shard (+44 % gzip). Ranks are the season
  through the last nightly, so `rankOf` (`src/api/teamrecords/ranks.js`) reads
  null on a dated page. Rides `--export-only`; no new cron step.
  **Verified against statsapi's own splits**, which publishes eight of these
  records per club at every level (home, away, vs. LHS, vs. RHS, day, night,
  one-run, extra-inning — one `/standings` call per league) and so makes a free
  oracle for a ledger this size. Over all 30 MLB clubs through 2026-08-16, the
  overall record and the home / away / one-run / extra-inning splits matched
  EXACTLY, and vs-LHS/vs-RHS matched for 29 of 30. Two disagreements are known
  and deliberate. Day/night differs by one game on 14 clubs, in BOTH
  directions; nine of those are a doubleheader whose second game statsapi's
  standings files as a day game while its own schedule feed calls it night
  (Tampa Bay at Boston, 2026-07-17: a split doubleheader whose nightcap started
  7:10pm local and carries `dayNight: night`), and this generator takes the
  game's own `dayNight`, because that is what the game says about itself. And
  one Padres game's starting hand differs, because the starter here is always
  the boxscore's `pitchers[0]` — whoever actually threw the first pitch —
  rather than whoever the league later credits with the start. Re-run the check
  after changing anything in the generator's linescore handling.
  Series boundaries, sweeps
  and getaway days come from the LEDGER, not the feed's `seriesGameNumber` /
  `gamesInSeries` — those describe the series as SCHEDULED, and a rained-out
  middle game leaves them describing one that never happened. The cut is
  `seriesRuns` in `src/api/schedule/shape.js`, shared with gen-schedule-shape
  and the reader (same opponent, same side of the road, a neutral-site game
  joins its neighbours; #1283). Each row's `site` comes from the
  same home-park inference gen-schedule-shape uses. Daily division
  ranks are computed from the ledger too, since `/standings` carries no history
  and answers a completed season's `date=` query empty.
  **Verified against statsapi's own splits**, the free oracle this dataset
  happens to have: `/standings` publishes eight of these records per club at
  every level. Across all 30 MLB clubs the overall record and the home / away /
  one-run / extra-inning splits matched EXACTLY. Two known disagreements are
  recorded in the generator header and are deliberate — the day/night split of a
  doubleheader's nightcap (statsapi's standings disagrees with its own schedule
  feed there; this generator takes the game's own `dayNight`), and one game's
  starting hand (the starter here is always the boxscore's `pitchers[0]`,
  whoever actually threw the first pitch). Re-run that check after touching the
  linescore handling. Out of the PWA precache with no extra rule —
  `vite.config.js` opts `data/**.json` out unless a file is named.
  Backfill: `--since=YYYY-MM-DD [--until=…]`; `--sports=1` restricts the sweep.
- `gen-postseason-records.mjs` → `public/data/postseason-records/{season}.json` (one
  file per season, all clubs inside, ~15 KB) plus an `index.json` carrying
  `generatedAt` and the seasons on file — the MLB postseason's twin of the
  ledger above, 1995 (the Wild Card era) to now. Same row shape as
  `gen-team-records.mjs`, so `src/api/teamRecords.js`'s `RECORD_GROUPS`
  predicates read it unchanged; the shared ingest and ship steps live in
  `scripts/lib/records/ingest.mjs` and the postseason-only half (candidates,
  series tags, the `il` flag, the season file) in `scripts/lib/records/postseason.mjs`.
  Facts-not-flags, SQLite-backed (`postseason-records` season group, its own
  three tables so the two ledgers' dumps never share a file), APPEND-ONLY over
  newly-Final games. Nightly cron, default sweep is the current season — one
  schedule call, so outside October it only re-exports. Three things differ from
  the regular-season ledger, each with its reason in `postseason.mjs`'s header:
  a series is the games actually PLAYED between two clubs in one round (a
  best-of-seven sweep has `sl` 4, not 7); there is no getaway day or division
  rank; and `il` marks a game against the other league, read off each club's
  league THAT season from the schedule's own `team.league`.
  Each game row also carries `pk` (gamePk) and `gt` (round), and each season file an
  `abbrs` map (club id to the abbreviation the schedule gave it THAT season), so the
  game-lines sheet can name the game and spell its box-score address (`/10252003/flanyy/boxscore`).
  Backfill: `node scripts/gen-postseason-records.mjs --seasons=1995-2025`
  (~80 s, ~3,300 requests); `--export-only` rebuilds the files with no network.
  A new STORED fact (the abbreviations were one) needs the games read again:
  `REFREEZE=1 node scripts/gen-postseason-records.mjs --seasons=1995-2026 --refetch`.
  REFREEZE lets the frozen season dumps change, on purpose.
  Checked 2026-10-02 against `postseason-history.json`: all 224 series 2000-2025
  match on games played and each club's wins (1995-1999 are not in that file).
- `gen-schedule-shape.mjs` → `public/data/schedule-shape/{teamId}.json` — twelve
  seasons (2015 → now, `EARLIEST_SEASON`) of each club's schedule SHAPE: one row
  per game carrying date, opponent, side of the road and result, and nothing
  else. The dataset behind the Team hub's **Last Time** card — "the last time
  they won game 1 of a road trip was July 3rd" — a drought in a recurring slot,
  which is a different question from the rate `gen-team-records.mjs` answers and
  needs a ledger spanning more than one season to ask at all.
  **The cheapest generator in this file**: ONE request per season covers all
  thirty clubs (`/api/v1/schedule?sportId=1&season=Y&gameType=R`, `fields=`
  -pruned to ~650 KB), so the full twelve-season rebuild is twelve requests and
  ~6 seconds. It therefore has NO incremental mode and no scan table — it
  rebuilds the whole range every run, deliberately unlike gen-team-records.mjs,
  whose three-calls-per-game cost forces append-only. A season that fails throws
  rather than writing, because `writeShards` rewrites the directory and a partial
  result would ship as a truncated ledger that looks complete.
  Stores FACTS, not flags: series / homestand / road-trip tags are all recomputed
  by the reader, so a changed definition costs no regeneration. Segmentation
  lives in `scripts/lib/schedule-shape.mjs` so `test/schedule-shape.test.js` can
  import it. **Two traps, both real and both pinned by tests.** Each club's home
  park is inferred PER SEASON as the venue it hosted most (clubs move — the A's
  and Rays both did in 2025 — and resolving a decade against `teams.json`'s
  current park files real home games as neutral ones). And a neutral-site game
  never splits a segmentation: MLB names one club "home" in London,
  Seoul and at the Field of Dreams, and a Brewers home game relocated to Busch
  Stadium on 2020-09-25 sat inside a visit to St. Louis — split on its
  own site it invented a series opener nobody played. A road trip or homestand
  skips it; a series counts it as a game (MLB: game 3 of 5 there). Shards carry no
  `generatedAt`, the same reason gen-milb-alumni.mjs's don't: thirty committed
  files on a nightly cron must not churn on a timestamp. Catalog, gate
  calibration and the rejected candidates: `docs/schedule-shape.md`. App reads it
  via `src/api/schedule/shape.js`.
- `gen-jerseys.mjs` → `public/data/jerseys.json` — what each MLB club wore in
  every game, from `/api/v1/uniforms/game` (`docs/uniforms-and-logos.md` — the
  live feed carries zero uniform data). SQLite-backed (`jerseys` group,
  ADR-0021), its own table keyed `(game_pk, team_id)`, one row per side with
  `payload_json` carrying that side's asset list verbatim (label text, piece
  code, and `uniformAssetCode`). APPEND-ONLY/incremental like
  `gen-comeback-wins.mjs`: each run sweeps a trailing window of dates
  (`--days`) and skips any `(gamePk, teamId)` pair already recorded; the
  endpoint fills in around game time, so a game not yet posted just retries
  next run. MLB only — unverified for MiLB. The JSON export is a small derived
  view, keyed `${gamePk}:${teamId}` → `'alternate' | 'city-connect'`
  (`classifyUniformAsset`, `src/api/uniforms.js`), dropping standard `'main'`
  jerseys entirely; read by `src/api/jerseys.js` so the home-page game cards
  (`GameCard.jsx`) can swap in a team's curated logo when that's what it's
  wearing. No team-id whitelist anywhere in this pipeline — curated-logo
  coverage (`public/team-logos/{alternate,city-connect}/`) is decided once, by
  file presence, in `teamLogoUrl`'s fallback (`src/lib/teams.js`), so dropping
  in a new logo file is the only step needed to light up a team, no code
  change. v2 idea, not built: guess a likely pre-posting treatment from
  accumulated history instead of always falling back to the base logo.
- `gen-pitch-arsenal.mjs` → `pitch-arsenal/{season}/{NN}.json` (per-pitcher buckets) +
  `pitch-arsenal-pool/{season}/{mlb,aaa}.json` (slim similarity pool, `docs/api/static-data.md`)
  + `pitch-arsenal-starts/{season}/{NN}.json` (each pitcher's pitch mix per game, from the
  `pitch_arsenal_starts` table; `--clear-arsenal` re-walks it with the arsenal half, #1915),
  with the mean mph in tenths beside each in `{NN}.mph.json` (`pitch_arsenal_start_speed`, #1933)
  + `pitch-command/{season}/{NN}.json` (the command grid) with its `league.json` (the Command card's
  league block, #2004), a `seasons.json` in each of the
  three folders, and `pitch-arsenal-pool/all/{mlb,aaa}.json` (every season, summed from
  rows). A season store (ADR-0086, #1200): `season` leads both totals tables' keys, the
  dump splits by season (`pitch-arsenal-<season>.sql` frozen), the season and the
  throwing hands come from the games, and a run with no new game writes nothing —
  each pitcher's season pitch mix (share + velocity per type), split `mlb`/`aaa` — every
  AAA park (like MLB's) feeds Hawk-Eye tracking, confirmed live against a real AAA
  gamePk's feed; AA and below carry none (same two-level split as `gen-umpire-accuracy`).
  APPEND-ONLY/incremental sweep of Final games' live feeds (the regular season at both
  levels, and the postseason at MLB only, ADR-0094) like
  `gen-fouls.mjs` (`--days` trailing window; `--since`/`--until` backfill;
  `--sports=1,11` restricts the sweep, its real use being `--since=…
  --sports=11` to backfill AAA alone into a file that already has MLB).
  RETRY (#2069): each run reads the season's whole schedule and takes the window's un-ingested
  Finals, then up to 50 older ones per level (`scripts/lib/sweep/retry.mjs`). A game whose fetch
  fails sits in `pitch_arsenal_failed_games`; the run exits 1 only when the same game fails twice in a row.
  SQLite-backed (`pitch-arsenal` group, ADR-0021); `pitch_arsenal_ingested_games`
  is the idempotency guard, keyed `(game_pk, level)`. Both totals tables also key on
  `scope`: `'R'` for the regular season, `'P'` for the postseason. The column has
  `DEFAULT 'R'`, so a dump line that names no scope loads as regular season. Every
  reader before ADR-0094 reads `'R'` only. Each bucket carries the postseason as
  `post`, beside `pit`, in the same shape. To backfill older postseason games, run
  `--since=<first postseason date> --sports=1`. The same sweep also writes the
  hitter grid (ADR-0096): `hitter-grid/{season}/{NN}.json` (each hitter's 25-cell
  sums by pitch type, pitcher hand and his own side, `bat` and `post`) and
  `hitter-grid/{season}/league.json` (every hitter summed, the same shape), from
  `pitch_hitter_cells` and its own ledger, `pitch_hitter_ingested_games`. A game
  owes each of the three halves (`arsenal`, `command`, `hitter`) to its own ledger,
  so a re-walk for one half never folds another twice. The first 2026 re-walk is
  `--since=2026-03-20` with both levels (`--sports=1` would drop a Triple-A-only
  pitcher's hand from the arsenal export). Each ball in play adds its xwOBA (est.)
  from `public/data/xwoba-table/{season}.json` (hand-run `gen-xwoba-table.mjs`,
  below; ADR-0097). A game swept with no table leaves the row's `xwoba_bip` NULL, and
  the export then writes no `xwobaBip` for that season. After a new table, re-walk the
  hitter half: `--clear-hitters=<season> --since=<its first day>`. Each pitch type also
  sums release point, movement, extension, flight time and spin (a sum and a count per
  field, `scripts/lib/pitch/arsenal-physics.mjs`, table `pitch_arsenal_physics`) and exports the means as `phys`, seven
  numbers in `PHYS_FIELDS` order (`src/api/pitcher/arsenal.js`, `physOf`; null when no pitch
  had the field; #1908). A game ingested before the columns holds none, so the arsenal
  half is re-walked with `--clear-arsenal=<season> --since=<its first day>`: it wipes that
  season's arsenal totals and ledger at the levels in the run (the command and hitter
  halves stay), refuses `--until` and a `--since` after the first game on file at those
  levels, and exits non-zero naming any game whose feed failed (run again without the flag).
  A mean over under 5 pitches is not exported, and the precision is Savant's, to hold the
  largest bucket under its ceiling. `pitch_arsenal_totals` is
  keyed `(season, scope, person_id, level, code, stand)` — one row per side the BATTER stood
  on, `'L'`/`'R'`, or `'?'` when the feed named none. The side is in the KEY,
  unlike the times-through split's nine columns, because the two cross: a look
  has to be counted a side at a time. `'?'` is carried rather than dropped so
  every side summed gives back exactly the season the card rendered before the
  split existed, and the export folds the sides back into one pitch (`vs`). Each pitcher also carries
  `throws`, the hard filter behind the player page's "Pitches like" card — but it
  is resolved at EXPORT time from one bulk
  `/sports/{id}/players?fields=people,id,pitchHand,code` call per level (~50 KB),
  NOT stored per game. That's deliberate and worth keeping: an export-time join
  needs no schema change and no backfill, so every pitcher already on file gained
  a hand on the first run, where a per-game column would only have filled in as
  each pitcher next happened to appear. A failed lookup is logged and skipped,
  never fatal (the card just filters more conservatively — an unknown hand is
  never guessed). `--export-only` rebuilds the JSON view from rows already on
  disk with no sweep: the mode for whenever a derived, non-per-game field like
  this one changes and re-fetching every ingested feed would change nothing in
  the database. App reads it via `src/api/pitcher/arsenal.js` (the opposing-starter
  card's pitch-mix bar (its `PitchArsenalMix.jsx` is deleted), and the player page's
  `SimilarPitchers`). Each type row also tallies `century_pitches` (count at
  `CENTURY_MPH`+, summed like `pitches`) and `max_velo` (that type's fastest
  reading, `MAX`'d rather than summed) — `gen-callouts.mjs` joins these
  straight from the SQLite table (`scripts/lib/century-club.mjs`, no extra
  JSON read) into `starterRecords[id].centuryClub` for the
  veloVariety/centuryClub/veloPeak callout families (`docs/callouts.md`).
  Adding these columns did NOT retroactively backfill games already
  ingested — `pitch_arsenal_ingested_games` blocks a re-sweep of anything on
  file, so a schema change like this needs an explicit `--since=` backfill
  covering the season to date, same as `gen-pitch-arsenal.mjs` needs for a
  new level.
- `gen-command.mjs` → `public/data/target-command.json` — TARGET COMMAND: each
  pitcher's median distance, in inches, between where the catcher set up and
  where the pitch actually crossed, per pitch type, for one season. Read by
  `src/api/command/target.js` for the player page's Analytics tab
  (its `TargetCommand.jsx` strip was deleted as unused; no surface reads it now).
  **The only generator here that reads an OUTSIDE dataset.** The source is
  [OpenCommand](https://huggingface.co/datasets/tomdoyo/open-command) — catcher
  targets inferred from broadcast video, `CC BY-NC-SA 4.0`, so every surface
  rendering it carries a visible credit line and the non-commercial term is a
  standing constraint on this app. Coverage starts at **2024** and there will
  never be more history: no broadcast video, no glove to find. All download,
  caching, parsing and joining lives once in `scripts/lib/opencommand.mjs`, the
  helper `gen-command-zone.mjs` and `gen-command-received.mjs` share.
  **The join is the interesting part.** The small rollup it reads
  (`command_scores.csv`, ~270 KB) keys a pitcher by NAME and carries no id
  column at all, so the id comes from the dataset's own per-pitch
  `pbp_info.csv.gz` (~78 MB), which has both. Verified live: 2025 and 2026 map
  cleanly (873/873 and 814/814 names to ids), 2024 collides on exactly two —
  Luis Ortiz and Logan Allen — and those rows are **dropped, not guessed**,
  because a rollup row keyed on a shared name is already two pitchers blended.
  That 78 MB download is cached under `node_modules/.cache` and shared with the
  other two OpenCommand generators, so a nightly run pays for it once.
  **One season, the current one**, matching `gen-savant-percentiles.mjs` — the
  Analytics tab reads a player's current season, so shipping three would send
  two of them to every reader for nothing; `--season=` overrides. Each row is
  ranked against **its own pitch type**, not a pooled league: a curveball misses
  by about 1.8in more than a sinker league-wide (2026: 11.0in against 9.2in), so
  one pooled distribution would tell a curveball specialist he has poor command
  of a pitch he throws better than anyone. Floors: `MIN_COMMAND_PITCHES` (50,
  deliberately the same figure `command/map.js` uses) for a row to appear, and 20
  pitchers throwing a type before it is ranked at all.
- `gen-command-zone.mjs` → `public/data/glove-target/{NN}.json` (per-pitcher
  buckets on `personId % 100`) — GLOVE TARGET: the cloud behind the figures
  `gen-command.mjs` writes. One dot per pitch, read by `src/api/command/glove.js`
  for `GloveTarget.jsx` on the Analytics tab, directly under the Target Command
  strip whose numbers it draws. Same OpenCommand source, same shared helper,
  same licence and credit line.
  **Each dot is a MISS VECTOR, not a location, and that is the whole design.**
  Every pitch has its own target — the catcher sets up outside, then inside,
  then low — so scattering absolute locations around one average target would
  draw the catcher's movement and the pitcher's miss added together, with
  nothing on the card saying which is which, and the median-miss ring would not
  halve the cloud. Storing `actual - target` instead puts the glove at the
  origin for every dot by construction, makes the ring genuinely bisect the
  cloud, and shows a pitcher who consistently misses high or arm-side as an
  off-centre cloud — the one thing no other card on that page can say. It also
  avoids a trap the absolute version has to solve: a miss is a difference of two
  heights, so the batter's own zone cancels and there is no zone normalisation
  to get wrong (and no reason to reach for `lib/zone/zoneGeometry.js`, whose
  projection maps a location into a strike zone a miss offset does not have).
  **The dots are a quantile sample, not the first N and not a shuffle.** 48 per
  pitch type, taken by striding over the DISTANCE-sorted season, so the drawn
  cloud carries the season's real radial spread and the ring halves it —
  measured, a season-order stride left a 7.78in ring over a drawn cloud whose
  own median was 7.50in, and a reader counting dots inside the ring would have
  been counting a sampling accident. Directions are untouched. Deterministic, so
  a nightly rerun over unmoved data writes an identical file; there is no
  `generatedAt` in a bucket for the same reason (the churn `gen-contracts-shards.mjs`
  taught this repo about).
  Also ships a per-row `bias` — the MEDIAN miss offset over **every** pitch, not
  over the 48 drawn — which the card turns into "misses low and to the
  first-base side" above a 2in floor. The stored `x` runs to the catcher's
  right; the card draws it that way round (the catcher's view, ADR-0124) and
  names the SIDE OF THE FIELD rather than anybody's left or right (ADR-0077's
  rule on words). Measured over the whole 2026 set only 3.6%
  of rows clear that floor (median largest component 0.6in), so the card prints
  the clause only when there is one and says nothing otherwise, rather than
  reading "no consistent direction" on nineteen cards in twenty.
- `gen-command-received.mjs` → `public/data/command-received.json` — COMMAND
  RECEIVED: per catcher, the pitchers who threw to him this season ranked by
  median miss from his target. Read by `src/api/command/received.js` for
  `CommandReceivedCard.jsx`, which renders in its own **Catching** section on the
  Analytics tab — added ALONGSIDE a catcher's hitting block, never replacing it.
  **The catcher is entirely bbsbh's own join.** OpenCommand carries no catcher
  identity anywhere: its method detects an anonymous glove per pitcher per game
  and was never told, and never infers, whose it was. So this generator fetches
  one feed per game in the season's coverage (1,865 for 2026) and replays each
  one's defensive substitutions through `src/api/catcherOfRecord.js`, which asks
  `defense.js`'s existing chain a narrower question rather than re-implementing
  the walk. Attribution is at HALF granularity — `defenseEntering` stops at a
  half's first pitch, so a catcher who enters mid-half is credited from the next
  one. Rare, accepted, and written down rather than papered over.
  **The `play_id` join was verified, not assumed**: OpenCommand's `play_id` is
  the same UUID as the feed's `playEvents[].playId`, checked against real game
  822696. The 2026 run attributed **492,984 of 492,984 pitches, none unmatched,
  with no feed failures** — which is the number that says both halves of the
  join hold. Feeds are field-pruned to the dozen paths `defenseEntering` reads
  (46 KB against 697 KB, verified to produce a byte-identical catcher chart),
  fetched four at a time.
  Current season only for now — prove the pipeline on one before spending three
  times the fetching on history; `--season=` overrides, `--limit=` runs a
  handful of games end to end. Same `MIN_COMMAND_PITCHES` floor before a pitcher
  earns a row. The card's causation footer (`CAUSATION_NOTE`) is REQUIRED copy
  and lives in the data layer for that reason: the figure is mostly each
  PITCHER's own command, and a ranked list under a catcher's name reads as a
  catcher's skill unless something says otherwise.
- `gen-spray.mjs` → `public/data/spray/{season}/{NN}.json` + `{NN}.contact.json` + `spray/seasons.json`
  (the contact file, #1912: launch angle, distance, xBA and gamePk runs per batter, aligned to the
  spray rows; rows swept before it have none until `--season=<year> --rebuild`)
  (per-batter buckets on `personId % 100`; a season store, ADR-0086: a run folds
  only its own season's games into its own folder, and writes nothing until the
  new season has a ball in play; retry, #2069: each run also takes up to 50 older un-ingested
  decided games per level, a failed gamePk waits in the `failed` list of
  `scripts/data/spray-ingested.json`, and the same game failing twice in a row exits 1)
  — the batter-side sibling of `gen-pitch-arsenal.mjs`: every
  ball in play this season, with the raw Gameday landing coordinate, the exit
  velocity, the result class, the pitcher's hand, the side the batter used that
  time up, the level and the pitcher's id. Read by `src/api/spray.js` for the
  player page's spray map. Same two levels and the same reason — landing
  coordinates come from the PARK, and every MLB and AAA park is Hawk-Eye
  tracked while AA and below carry none (measured: 4,409 of 4,411 balls in play
  across four sampled windows had a landing point). Same sweep shape too:
  trailing window (`--days`), `--since`/`--until` backfill, `--sports=` filter,
  the postponed-replay `officialDate` dedup, bounded concurrency and periodic
  checkpoints.
  **Three things about it are its own.** (1) **The source is the FEED, not
  Baseball Savant.** Savant's `hc_x`/`hc_y` are a different projection with a
  different origin and scale; this repo has already verified the feed's
  coordinate space and pinned it in `test/hitchart.test.js`, and running two
  coordinate spaces in one app has a mirrored spray map as its failure mode.
  (2) **The committed shards ARE the accumulator** — the one deliberate
  departure from the SQLite layer its siblings use (ADR-0021). A season is
  ~190,000 rows, and a `dumpGroup` TEXT dump of one row each is ~17 MB, nine
  times the largest group on file and duplicating the JSON it would export
  byte for byte. So each run reads the buckets back, folds the new games in and
  rewrites them; the ingested-games ledger lives beside the SQL dumps at
  `scripts/data/spray-ingested.json` and is what stops the next run re-sweeping
  the season. **Both paths are staged by the nightly commit step** — buckets
  without the ledger would make every night a full backfill.
  (3) **The feed is fetched field-pruned**: a `fields=` allowlist cuts each
  ~800 KB `feed/live` body to ~29 KB, which is what makes a whole-season
  backfill 51 seconds instead of an hour. A decided game that yields no tracked
  contact is counted and reported at the end for that reason — a silent zero is
  how a 30x saving turns into an empty dataset nobody notices.
  (4) **MLB also sweeps its postseason** (`R,F,D,L,W`; Triple-A stays `R`) into a
  `post` map beside `bat` in each bucket, never blended (ADR-0103). Old
  postseason games are outside the nightly window: backfill by hand with
  `--since=<date> --sports=1`; the 2026 run covered 2026-09-28 to 2026-10-06.
  (5) **Each entry records its parks** (schema version 2, `v` in every bucket;
  #1859): `g: [[count, venueId], …]`, the park of each consecutive run of rows,
  from `gameData.venue.id` (`venue` is in the `fields=` allowlist). Runs, not a
  ninth column: about 20 runs a batter, +3% on disk (a column would pass the
  160 KB bucket ceiling in `test/bucket-shards.test.js`). A season stored under
  an older version rebuilds itself on the next run: the whole season again,
  from January 1, into an empty store and ledger. Checkpoints keep version 1, so
  a rebuild cut short starts over. Measured on 2026-10-12: 4,679 games in 67
  seconds, largest bucket 152.9 KB. `--rebuild` forces one.
  Two filters worth knowing: **decided games only, never today's**
  (`abstractGameState === 'Final'` AND an officialDate strictly before today),
  which is the card's whole spoiler footing; and `detailedState === 'Cancelled'`
  is skipped, because twenty AAA games this season report as Final having never
  reached the first inning.
- `gen-attendance.mjs` → `public/data/attendance.json` — per-team, per-season
  HOME-game attendance: games counted, season total, average, high, low, and a
  SELLOUT count. An away game folds in nothing — attendance is a fact about the
  HOME club's own park. Stateless: it reads the gate off the SCHEDULE
  endpoint's `hydrate=gameInfo` (the same feed `gen-gate.mjs` sweeps, and the
  same `toRow` reducer), so a whole season is about a dozen requests and it
  rebuilds from scratch every night. A second sweep (gameType F,D,L,W) ships a
  separate `postseason` block, never folded into the season row (#1439). It used to fetch one boxscore per game
  (~1,900 requests) behind a SQLite ingested-games table; that sweep, its two
  tables and its committed dump are gone, and the two sources were verified to
  agree club for club before it went. `--season=`/`--seasons=` for a past year.
  A SELLOUT is a date whose crowd reached `SELLOUT_FILL` (95%) of the LISTED
  capacity of the park it was played in (`src/lib/ballpark/ballparkData.js`) —
  the one figure this generator derives rather than reports, because it needs
  the per-game gates that never leave the script; the threshold ships in the
  file so the card can label the count. A date at a park with no listed
  capacity counts toward the total and toward no sellout. MLB only — a league
  rank needs the whole 30-team pool. App reads it via `src/api/attendance.js`
  (the Ballpark card's figures plus its rank by average, by season total and
  by fill rate).
- `gen-doubleheaders.mjs` → `public/data/doubleheaders.json` — every completed
  MLB regular-season DOUBLEHEADER from 2004 to now, the file behind
  `/doubleheaders`. One row per PAIR — `[date, teamA, teamB,
  teamAWins, teamBWins]`, club ids sorted low-first — and nothing per club: the
  page's year slider changes every per-club number, so the fold lives in
  `src/api/around-the-game/doubleheaders.js` instead. FULL REBUILD each night
  (23 schedule requests with a narrow `fields` filter, ~20 KB out); only the
  current season's rows can change. TWO RULES ARE LOAD-BEARING. The day is keyed
  on the UNORDERED club pair, because a makeup doubleheader swaps home and away
  between its two games (2020-08-05 has two) and an away|home key silently drops
  every one of them. And a day with only ONE Final game is DROPPED, not folded
  in — that is a rained-out second game, and counting it would put single games
  inside a doubleheader record; those days are counted as `incomplete` in the
  run log and the payload. `--from=`/`--to=` for a shorter sweep. MLB only, and
  regular season only.
- `gen-run-differential.mjs` → `public/data/run-differential.json` — every MLB
  club season since 1901 that outscored its opponents by at least +150 runs, and
  what that club then did in the postseason; the file behind
  `/run-differential`. One row per CLUB SEASON, plus per-season denominators
  (`clubs`, `games`, `rounds`, `held`, `complete`) and nothing per era — the
  page's threshold control changes every era number, so the fold lives in
  `src/api/around-the-game/runDifferential.js` instead. Cut at +150 rather than
  the +200 the page opens on, so the control can move without a refetch, and a
  club is kept if it clears EITHER the raw bar or the same bar prorated to 162
  games (2020's 60-game clubs clear only the second). FULL REBUILD each night
  (~126 standings requests, ~126 narrow schedule requests, one season-calendar
  request, ~79 KB out); only the current season's rows can change. FOUR RULES
  ARE LOAD-BEARING. Bracket depth is READ off each season's own postseason
  schedule, never from an era rule, so 1981's split-season Division Series files
  itself correctly. Only a game carrying `isWinner` counts, because statsapi
  puts the coming postseason on the schedule as placeholders months early (53 of
  them on 2026-09-18). Rows are deduplicated by gamePk, because a suspended or
  postponed game is listed under both dates — counting rows gave the 2011
  Yankees a 3-3 Division Series. And a season's postseason lands ALL AT ONCE
  once the whole bracket is over, or not at all, which is `gen-postseason-history.mjs`'s
  policy for the same reason: a half-played bracket on a history page is a live
  result. `--from=`/`--to=`/`--floor=` for a shorter sweep. MLB only.
- `gen-gate.mjs` → `public/data/gate.json` — per-club attendance AND game
  DURATION (regular season; a separate `postseason` block carries the gate only,
  because pace of play stays regular season on purpose, #1439), the two facts behind `/attendance` (The Gate) and `/pace-of-play`
  (The Clock). Deliberately NOT an extension of `gen-attendance.mjs`, which owns the
  Ballpark card's own much smaller file: both now read the SCHEDULE endpoint's
  `hydrate=gameInfo` (`{ attendance, firstPitch, gameDurationMinutes,
  delayDurationMinutes }`), roughly a dozen requests for a whole season, so
  neither needs SQLite, an ingested-games table or an incremental window, and
  both rebuild from scratch every night. This one owns the shared row reducer
  (`toRow`). TWO DENOMINATORS on purpose: attendance is counted for
  the HOME club only (a gate is a fact about that club's park), game length for
  BOTH clubs (it is made by the two rosters on the field, not by the park).
  A home game away from the club's own park (the venue it hosts most: the Little
  League Classic, Field of Dreams, an overseas series) drops its crowd
  (`homeParkOnly`, season and postseason) and still counts for pace. Each club
  also carries `road.byHost` — its crowds as the visitor, per host park, split
  weekend/weekday as `{ we: [games, total], wd: [games, total] }` (facts only).
  Ships per-club aggregates only — month splits, day/night, weekend/weekday,
  top-drawing opponents, the extremes with their dates — never a per-game
  table; every rank, fill rate and league comparison is derived in
  `src/api/around-the-game/gate.js` (`postseasonBoard` feeds the page's Postseason section). `--season=`/`--seasons=` for a past year. MLB
  regular season, Final games only. Spoiler-free.
- `gen-farm-system.mjs` → `public/data/farm-system.json` — the facts behind
  `/farm-system-rankings` (The Farm Report): every organisation's four full-season affiliates
  with their won-lost records, plus every ranked prospect it holds. A JOIN, not
  a sweep — it READS the committed `public/data/affiliates.json`
  (`gen-affiliates.mjs`) and `public/data/top-prospects.json`
  (`fetch-top-prospects.mjs`) rather than refetching either, and adds only live
  minor-league standings. Those come **by league, not by sport**:
  `?sportId=11` returns an empty `records: []` — a successful-looking response
  that would have shipped a page of blank records — so the sweep resolves
  `/api/v1/leagues?sportId={11..14}` first and then one `/api/v1/standings`
  per league. The Farm Index itself (the value curve, the level weights, the
  three-pillar composite) is NOT here: it lives in
  `src/api/around-the-game/farmSystem.js` where it is testable and visible, and the
  research behind every constant is `docs/farm-index.md`. Spoiler-free.
- `gen-run-value.mjs` → `public/data/run-value.json` — every player's season RUN
  VALUE, split four ways (batting, fielding, baserunning, pitching), in runs
  above average. FOUR Baseball Savant CSV leaderboards merged on the MLBAM
  player id: `swing-take` with `group=Batter` and again with `group=Pitcher`
  (`runs_all` — the same pitch-by-pitch metric read from the two sides of the
  plate, which is why a two-way player is the one row carrying both),
  `fielding-run-value` (`total_runs`) and `baserunning-run-value`
  (`runner_runs_tot`). **The four are additive because they share a scale** —
  each is the run expectancy an event moved — which is the whole point of the
  dataset and the one thing no other leader board in this repo can do.
  CONTEXT NEUTRAL on purpose: Savant also publishes a leverage-weighted
  swing/take board (`ddlLeverage`), and a leverage-weighted figure cannot be
  compared across the four skills or across clubs. Three per-board traps, all
  verified live 2026-08-30. The floor argument is spelled differently on each
  board — `min` on swing/take, `minInnings` on fielding — and the baserunning
  CSV export ignores a floor entirely and always returns its own qualified set,
  so none is passed there. Savant's own defaults hide two thirds of the league
  behind "qualified" (299 batters against 640 at `min=1`), which a club page
  cannot use. And the `custom` board's `batting_run_value`/`pitching_run_value`
  selections come back BLANK — the working source for both is
  `swing_take_run_value`, or the swing/take board this reads instead, which is
  the same numbers unrounded. The two swing/take fetches are FATAL on failure
  (a leaderboard of pitchers with no pitching in it is worse than none) and the
  other two fail soft, costing one column. Names, current club and position are
  upgraded from statsapi `/people` in batches, never fatal — a Savant row
  already carries a usable name and team id. **The file ships the four
  components and nothing else**: the total, every rank, the role split and the
  club roll-up are derived in `src/api/around-the-game/runValue.js`, the same
  split `gen-gate.mjs` keeps with `gate.js`. `docs/run-value.md` is the
  reconstruction and the check against a published board. Spoiler-free.
- `gen-club-defense-running.mjs` → `public/data/club-defense-running.json` — six
  regular-season measures per club, keyed by MLB team id, for the World Series
  scouting report's "Glove and legs" card: `oaa`, `framingRuns`, `sprintSpeed`,
  `stolenBases`, `stolenBaseSuccess`, `extraBasesTaken`. Four Baseball Savant CSV
  boards plus statsapi team hitting stats (`gameType=R`). A measure whose source
  fails is `null` for every club, never 0. Framing and baserunning are fetched
  once per club because the `team=` filter gives a traded player's share to each
  club. The roll-ups are pure, in `scripts/lib/club/defense-running.mjs`. Every
  URL, column and live check: `docs/glove-and-legs-data.md`. Reader:
  `src/api/clubDefenseRunning.js`. Spoiler-free.
- `gen-savant-percentiles.mjs` → `public/data/savant-percentiles.json` — season
  Statcast percentile ranks per player (`bat`/`pit`), keyed by personId, from
  Baseball Savant's CORS-open percentile-rankings CSV. Savant does the percentile
  math AND the qualification filtering itself, so this script does none of either.
  TWO leaderboards, not one: that board reports percentiles ONLY — every column
  in it is already a 0–100 rank — so the RAW season rates the player page's radar
  prints beside each spoke come from a second call to Savant's `custom` board
  (`rawBat`/`rawPit`). **The `custom` selection ids are NOT the percentile
  board's column names**, which is the trap here: `chase_percent`,
  `exit_velocity` and `brl_percent` are all accepted by `custom` and all come
  back silently EMPTY (the working ids are `oz_swing_percent`,
  `exit_velocity_avg`, `barrel_batted_rate`, `fastball_avg_speed`). A renamed id
  therefore fails as blank cells rather than as an error, so the script logs
  per-metric coverage and WARNS when a metric returns mostly empty — check that
  warning first if spoke labels go missing. The raw fetch is never fatal; on
  failure the radar plots its shape with no labels. Bat speed, swing length,
  and squared-up % (batter-only, no pitcher analog) ride the percentile board
  for free but need a THIRD leaderboard for their raw rate — Savant's own
  `/leaderboard/bat-tracking` board, keyed on the column `id` rather than
  `player_id` like every other fetch here, merged into `rawBat`. Its coverage
  check runs against its OWN population, not `rawBat`'s: that board's
  `minSwings=q` filter keeps a much smaller high-volume-swing pool than
  `custom`'s, so comparing against `rawBat`'s full count would warn every
  night for no reason. `batPool` is the hitter count the percentile card prints:
  Savant's percentile board only, counted before the ranked boards (bsr, pop,
  arm, framing) add their board-only players (#3065).
  `armPool` is the catcher count the arm row prints: every catcher the pop-time
  board ranked, including any whose arm Savant filled itself (#3064). The file also carries `midBat`/`midPit` — the pctstrip's
  league-BASELINE figure, per metric: the MEDIAN raw rate over the population
  that has both a percentile rank and a raw value for that metric (`scripts/
  lib/savant.mjs`'s `medianRates`), not an unweighted leaderboard mean —
  Savant's own percentile rank puts the median observation at 50 by
  construction, so it is the one summary that agrees with the strip's
  already-drawn 50th-percentile reference line. Skipped per metric below
  `MEDIAN_FLOOR` (30) rather than printed off a handful of players. App reads
  it via `src/api/savantPercentiles.js`.
- `gen-savant-matchup.mjs` → `public/data/savant-matchup.json` — season Statcast
  RATES (chase, whiff, hard-hit, pull, ground-ball) for every qualified batter
  AND pitcher, plus the league mean/SD each is scored against. A sibling of the
  percentiles file rather than part of it: that board carries percentile ranks
  for a fixed handful of metrics, and the matchup callouts need raw rates on
  both sides of one axis, batted-ball direction, and the league SPREAD. Both
  roles come off the same `custom` leaderboard, which returns identical columns
  for `type=batter` and `type=pitcher` — the fact the whole family rests on. The
  run warns if the two boards' league means drift apart, since that would mean
  the comparison itself has broken. Handedness splits are NOT available: those
  query params are accepted and silently ignored. MLB only. Also writes the
  file's `arsenal` block — a hitter against ONE PITCH TYPE, joined on Savant's
  `pitch-arsenal-stats` board (`player_id`, `pitch_type`, identical columns
  both roles). Gates the pitch (pitcher usage ≥ 15%, ≥ 150 thrown) and the
  batter (40+ PA against the type), then regresses whiff toward that pitch
  type's own league mean (`WHIFF_REGRESS_K` = 50 pitches) rather than applying
  a second, stricter sample floor — a flat floor tuned for four-seamers would
  starve the splitter and sweeper notes, which is most of this family's value.
  `ba` is carried on the batter row for display color only, never scored. The
  batter row also carries `estWoba` (the board's `est_woba`, 3 places, `null`
  when blank) for the Scout page (#1410). The board is regular season only, and
  `estWoba` is thin like `ba`: show the `pa` beside it. A file written before
  the field existed has no `estWoba` key, so readers must accept `undefined`. See
  `docs/callouts.md`, "Matchup callouts".
- `gen-workload.mjs` → `public/data/workload.json` — per-pitcher recent
  workload: last-12 appearance list (date/pitches/started), season totals, SP/RP
  role inference, league mean/SD baselines per role, and winning/losing-record
  team cohort means (descriptive color only). Full nightly rebuild from each
  active-roster pitcher's season gameLog (`R,F,D,L,W`: the appearance list takes
  October, the season totals, role and baseline floors stay regular season —
  `foldGameLog` in the reader); MLB only. All bucket math (last
  1/3/10, consecutive days, availability rules) lives in the reader
  `src/api/workload.js`, computed relative to a caller-supplied date.
- `gen-milestones.mjs` → `public/data/milestones.json` — the league-wide Milestone
  Watch list: every debuted player on an MLB org's `fullRoster` (active, IL, or in
  the minors) within reach of a round career-total milestone (`MILESTONE_DEFS` in
  `src/api/person.js`), each with a projected timeframe. Undebuted prospects are
  filtered out on the roster's hydrated `mlbDebutDate` (a career MLB milestone
  needs a debut) so they never cost a stats fetch; an injured or optioned veteran
  near a milestone still shows. Per kept player, one `yearByYear` stats call
  (MLB-only, so MiLB totals never inflate a milestone) yields both his career total
  and this season's pace; each of the 30 teams' season schedule (fetched once, not
  per player — `sportId=1` is REQUIRED or the endpoint 400s) supplies
  games-played-so-far + remaining dates, so the projection can scale by how often
  the player actually plays rather than assuming every team game. An inclusion floor
  (`MILESTONE_PROGRESS_FLOOR`, 75%) trims barely-started chases the wide `farWindow`
  admits. Imports `aggregateSplits`/`MILESTONE_DEFS`/`MILESTONE_PROGRESS_FLOOR`/
  `projectMilestoneETA`/`careerPerSeasonRate`/`milestoneRarityRank` straight from
  `src/api/person.js` (pure, no DOM deps) — extend the projection math there, not in
  the script. MLB careers only.
- `gen-rookies.mjs` → `public/data/rookies.json` — each player's rookie window
  (debut date + the date, if any, his career crossed the rookie limit: 130 at-bats
  or 50 innings pitched — AB/IP only, not MLB's full official rule, which also has
  a 45-active-roster-days clause). Feeds `RookiePill` + the player page's "Lost
  Rookie Status" timeline row (`src/api/prospects/rookies.js`). Same `fullRoster` scan as
  `gen-milestones.mjs`, but APPEND-ONLY/incremental like `gen-game-notes.mjs`, not
  a full rebuild: a closed record is a frozen historical fact the timeline already
  shows, so this script only ever adds a new debut or closes a still-open one —
  never recomputing a closed record, never touching a player who's fallen off every
  MLB org's roster. `gen-rookies-backfill.mjs` (hand-run, below) does everyone else.
  **rookies.json is the MASTER; the app reads the derived `rookies/` views instead**
  — `scripts/lib/rookie-shards.mjs`, called by both scripts, splits those by ROLE
  rather than by id (`docs/api/static-data.md` has why). Shares its crossing-detection
  helpers with the backfill by deliberate small duplication (self-contained
  generators), not an import.
- `gen-season-score.mjs` → `public/data/season-score.json` — an MLB-only,
  date-keyed 0.0–10.0 Season Surprise Score. One normal run adds yesterday's
  snapshot; `--date` and `--from`/`--to` make a reproducible backfill. The
  generator sums schedule-adjusted preseason win expectations (home edge
  blended from trailing PRIOR seasons, never this one — `score/seasonFormula.js`)
  through the cutoff, stores actual-vs-expected as the headline, and keeps
  earned pace plus last-30 form as diagnostics. Market baselines live in the
  hand-curated `season-expectations-seed.json`; incomplete seasons fall back
  to Marcel. See `docs/season-score.md` and ADR-0018; backed by the SQLite
  layer above (`team_snapshots`, `metric='surprise'`).
- `gen-team-score.mjs` → `public/data/team-score.json` — date-keyed MLB Quality
  plus a last-10 Current Form diagnostic. Quality blends 60% actual wins with
  40% Pythagorean wins off park-adjusted run differential, plus a capped
  strength-of-schedule nudge (Current Form skips both — see
  `src/api/score/teamFormula.js`). Combined with Season Surprise into the
  headroom-aware Season Grade; see `docs/season-grade.md`/ADR-0020. Backed by
  the SQLite layer above (`team_snapshots`, `metric='quality'`/`'current_form'`).
- `gen-team-transactions.mjs` → `team-transactions/{season}/{teamId}.json` — an
  MLB-only roster-move story feed, ONE FILE PER ORG per season, written even with
  no moves (`days: []`) so a 404 means "no such season", never "quiet club".
  `index.json` holds the metadata: once `final`, a run skips the season unless forced.
  The NEXT season's file owns the winter (#1477): a season runs from the day after the previous
  `seasonEndDate`, and the default season turns to next year the day after this year's end.
- `gen-wire-facts.mjs` → `wire-facts/{date}.json` — every move's player facts for one
  PAST day, keyed by `playerFacts.js` `factKey`, so the wire and the club ledgers open their
  notes with no statsapi reads. Runs after `gen-team-transactions.mjs` (it reads those
  ledgers) and runs the browser's own `playerFacts.js` under Node (its
  `installSiteFetch` serves `/data/...` reads from `public/`). A day's facts are gated to its date, so its file is written once;
  the window is the last 60 days, and older moves read live, then from the reader's browser.

- `gen-highlights.mjs` → `public/data/highlights/{teamId}.json` — one small file
  per MLB club holding its per-play video highlights, game by game, newest first.
  Feeds the Team hub's Games-tab rail and the player page's rail; the box score's
  own per-play clips stay a LIVE single-game fetch (`src/api/game/highlights.js`) and
  are unaffected. **Scans by GAME, not by team** — each game belongs to two clubs,
  so per-team schedule scans would fetch the same `content` twice — and files each
  clip under the team its own `team_id` names, which handles a mid-season trade for
  free (pre-trade clips stay under the old club). APPEND-ONLY/incremental like
  `gen-umpire-accuracy.mjs` (`--days` trailing window, `--since`/`--until`
  backfill), deduped by gamePk; MLB only. **All filtering happens in the
  generator, never the reader**, so the rails stay dumb: the `abs`/`challenge`
  exclusion (the `team_id` sign is unrecoverable for those — it tags the
  participant, not who benefited), the non-play content gate
  (`NON_PLAY_TAXONOMY` in `src/api/game/highlights.js` — the same `content` array
  carries recaps, condensed games, interviews, pressers, Data Viz cards, injury
  exits and ejections, ~half of all items), and the hand-maintained
  `scripts/highlight-blocklist.json` (`{clipId, reason}`, starts empty — **edit
  the seed, never the output**). Clip identity is `guid ?? id`, NOT `guid` alone:
  54% of content items carry no guid, real highlights among them. Kept OUT of the
  PWA precache. Shares every bit of its per-game logic with the hand-run backfill
  below via `scripts/lib/highlights.mjs`. App reads it via
  `src/api/game/teamHighlights.js`. Full write-up: `.scratch/highlights-cascade/`.

- `gen-postseason-odds.mjs` → `public/data/postseason-odds.json` — date-keyed
  MLB postseason odds (overall / division / bye probability + projected wins),
  from a 5,000-run Monte Carlo of the rest of each season. Team strength comes
  from `team-score.json`, not a separate projection system, so the odds stay in
  lockstep with the Team Score badge beside them — which is why this step **must
  run after `gen-team-score.mjs`** in the workflow. Same date-keyed snapshot
  shape as `season-score.json`, so a Team Page under an as-of cutoff renders the
  odds as they stood entering that day. World Series / pennant odds are
  deliberately NOT here: those need a best-of-3/5/7 bracket simulation on top,
  a separate layer; this answers only "does this club make the six-team field."
  `--date=YYYY-MM-DD` rebuilds one date and `--from`/`--to` backfills a range,
  which is how the 2026-07-14 → 2026-08-09 gap was closed when this generator
  was finally wired to the cron. App reads it via `src/api/postseason/odds.js`.
- `gen-manager-history.mjs` → `public/data/manager-history/{NN}.json` (bucketed
  on `personId % 100`) — every current MLB club's full coaching staff, season by
  season, re-indexed by personId so `/manager/{id}` can show a person's whole
  coaching career rather than his managerial stints alone (Pat Murphy was a
  Padres bench coach years before he managed the Brewers; both belong). The cron
  runs **`--current-only`**: this season, all 30 clubs, ~30 calls, MERGED into
  the existing shards so the hand-run backfill survives. The backfill covers
  `MANAGER_HISTORY_FIRST_SEASON` (`src/lib/records/managerHistory.js`, 1969 since 2026-10-06) to
  now: ~2,000 calls for a full rebuild, about 25 s. **Hand-run** (no cron runs it):
  `node scripts/gen-manager-history.mjs` rebuilds; `--from=YYYY --to=YYYY` merges one
  slice; `--out=DIR` writes to DIR for a measuring run. To research a seed entry,
  `node scripts/research/find-manager-split.mjs <teamId> <season> <outgoing name> <outW-outL> <inW-inL>`
  turns a source's W-L into the change date, or says why it can't (#2761; the chunk
  prompt is `.scratch/manager-splits-2761/prompt.md`). 1969 is where the unseeded
  shared seasons stay under 150 (148 added; 1968 would make 152, 1901 about 300).
  The API answers back to 1901, so lower the constant and run `--from` to go further.
  Per-stint W-L for a club-season with more than one manager can't be
  split from the coaches endpoint alone (no dates, no ordering), so
  `scripts/manager-transitions-seed.json` supplies the transition date and a
  season with no seed entry is appended to
  `scripts/manager-transitions-needs-research.json` and marked `sharedSeason`
  with no record — never a guessed one. One undocumented trap in the source:
  `/coaches` returns a person once per JERSEY NUMBER he wore that season, not
  once per job, so a skipper who changed numbers — or simply wore #42 on
  Jackie Robinson Day — arrives two or three times under one jobId. The sweep
  collapses them on `(teamId, season, jobId)`; without that, only one twin gets
  a record attached and the page prints the others as phantom "Shared season"
  rows. `src/api/managers.js` dedupes again on read, for shards written before
  the fix. App reads it via `src/api/managers.js`.
  The same run also writes `public/data/manager-staff/{NN}.json` (bucketed on
  `managerId % 100`): the reverse index, who held a coach job on each manager's
  club-seasons, built by `scripts/lib/records/manager-staff-index.mjs` from the
  merged table, so `--current-only` keeps old staffs. About 320 managers, 113 KB
  in 98 files (97 buckets and `index.json`, the freshness stamp). The cron step above runs it too; the commit step stages all of `public`. App reads it via `coachedUnder` in `src/api/managers.js`.
- `fever/gen-player-contracts.mjs` → `public/data/player-contracts/{00..99}.json` —
  Fever Baseball's current contract feed, reduced from its league-wide payload
  into player-ID shards for the profile-page Contract card. The generator
  validates the feed's shipped count and its MLBAM-key join, retains source and
  Cot's freshness dates, and writes every bucket so an unmatched player is a
  normal null result rather than a 404. App reads it via
  `src/api/person/contracts.js`.

  It also attaches each player's POSITIONAL PAY RANK (`payRank`) — "12th of 259
  starting pitchers". The Fever feed carries no position, so the generator makes
  one batched `/people` call per 100 players, hydrating season and career
  pitching in the same request; that hydrate is what lets pitchers split into SP
  and RP, since `primaryPosition` returns a flat `P`. A failed chunk costs those
  players their rank and nothing else. The ranking itself, and the five
  judgement calls behind it, live in `scripts/lib/contract-pay-rank.mjs` — read
  that file's header before changing a threshold. In short: outfielders are one
  pool; estimated salaries are ranked; a prorated part-season figure (44% of the
  feed) is lifted to the league minimum rather than dropped, with `onMinimum`
  marking that tied band so the card can say "on the league minimum" instead of
  quoting a rank the tie cannot support; a pool under ten players is not ranked;
  and a season with no seeded league minimum ranks nobody. A two-way player is
  ranked in BOTH his pools, hitting first, with the second in `also`.
- `fever/gen-salaries.mjs` → `public/data/team-contracts/{teamId}.json` +
  `public/data/salaries.json` — one contract ledger per club and one league
  rollup, for the Contracts tab and `/salaries`. DERIVED, not re-fetched: it
  reads the shards `fever/gen-player-contracts.mjs` just wrote, which is why it
  MUST run directly after that step in the nightly workflow. Its one live call is
  to statsapi for the 40-man rosters, hydrated with season pitching lines so an
  arm can be told apart as a starter or a reliever (the contract feed only ever
  says "P"). Those thirty requests go through `scripts/lib/concurrency.mjs` at
  the house limit of 8, and — unlike most callers of that helper — a club that
  comes back `null` ABORTS the run: a missing roster would not empty the page, it
  would move that club's whole squad into the "Off roster" band and read as money
  owed to nobody. The arithmetic is pure and lives in `scripts/lib/salaries.mjs`,
  so `test/salaries.test.js` can pin it, and the money rule it enforces (an
  out-year code is a status, never an amount) is ADR-0052. App reads it via
  `src/api/salaries.js`.
- `fetch-top-prospects.mjs` also appends → `public/data/top-prospects-history.json`
  — one dated Top-100 snapshot per ISO week (`{ snapshots: [{ date, ranks }] }`),
  written only after the scrape's validation gates pass; frozen-append, no back-fill
  (#2970). Pure half: `scripts/lib/milb/top100-history.mjs`. Reader:
  `src/api/prospects/top100History.js`. Detail: `docs/top-prospects.md`.
- `gen-prospect-trend.mjs` → `public/data/prospect-trend.json` — a nightly,
  level-relative OPS/ERA percentile for every prospect in
  `top-prospects.json`, computed straight from statsapi's own season splits
  (`fetchLevelSeasonStats`/`combineToPool`, `src/api/statsLevels.js`) — no
  hardcoded Major-League-Equivalency translation coefficients, see
  `scripts/lib/prospectPercentile.mjs`'s header. Meant to complement the
  weekly-refreshed Pipeline rank, not replace it: a rank only moves when
  Pipeline re-ranks, this moves with the prospect's own current-season stat
  line. SQLite `player_snapshots` + self-join `movement` pattern,
  source `prospect-trend`. A row reads the prospect's
  line at his primary level only (`snapshotRow`), because the percentile
  population and the tenure benchmark each cover one level. A row carries
  `atLevel` so `movement` (`movementSince`) skips any earlier snapshot written
  before that rule; re-run the backfill once to bring old `history` onto it.
  Each exported `history` row carries `atLevel` too (`historyRow`), and the
  trend chart draws only the rows where it is true (#1358).
  Depends on
  `top-prospects.json` already existing; skips (not a failure) if that
  snapshot is missing/empty. Writes the file packed
  (`packProspectTrend`, `src/api/prospects/trend.js`; shape in `docs/api/static-data.md`).
  App reads it via `src/api/prospects/trend.js`.

- `gen-where-from.mjs` → `public/data/from/` (`index.json`, `lookup/`, `college/`, `high-school/`,
  `hometown/`, `country/`) and the cache `scripts/data/from/players.json` — the places behind
  "Where they're from" (#1526, `.scratch/where-theyre-from/SPEC.md`): every big leaguer who ever
  played, grouped by college, high school, birth town and birth country. It reads the Stats API
  only through `lib/statsapi.mjs`. **First run**: one season list per year from 1876 to the
  season in play, then every player 200 at a time with `hydrate=education`: 23,619 players in
  270 requests and 14 seconds. **Every later night**: the season in play (1 request), the ids
  not in the cache (usually none), and the next 1/30 of the stored players (about 790 players,
  4 requests), so each player is looked at again every 30 nights. A player is never removed. A recent player with no `mlbDebutDate` (a 40-man prospect) is held back from
  every page until the date appears, and is fetched again every night; an old undated player (every one is
  from 1947 or earlier) stays. A re-check that comes back thinner than the row it replaces (no education, no
  birthplace) keeps the old fields.
  `scripts/data/from/cursor.json` holds the re-check position. The cache is one player a line,
  3.8 MB, so a night's diff stays small. A college name goes to one IPEDS school
  (`lib/from/college-match.mjs`, the IPEDS 2023 directory cut in `scripts/data/from/ipeds.json`);
  the run prints the names it could not place (96.8% of college records are placed) and
  `scripts/data/from/college-overrides.json` takes a line for each (`unitid` when certain, `null`
  when not: the college then stays off the map but is still found by search). Zones come from
  `county-zone.json` and `point-county.json` (`gen-where-from-map.mjs`, hand-run) and
  `public/data/birthplaces/`; the dot on each place is `lib/from/project.mjs`, a port of
  `geoAlbersUsa` that needs no `d3-geo`. `index.json` carries `generatedAt` and is the only file
  that changes on a night with no new data. `node scripts/gen-where-from.mjs --offline` rebuilds
  the public files from the cache with no request. `--ipeds <HD csv>` is the hand-run yearly
  refresh of the school list: download `https://nces.ed.gov/ipeds/datacenter/data/HD2023.zip`
  with `lib/open-data/download.mjs` into an empty folder outside the repo, unzip, pass
  `HD2023.csv`. The pure halves are `scripts/lib/from/` (`players.mjs`, `places.mjs`,
  `college-match.mjs`, `ipeds.mjs`, `project.mjs`).

- `frozen/freeze-season.mjs --nightly` → `public/data/frozen/{season}/`
  (`salaries.json`, `top-prospects.json`, `team-contracts/{id}.json`) and the bundled list
  `src/lib/data/frozen-seasons.json` (#2776, #2778). It copies the stores that only know today,
  so a past-season team page (`?y=`) keeps Money and the Farm prospects and depth chart. Runs
  every night, **not gated** (its night is a quiet offseason one), and **before** the producers
  (`fetch-top-prospects.mjs`, `fever/gen-player-contracts.mjs`, `fever/gen-salaries.mjs`), so it
  copies the files as committed at HEAD, the last good versions, never a partial or rolled-over
  rewrite from tonight. It freezes season N the first night N is over by ADR-0074's
  rule (`seasonOver`, `lib/time/season-in-play.mjs`: on or after the row's `offseasonStartDate`,
  by the Pacific date)
  and N is not in `frozen-seasons.json`. Not over yet, or already frozen: exit 0, no write. In
  November or December with no readable season row it exits 1 naming the season (from Jan 1 it needs no row). A live
  file already on N+1 with N unfrozen: exits 1 and names N, so the run shows red; recover N by
  hand from git history with `--season N` (also `--force`, which rewrites a frozen season).
  The decision is the pure `freezeDecision`, tested in `test/freeze-season.test.js`. 2026 was
  frozen by hand on 2026-11-02.
- `gen-outliers.mjs` → `public/data/outliers/{season}.json` and `public/data/outliers/index.json`
  (the folder's `generatedAt` stamp) — the league-wide "Standing out" page (#2453). **Nightly.**
  It fetches the season's regular-season game logs (the season leaderboard names the players;
  `/people?personIds=…` hydrates 25 logs a call, four calls at once: about 70 calls and 6
  seconds for a full season). For each player and each game date it runs `hotColdFlags`
  (`src/api/hotcold/rule.js`, never copied) with the cutoff set to the next day, so that
  day's game counts and no later game does. That walk is `lib/outliers/walk.mjs`. The file
  keeps flagged days only, plus a closing marker `[date, 0]` for the first unflagged game
  after a flagged run. Shape and reader: `docs/api/static-data.md`, `hotcold/outliers.js`.
  Size for 2026: 358 KB raw, 65 KB gzipped, 428 of 1,619 players flagged. A season with no
  game logs writes nothing. It reads `season-checkpoints/tails.json`, so the league pool is the
  hand-run `gen-season-checkpoints.mjs`'s. The `scripts` budget in `check-dir-size.mjs` rose to
  139 for this file, which the issue and the workflow name by path.

## Own-cadence generators (not the nightly batch)

- `warm-previews.mjs` — NOT a data generator (writes no `public/data/*` file,
  no entry in the nightly commit step). Runs in `update-nightly-data.yml`
  alongside the generators above, but is the one script here that calls
  `bbsbh.vercel.app` itself rather than only statsapi: proactively warms
  `api/preview.js`'s edge cache (see
  `docs/adr/0012-dynamic-link-previews.md`) for today's MLB slate — every
  game's `lineup1`/`lineup2`/`boxscore` pages + shared `og:image`, every
  playing team's page, and every one of those teams' active-roster players —
  so the first real crawl of a shared link isn't a cold, statsapi-contested
  resolution. Fetches each pretty page and reads its own rendered `og:image`
  tag back out rather than reconstructing that URL by hand, so it can't drift
  from what `api/_lib/cards.js` actually builds. Since ADR-0012's amendments
  that tag is one static file for every route, and the `seenImages` set
  collapses the image warm to a single fetch for the whole run.
  Best-effort only (`mapConcurrent`, same helper as `gen-milestones.mjs`) —
  a failed warm is logged and skipped, never fatal to the run.
- `gen-affiliates.mjs` → `public/data/affiliates.json` — every MLB org's full
  farm system (AAA/AA/A+/A), keyed by parent org id, in ONE
  `/teams/affiliates?teamIds=…` request for all 30. Runs nightly, in the
  **structural data block** at the top of `.github/workflows/update-nightly-data.yml`,
  alongside its siblings `gen-teams.mjs` + `gen-mono-logos.mjs`. The underlying
  data changes at most once a year (the PDC realignment), so all three had their
  own weekly crons until 2026-08-28 — but running them on a cadence made the
  nightly steps that READ their output impossible to gate on them, so as of
  2026-08-29 they simply run every night (11 requests between them). App reads it via `src/api/team/fetch.js`.
- `trade/gen-level-lines.mjs` → `public/data/level-lines.json` — for the season in play,
  each level's (MLB, AAA, AA, A+, A, Rk) qualified OPS and ERA as 101 percentile cut points,
  with prospect-trend's floor (40 PA, 30 outs). 12 requests; ~7 KB out against ~10 MB of
  splits. Nightly, structural data block. Math: `src/lib/trade/levelPct.js`; read by
  `/trade` through `src/api/trade/levelLines.js`.
- `trade/gen-trade-pedigree.mjs` → `public/data/trade-pedigree/{orgId}.json` (+ `index.json`
  stamp) — for every player each MLB organization holds (rosterType=fullRoster), how he
  joined it (draft, trade, international signing, free agent, waivers, Rule 5,
  purchase) and his latest draft pick (year, round, overall). One people call per 60
  players with `hydrate=draft,transactions` (~1.6 MB per org upstream, ~25 KB out).
  Nightly, structural data block. The rule is `src/lib/trade/pedigree.js`; `/trade`
  reads it through `src/api/trade/pedigree.js`.
- `gen-milb-ballparks.mjs` → `src/lib/data/park-keys.json` and
  `src/lib/data/milb-ballparks.json`. The first pins one store key per MLB and
  MiLB venue id, append-only: a rename keeps the key and adds the new name, and
  the run logs it (`src/lib/ballpark/parkKeys.js` has the why). The second is every current
  MiLB team's venue name, deduped by that pinned key (one venue can host two clubs,
  e.g. Roger Dean Chevrolet Stadium). Read straight from the `teams.json` this
  same workflow just wrote rather than a second statsapi fetch. This is the
  MiLB counterpart to `src/lib/ballpark/ballparkData.js`'s hand-authored MLB
  table, minus the measurements — a MiLB park carries no diagram, only a
  copy-editable name/photo/logo, since nobody has hand-verified its dimensions.
  `src/copy/registry.js`'s `milbParkFields()` derives one park's worth of
  registry fields per entry, the same shape `parkFields()` derives from
  `BALLPARKS`. Runs in the nightly batch's structural data block right after
  `gen-teams.mjs`, same reasoning as `gen-mono-logos.mjs` above.

## Hand-run generators (immutable data — NOT on a cron)

Re-run only to fold in a new season.

- `research/gen-leverage.mjs` → `public/data/leverage-index.json`, the Leverage Index of
  each game state for /research (#3141). Reads every regular-season day of `--seasons`
  (default 2024,2025) from Savant, about an hour. **Hand-run, NOT on a cron**: LI by state
  barely moves; rerun after a rule change. Method: `docs/research-store.md`, "Win probability".
- `research/gen-retro-store.mjs` → Vercel Blob `retro/v1/` (NOT `public/data`), the
  1961-2014 history store (#3135): one row per regular-season plate appearance from
  Retrosheet, run through Chadwick's `cwevent` and joined to gamePk and MLBAM ids. Month
  shards with a parallel pitch-string file, a game index per season, park files,
  `parks.json`, `people.json`, `manifest.json`. **Hand-run, NOT on a cron**: dispatch
  `.github/workflows/retro-store.yml` (header test, downloads, build, upload; always all 54
  seasons). Locally, `--seasons=1961,1988,2014` without `--upload` builds a few seasons
  into `--out`. Pure half: `lib/research/retro.mjs`. Layout: `docs/research-store.md`,
  "History store".
- `gen-eliminated.mjs` → `public/data/eliminated.json` — for each MLB club and regular
  season since 1995 (the wild-card era), the date it was mathematically eliminated from the postseason and
  every game it played from then on (date, opponent, home/away, record entering). The
  rule (both elimination numbers `E`, or every berth in the league clinched by others,
  which catches tiebreakers) is `scripts/lib/elimination/rule.mjs`. Reads standings from
  August 1 on, one call per league per game date. Run after a season ends:
  `node scripts/gen-eliminated.mjs --to=<season>`. App reads it via
  `src/api/eliminated/eliminated.js` (`/eliminated`).
- `gen-season-checkpoints.mjs` → `public/data/season-checkpoints/tails.json` (shipped)
  and `scripts/data/season-checkpoints/{season}.json` (raw, not shipped) — the player
  page's hot and cold callouts (#1855). The raw store keeps each MLB player-season's
  cumulative regular-season line at every 10 games (hitters) or 10 innings (pitchers),
  plus his final line. The tails file keeps, for each checkpoint, the pool size and 101
  quantiles of each tested stat over the last ten completed seasons (Gary, 2026-10-20).
  A checkpoint with fewer than `MIN_POOL` (100) lines is left out. The line math is the
  app's `src/api/hotcold/line.js`; the window and the tails are
  `lib/season-checkpoints/tails.mjs`. **Hand-run, NOT on a cron**: re-run once after
  each regular season ends. A season already on file is not fetched again (`--refresh`
  refetches; `--last=YYYY` names the last season). statsapi's `/people?personIds=…`
  hydrates 25 game logs a call, so a season is about 65 calls and the first ten-season
  backfill was about 650 calls in about one minute. Output: 3.8 MB raw, 124 KB tails
  (39 KB gzipped). It also writes `extremes/{role}-{checkpoint|full}.json` (30 files,
  1.3 MB, at most 104 KB each, 34 KB gzipped): the outer 3% of each side of each stat, as
  `[value, id, season, name, team]` rows (team: the club's nickname that season), so the card can say exactly how many past seasons were
  further out and list them. Checkpoints from 150 (`FULL_SEASON`) use one `full` pool: the
  FINAL lines of the seasons that reached 150 games or innings. A checkpoint file's rows also carry `[finalValue, finalSample]`, where that season ended, for the card's "ended .403" (#1855 slice 3).
- `ballpark/import-field-layouts.mjs` → `src/lib/ballpark/layout/fields.js` — each
  MLB park's measured distances, wall heights, deepest point and fair area (Baseball
  Savant's Dimensions table), plus its current fence outline, extracted from MLB's
  Gameday field SVG. An outline is stored only when it passes an audit against the
  same season's Savant row. Run by hand once a season, or after a club announces a
  wall change: `npm run gen:field-layouts [-- --year 2027]`. The default season is
  `lib/time/season-in-play.mjs`. Pure half:
  `scripts/lib/ballpark/field-svg.mjs`. Readers: `src/lib/ballpark/layout/fences.js`
  and, through it, `ballparkData.js` and `resolveLayout.js`. A second pass covers
  the home park of every MiLB club in `public/data/teams.json`: posted distances
  from the Stats API venue endpoint (through `lib/statsapi.mjs`), and an outline
  from the older Gameday art, stored only when it fits the posted LF, CF and RF
  within 10 ft. For an MLB park with an audited outline it also stores the
  playing surface (foul ground and backstop) and the warning track's inner
  edge from the same SVG, each only when plausible (`checkLayers`). About 160
  requests in all. Coverage report and the method for
  adding a park: `docs/ballpark-layouts.md` (#1859).
- `gen-league-pennants.mjs` → `public/data/league-pennants.json` — every league pennant
  by club, 1903 to the current season, as `{ through, teams: { teamId: [{ season,
  league, name, club, abbr }] } }`. Run by hand once the LCS end each year:
  `node scripts/gen-league-pennants.mjs [--through 2026]`. About 123 calls
  (`/schedule/postseason/series?season=Y&hydrate=team`, one a season). Pure half:
  `scripts/lib/club/league-pennants.mjs`. Reader: `src/api/history/leaguePennants.js`. **A pennant is a
  World Series berth**, so the two clubs of the W series are the two champions; there is no
  LCS read. The feed lists a Series once both LCS are decided, so the current season's two
  pennants appear before a Series game is played. The name, club label (`franchiseName`) and abbreviation are the ones the feed
  gave for THAT season. The feed has no Series in 1904 or 1994, so the file has no pennant
  for either, and it starts in 1903: the 1901-02 AL and the NL before 1903 are missing. A
  club in no AL or NL league stops the run. The Mariners have none.
- `gen-franchise-history.mjs` → `public/data/franchise-history/{teamId}.json`
  — each of the 30 clubs' name, league and ballpark by season, 1901 to the last
  complete season, as spans (the Brewers' file starts with the 1969 Seattle Pilots).
  Run by hand: `node scripts/gen-franchise-history.mjs [--through 2025]`. About 125
  calls (`/teams?sportId=1&season=Y&hydrate=venue`, one a season). Pure half:
  `scripts/lib/franchise-history.mjs`. Reader: `src/api/history/franchiseSeasons.js`.
  Three rules. **A relocated club keeps its id** in this feed, but a few
  early franchises do not: the 1901-02 Baltimore Orioles (id 298) are the Yankees'
  first two seasons, and the Yankees' file starts in 1903. **A row with no league
  is skipped:** the feed lists an expansion club a season or two before its first
  game (seven rows, measured 2026-10-06). **`mates`** lists the other clubs at each
  park in the same seasons, defunct clubs (Federal League, Negro leagues) included.
  The files carry no `generatedAt`, so a re-run writes the same bytes.

- `gen-league-averages.mjs` → `public/data/league-averages.json` — the league
  batting average and ERA of every finished MLB season, 1901 to the last complete
  one (`lastSeason`, named by `lib/time/season-in-play.mjs`). **Hand-run, NOT on a
  cron**: a finished season never changes, so run it once after each season ends.
  One `teams/stats?group=hitting,pitching&sportIds=1` call a season, 125 calls,
  4 KB. Pure half: `src/lib/math/leagueAverages.js` (`sum(H)/sum(AB)`, and
  `9*sum(ER)/sum(IP)` with IP in thirds; never a mean of team averages). Reader:
  `src/api/player/leagueAverages.js`. **No clock:** a re-run writes the same bytes
  (`--out <path>` writes elsewhere). **A figure the feed lacks is `null`:** the
  feed records no earned runs, or only part of them (under 70% of runs), in every
  season from 1901 to 1948, so ERA is `null` there and the table shows a dash.

- `gen-prospect-rank-history.mjs` → `public/data/prospect-rank-history.json`
  — every year a man sat on a top-prospect list, 2005–2024 (1,823 rows, 982
  players). Input is the finished research pull in
  `.scratch/top-prospects-history/` (`rows.json` + `seasons.json`), read in
  place: that folder is also read by `scripts/research-db.mjs` and two docs, so
  it does not move. Pure half: `scripts/lib/prospect-rank-history.mjs`. Reader:
  `src/api/player/prospectRankHistory.js`. Four rules.
  **No clock:** the file has no `generatedAt` or `fetchedAt`, so a re-run writes
  the same bytes (`--out <path>` writes elsewhere; the test uses it to prove it).
  **Every row keeps its source:** `[season, rank, source]`. Baseball America
  (2005–2008, a third-party transcription with no declared licence, ids joined
  through the Chadwick Bureau register, ODC-BY 1.0) and MLB Pipeline (2009–2024)
  never blur into one list, and a `sources` table carries each one's label and
  credit lines. **One switch drops 2005–2008:** delete `'baseball-america'` from
  `INCLUDE_SOURCES` in the generator and re-run. Its rows, seasons, depths and
  credits (Chadwick's too) leave the file, and the page needs no change because
  it names no source. **`depths`** records how many players each season's list
  ranked (50 for 2009–2011, 99 for 2020–2021, 100 otherwise), because a missing
  year only means "not on that list". Not shipped: `ba-non-debuts.json`. Its
  players never debuted, so they have no MLBAM id and cannot join a page. Not on
  any cron: the years do not change, and `top-prospects.json` already carries
  the current season. **Follow-up:** the pull stops at 2024; pulling 2025 means
  running `pull.mjs` for that season, then this script.
- `gen-level-tenure-benchmark.mjs` → `public/data/level-tenure-benchmark.json`
  — for each full-season MiLB level, how much playing time (PA for hitters,
  outs for pitchers) a typical prospect accumulates there before promotion.
  Feeds the Prospect Card's "X% of a typical stay" fact
  (`src/api/prospects/levelTenure.js`). Cohort: every MLB debutant in a sliding 5-year
  debut window (ending 3 years before today, so `rookieUntil` has had time to
  resolve) whose career crossed `rookies.json`'s real-graduation threshold.
  Reconstructs each player's first-ascent level history from `yearByYear`
  splits (sportIds 11/12/13/14), same tie-break rule and its validation
  documented in `docs/level-tenure-benchmark.md` — read that before touching
  the cohort window or the reconstruction rule, not just this entry.

- `gen-war-history.mjs` → `public/data/war-history/{NN}.json` (player-keyed, bucketed
  on `personId % 100` via the reader's `warShardKey`) — season WAR per player for
  COMPLETED seasons (**1901+**), the multi-year companion to `war.json`. Same source
  (statsapi sabermetrics) and join. A finished season's WAR is immutable.
  The window went back from 2010 to 1901 once the source was shown to be
  CALIBRATED that far, not merely populated: sum every player's WAR in a season
  and it tracks team count and schedule length in each era (1969 = 800.8 against
  800 expected for 24 teams; the 1994 strike = 657.6 against 657 for 28 teams at
  114 games; 2020 = 373.3 against 370 for 60 games). A player page fetches one
  shard, which the deeper window grows from about 4 KB to about 18 KB.
  Since the OVR work (#1718) each shard also holds `fld` (season fielding runs, from
  `stats=sabermetrics` `stat.fielding`) and `pa` (plate appearances, from
  `stats=season` `plateAppearances`), both `{ [personId]: { [season]: n } }`, hitting
  group only, for seasons from `FLD_START_SEASON` (2023). Older seasons were not
  checked. Adds about 0.8 KB per shard (1.5 KB at most). A pitcher has no `fld` row
  unless he batted. `src/api/war.js` carries them in the history shard.
- `gen-hof-pace.mjs` → `public/data/hof-pace.json` (`npm run gen:hof-pace`) — every Hall of
  Fame player's CUMULATIVE career line by age, for the player page's "Hall of Fame pace" card
  (#1857, `.scratch/hof-pace/spec.md`). **Hand-run, once a year after the late-July induction**
  (the pool is the award's recipients, so a new class is missing until then). Pool: `awards/MLBHOF/recipients`
  minus position `X` (managers, executives, umpires) and minus anyone with no MLB (`sportId=1`)
  line: 283 players, 197 hitters. Lines come from `people?hydrate=stats(type=[yearByYear])`, 50 ids
  a request. Matches on `stat.age` (June 30 rule), not season count. A traded season counts once: the
  team-less `numTeams > 1` roll-up row is used instead of the stints. Negro League seasons come back
  as MLB. Rows are dense from the first age (an age with no season repeats the one before). Hitters
  `[h, hr, war]`, pitchers `[w, so, outs, sv, war]`. WAR (#2765) is read from the committed
  `war-history/` shards, so run `gen-war-history.mjs` first when a season is added; it is cumulative,
  in tenths, and null for the 43 careers that began before 1901 (never a WAR comp).
  **Yearly refresh** (early August, after the induction): run `npm run gen:hof-pace`; check the
  new class is in the file and the count grew by its players; spot-check one new inductee's
  line against the API by hand; open a PR. The card (`screens/player/next/modules/hofpace/`)
  needs no change. Retired players' lines never change, so a skipped year only misses the class.
  The pure half (age cumulation, the roll-up rule) is `lib/hof/pace.mjs`, tested by `test/hof-pace.test.js`.
  About 104 KB, 38 KB gzipped. Checked by hand: Mays through age 24 is 547 H, 116 HR in both the
  file and the summed API rows (1948 Birmingham included).
- `gen-savant-history.mjs` → `public/data/savant-history/{NN}.json` (player-keyed,
  bucketed on `personId % 100` via `shardKey100`) — Savant `percentile-rankings`
  percentiles for the last three COMPLETED seasons (**2023-2025**), hitters and
  pitchers in one shard, null cells left out. The prior-season input of the OVR career
  blend (#1717, `docs/ovr-rating.md`). Same board and `METRICS` map as the nightly
  `gen-savant-percentiles.mjs` (both import them from `lib/savant.mjs`). Run by hand
  once a year after the season ends and move `FIRST_SEASON`/`LAST_SEASON` with it:
  `node scripts/gen-savant-history.mjs`. About 2.5 KB a shard on average, 5 KB at most;
  it throws past 6 KB. A page would open one shard (the `savantHistory.js` reader was deleted in #2845). A finished
  season's ranks did not change between two fetches minutes apart (checked once); a
  later revision is unchecked.
- `gen-ovr.mjs` → `public/data/ovr/{NN}.json` (player-keyed, bucketed on `personId % 100`
  via `shardKey100`) — an OVR rating, the bars that exist and the seasons used, for every
  MLB hitter and pitcher who passes the minimum-data rule (a hitter needs Contact and
  Power, a pitcher all three buckets; `docs/ovr-rating.md`; #1720). **Hand-run, not a
  cron**: `node scripts/gen-ovr.mjs`. Rerun it after the nightly files move on and after
  the prior-season stores are rebuilt each autumn (when the season rolls over, rebuild
  `war-history/` and `savant-history/` first: until then the new season has no prior
  plate appearances). **It makes no network call.** It reads
  `savant-percentiles.json` and `war.json` (current season), `savant-history/` and
  `war-history/` (2023-2025), `hitter-grid/{season}/` (the current season's plate
  appearances, because `war.json` has none) and `on-this-day/` (birth years for the age
  shift). The math is in `scripts/lib/ovr/build.mjs`: Fielding is `fld` ranked per season
  among hitters with 200 or more plate appearances (`FLD_MIN_PA`), then the seasons are
  blended with `src/api/ovr/career.js`, then `rateHitter` or `ratePitcher`. A string cell
  is converted to a number and counted. It prints the spread, the count on the floor of
  20 and the cap of 99, and the count of percentiles the clamp caught. About 1,130
  players, 100 shards, 2.5 KB at most; it throws past 8 KB. A page opens one shard
  (`src/api/ovr/ovrData.js`). Part B's calibration is re-run by
  `.scratch/ovr/calibrate-final.mjs`.
  Since #1721 it also reads `milb-seasons/` (2021-2025), `prospect-trend.json` (this
  season's level percentile) and `top-prospects.json` (rank and age). A **minor leaguer**
  (a minor-league row this season, no MLB rating) gets an entry with `ovr`, `seasons` and
  `level` (the sportId) and no `bars`: `src/api/ovr/minor.js`, rating
  `20 + (ceiling - 20) * percentile / 100`. A player with fewer than 3 MLB seasons
  (`ESTABLISHED_SEASONS`) also has his minor-league rows blended into his OVR (recency x
  level weight x playing time, from `milb/seasons.js`); an established player is not
  touched. A rated Top 100 player gets `pot` (`src/api/ovr/pot.js`); everyone else has no
  `pot`. The run prints how far the minor-league seasons move MLB ratings, and how many
  Top 100 players have no rating.
  It also writes `public/data/ovr-history/{NN}.json` (#1722): per player, the dated rows
  `[date, ovr, bars | null, 1?]` kept by `scripts/lib/ovr/history.mjs` (every day for 60
  days, one a week for the rest of the season). Prospects are seeded from
  `prospect-trend.json`; a seeded row ends in `1` and holds a percentile, not a rating.
  The row date is `generatedAt` of `savant-percentiles.json`, so a rerun on the same files
  changes nothing. It throws past 128 KB a shard (not 8 KB: see `docs/ovr-rating.md`, "Rating
  changes over time"). Runs nightly in `update-nightly-data.yml`, after WAR, Savant
  percentiles and the prospect trend, and only when all three succeeded (#1685).
- `gen-milb-seasons.mjs` → `public/data/milb-seasons/{NN}.json` (player-keyed, bucketed
  on `personId % 100` via the reader's `milbShardKey`) — each player's minor-league season
  lines for 2021-2025 at AAA, AA, A+ and A, for the career rating (`docs/ovr-rating.md`,
  "Career rating"; #1719). **Hand-run, not a cron**: a finished minor-league season never
  changes, so run it once a year and bump `SEASONS` in `scripts/lib/milb/seasons.mjs`.
  Two passes. The first pulls each level-season's full pool (`fetchLevelSeasonStats`, 40
  calls) for the OPS or ERA population. The second batches the players
  (`/people?personIds=…&hydrate=stats(type=[yearByYear],sportId=N)`, 300 ids a call; the URL
  cap is about 7,000 characters, so 1,200 ids fail). Players: everyone with a career in
  `war.json`, plus the Top 100 in `top-prospects.json` (about 1,470 with a line). Rank math
  and floor (40 PA, 30 outs) are `prospectPercentile.mjs`'s, so a 2026 percentile matches
  `prospect-trend.json` for all 660 players checked. Parse rules: take the total row of a
  two-club season (the split with no `team`), skip a season such as "2018.2" and 2020, read
  ".---" or an absent rate as null. Rk (16) is not built: it needs a league filter for the
  Arizona and Gulf Coast leagues. About 12 s, 220 KB, the largest shard 4 KB. This is bulk
  use of statsapi (the terms allow "non-bulk" use), so keep it to the yearly run.
- `gen-awards-history.mjs` → `public/data/awards-history.json` — who won each major
  MLB award (MVP, Cy Young, Rookie of the Year, Silver Slugger, Gold Glove, Platinum
  Glove, Reliever of the Year, Comeback Player, Hank Aaron, Roberto Clemente, All-MLB
  First/Second Team, plus the World Series MVP and the two LCS MVPs) over the last 5
  seasons, grouped by award then by season. The postseason MVPs carry no stat line, since
  the page's line is regular season. Hand-run for the full five seasons. **`--nightly`** is
  the cron step ("Awards history" in `update-nightly-data.yml`, #2510): it exits at once
  outside October to February (`awardsSeasonInPlay`), and inside it refreshes only the
  season in play (`lib/time/season-in-play.mjs`) and carries the rest forward
  (`lib/awards/history-merge.mjs`). It writes only when a row changed, so a quiet night is no
  commit; that is why the freshness guard lists the file under EXCEPT. Loops
  `MAJOR_AWARDS`' ids (imported straight from `src/api/person.js`, not duplicated, so
  this page can't drift from what the player page's own Awards section counts as
  hardware) × season through `GET /api/v1/awards/{awardId}/recipients?season=YYYY`.
  An award not yet decided answers HTTP 404, which the generator reads as no recipients.
  App reads it via `src/api/awards/history.js`, which also reads the season in play live
  for the "so far" block on the page.
- `gen-all-star-rosters.mjs` → `public/data/all-star-rosters.json` — every MLB
  All-Star Game roster, year over year back to 1933. Loops
  `GET /api/v1/awards/{ALAS,NLAS}/recipients?sportId=1&season=YYYY` — the same
  authoritative-selections endpoint `fetchAllStarRosterIds` (`src/api/person-fetch.js`)
  already uses, which still names a player who was picked but withdrew (injury, or
  pitched the Sunday before) and never played. Each season's game is looked up via
  `GET /api/v1/schedule?sportId=1&season=YYYY&gameType=A`, but the file stores only
  the `gamePk` — the app resolves team/date info live via `fetchGameCardsByPk`
  (`src/api/schedule/fetch.js`), same as the Top Games page, so a franchise rename never
  goes stale in this file. Team NAMES in the roster itself are resolved per
  `(teamId, season)` via the season-scoped `GET /api/v1/teams/{id}?season=YYYY` (not
  the app's current-team table) so a historical pick reads under the name he actually
  played under (a 1933 Washington Senator, not a Minnesota Twin) — deduped across the
  whole run so the same team only costs one extra call per season it's named in.
  ONE more call per season, `GET /api/v1/game/{gamePk}/boxscore`, classifies every
  recipient into a precomputed `{ starters, bullpen, substitutes }` bucket per league
  (same `battingOrder`-multiple-of-100 convention as `select.js`'s `selectLineup`,
  plus `team.pitchers[0]` for the starting pitcher) so the page needs no client-side
  grouping/sorting; a recipient who can't be matched (fetch failure, thin old data)
  falls back to pitcher-or-not. Also stores `mvps[season]` (the Ted Williams
  All-Star MVP award, `GET /api/v1/awards/ASMVP/recipients?season=YYYY`, absent
  before 1962) and `venues[season]` (the venue name off the same schedule row, plus
  a best-effort host-team id resolved against a ONE-TIME fetch of the 30 current
  MLB teams' home parks — an older/relocated venue just carries no team match).
  App reads it via `src/api/awards/allStarRosters.js`.
- `gen-milb-history.mjs` → `public/data/milb-history.json` — per-season parent-org +
  club-name history for every AAA/AA/A+/A affiliate, plus Rookie/complex-level clubs
  (sportId 16) as of issue #856 — investigated and widened rather than left excluded,
  since real parent-org churn turned out LOWER for Rookie clubs than for full-season
  affiliates. Sweeps statsapi's season-scoped team snapshots for 2005+ (where its
  affiliate data is clean) and merges a small hand-verified seed
  (`scripts/milb-history-seed.json`) for pre-2005 eras. **Edit the SEED, never the
  output.** See the generator header for the 2005-floor rationale.
- `src/lib/data/season-marks.json` + `public/logos/historical/` — the mark a club wore in a
  past season (#1591). **Hand-edited in the lab** (the Eras tab, `docs/identity-lab.md`); no
  script builds it now. The art is immutable and no cron touches it. An era with no art
  draws its serif abbreviation (`abbr`) and wears neutral chrome unless it carries its own
  triad (#1626). Reader: `src/lib/identity/seasonMarks.js`, through `TeamLogo`'s `season` prop.
- `gen-postseason-history.mjs` → `public/data/postseason-history.json` — the
  completed bracket (who played, who won, how many games, each team's 1-6
  seed) for every MLB postseason back to 2000 (`EARLIEST_YEAR`), plus the
  round MVP where one exists (LCS/World Series only — Wild Card/Division
  Series carry no official MVP award). Sweeps
  `/api/v1/schedule?...&gameType=F,D,L,W&hydrate=team,seriesStatus` per
  season, grouping games into a series by (gameType, seriesDescription,
  sorted team-id pair), then `/api/v1/awards/{ALCSMVP,NLCSMVP,WSMVP}/recipients`
  for the MVP. Seeding has no statsapi field of its own — derived per league
  from `/api/v1/standings`' `divisionChamp` flag plus the Wild Card round's
  own game-1 home/away (the higher seed always hosts), which degrades
  correctly through all three Wild Card formats this range spans (see the
  generator header). Walks backward from the current year, skipping any
  season whose postseason hasn't finished. The app's own UI
  (`PostseasonHistoryPage.jsx`) shows 2020-present eagerly and gates
  2000-2019 behind a "Load more" — that's a UI cutoff, not a generator one;
  this file always carries the full range. App reads it via
  `src/api/postseason/archive/history.js`.
- `gen-postseason-leaders.mjs` → `public/data/postseason-leaders.json` — since-
  2000 career postseason batting/pitching leaderboards, plus franchise
  (titles/pennants/appearances) and repeat-Series-MVP leaders computed
  straight from `postseason-history.json` (no extra fetch). Batting/pitching
  need per-game boxscore stat lines that file never carries, so this script
  sweeps every gamePk in it (`GET /api/v1/game/{gamePk}/boxscore`, verified
  live — batting/pitching stats are direct fields, no separate decision
  lookup for W/L/SV) and folds each game into a running CAREER TOTAL per
  player via an incrementing upsert into the SQLite layer's
  `postseason_batting_totals`/`postseason_pitching_totals` (scripts/lib/
  schema.sql) — not one row per game, which would be ~30x more rows for value
  this page doesn't need (see the schema file's own comment: a full re-sweep
  of every postseason game since 2000 takes under a minute, so there's no
  real cost to re-deriving it fresh over keeping a bulky per-game ledger in
  git). `postseason_ingested_games` is the idempotency guard, so a resumed or
  re-run sweep never double-counts a game. RUN gen-postseason-history.mjs
  FIRST — this script reads its gamePk list, never re-walks the schedule API
  itself. AVG/ERA carry a minimum-AB/IP qualifier (same idea as the live
  leader boards' floor) so a single pinch-hit or mop-up inning can't top a
  rate-stat board. App reads it via `src/api/postseason/archive/leaders.js`.
- `gen-highlights-backfill.mjs` → `public/data/highlights/{teamId}.json` — the
  one-time historical sweep establishing the season the nightly
  `gen-highlights.mjs` can't reach back to. Same relationship, and same
  ~2,430-game cost, as `gen-rookies-backfill.mjs` below; `--since`/`--until`
  chunk it. Per-game logic is shared with the nightly job
  (`scripts/lib/highlights.mjs`). The per-date condensed-game index
  (`highlights/day/`) it and the nightly job once also wrote was removed in
  #2308: its only reader went with the slate's flip cards (ADR-0116).
- `gen-rookies-backfill.mjs` → `public/data/rookies.json` — the one-time
  historical sweep that establishes every player's rookie window before
  `gen-rookies.mjs` (nightly, above) is ever live. Enumerates every MLB
  season's player pool (`/api/v1/sports/1/players?season=YYYY`, which carries
  each player's own `mlbDebutDate` — no separate debut lookup needed), deduped
  by personId, defaulting to the full modern-era range (1901–present;
  `--since`/`--until` narrow it for a chunked run). A re-run only computes
  personIds NOT already in the output file, so widening the range later never
  recomputes — or overwrites — anyone already done. Not "immutable data" in
  quite the same sense as the other two generators in this section (a
  player's crossing date doesn't change once computed, but the file is still
  actively appended to every night by `gen-rookies.mjs`) — it's here because, like
  them, it's a large one-time crawl. Rewrites the derived `rookies/` shards too.

- `gen-trade-deadline.mjs` → `public/data/trade-deadline/{year}.json` (+ an
  `index.json` nothing reads today) — every completed trade within ~4 weeks of
  that season's deadline, deduped and grouped into one story per real trade
  however many clubs and players it involved. ONE league-wide
  `/api/v1/transactions` fetch per season. A season's window is fixed and its
  results are immutable once it closes, so this is hand-run like
  `gen-postseason-history.mjs`; a file already written `final: true` is never
  silently rewritten (`--force` overrides). App reads it via
  `src/api/tradeDeadline.js`, whose season list is a hardcoded `SEASONS` array,
  not the generated index.
- `gen-milb-team-colors.mjs` → `src/lib/data/milb-colors.json` — the research
  sweep behind each affiliate's primary/secondary pair. Hand-run, and the store
  it writes is hand-tuned afterwards in `/identity-lab`; methodology and the
  per-club confidence definitions live in `.scratch/milb-team-colors/README.md`.
  See `src/lib/CLAUDE.md` for how the pair resolves at render time.
- `gen-contracts-shards.mjs` → `public/data/contracts-history/player/{00..99}.json`
  **and** `public/data/contracts-history/terms/{sourceFile}-{bucket}.json` — the
  join that puts real dollar terms behind a real player id. Reads the four
  historical contract CSVs (`scripts/data/contracts/*.csv`) and the row-to-player
  crosswalk `gen-contracts-identity.mjs` wrote to
  `scripts/data/contracts/identity/` (outside `public/`, because no page fetches
  those four files; `pending.json` stays in
  `public/data/contracts-history/identity/`, because the admin page fetches it),
  keyed on `rowKey`
  (`${sourceFile}#${contentHash}`, minted by `scripts/lib/contract-row-key.mjs`
  from the row's own identifying cells — never its position in the file, ADR-0069).
  **RUN `gen-contracts-identity.mjs` FIRST** —
  this script resolves no id of its own. The player shards bucket on
  `mlbId % 100` through `src/lib/shardKey.js`'s `shardKey100`, the same
  arithmetic `src/api/person/contracts.js` recomputes from the id alone, so a
  player page reads one shard rather than the league. TWO OUTPUTS BECAUSE THEY
  COVER DIFFERENT ROWS: a player shard can only carry a row that HAS a player
  (confidence `exact` or `fuzzy` — fuzzy is trustworthy per ADR-0066, while
  `ambiguous`/`unresolved` stay out and stay in the review queue), so the
  `terms/` buckets carry every source row regardless, which is what the review
  queue and the search index need. A bucket is a slice of the rowKey's own hash
  modulo `src/lib/shardKey.js`'s `TERMS_BUCKET_COUNT` — divisors chosen to hold
  each source near 500 rows a file, stated rather than derived because a content
  key carries no position to divide. A bucket file IS the rowKey map —
  `{ [rowKey]: { season, teamId, terms } }`, no `meta` key and no wrapper, so a
  reader `Object.assign`s several buckets into one lookup. **`season` and
  `teamId` ride along there, duplicating the player shard's copy, because of the
  APPENDED row**: when an admin override newly assigns a row to a player, that
  player's shard was written before the override existed and does not carry it,
  so the bucket is the only per-rowKey file the reader fetches for it — and the
  override record carries neither field. Bare terms would leave an appended row
  with no season and unable to join a season-sorted list at all. `terms` is a
  PER-SOURCE object under that source's own column names (`guarantee`/`aav` for
  extensions, `player_request`/`club_offer`/`settled_salary` for arbitration,
  `salary` for salaries) — there is no unified "amount" field, on purpose, and nothing is
  computed, summed or annualized: a cell is passed through as stated or it is
  absent (ADR-0052 is a stated-figures rule). Arbitration's `note` column holds
  a dollar figure on most rows, one that differs from `settled_salary`; its
  meaning is undocumented by the source, so it is carried verbatim and a surface
  must not label it. **A player's rows are ordered newest season first, then by
  the deal's own stated figure** — the newer signing, the larger guarantee. That
  order used to come free from the numeric rowKey; a content key carries none, so
  it is computed from the row and pinned by `test/contract-row-key.test.js`. **`salaries.csv` has no club column at all** — every
  salaries row's `teamId` is null and none is inferred; team-keyed output is out
  of scope. The player shards' `meta` deliberately carries no
  source/attribution field, unlike `fever/gen-player-contracts.mjs`'s shards:
  this is a first-party dataset.
- `gen-contracts-search-index.mjs` → `public/data/contracts-history/search-index.json`
  — one flat array over all four crosswalk files, in crosswalk order, seven
  fields a name search needs: `rowKey`, `sourceFile`, `rawName`, `season`,
  `rawTeamCode`, `mlbId`, `confidence`. A projection of
  `gen-contracts-identity.mjs`'s output and nothing more, so **run that first**.
  Specifically NOT the `candidates` near-miss list, which is what makes
  the crosswalk's `salaries.json` 8 MB on its own and is only ever read by
  `/admin/contracts` — which has `pending.json` for it. An `ambiguous` or
  `unresolved` row is still listed, with `mlbId` null: the contract is real and
  has to stay findable by the name the source printed, and `confidence` is what
  tells a caller not to join through it. Carries no dollar terms; those are in
  the `terms/` buckets above, on the same `rowKey`.

- `gen-xwoba-table.mjs` → `public/data/xwoba-table/{season}.json` — the xwOBA (est.)
  lookup on exit velocity and launch angle (ADR-0097): a 126 x 181 lattice (0 to 125
  mph, -90 to 90 degrees) in thousandths, each cell the mean of Savant's
  `estimated_woba_using_speedangle` over the smallest box around it that holds 3
  balls (`scripts/lib/pitch/xwoba.mjs`). Source: Savant's search CSV, balls in play
  only, one request per day with a Final MLB game, cached outside the repo, so a re-run
  resumes. **Hand-run, NOT on the nightly cron**, and one table per season (a 2025 table
  fails on 2026): `node scripts/gen-xwoba-table.mjs --season=2026`, then the hitter
  re-walk in `gen-pitch-arsenal.mjs`. `--gate` checks the committed `hitter-grid/`
  against Savant's pitch-arsenal-stats batter board (40+ PA: mean gap at most 0.006, at
  most 1% of rows above 0.020, none above 0.040).
  The same run also writes `public/data/xba-table/{season}.json` from
  `estimated_ba_using_speedangle`, after a per-ball check against Savant (`XBA_GATE`: mean
  gap at most 0.008, at most 2% above 0.05, none above 0.5); a failed check writes no xBA table.
- `gen-franchise-hof.mjs` (in `scripts/franchise/`) → `public/data/franchise-hof/{teamId}.json` — each of the
  30 MLB clubs' Hall of Famers: "inducted as" the club (the plaque, from `awards/MLBHOF/recipients`) and
  "also played here" with the seasons (`people/{id}` `yearByYear`, about 355 calls paced six at a
  time) (#2597). **Hand-run** after each induction (late July):
  `node scripts/franchise/gen-franchise-hof.mjs`. Strict: a failed call aborts. A recipient with no
  `team` or no playing stats (an executive, a Negro Leagues pioneer) never stops the run. Keyed by the
  current team id. 55 KB in all. The files carry no clock, so a re-run on the same feeds writes the same
  bytes. The pure half is `scripts/lib/franchise/hof.mjs`. Reader: `src/api/history/franchiseHof.js`.
  A second, hand-kept input, `scripts/franchise/hof-plaques.json` (#2966: id -> plaque club + source URL,
  from baseballhall.org "Primary Team"), becomes `plaqueClub` on each `inductedAs` entry. The run prints
  the inductees with no entry: add each new one by hand after an induction.
- `gen-family-ties.mjs` → `public/data/family-ties/{NN}.json` — family links between
  players, from Retrosheet's `relatives.csv`, joined to MLBAM ids through the Chadwick
  register (ADR-0100). **Hand-run, NOT on a cron**: re-run only after Retrosheet
  publishes a new `biodata.zip`. Nothing in it downloads. Fetch each file into its
  own new, empty folder OUTSIDE the repo with `scripts/lib/open-data/download.mjs`,
  unzip `biodata.zip` there, then run
  `node scripts/gen-family-ties.mjs <biofile0.csv> <relatives.csv> <people-*.csv ...>`
  (files are told apart by name; `--out <dir>` writes elsewhere). One shard per
  `shardKey100(mlbamId)`: `{ credit, players: { [mlbamId]: [{ relation, personId|null,
  name }] } }`. Each row is stored in both directions with the inverse label
  (Father/Son, Uncle/Nephew, Grandfather/Grandson, Great Uncle/Great Nephew,
  Father-in-Law/Son-in-Law). Brother, Cousin, Brother-in-Law, Half Brother, Step
  Brother and Related To are the same from both ends. The file reads "id1 is the
  relation of id2", except "Great Grandson", which names id2 and is read as a Great
  Grandfather row. A label the generator does not know fails the run. A relative with
  no MLBAM match keeps the name and a null id. No clock: a re-run writes the same
  bytes. The pure half is `scripts/lib/open-data/family-ties.mjs`. Reader:
  `src/api/person/family/family.js`.
- `gen-bio-history.mjs` → `public/data/on-this-day/{MM-DD}.json` and
  `public/data/birthplaces/{cell}.json` — two datasets from Retrosheet's `biofile0.csv`,
  joined to MLBAM ids through the Chadwick register (ADR-0100), birth cities placed on
  the map with GeoNames (ADR-0106). **Hand-run, NOT on a
  cron**: re-run only after Retrosheet publishes a new `biodata.zip`. Nothing in it
  downloads. Fetch and unzip as for `gen-family-ties.mjs`, then run
  `node scripts/gen-bio-history.mjs <biofile0.csv> <people-*.csv ...> <cities500.txt>
  <admin1CodesASCII.txt> <countryInfo.txt>` (the three GeoNames files come from
  `https://download.geonames.org/export/dump/`; unzip `cities500.zip`) (`--out <dir>`
  and `--out-places <dir>` write elsewhere). Only a player counts (a row with a
  `debut_p`). A player with no MLBAM id is dropped and counted. No deaths. Dates are
  `YYYYMMDD`; a date with month or day `00` is no date. On-this-day: one file per
  calendar day (366, the largest 21 KB; a month's file was 415 KB), `{ credit, born,
  debuted }`, each entry `{ personId, name, year }` (the birth year in `born`, the
  debut year in `debuted`), oldest first. A missing birthdate keeps the debut. Birthplaces:
  `{ credit, places: [{ lat, lon, people: [{ personId, name, year|null }] }] }`, one file
  per 2-degree map cell (411, the largest 56 KB, `40_-76`). GeoNames places a US birth on
  city and state, any other on city and country (`scripts/lib/open-data/gazetteer.mjs`).
  A missing city, a US birth with no state, or a city GeoNames cannot place is out of
  this one and counted; the report names the ten places that missed the most players
  (8.3% of players on the 2026-10-07 run). No clock: a
  re-run writes the same bytes. The pure halves are `scripts/lib/open-data/bio-shards.mjs`
  and `gazetteer.mjs`. Readers: `src/api/history/onThisDay.js`, `src/api/history/birthplaces.js`.
- `gen-umpire-history.mjs` → `public/data/umpire-history/{NN}.json` — each umpire's games at
  each position per season, and each club's wins and losses with him at home plate, for the
  seasons before `umpires/` (issue 1565). Source: the Stats API schedule with officials, one
  call a season (`gameType=R,F,D,L,W`; the All-Star Game is left out). It starts at 2000: a
  home-plate umpire is listed for 98.6% of 2000's games and every game from 2001, but for
  only 61-88% of 1990s games (measured 2026-10-20). **Hand-run, NOT on a cron**: the seasons
  are closed. Run it again only to change the range:
  `node scripts/gen-umpire-history.mjs [--from=2000] [--through=2022]` (`--through`
  defaults to the season before `umpires/seasons.json`'s first, and the run fails if the
  two would overlap). A full rebuild of its folder; no clock, so a re-run writes the same
  bytes. One shard per `shardKey100(umpireId)`: `{ firstSeason, throughSeason, umpires: {
  [id]: { name, seasons: [[season, HP, 1B, 2B, 3B, LF, RF]], record: { [teamId]: [w, l] } } } }`.
  A tie is a game worked, in no record. 2000-2022: 198 umpires, 88 shards, 128 KB, the
  largest 3.9 KB. The pure half is `scripts/lib/umpire/history.mjs`. Reader:
  `src/api/history/umpireHistory.js`.

- `gen-where-from-map.mjs` → `public/data/from/map/` (`us.json` and one `{ST}.json` for each
  state), `scripts/data/from/county-zone.json` and `scripts/data/from/point-county.json` —
  the map and the zones for "Where they're from" (#1526, `.scratch/where-theyre-from/SPEC.md`
  §7.2 and §7.3). **Hand-run, NOT on a cron**: run it again only when Census publishes new
  metro areas, or after `gen-bio-history.mjs` runs again (new birth coordinates). Nothing in it
  downloads. Fetch `counties-albers-10m.json` and `counties-10m.json` from
  `https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/` with `lib/open-data/download.mjs`, each into
  its own new, empty folder outside the repo, then run
  `node scripts/gen-where-from-map.mjs <counties-albers-10m.json> <counties-10m.json>`.
  The metro input is `scripts/data/from/metro-zones-2023.csv`: the Census July 2023 delineation
  and the 2023 population estimates, kept as in-state metro areas of 500,000 or more, at most 6
  to a state. Every other county goes to a compass zone (9 or more counties: 3 zones; 4 to 8: 2;
  fewer: `Rest of {State}`). The run writes 51 outlines (50 states and DC), 245 zones and a zone
  for each of the 3,142 counties. `point-county.json` holds each birthplace point of
  `public/data/birthplaces/` that lies in a county (`d3-geo` `geoContains`). It took 2 seconds
  and wrote 376 KB of map files (`us.json` 57 KB, the largest state file, Texas, 10 KB) and 192 KB of tables.
  No clock: a run again on the same inputs writes the same bytes. `d3-geo`, `topojson-client`
  and `topojson-simplify` are devDependencies, and only this script uses them. The pure half is
  `scripts/lib/from/zones.mjs`. The reader comes with the picker page.

- `gen-club-stretch.mjs` (in `scripts/franchise/`) → `public/data/club-stretch/{teamId}.json` — each of the
  30 MLB clubs' best runs of 162 and 154 games in a row by one player, in HR, H, RBI, SB, AVG and OPS,
  top twenty, one row per player (the Club Stretch page), plus `mlb.json`, the same boards across MLB
  (issue 3133: a run there crosses trades). **Hand-run**, after the regular season ends:
  `node scripts/franchise/gen-club-stretch.mjs [--through 2026] [--cache <file>]`. Two passes: one
  season-stats call per club per season, and one league-wide call per season (about 3,900 small
  calls), names every player long enough for a run; then game logs ONE SEASON PER CALL over his
  whole career, but only for players who could still make a board:
  `scripts/lib/franchise/club-stretch-ceiling.mjs` bounds each player's best run from his season
  lines, and the loop fetches best ceiling first until every board's 20th exact row beats every
  unfetched ceiling, so the boards stay exact. Never ask for a career's log in one call: the feed
  can take 40 s to build one, against about 1 s for the same games season by season (measured
  2026-11-16). `--cache` (outside the repo) keeps each player's rows so a stopped run resumes.
  `firstSeason` is each club's first season with a batting line. The feed's per-game logs start in
  1901. A run counts his games played, crosses seasons, and ends at a game for another club; AVG and
  OPS need 3.1 PA per game (503 over 162, 478 over 154, rounded up). The pure half is
  `scripts/lib/franchise/club-stretch.mjs`, over the run rules in `src/api/streaks/bestStretch.js`,
  which Best Stretch's `?club=` shares. `--group pitching` writes `public/data/club-stretch-pitching/`
  instead: 32 starts or 65 relief outings in a row (the other kind is set aside, not a break), in
  ERA, WHIP, K and K-BB, no innings floor; a pitcher qualifies with 32 club starts or 65 relief outings.
  A run with any game whose log has no `earnedRuns` (some seasons before 1912–13) gets no ERA, so it
  is left off the ERA board but still ranks on WHIP. A cache line from before that rule is not read.
  Give each group its own `--cache` file.

- `gen-franchise-leaders.mjs` (in `scripts/franchise/`) → `public/data/franchise-leaders/{teamId}.json` — each of
  the 30 MLB clubs' career and single-season leaders in 26 categories, regular season, the feed's top
  ten with ties kept (#2596). **Hand-run**, after the regular season ends:
  `node scripts/franchise/gen-franchise-leaders.mjs [--through 2026]`. The feed cannot be cut by
  season, so a run made mid-season holds that season so far; `--through` records the season the run
  was made after (default: this year from October on). About 1,560 calls to `stats/leaders`
  (`statType=career|statsSingleSeason`, paced six at a time, strict: a failed call aborts); not
  `teams/{id}/leaders`, which ignores `statType`. Keyed by the current team id. 1.1 MB in all. The files
  carry no clock, so a re-run on the same feed writes the same bytes. The pure half is
  `scripts/lib/franchise/leaders.mjs`. Reader: `src/api/history/franchiseLeaders.js`.
- `gen-team-seasons.mjs` → `public/data/team-seasons.json` — one roster per MLB
  team-season, for "six degrees of teammates" (ADR-0100). Source: Retrosheet's
  `allplayers.csv` (inside `basiccsvs.zip`, 741 MB: run `unzip -l`, extract only that
  file) and `teams0.csv` (inside `biodata.zip`), joined to MLBAM ids through the Chadwick
  register. **Hand-run, NOT on a cron**: re-run after each season ends. Nothing in it
  downloads. Fetch each file into its own new, empty folder OUTSIDE the repo, then run
  `node scripts/gen-team-seasons.mjs <allplayers.csv> <teams0.csv> <people-*.csv ...>`
  (files are told apart by name; `--out <file>` writes elsewhere). Two players are
  teammates when both have `g >= 1` for the same team code and season, so a midseason
  trade puts a player on two rosters. Only the 60 AL, NL and Federal League codes count:
  an All-Star side is not a team, and only 80% of Negro Leagues players carry an MLBAM id.
  The run fails if fewer than 98% of those MLB players bridge (`--min-share` moves the
  gate); measured 2026-10-06: 19,514 of 19,519 (99.97%). Shape: `{ credit, throughSeason,
  players: [mlbamId], teamSeasons: [[key, label, [index into players]]] }`, where `key` is
  `CHN-1998` and `label` is `Cubs 1998`
  (the newest nickname for the code: Brooklyn 1897 reads "Dodgers 1897"). 816 KB, 248 KB gzipped. No clock: a re-run writes
  the same bytes. The pure half is `scripts/lib/open-data/team-seasons.mjs`. Reader:
  `src/api/team/seasons.js`.
- `gen-played-for-both.mjs` → `public/data/played-for-both/{a}-{b}.json` — for each of the 435
  pairs of MLB clubs (ids ascending), every player with an MLB game for each, for the lineup
  page's "Played for both" card (#2579, ADR-0100). Reads `public/data/team-seasons.json` and
  `public/data/war-history/`, plus the register's names. **Hand-run, NOT on a cron**: re-run after
  `gen-team-seasons.mjs` has a new season. Nothing in it downloads: fetch the 16 register
  `people-*.csv` files, each into its own new, empty folder OUTSIDE the repo, then run
  `node scripts/gen-played-for-both.mjs <people-*.csv ...>` (`--out <dir>` writes elsewhere).
  Shape: `{ credit, throughSeason, teams: [a, b], top: [up to 12 ids, best score first],
  rows: [[id, "First Last", [seasons with a], [seasons with b]]] }`, rows most recent first. A
  franchise keeps its teamId, so every old Retrosheet code counts for the current club
  (`CLUB_CODES`); the Federal League and the 1897-1899 NL clubs are dropped. The score for `top` is
  career WAR (all bat and pit seasons) times `0.4 + 0.6 * 0.9^(throughSeason - last season with
  either club)`. Measured 2026-10-23: 3.2 MB in all, the smallest list 46 players, the largest 327
  (113-138, 18 KB). No clock: a re-run writes the same bytes. The pure half is
  `scripts/lib/open-data/played-for-both.mjs`. The reader is slice 2 of #2579.
- `gen-franchise-ledger.mjs` → `public/data/franchise-ledger/{teamId}.json` — one row per season for each of
  the 30 MLB clubs, 1901 to the last complete season (#2595): name and league, W-L, games back,
  division and league rank, runs for and against, managers, the postseason result, a note for 1981,
  1994 and 2020. **Hand-run**: `node scripts/gen-franchise-ledger.mjs [--through 2025]`; re-run only
  to fold in a new season. Reads `standings` and `schedule/postseason` once a season (about 250
  calls, strict: a failed call aborts), `franchise-history/`, `manager-history/` and one batch of
  `people` calls for the managers' names. Keyed by the current team id. The files carry no clock, so
  a re-run with no new season writes the same bytes. 636 KB in all (the largest, 147, 28 KB). The
  pure half is `scripts/lib/franchise/ledger.mjs`. Reader: `src/api/history/franchiseLedger.js`.
- `gen-pitch-starts.mjs` → `public/data/pitch-arsenal-starts/{season}/{NN}.json` and `{NN}.mph.json` — the per-start
  pitch mix for a season before 2026, MLB only (ADR-0111). Run by hand, one season at a time:
  `node scripts/gen-pitch-starts.mjs --season=YYYY` (required), then the same command with `--verify`. It
  opens no SQLite database and writes no dump. It uses `aggregateGamePitchTypes` from `gen-pitch-arsenal.mjs`,
  adds the two batter sides (the pure half is `scripts/lib/pitch/starts-sweep.mjs`), and writes the shards through `bucketsOf` and `writeShards`. The numbers equal
  what `foldStarts` and `mphBuckets` give (a test pins this). **Resume:** it writes the shards every 100 games and
  reads them at the start, so it skips every game already stored. A feed that fails after the client's retries goes on a
  failed list: the script prints the list and exits non-zero. Run the same command again to fetch only what is missing.
  **Verify gate:** it exits non-zero unless (1) 99% of the season's Final games have a row, (2) in 40 evenly
  spaced games that have stored rows (a game with no pitch types in the feed is check 1's, not this one's), 95% of the pitcher pairs are within 3 pitches of the box score and the grand total is within 1%,
  (3) unknown pitch codes are 2% of all pitches or fewer, and (4) every shard is under 60 KB and in its
  `personId % 100` bucket. Only when all four pass does it add the season to `seasons.json`. Reader:
  `fetchPitchMixFor` in `src/api/pitcher/arsenal.js`.

- `gen-world-series.mjs` → `public/data/world-series/series.json` — every World Series game
  from 1903 (121 Series, 707 games, 3 ties): both clubs, final runs, innings, venue and a
  game number. **Runs by hand after each World Series**, never on a cron (ADR-0114).
  `node scripts/gen-world-series.mjs --from=1903 --to=2025`; `--check` prints the counts and
  writes nothing; `--out=DIR` writes elsewhere. A full run replaces the whole file and costs
  about 830 calls: one schedule call per season, one `playByPlay` call per distinct `gamePk`.
  The final score comes from the last play, a tie has no winner, and games are numbered by
  `(date, gamePk)`. No `generatedAt`: `coverage` is the file's clock. The pure half is
  `scripts/lib/world-series/series.mjs`; tests are in `test/world-series/`.

- `gen-world-series-events.mjs` → `public/data/world-series/events.json` — the tagged events of every
  World Series game, 1903 to 2025 (#2235). A row is `{ tag, pk, date, season, n, club, player, value, wta }`, sorted
  by `(date, pk, tag)`; the 17 tags and their exact rules are the header of `src/lib/worldSeries/classify.js`, the one
  classifier (the live callout builder imports it too). **A hand run, once after each World Series; no cron runs it**:
  `node scripts/gen-world-series-events.mjs --from=1903 --to=2025` (`--to` defaults to last year, so pass the new year;
  `--out=DIR` for a measuring run; `--check` compares with the committed file and writes nothing). It replaces the whole
  file. The game list comes from the `series.json` beside it when that covers the range, else from one
  schedule call per season (a postponed game keeps its last listing, key by `gamePk`); then one `playByPlay` call for
  each distinct `gamePk` (about 830 calls, 8 at a time). Scores come from the last play, never the schedule. `wta` (a
  winner-take-all game: the last decided game when both clubs had `winsNeeded - 1` wins; a tie is not a win) is decided
  in `lib/world-series/events.mjs` from the Series' own win counts. No `generatedAt`; `coverage` is the clock
  (`check-data-freshness.mjs` EXCEPT). Tests: `test/world-series/`.

## Assets / off-app

- `logos/gen-clean-logos.mjs` → `public/data/logos/clean/{teamId}.svg` — each MLB club's CDN
  mark with its TM/® glyphs dropped and the viewBox trimmed square, for the logo tiles that
  stand in for player photos (ADR-0126's 2026-12-02 addendum). **Hand-run, NOT on a cron**:
  a mark changes only when a club rebrands. Drives Chromium to measure each glyph
  (`CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` in a cloud session),
  and the output is committed. Look at the tiles after a run. Read through
  `teamTileLogoUrl` (`src/lib/teams/headshots.js`); kept out of the precache and cached on
  first sight (`vite.config.js`). The URLs carry no version tag, so a regenerated mark can
  stay cached up to 30 days on a device that saw the old one.
- `perf/measure.mjs` — NOT a generator and NOT on any cron or in `npm test`: a hand-run
  throttled-phone measurement (#2906, plan #2905). Run `npm run build` first; it starts
  `vite preview` itself and drives Chromium at 390x844, CPU 4x, ~6 Mbps / 150 ms. It loads
  the route (default `/?nointro`; pass another as the first argument), waits 6 s, then
  scrolls 30 x 400 px, and prints a markdown table: FCP, LCP and its element, CLS on load
  and during the scroll (separate), long tasks, element count, requests by type and host.
  Each metric is the median of `--runs N` (default 5) with min–max. Flags: `--storage
  empty|warm` (first visit, or a return visit after one priming load), `--sw` (service
  worker on: precache files and KB, then a second visit), `--sources` (the elements behind
  each layout shift), `--date YYYY-MM-DD` (that day's slate; pick an in-season date from
  `docs/test-games.md`), `--wait S`. It picks a free port and fails if the preview exits.
  Layout shift is the web-vitals figure (largest session window), split at the moment the
  scroll starts. The warm and `--sw` visits are primed in a separate page. With `--sw`,
  CDP throttling does not reach the service-worker target, so every request the worker
  serves on the second visit is unthrottled, not only the install: treat `--sw` timings as
  a best case. The precache numbers count `precache` caches only. `--size WxH` measures a desktop
  window of that size (no touch) and `--cpu N` sets the CPU slowdown (4; 1 is unthrottled);
  #2986 used `--size 1440x900 --cpu 1`.
- `perf/sw-update.mjs` — hand-run, same footing: the first launch after a deploy (#2986).
  Give it two saved builds; it installs A's service worker, serves B, and prints a timeline
  of launch 2 (plus an in-app move to a lazy route) and launch 3. Usage in its header.

- `research-db.mjs` — NOT a generator and NOT on any cron: the local DuckDB query
  layer over the research JSON under `.scratch/` and `public/data/`, and the first
  thing a research spike opens (#1117). Before a spike pulls anything from
  statsapi, it queries what exists. It writes only `.scratch/research.duckdb`
  (view definitions, git-ignored). Flags: `--sql`, `--markdown`, `--uncovered`.
  Catalog, rule and the list of skipped files: `docs/agents/research-database.md`;
  the why: ADR-0065.

- `migrate-contract-row-keys.mjs` — NOT a generator: a one-off migration of the
  ADR-0067 contract-identity overrides from the old positional `rowKey` onto
  ADR-0069's content key. Dry run unless given `--apply`; prints the old key, the
  row it resolves to now, the new key and the row the new key resolves to, and
  reports rather than guesses at anything it cannot map. Writes to Redis
  directly, not through `PATCH /api/contract-identity`, so `correctedBy` and
  `correctedAt` survive verbatim — the endpoint's merge would re-stamp both with
  whoever ran the migration.

- `audit-callouts.mjs` — NOT a generator and NOT a CI gate: a developer tool that
  replays every committed nightly callout bundle's game through the app's own five
  callout builders, at each half's honest reader position, and reports per family how
  often the data was there, how often the family fired, its worthiness spread, and —
  on the two surfaces whose builder does not truncate itself — how often it survived
  the cap. It names the families that never fire, which is the point. `--bundle-only`
  runs with no network (a data-gate upper bound, never a fire rate); `--since/--until/
  --date/--limit/--concurrency` scope the sweep. Writes `.scratch/callout-audit/`
  (gitignored), never `public/data/`. Read alongside `docs/callouts.md`.

- `download-game-notes.mjs` — NOT a generator and NOT on a cron: run by hand to
  keep a local copy of every archived Game Notes PDF (#1258). Reads
  `public/data/game-notes/{teamId}.json` (what `gen-game-notes.mjs` appends) and
  saves each PDF to `game-notes-archive/{teamId}/{date}_{id}.pdf` (gitignored),
  skipping any file already there, so a second run fetches only what the nightly
  archive added. `--team {id}` limits a run to one club, `--dir` moves the folder.
  A first full run is about 2 GB (170 PDFs for one club measured 74 MB). A file
  appears only after the whole body arrives and starts `%PDF`, so a killed run
  leaves nothing a re-run would trust; exit 1 lists any failures. Two ids that differ
  only in punctuation flatten to one file name; the second PDF is not saved, and the
  run prints it under "NOT SAVED" and counts it, so the totals add up. The loop and
  the naming are in `scripts/lib/game-notes-download.mjs`
  (`test/game-notes-download.test.js`).

- `public/data/game-notes-corroboration.json` — NOT generated by a script. It was
  written by a manual curation scan (issue #774); its harness
  `scripts/scan-game-notes-insights.mjs` was deleted with the What's Brewing parser (#2837; see git history).
  `gen-callouts.mjs` reads the committed file and attaches a `corroborated` map per
  bundle, worth a bounded +6 on the matching note's worthiness score and nothing
  else. Vocabulary, staleness window and per-club cap:
  `scripts/lib/game-notes-corroboration.mjs`. Rule and rationale: `docs/callouts.md`
  ("The corroboration nudge").

- `gen-mono-logos.mjs` → `public/data/logos/mono/{teamId}.svg` — a ONE-COLOR knockout
  version of every club's mlbstatic mark, worn by the navy section mastheads (Batting
  order / Starting pitcher / Defense / Due up next) on the lineup, innings, and box
  score pages. Replaces a `filter: brightness(0) invert(1)` that flattened any mark
  with light interior detail into an unreadable blob — see ADR-0031 and
  `src/lib/logo/logoMono.js`, which holds the pure ink-vs-paper conversion this script
  fetches for (`test/logo-mono.test.js` pins it). Runs in the nightly batch's
  MONDAY-ONLY weekly block right after `gen-teams.mjs`, whose `teams.json` is its team list,
  so coverage can't drift from the club set. Partial coverage is fine by design: a
  club with no file falls through `TeamLogo`'s variant → base chain to its full-color
  mark, so a new affiliate self-heals on the next run. The ink/paper split is a
  heuristic over art nobody controls — after a run that adds clubs, use **`--sheet`**
  (`.scratch/mono-logos/contact-sheet.html`, gitignored) and LOOK at every mark beside
  its original; a bad conversion is a wrong-looking logo, not a crash, and a blank
  cell means that file doesn't decode as an image at all. `--ids=158,498` spot-checks
  a few. A club the heuristic gets wrong is corrected by SHAPE rather than by retuning
  the thresholds for everyone: `src/lib/data/mono-ink.json` pins individual shapes to
  ink or knockout, picked by eye in `/identity-lab`'s Knockout mark editor, and this
  script applies them (`scripts/lib/mono-logo-art.mjs`, shared with the lab's dev-only
  regenerate route so both produce identical art). Pins carry a fingerprint of the art
  they were picked against — a club that rebrands drops back to automatic and is
  REPORTED at the end of a run rather than having yesterday's answers applied to
  today's shapes. Kept OUT of the PWA precache (~1.7 MB for the league, two marks per
  game) with a CacheFirst runtime rule instead — see `vite.config.js`. Also writes
  `src/lib/data/mono-logo-manifest.json` (a `teamId -> content hash` map), which
  `teamLogoUrl` (`teams.js`) appends to the mono URL as `?v=` so a corrected mark's
  changed hash busts that CacheFirst rule immediately instead of waiting on its 30-day
  expiry — see ADR-0031's amendment. Pins also arrive live: the team hub's identity
  drawer can save a `mono` runtime override (ADR-0054), and this run fetches it
  (`readMonoInkStoreWithOverrides`, a `GET /api/identity` call) and merges it over the
  file before converting — the one generator that makes a network call to this app's
  own API. A fetch failure degrades to the file alone, same as an unconfigured deploy.
- `gen-league-logos.mjs` → `public/data/logos/league/{mlb,milb}.svg` + a viewBox manifest
  — the same knockout conversion run on the two LEAGUE marks, for the Game Log covers
  carrying one instead of a club crest. NOT a loop inside the script above, which prunes
  its output of anything not keyed by a numeric team id. Hand-run; see `docs/game-log.md`.
- `gen-logo-art.mjs` → `src/lib/data/logo-art.json` — the coverage manifest for the
  curated club marks under `public/team-logos/`. Fetches nothing; the source of truth
  is the working tree. Normally you never run it: the Team Identity Lab's
  `/__dev/team-logo` upload rewrites the manifest itself after every drop
  (`lib/dev-logo-upload.mjs`, ADR-0029). It exists for the two cases an upload can't
  cover — the first build, and art added or deleted by hand.
  `test/logo-upload.test.js` compares the committed manifest against disk and names
  this script when they disagree, so a hand-dropped file can't sit unrecorded.
- `compress-logos.mjs` — palette-quantizes (TinyPNG-style, via sharp) every curated
  PNG under `public/team-logos/` in place, typically 60-80% smaller with no visible
  change at rendered sizes. Runs nightly in `update-nightly-data.yml` to sweep up new
  Identity Lab uploads, or by hand as `npm run compress-logos` (which also rebuilds
  the manifest). **Skips palette PNGs (color type 3)** — that guard is what stops the
  nightly run from re-quantizing its own output and cumulatively degrading the art;
  don't remove it. Always regenerate `logo-art.json` after a run that changed anything
  (it pins exact byte sizes).
- `gen-ballpark-thumbs.mjs` → `public/ballparks/thumb/{venueKey}.webp` — a
  ~480px WebP companion to each bundled 1000px ballpark photo (source keys
  read straight off `CREDITS` in `src/lib/ballpark/ballparkArt.js`, never a
  directory glob), for the slate card's touch/scroll backdrop reveal to fetch
  instead of the full photo — `docs/ballpark-photos.md`. Hand-run
  (`npm run gen:ballpark-thumbs`) after adding or replacing a bundled photo,
  same cadence as the photos themselves.
- `gen-icons.mjs` — regenerate PWA PNG icons from `public/icons/icon.svg`.
- `public/og-image.png` (1200×630 link-preview card) is a hand-provided phone-mockup
  asset; no script generates it. The `og:*`/`twitter:*` tags in `index.html` point at
  it (absolute URLs).
- `gen-sitemap.mjs` → `public/sitemap.xml` — runs as part of `npm run build`. Lists
  the `/learn` guides plus the stable, public, non-scoring app routes, and
  deliberately lists NO game, date, player or team URL: a sitemap is a standing
  invitation to crawl, and inviting a crawler onto a scoring surface is the one
  thing these pages exist to avoid (ADR-0053). `lastmod` for a guide comes from
  that page's own `updated` field, not from the clock, so the file does not
  churn on every build. Exports `buildSitemap()` for `test/landing-pages.test.js`
  and only writes when run as a script.

## Sharing app logic

A generator that needs app logic imports it rather than keeping a second copy
(`gen-minors-leaders.mjs` imports `combineToPool`/`computeLeaders`; `gen-milestones.mjs`
imports the projection math from `src/api/person.js`; `gen-callouts.mjs` imports the checkpoint
constants from `src/api/callout-notes/checkpoints.js`). The deliberate exceptions are small
self-contained mirrors, and each one says so at its own top.
