# src/api — the static-data catalog (the build-time-fetch pattern)

Per-module notes for the readers of the static, same-origin `public/data/*.json`
files that a `scripts/gen-*.mjs` generator precomputes — mostly on the nightly
GitHub Actions cron (`.github/workflows/update-nightly-data.yml`), a couple
hand-run. The driver is either an **unofficial/bulk source** (WAR) or **cost**
(anything that would need dozens of statsapi calls per page load).

This is tier-3 reference (root `CLAUDE.md`'s doc tiers) — it loads when you are
pointed at it, not on every session. **`src/api/CLAUDE.md` carries the rule that
governs these modules and is the file to read first.** `docs/scripts/generators.md`
documents each GENERATOR; this file documents each READER. Every module's spoiler
class is recorded machine-readably in `src/api/spoiler-manifest.json`.

Almost everything here is spoiler-free — a season aggregate over completed games
is not a score. Do not add a `SealBox` to one of these surfaces; that is the
mistake ADR-0034 undid.

Siblings: `docs/api/live-game.md` (the live-feed modules),
`docs/api/account-layer.md` (`src/lib/account/`).

## The reader modules


Several modules read a static, same-origin `public/data/*.json` file that a
`scripts/gen-*.mjs` generator precomputes (mostly on a nightly GitHub Actions
cron, `.github/workflows/update-nightly-data.yml`; a couple are hand-run). The
driver is either an **unofficial/bulk source** (WAR) or **cost** (everything
that would need dozens of statsapi calls per page load). See `docs/scripts/generators.md`
for each generator; the reader modules:

- `research/store.js` (`attachWinProbSeason`) — `leverage-index.json` → `winprob.js`
  `leverageOf`: a PA's Leverage Index by game state, read only for /research's Win prob
  toggle or Leverage card (#3141). Hand-run generator; method in `docs/research-store.md`.
- `leagueAverages.js` — `leagueAverage(season, 'hitting'|'pitching')` → the season's
  league AVG or ERA, or `null`; `leagueRates(season)` → the whole row, which adds the Advanced
  card's league rates `k`, `bb`, `kbb` (fractions), `bbk`, `iso`, `babip`, `ppa` (P/PA) and `ops`
  (opponent OPS), each `null` when the feed has no source; `lastCompleteSeason()` names the last year in the file;
  `vsLeague(rate, league, group)` prints the signed "vs lg" cell. Reads
  `public/data/league-averages.json` (`{ lastSeason, seasons: { [year]: { avg, era, k, bb, kbb, bbk, iso, babip, ppa, ops } } }`,
  hand-run by `gen-league-averages.mjs`). The season in play is NOT in the file: the
  reader makes one `teams/stats?group=hitting,pitching` request, keeps it in memory for
  the session, and the table marks it "to date". The pure sum lives in
  `src/lib/math/leagueAverages.js`, imported by both sides so there is one copy. Open
  data: no SealBox. Feeds the career table's "vs lg" column (`CareerRegister.jsx`, MLB rows only).
- `lookupEraRE(season, state, tables)` (`src/lib/runExpectancy.js`) — reads the per-decade
  run-expectancy files in `public/data/run-expectancy-eras/` (`1960s.json` to `2020s.json`,
  built by the hand-run era mode of `gen-run-expectancy.mjs`). Pure: the caller loads a
  decade file and passes `{ '1980s': table }`. Gives `null` for a season outside 1960-2023
  or a table not loaded. No screen calls it; the Gameday line reads the era files' `re24`
  directly (below, #3115). The current table, `run-expectancy.json`, is unchanged.
- `fetchRunExpectancy` / `runExpectancyLine` (`src/api/playbyplay/runExpectancyLine.js`, #2973) —
  reads the game's season's table's `re24` (base mask and outs; `runExpectancyUrl`: 2024 on
  `run-expectancy.json`, 1960-2023 the decade's era file, before 1960 or non-MLB none, #3115) for the Gameday hero's one muted line,
  "About .8 runs expected.", under the newest revealed at-bat. The table loads eagerly (not a score);
  the line is REVEAL-ONLY (the base-out state after a play is its result), read inside the hero's
  SealBox reveal. No line at 3 outs, after a walk-off, or for a state with no sample.
- `staticJson.js` — not a dataset: the memoized read every reader below is built
  on. `staticJson(url, {shape, fallback})` returns a loader that fetches once per
  session and hands the SAME in-flight promise to concurrent callers;
  `staticJsonBy(urlFor, …)` does it per shard key. Written after a network trace
  showed a player page fetching `teams.json` fourteen times and `milb-history.json`
  eight: each reader used to hold a `let cached` assigned after its `await`, which
  only short-circuits a call that starts once the first has resolved, and React
  mounts a page's cards on one tick. A failure memoizes the `fallback` too, so a
  missing file is not re-fetched on every render of the session. `jerseys.js` had
  a private copy of this fix; it now uses the shared one.
- `war.js` — season WAR per player, from `public/data/war.json`.
  `statsapi.mlb.com`'s `stats=sabermetrics` stat type is first-party but
  undocumented and bulk-only, so `scripts/gen-war.mjs` trims it to
  `{personId: war}` on a nightly cron. It's MLB's own calculation, not
  FanGraphs' fWAR or Baseball-Reference's bWAR — label it "WAR (MLB calc)" in
  the UI, never either of those (see `gen-war.mjs`'s header for the diff
  against fWAR). Keyed by MLB Stats API `personId` directly, no name-matching
  or id-translation needed. This is the **template** for the pattern
  (bulk/unofficial → nightly script → static JSON → same-origin read; see
  `docs/data-enrichment.md` §5). A companion `public/data/war-history/{NN}.json` (hand-run by
  `gen-war-history.mjs` — completed-season WAR is immutable) covers past seasons,
  keyed by PLAYER and bucketed on `personId % 100` (`warShardKey`, shared with the
  generator), the same shape as the rookie records and for the same reason: a
  player page wants one career, not 2.1 MB of league-seasons. That sharding is
  what lets the window run all the way back to 1901: the whole set grew about
  five times, but the ONE shard a player page fetches only went from about 4 KB
  to about 18 KB.
  `fetchWarHistory(personId)` + `warByYearFor(personId, group, current, history)`
  union the two into a player's `{season: war}` map (live season from war.json wins its own
  year), which `src/api/player/overview.js` threads into the player page. MLB-only at source,
  so MiLB rows fall back to a dash. The same shard also carries `fld` (fielding runs) and
  `pa` (plate appearances) maps for 2023 on, read straight off the history shard (`history.fld[personId]` / `history.pa[personId]`). No UI reads them yet.
- `free-agents/freeAgents.js`'s `fetchTopFreeAgents()` — the home page's top free agents,
  six per group (SP, RP, CL, C, IF, OF, DH), from `public/data/top-free-agents.json`
  (`scripts/gen-top-free-agents.mjs`, nightly). Not its own module: the ranking and card
  logic it was built from live beside it, and the /free-agents page reads the same class live.
- `team/fetch.js`'s `fetchMilbAlumni(teamId)` — one farm club's big-league alumni, from
  `public/data/milb-alumni/{teamId}.json` (`scripts/gen-milb-alumni.mjs`, nightly).
  Not its own module: this reader sits beside `fetchAffiliates`, which already
  owns the static farm-system snapshot it is keyed against. Sharded by the club's
  OWN team id rather than its parent org's, because the page that opens it always
  knows its own id and never wants a sibling's list — a farm-team page pulls
  ~900 bytes instead of the system's ~100 KB. Read through `staticJsonBy`, so
  concurrent card mounts share one request. Degrades to `{minGames: null,
  players: []}` — no card, not a broken page. Spoiler-free: career WAR and a
  jersey number are stat lines, not a score (ADR-0034), and nothing here touches
  a game feed.
- `jerseys.js` — what a team actually wore in a given game, from
  `public/data/jerseys.json` (`scripts/gen-jerseys.mjs`, nightly). Keyed
  `${gamePk}:${teamId}` → `'alternate' | 'city-connect'`; a standard jersey or
  an unposted assignment simply has no key. `jerseyTreatmentFor(data, gamePk,
  teamId)` returns that or `null`. `GameCard.jsx` reads it to pick which
  `TeamLogo` variant to render for the home-page slate — `null` (or a team
  with no curated art in `public/team-logos/`) falls back to `'base'` via
  `TeamLogo`'s own fallback chain, never a broken image. Spoiler-free: a
  jersey choice, not game state.
- `rehab/assignments.js` — the Rehab Assignments page, from `public/data/rehab.json`.
  Cost-driven: a league-wide transaction scan then per-candidate verification
  against his game log + rehab club's schedule to drop ended stints — dozens of
  calls. `gen-rehab.mjs` (daily cron) imports the one stint rule (`rehabListRow` /
  `openRehabStint` in `rehab/policy.js`) that `person.js`'s `detectRehabAssignment`
  also calls, so the list and the banner agree on every day (#1362).
- `nuggets/nuggets.js` — the nugget store, `public/data/nuggets/{season}.json` (#2809, ADR-0129), for Between Innings'
  `nugget` notes. Cost-driven: dating a crossing needs a game log per player. Cutoff-gated: `nuggetsForGame`
  returns only nuggets dated strictly before the game's own date and within 7 days of it, because a nugget's date
  is a game date.
- `tensest/tensest.js` — the Pressure Moments page (`/pressure-moments`; `/tensest` still lands), from `public/data/tensest.json`. Cost-driven: the
  leverage of every at-bat sits in one `winProbability` feed per game, so `gen-tensest.mjs` (nightly, incremental)
  keeps every play at LI 4 or more as one flat list with its park (`plays`, about 2,800 rows, 675 KB raw / 116 KB
  gzipped in 2026, #2981). `tensest/slices.js` ranks and slices it on the page: the league's top 50, a club's top 25
  batting and pitching (`rank.js`, ties share a rank), and the league list filtered by batter, pitcher, park and
  batting or pitching club. Spoiler-free: not one of the four scoring surfaces, and a stat line is not a score (ADR-0034).
- `tensest/tensest.js` `loadTensestClips` — each tense play's clip id (`pk:i` → playId), from
  `public/data/tensest-clips.json`. Its own file so the board's load never pays for it: the first ▶ tap reads it
  (`screens/tensest/TensestWatch.jsx`), which then plays MLB's highlight for the play or, failing that, the raw clip.
- `tensest/tenseBars.js` — the Pressure meter's numbers. `loadCutoffs` reads `public/data/tensest-cutoffs.json` (9 LI
  edges and their season bands, from `gen-tensest.mjs`); `tenseBars(li, cutoffs)` turns a play's LI into 1–10 bars and
  `pressureLabel` into the words a screen reader hears. The cutoffs are spoiler-free; the LI is not, so callers pass
  only an LI that `winprob.js` has already clamped to the reveal (ADR-0001). The swing rows under the win-probability
  chart are the caller (#2978).
- `milestones.js` — the Milestone Watch page + the player page's Milestone Watch
  card, from `public/data/milestones.json`. Cost-driven: a career-total + this
  season's pace pull per debuted player on any MLB org's full roster (active,
  IL, or minors — so an injured or optioned veteran near a milestone still
  shows; undebuted prospects are gated out on the roster's hydrated
  `mlbDebutDate`) plus every team's season schedule (`gen-milestones.mjs`, daily
  cron), so the projection can scale by how often a player actually plays rather
  than assuming a #5 starter takes the mound every team game. An inclusion floor
  (`MILESTONE_PROGRESS_FLOOR`, 75% of the threshold) keeps it to genuine chases,
  since the distance-based `farWindow` alone is wider than the smallest
  thresholds. `milestonesForPlayer` filters the league-wide file to one
  player for the card; the projection math (`projectMilestoneETA`,
  `careerPerSeasonRate`, `milestoneRarityRank`) lives in `person.js` alongside
  `MILESTONE_DEFS`, shared by the generator. Counting-stat totals carry no
  individual game's score (same footing as League Leaders/WAR), so the page needs
  no `SealBox`; the player-page card still only shows its projection on a bare
  current-day view (`asOf` unset) since the precompute can't be retrofit to an old
  game's cutoff.
- `prospects/rookies.js` — `RookiePill` (roster/lineup surfaces) + the player page's
  "Lost Rookie Status" timeline row. Rule is AB/IP thresholds only (130
  career at-bats or 50 innings pitched) — not MLB's full official rookie rule,
  which also has a 45-active-roster-days clause, deliberately left out. A
  closed record (`rookieUntil` set) is a frozen historical fact, so
  `scripts/gen-rookies.mjs` (nightly) is APPEND-ONLY — it only adds a new
  debut or closes a still-open one, never recomputes a closed record or drops
  a player who's fallen off every MLB org's roster. `scripts/gen-rookies-backfill.mjs`
  (hand-run, not on the cron) is the one-time historical sweep that establishes
  everyone else. `isActiveRookie(data, id)` is the level-agnostic rookie-record
  lookup; `showRookiePill(data, id, isMlb)` is what RookiePill call sites
  actually use — MLB-only by design, since a debuted-but-still-rookie player
  showing up in a MiLB game (rehab, option) gets `hasDebuted`/DebutPill there
  instead, not a second ROOKIE claim. `fetchRookieRecord(id)` feeds
  `rookieUntil` into `transactionTimelineView` (`person.js`) via `src/api/player/history.js`.
  **Three files, split by role.** `public/data/rookies.json`
  (`{personId: {debutDate, rookieUntil}}`, ~1.3 MB and growing) is the
  generator's MASTER record and is never fetched by the app. From it,
  `scripts/lib/rookie-shards.mjs` derives what is:
  `public/data/rookies/status.json` — the compact whole-league answer the pills
  need (`{personId: 1 | 0}`, open or closed, ~230 KB) — and
  `public/data/rookies/records/{NN}.json`, the full records bucketed on
  `personId % 100` for the player page's one-player lookup (`rookieShardKey`).
  The status map cannot be id-sharded: a game asks about ~80 scattered
  personIds at once and would touch nearly every bucket. All three stay OUT of
  the PWA precache (see `vite.config.js`). Every predicate here reads a record
  or the compact flag interchangeably, which is what lets the two files share
  them.
- `umpires.js` — the umpire detail page (every game an umpire worked this season +
  base, most recent first), from `public/data/umpires/{season}/{personId}.json` (the
  season `umpires/seasons.json` names, via `currentSeasonOf`, ADR-0086) — one shard
  per umpire (~22 KB), because every reader here is after a single man: the detail
  page, and the accuracy modal one tap away on the lineup page. The league-wide file
  this replaced reached 3.2 MB by August and grows all season. Cost-driven: no
  "games by umpire" endpoint, so `gen-umpires.mjs` does a
  full-season schedule scan (`hydrate=officials,team`) then re-indexes thousands of
  rows by umpire id. MLB + AAA (one scan each, sportId 1 + 11; the same umpires
  shuttle between the levels, so each game row is `level`-tagged). Wired via
  `selectOfficials` (`select.js`) threading
  each official's `id` to the Umpires card (`src/components/umpire/UmpiresCard.jsx`), rendered as an
  `UmpireLink` to `/umpire/{id}`; the page needs no `SealBox` (assignments + dates
  carry no score). Each entry carries the venue, so `UmpirePage.jsx` tallies
  most-worked teams + ballparks client-side. A COMPANION dataset
  (`gen-umpire-accuracy.mjs`, same cron) adds each home-plate umpire's season
  called-pitch accuracy + a compact zone-tendency breakdown, keyed by the same
  personId. It ships in TWO shapes from one run, and between them
  they ARE the season archive: `umpire-accuracy/{season}/umpire-accuracy-summary.json`,
  every umpire's season aggregates (~0.12 MB — the ranking pool the lineup page, the
  box score, and the rankings table read), and `umpire-accuracy/{season}/{personId}.json`,
  one man's scored game rows (~13 KB — the game log the detail page and the
  accuracy modal draw). The season is the one `umpire-accuracy/seasons.json`
  names, via `currentSeasonOf` (ADR-0086). Every reader here takes
  `{ seasonYear }` (#1201): `'all'` reads `umpire-accuracy/all/` for the summary and
  joins one man's season row shards. There is no league-wide archive file: it was ~2 MB by August, it
  was both the merge base and a served file, and the row shards are the merge
  base now, so the accumulated history has exactly one copy.

  The figure that kept the archive alive was the pitcher/hitter LEAN, which
  z-scores an umpire against the pool's per-game favor rows. Its ingredient is
  now summed at build time into the aggregate (`favorNet`/`favorNetGames`) by
  `leanInputFromRows`, which `gen-umpire-accuracy.mjs` imports from the reader
  rather than re-implementing; `umpireLeanFor(season)` beside it does the
  division. Do not confuse `favorNet` with `favorMagnitude` — the latter is
  UNSIGNED and answers the "run impact" tile's question instead.
  Unlike `umpires.json`'s cheap full nightly
  rebuild, accuracy needs each game's full live feed (per-pitch `pX/pZ` vs the
  batter's `strikeZoneTop/Bottom` with a plate + ball-radius buffer — the Umpire
  Scorecards convention), so it's an APPEND-ONLY incremental sweep of the last few
  days' finals, deduped by gamePk. It covers MLB + AAA (AAA parks feed the pitch
  tracking; AA/below don't and score to null), and the two levels are kept SEPARATE
  — different regime (AAA runs the ABS challenge system) + different peer pool — so
  the per-umpire aggregate splits into `season` (MLB) + `seasonAAA` and every row is
  `level`-tagged. It also splits by game CONTEXT (`gameType`): only regular-season
  rows feed the ranked aggregates, postseason (F/D/L/W) rolls into an unranked
  `seasonPost`, and the All-Star Game (A) counts toward no aggregate (per-game figure
  only) — a different-stakes sample never moves the season rank. Each row also carries
  a 3×3 zone grid; a memoized `accuracyIndex(level)` ranks every qualifying plate ump
  at that level by REGULAR-SEASON accuracy (`MIN_RANK_GAMES` floor) and builds the
  level's miss-share baseline the zone map compares against. (Crew SIZE varies —
  two/three-man in the low minors, six-man with Left/Right Field for the ASG +
  postseason; `selectOfficials` in `select.js` renders whatever crew the feed carries,
  the source of the live Umpires card.) `loadUmpire` merges it all in as `accuracy` (`{ season,
  byGamePk }`) + `rank` + `zoneCells` (via `umpireZoneCells`) — plus a parallel
  `accuracyAAA`/`rankAAA`/`zoneCellsAAA` triplet and an unranked `accuracyPost`/
  `zoneCellsPost` (postseason) — for `UmpirePage.jsx`'s plate-accuracy cards (one per
  level + a separate postseason card, rank line + `UmpireZoneMap`) and per-HP-row
  figures; `umpireAccuracySummary(id)` serves the MLB rank the lineup page's Umpires
  card (`UmpiresCard.jsx`) shows for tonight's plate ump, which opens
  `UmpireAccuracyModal` (zone map + last-5 plate games linking to their box scores).
  The summary, modal, and rankings page stay MLB-only (they front an MLB game).
  Still no `SealBox` — accuracy counts ball/strike JUDGMENTS, not runs or hits, and
  the lineup rank aggregates Final games only, so it can't leak tonight's result.
  Umps below AAA / with no data degrade to absent. Each `season`/`seasonAAA`
  aggregate also carries `consistency` (proportion, agreement with the umpire's OWN
  game-fitted zone) and `favorMagnitude`/`favorPerGame` (runs of missed-call
  impact) — same spoiler footing as accuracy (season sums over Final games only);
  `umpireAccuracySummary`/`UmpireAccuracyModal` surface both alongside the
  accuracy rank. See `umpireFavor.js` above for the LIVE per-game companion.
- `vsTeamSplits.js` — the player page's SPLITS VS TEAM card (career line vs each
  opposing club + last meeting's line, per MLB active-roster player), from
  `public/data/vs-team-splits/`, and the play-by-play vs-opponent callout
  (`callout-notes/vsTeamNote.js`). Cost-driven: the API's vs-team split types
  carry no game granularity, so `gen-vs-team-splits.mjs` sweeps each player's whole
  MLB game log season by season (and each October one). Each club entry is `{ car, last }`, plus `all` when he
  has met that club in the postseason: `car` is regular season only (the player page and the callout read it),
  `all` adds the postseason games (the lineup pages' Career vs line, 2026-10-28), and `last` is the latest
  regular-season meeting. A club met only in October has `all` and no `car`. `vsTeamSplitsFor` (read in `src/screens/player/next/modules/splits/splitsData.js`) pre-selects the
  club's next opponent. The career totals are spoiler-free like "Season splits"; the
  one score-revealing element — the last-game line — is gated against the page's
  `asOf` cutoff in `SplitsVsTeam.jsx`. It also words the career line for BOTH
  doors into the game lines sheet (ADR-0069): `vsTeamDoorLabel(car, group, abbr)`
  is pure and spoiler-free, and the lineup page's Starting pitcher card and this
  card both call it, so the sheet — which quotes the door's label verbatim as
  its headline — cannot word the same career two ways. **SHARDED BY THE PLAYER'S OWN CLUB**
  (~3 MB all told, so a single file made every game page parse 30 rosters to
  print a line about two): `index.json` carries the club catalog, each club's
  next opponent, and the `owner` map (`personId → teamId`) that says which
  shard holds a player; `{teamId}.json` carries that club's players.
  `fetchVsTeamSplitsForTeams([away, home])` serves a game, and
  `fetchVsTeamSplitsForPlayer(id)` the player page — both return the ORIGINAL
  whole-file shape, so every pure consumer is unchanged. Kept OUT of the PWA
  precache and fetched at runtime (see `vite.config.js`).
- `game/notes.js` — the lineup page's Game notes button: each MLB club's pre-game
  press-notes PDF, resolved to the game's date. TWO sources, one shape: the LIVE
  feed at `dapi.mlbinfra.com` (CORS-open, keyed by `teamid-{n}`) for the game being
  staged, and a static `public/data/game-notes/{teamId}.json` archive for older
  games — one file per club, since every caller asks about one club.
  `gen-game-notes.mjs` snapshots the feed daily and **APPENDS** (never drops old
  links — the `img.mlbstatic.com` PDF asset stays live forever, so the archive
  keeps a game reachable after mlb.com de-lists it). MLB only; the button hides for
  MiLB and any date with no note. Spoiler-free in-app (renders only a link), but the
  PDF recaps prior results, so it opens in a new tab as a user-initiated jump.
  Kept OUT of the PWA precache (grows each game day). `fetchArchiveShard(teamId)`
  is the one strict read of a shard (#1258): it THROWS on a failed fetch and caches
  only a shard that arrived. The `/game-notes` archive page calls it directly. The
  button's loader wraps it and swallows a failure into `[]`, so the two share one
  download per club. The page's pure half is
  `src/lib/gameNotes/archive.js`; `scripts/download-game-notes.mjs` saves the same
  archive's PDFs to a gitignored folder.
- `prospects/minorsLeaders.js` — the combined ALL-MINORS leaderboard, from
  `public/data/minors-leaders.json`. Cost-driven: a league-wide four-level board is
  eight full-level stat pulls (~4,700 players), so `gen-minors-leaders.mjs` (daily
  cron) precomputes it. Stores PRE-RANKED top rows per category (via the app's own
  `combineToPool` + `computeLeaders`, so it can't drift from the live `org` board)
  rather than the raw pool — keeps the file ~150KB and bakes in the leader-relative
  qualifier's playing-time floor. `LeadersPage` reads it for the `minors` scope and
  hands rows to `TeamLeaders`'s `precomputed` path. `movedUpAt(leaders, sportId)`
  is a second reading of the same file for the minor levels' offseason page
  (ADR-0079): each entry's `levels` is every level the player appeared at this
  season, so the two ends of that list are where he started and where he
  finished. The file's `season` is carried through the reader because the
  generator names the calendar year it ran in — a caller that prints a season
  has to check that the board is still about it.
- `milb/pool.js` — the checked pool of minor-league games the offseason page's
  picked-game card is dealt from, one file per level
  (`public/data/milb-pool/{sportId}.json`, `gen-milb-pool.mjs`). Spoiler-free by
  CONSTRUCTION rather than by gate: the file holds two clubs, a date, a park and
  counts of the careers in the game, and has no score, winner or inning count to
  leak (ADR-0080). `pickGame` deals one game per day per level off a seed the
  caller owns (the viewed date + the level), so a re-render cannot deal a new one,
  and "another game" walks the same fixed deck; it skips any game this device has
  a reveal mark for, and says `started` when every game in the pool has one.
  `reasonLine` turns the stored counts into the card's one sentence, ordered so a
  NAME off the prospect board outranks a count. The file's `season` is carried
  through the reader for the same reason the leaders board's is: a level's winter
  opens hours before the night's generator run, and a card offering a game from
  the wrong season is worse than no card.
- `milb/seasons.js` — a player's minor-league season lines, 2021-2025, AAA to A
  (`public/data/milb-seasons/{NN}.json`, bucketed on `personId % 100`, hand-run by
  `gen-milb-seasons.mjs`). The rows are
  `{ season, sport, group, n, v, pct }` (`unpackRow`; no reader function in `src/` yet): the season total at one level, `n` plate
  appearances or outs, `v` OPS or ERA (null on a dash), `pct` the percentile in that
  level-season (null under 40 PA or 30 outs). The shard stores rows as arrays
  (`packRow`/`unpackRow`). The current season is not in it: read `prospect-trend.json`.
  Degrades to `[]`. Also exports the career blend's start values for step 5:
  `LEVEL_WEIGHT` (AAA 0.6, AA 0.5, A+ 0.35, A 0.25, Rk 0.1), `FULL_WEIGHT_PA` (400) and
  `FULL_WEIGHT_OUTS` (450, 150 IP). Spoiler-free: season totals only.
- `wildrides/fetch.js` — Wild Rides (`/wild-rides`). `fetchWildLists(season)` reads
  `wild-rides/{season}.json` (four lists, each game's summary and headline); `fetchWildShapes(season)`
  reads `wild-rides/{season}-shapes.json`, packed `[gamePk, date, away, home, awayScore, homeScore,
  innings, shape, venue]`, only when Draw opens; `fetchRide(summary)` reads that game's `/winProbability` from
  statsapi and builds the ride with `lib/wildrides/ride.js`. Finals shown plainly: an open season page.
- `notebook.js` — the offseason page's one NOTE, both kinds, in one reader.
  `fetchLongAtBats(season)` reads `public/data/long-at-bats/{season}.json`
  (`gen-long-at-bats.mjs`): every plate appearance of an MLB regular season that took 12
  pitches or more, plus the coverage the census rests on. `post` is the postseason's census
  beside it (its own coverage and rows, `null` until a postseason game is on file), never
  summed into the regular season (ADR-0104). Keyed on the season,
  not one rolling path, because the offseason page names one season from November
  to February and a file that rolled over on January 1 would take the note off the
  page until April (#1122). `fetchYoungestRegulars(sportId)` reads
  `public/data/youngest-regulars/{sportId}.json` (`gen-youngest-regulars.mjs`):
  each of the level's three leagues, its average age over its regulars, and its
  twenty youngest. `defaultLeagueId` opens the note on the league the reader's own
  club has an affiliate in, off the league's `orgIds` rather than off the twenty
  names. Both are spoiler-free by CONSTRUCTION rather than by gate, and the at-bat
  file is the one that had to be argued: it carries a batter, a pitcher, a date
  and a pitch count, and no result, inning or score (ADR-0081).
  `test/long-at-bats.test.js` asserts that of the committed files by vocabulary
  rather than by trust. Both readers carry the file's `season` for the same reason
  `milb/pool.js` does.
- `notable/notable.js` — the feat index behind the box score's feat label, the callout's "last time" lines and the `/notable` shelf, from `public/data/notable/`
  (`nohitters.json`, `cycles.json`, `tripleplays.json`, and for the rarity count only `immaculate.json` and `fourhr.json`; `gen-notable.mjs`, row keys in
  `ALLOWED_KEYS`, `scripts/lib/notable/merge.mjs`). `fetchNotable()` loads the five files
  through `staticJson` and returns them keyed by kind; a file that fails to load is `null`.
  `featsForGame(docs, gamePk)` is pure and returns that game's label lines, no-hitters first:
  `No-hitter: {pitcher}`, or `Combined no-hitter: {pitchers}` for more than one, with
  `(shortened)`, `(lost)` or both when the row says so; `Cycle: {player}`; `Triple play:
  {club in the field}`. **Reveal-only** (ADR-0101): a feat names the result. Its
  readers inside a seal are `screens/boxscore/FeatLabel.jsx`, which mounts inside the box score's
  `SealBox` reveal render, and the callout hook, so those fetch only after the reveal. The open
  reader is the `/notable` shelf (`lib/notable/shelf.js`), which lists only games whose box score
  opens by date (ADR-0117). `test/notable-shelf.test.js` covers it. The three files
  are about 300 KB raw and 34 KB gzipped (2026-10-06). Not precached; `vite.config.js` caches them
  NetworkFirst in `bbsbh-record-shards`, so a box score opened offline keeps its label.
  `test/notable-feats.test.js`.
- `awards/allStarRosters.js` — the All-Star Rosters page, from
  `public/data/all-star-rosters.json`. Hand-run (`gen-all-star-rosters.mjs`) — a
  season's roster is decided once and never changes. Every named selectee,
  including one who withdrew and never played, since the source is the official
  ALAS/NLAS selections endpoint, not a boxscore scan (same source
  `fetchAllStarRosterIds` in `person-fetch.js` uses). Stores each season's
  `gamePk` only; the screen resolves live team/date info via `fetchGameCardsByPk`
  (`schedule/fetch.js`). `rosters[season]` is
  `{ AL, NL }`, each precomputed into `{ starters, bullpen, substitutes }` by the
  generator (one extra boxscore fetch per season resolves who actually started)
  so the page renders the sections directly with no client-side grouping. It
  shows each season's final score plainly (a small full-width result card, not
  `GameCard`) — not an exception to the spoiler rule but a page outside its
  scope, since the subject is who was NAMED to a squad and an All-Star Game's
  result is decades-settled exhibition trivia carrying no individual game's
  stakes; see ADR-0019, and the root `CLAUDE.md` for the scope it sits outside
  of. The same card also shows `mvps[season]` (absent before
  1962) and `venues[season]` (a name always, plus a best-effort host-team id
  the generator resolves against the CURRENT 30 teams' home parks — an older
  or relocated venue falls back to name-only). Kept OUT of the PWA precache
  (~650 KB) and fetched at runtime, like the `war-history/` shards.
- `history/franchiseHof.js` — a club's Hall of Famers, from `public/data/franchise-hof/{teamId}.json`
  (hand-run `scripts/franchise/gen-franchise-hof.mjs`, #2597). `hallOfFamersFor(teamId)` returns
  `{ inductedAs: [{ id, name, year, plaqueClub? }], alsoPlayed: [{ id, name, year, seasons }] }`: the club on the
  plaque (`awards/MLBHOF/recipients`) and everyone else who played for it, with his seasons there
  (`yearByYear`). `year` is the induction year. `plaqueClub` is the club name on the plaque (#2966), merged from the
  hand-kept `scripts/franchise/hof-plaques.json` (baseballhall.org "Primary Team", crawled once, a
  source URL on each entry; 10 inductees unmatched have none). A player is in a club's `inductedAs` or its
  `alsoPlayed`, never both. Keyed by the current team id. MLB only; a MiLB id reads empty. No screen
  reads it yet.
- `history/retiredNumbers.js` — a club's retired numbers, from `public/data/retired-numbers.json`, hand-curated
  from each club's MLB.com retired-numbers page, and from Baseball-Reference's franchise page where MLB.com
  has no list (Astros) or is behind (#2598; the MLB API has none). Each entry names its own source. `retiredNumbersFor(teamId)` returns
  `{ numbers, league }`. Each entry is `{ number, name, role, year, source, checked }`; `role` is player, manager,
  executive or other, and `year` is null when the source gives none. Jackie Robinson's 42 is the one `league` entry.
  `test/retired-numbers.test.js` fails an entry with no https source or checked date. Edit the file by hand; there
  is no generator. No screen reads it yet.
- `milb/history.js` — historical MiLB affiliate/franchise data, from
  `public/data/milb-history.json`. Script-generated (`gen-milb-history.mjs`) but
  **not on a cron** — affiliate history is near-immutable, so it's a hand-run
  regenerate. Derives 2005+ eras from statsapi's season-scoped team snapshots and
  merges a small hand-verified seed (`scripts/milb-history-seed.json`) for pre-2005
  eras (statsapi's own affiliate data is unreliable before ~2005). **Edit the seed,
  never the output.** Fixes a specific illusion: a MiLB affiliate's PARENT org can
  be reassigned (esp. the 2021 reorganization) independent of the player changing
  orgs, so a naive "current parent org" lookup mislabels an old stint as a trade.
  `historicalParentOrg(teamId, year)` is a preferred-when-covered override in the
  career timeline (`src/api/careerTimeline.js`) ahead of the live `fetchTeam()` lookup;
  deliberately thin, so most (team, year) pairs fall through unchanged. A parallel
  `historicalClubName()` covers renames/relocations but isn't wired into any screen
  yet (no historical logo art; see `docs/milb-historical-logos.md`).
- `postseason/archive/history.js` — the Postseason History page's completed bracket
  (who played, who won, series length, each team's 1-6 seed, round MVP) for
  every MLB postseason back to 2000, from `public/data/postseason-history.json`.
  Hand-run (`gen-postseason-history.mjs`) — a finished postseason's results are
  immutable, same footing as `awards-history.json`/`milb-history.json`. Only
  `teamId`s and each game's `gamePk` are stored (never a score-bearing
  abbreviation or a live-resolvable field) — team names/logos resolve
  client-side via `src/lib/teams.js` so this file can't drift from the rest of
  the app's team identity.
- `postseason/archive/leaders.js` — the Postseason Leaders page's since-2000 career
  batting/pitching leaderboards plus franchise/award leaders, from
  `public/data/postseason-leaders.json`. Hand-run (`gen-postseason-leaders.mjs`,
  same immutable-history footing as `postseason/archive/history.js` above) — batting/
  pitching need per-game boxscore lines `postseason/archive/history.js`'s own generator
  never fetches, so this is the one file backed by the shared SQLite layer's
  `postseason_batting_totals`/`postseason_pitching_totals` (scripts/lib/
  schema.sql, docs/adr/0021) — the genuine cross-game aggregation case that ADR
  calls out, storing CAREER totals rather than a per-game ledger to keep the
  committed dump lean. Entries are pre-shaped into `team/leaders.js`'s
  `precomputed` category-map contract so `PostseasonLeadersPage.jsx` reuses
  `TeamLeaders` (Featured-leader/chasers layout) for the batting/pitching
  sections, same as `prospects/minorsLeaders.js` does for the all-minors board; the
  franchise/repeat-MVP boards are plain rank lists (team-keyed, not the
  player-keyed pool `TeamLeaders` expects).
- `callout-notes/surfaces/bundle.js`'s `seriesBlockFor(bundle)` — the series primer's block, from the
  `series` key of an LCS or World Series game's `callouts/{MMDDYYYY}/{gamePk}.json`
  (`gen-callouts.mjs`, nightly). Returns `null` for every other game. The shape is
  `{ id, gamePks, games, stats }` (`id` is the bracket series' id; the primer's own reader,
  `primerGames.js`'s `seriesBlockFor(bundle, seriesId)`, takes the block only for that series). `games` holds one finished game each, in the shape at
  the top of `src/lib/postseason/primer/ribbonNodes.js` (runs, park, 26 win-chance
  points). `stats` is `{ batting, pitching, totals }`, the same as
  `loadSeriesStats` returns without `rosters`, so `SeriesTotals` and the leaders
  ledger read it with no change. Both sides fold through one function,
  `foldSeriesStats` (`src/api/postseason/archive/series.js`). The builder is
  `src/lib/postseason/primer/seriesBlock.js`. A game counts only when the bracket
  counts it (`deriveBracket`, cut at the slate date): Final with a winner before
  that date, on its resume date for a suspended game. The slate game, a later game
  and an "if necessary" game are never in the block. Game 1 gets an empty block. A
  failed read gets no block, and the primer reads statsapi live. The block is about
  4 to 6 KB; with it, the whole 2025 World Series Game 7 shard is 29 KB. Spoiler-free on the ADR-0087 footing: the
  cutoff is a date. `test/postseason/series-block.test.js` pins the cutoff.

- `fouls.js` — season foul-ball lines + leaders, from `public/data/fouls/{season}/fouls.json`
  (`gen-fouls.mjs`; the season `fouls/seasons.json` names, ADR-0086) for the
  whole-league Foul Tracker page, and from `public/data/fouls/{season}/{NN}.json` — the same batter/pitcher rows bucketed on
  `personId % 100` (`shardKey100`) — for the player page's one-man card, which
  used to pull 805 KB to draw four tiles (`fetchFoulsFor`). The card's league side is
  `fouls/{season}/league.json` (`fetchFoulLeague`): the league block and the 200+ pitch
  arms, 9 KB gzipped. `fouls.json` carries no per-player `byCount`, and only each
  club's top 10 games (`TOP_FOUL_GAMES`). Both are cut in `scripts/lib/fouls/leagueFiles.mjs`. Completed-game aggregates → spoiler-free, no SealBox
  (same footing as WAR); MLB only. A `post` key beside the regular season holds the
  postseason, same shape (ADR-0102); `foulsInScope`/`hasPostseason` pick one for the
  page's Regular season / Postseason toggle. `compareFoulsInScope` reads the compare
  season in the same scope and gives `null` for a season with no postseason, never its
  regular season. Feeds the Foul Tracker page (`/fouls`,
  `FoulTrackerPage.jsx`) and the player page's fouls module (`FoulsCard.jsx`) (current-day only —
  the precompute can't be cut to a spoiler `asOf`, so the card hides under
  one, same rule as the Milestone Watch projection). The LIVE
  per-half foul counters (`fouls`/`twoStrikeFouls`) live in `derive.js`'s
  bucket instead (reveal-only, surfaced in `StatBox` + the box-score digest).
  `batterFoulLine` carries `byCount` and `foulCountCells` reads it (and the league's, from
  `leagueFoulRates`) as 12 cells with fouls per swing and how the PAs ended (#1881);
  `pitcherFoulLine` carries the pitcher's `byCount` the same way (#1993), `null` when absent;
  `fetchBatterGameFouls` reads a batter's `{NN}.games.json`, `{ gamePk: [pitches, fouls,
  whiffs] }`, for `person/gameLog.js`'s `withGameFouls` (#1914).
- `pitcher/arsenal.js` — each pitcher's season pitch-type mix (share of pitches +
  average velocity per type), from `gen-pitch-arsenal.mjs` in TWO shapes, because
  its two readers want opposite things (each the season its own `seasons.json`
  names, ADR-0086): `public/data/pitch-arsenal/{season}/{NN}.json`
  (buckets on `personId % 100`) for the opposing-starter card, which wants ONE
  pitcher; and `public/data/pitch-arsenal-pool/{season}/{mlb,aaa}.json` for the player
  page's similarity card, which genuinely needs a pool. The pool file is
  deliberately less than the buckets carry — one level (the two are never ranked
  against each other), only arms past `MIN_SIMILARITY_PITCHES` (the ranker drops
  the rest anyway), and no `description` strings (it ranks on `code`). 692 KB
  became 12 KB for the mix bar and 149/194 KB for the pool. Each bucket also has
  `post`, the MLB postseason in the same shape as `pit`. The readers here read `pit`
  only, so they show the regular season only (ADR-0094); the pool has no postseason.
  **The per-start mix** (#1915) is a third shard set, `public/data/pitch-arsenal-starts/{season}/{NN}.json`
  (`personId % 100`, a season store): `{ season, pit: { pitcherId: { gamePk: { code: n } } } }`, the
  pitches of each code he threw in each game, both batter sides summed, relievers too. Its own set because
  the buckets above are at their size ceiling. **The per-start mean mph** (#1933) is a sibling, `{NN}.mph.json`:
  `{ season, mph: { pitcherId: { gamePk: { code: tenths } } } }`, a code with no speed left out (own file: the
  mix shards are at their ceiling). `fetchPitchMphFor(personId, gamePk, code?, { seasonYear })` returns mph or null.
  `fetchPitchMixFor(personId, gamePk, { seasonYear })` returns one `{ code: n }` or null. A missing
  shard, season or game all read null. The 2026 store comes from `gen-pitch-arsenal` (`--clear-arsenal` re-walks it). Seasons before 2026 come from `gen-pitch-starts`, MLB only, with no database rows (ADR-0111); a season is in `seasons.json` only after `--verify` passes.
  The `pitch-command` buckets (`command/map.js`) have a `league.json` beside them (#2004): per rate, the
  `median` and sorted `rates` of MLB pitchers with 500+ regular-season pitches; `fetchCommandLeague({ seasonYear })`
  reads it, `commandRank(league, view, key)` gives `{ median, n, pct }` (`pct` null under the floor).
  The buckets have the same `post` key, and so do the
  `hitter-grid` buckets (`scout/hitterGrid.js`, ADR-0096) beside `bat`. A hitter-grid file
  with `xwoba: true` holds `xwobaBip`, and `hitterCounters` then gives `wobaSum`
  (ADR-0097); without it `wobaSum` is null. Completed-game aggregates → spoiler-free, no
  SealBox (same footing as `fouls.js`); MLB + AAA (`mlb`/`aaa` keys — AA and
  below carry no Hawk-Eye pitch tracking, so `pitchArsenalFor` just resolves
  to null there). `pitchArsenalFor(data, personId, isMlb, stand)` picks the level
  matching the game being staged, sorts most-thrown first, and gates on
  `MIN_ARSENAL_PITCHES` so a two-pitch cameo doesn't render a misleadingly
  confident-looking mix. The same season is split TWO ways, and the two CROSS:
  `arsenalTtoView` by how many times he had already faced that batter in the
  game, and `stand` (`'L'`/`'R'`, null for both) by the side the BATTER stood
  on — so "the third time through, to lefties" is one answer rather than two
  filters that cancel. Each split is its own denominator, which is the whole
  point of it. `arsenalSidesView` hands a card both sides already shaped like
  the unfiltered rows, and returns null when either side sits under the floor:
  one side is no split, the same rule a single look follows. `pitchFamily(code)` groups codes into
  fastball/breaking/offspeed/other for bar coloring
  (`tokens/colors.css`'s `--arsenal-*`). Surface: the opposing-starter card's
  wide-layout pitch-mix bar (removed with the old `TeamInfo.jsx` lineup page), filling
  the space the name/stats column leaves open on a wide screen.
  `similarPitchersFor(pool, personId)` is the SECOND surface — the
  player page's "Pitches like" card. It only flattens the file's per-level
  entries into a pool (same level as the subject, never both — MLB and AAA are
  different peer pools); the ranking itself is `src/lib/pitcherSimilarity.js`,
  pure and unit-tested. Runs at RUNTIME with no precompute: ~500 arms × ~4 pitch
  types is one pass over a file the page has already loaded, so a neighbour-table
  generator would buy nothing. Handedness does NOT enter the ranking — not as a
  filter, not as a distance term. It was a hard filter until August 2026 and was
  dropped deliberately (the claim is about the REPERTOIRE, not the platoon
  matchup), so a mirror-image lefty can top a righty's card and a pitcher with
  no `throws` on file is ranked like anyone else. Measured effect, before
  re-arguing it: closer neighbours for 327 of 538 MLB arms, by ~1 match point,
  and no change to coverage at all — see `pitcherSimilarity.js`. The file's
  `throws` is still exported and still carried on every returned row — it is
  what `SimilarPitchers.jsx` prints as the RHP/LHP line, now the only place the
  hand appears. Two floors guard against overclaiming —
  `MIN_SIMILARITY_PITCHES` to enter the pool, `MIN_MATCH` below which a pairing
  is dropped — so an unusual arsenal returns a SHORT list or none rather than
  filler. See `.scratch/player-profile-card/scope.md` §4.
- `spray.js` — one batter's season balls in play and where they landed (and,
  from schema version 2, at which park: `g` runs, decoded onto each ball as
  `venueId` and `season`, #1859), from
  `public/data/spray/{season}/{NN}.json` (`gen-spray.mjs`, nightly, buckets on
  `personId % 100`; the season `spray/seasons.json` names, ADR-0086; a sibling
  `NN.contact.json` holds the Contact card's columns, #1912, below). Completed-game season aggregates over games that were
  already DECIDED when the sweep touched them, so spoiler-free with no
  `SealBox` — same footing as `war.js`/`pitcher/arsenal.js` (ADR-0034). Worth
  stating out loud because the same COORDINATES are reveal-only in
  `hitchart.js`: one game's batted balls ARE that game's result, a season of
  them is not. The projection they share therefore lives in
  `src/lib/ballpark/hitProjection.js`, so this open surface never imports the
  reveal-only module.
  **Two numbers per split, not one.** `p` holds one fixed-length row per ball
  the park gave a landing point ( `[coordX, coordY, launchSpeed, result, hand,
  side, level, pitcherId]` — positional because a season is ~190,000 rows and
  eight spelled-out keys apiece quadruples the committed bytes); `o` holds the
  per-pitcher-hand TOTALS, swept independently. They differ by about one ball in
  two thousand, and home runs are among them, so a card that wants the season
  total reads `o`, not the plotted rows. `sprayView(data, personId)` assembles the card and returns
  null under `MIN_SPRAY_BIP`; `MIN_SPLIT_BIP` grays a chip too thin to read
  without hiding it. `directionOf` is pull / center / oppo for one ball, a fact about the
  BATTER (his side flips the sign). The stored
  `pitcherId` is read by nothing today; it rides so a pitcher-side spray card
  can share these shards instead of sweeping the season twice.
  **The contact store** (#1912) is `NN.contact.json` beside each shard, read only by
  `fetchSprayFor(id, { contact: true })` (the spray map never fetches it): per batter
  `{ n, c, g }`, where `c` is FLAT triples, `[launchAngle, totalDistance, xBA in thousandths, …]`,
  for the LAST `c.length / 3` of his `p` rows, and `g` is FLAT pairs `[count, gamePk, …]` over them
  (flat saves the brackets: 60 KB against 73 KB nested on the busiest bucket). A row swept before the
  store has no contact and comes first; `n` is the `p` length it was written against, and
  `withContact` aligns it as `k` only when `n` equals `p.length` and `g` covers the rows, so a
  mismatch reads as no contact columns, never shifted ones. `decodeSprayBalls` gives each ball
  `launchAngle`, `distance`, `xba` (0-1), `gamePk` and `barrel` (`isBarrel`, derived from exit
  velocity and angle; a fit of Savant's zone, not Savant's own count), all null when unknown.
  xBA comes from `public/data/xba-table/{season}.json` (`readXwobaTable(season, 'xba-table')`).
  **The postseason is a `post` map beside `bat`** (ADR-0103): same entry shape,
  MLB only, never blended. `sprayView` returns the regular card and adds
  `scoped.P` and `scoped.A` (Postseason, All) only for a batter with an October
  ball; the card floor is decided on `bat`. Surface: the
  player page's Analytics shelf, via `SprayMapSection.jsx` →
  `charts/SprayMap.jsx`. Out of the PWA precache by the inverted
  `globPatterns` default, with a `NetworkFirst` runtime rule in
  `vite.config.js` beside the vs-team-splits and rookies ones.
- `ovr/ovrData.js` — a player's OVR rating, from `public/data/ovr/{NN}.json`
  (`gen-ovr.mjs`, hand-run; bucketed on `personId % 100`, both player types in one shard,
  2.5 KB at most). `fetchOvr(personId, 'hitting' | 'pitching')` gives
  `{ ovr, bars, seasons }` or `null`. A minor leaguer's entry has `level` (a sportId) and no
  `bars`; a rated Top 100 player's entry has `pot`, and any other entry has none (a dash).
  `ovr`, `pot` and each bar are whole numbers from 20 to 99;
  `seasons` lists every season that fed the rating, newest first. A `null` means the player
  failed the minimum-data rule, so it is "no rating" and never a low one. Read through
  `staticJsonBy`. Degrades to `null` before the shard exists. Spoiler-free: a season
  rating built from quality-of-contact percentiles and fielding runs, on open surfaces
  (ADR-0034). No SealBox. No UI reads it yet (#1703). The pure steps before it are
  `ovr/rating.js`, `ovr/career.js`, `ovr/minor.js` (a minor leaguer's rating and the
  minor-league half of the blend) and `ovr/pot.js`; the prior-season input is `public/data/savant-history/` (its reader, `ovr/savantHistory.js`, was deleted in #2845).
- `ovr/ovrData.js` `fetchOvrHistory(personId, 'hitting' | 'pitching')` and `ovr/history.js`
  — a player's rating history, from `public/data/ovr-history/{NN}.json` (`gen-ovr.mjs`,
  same `personId % 100` shard key as `ovr/`). `fetchOvrHistory` gives
  `[{ date, ovr, bars, seeded }]`, oldest first, or `[]`. `seeded` is true for a
  prospect-trend percentile, which is not a rating. `changeSince(snapshots, days = 7)`
  gives `{ delta, from, to }` or `null` (fewer than two rows, no row `days` or more older
  than the newest, or a seeded end against a real one). `seasonSeries(snapshots, year)`
  gives one year in date order. Pure and spoiler-free, no SealBox (ADR-0034). No UI reads
  it yet (#1703).
- `savantPercentiles.js` — season Statcast percentile ranks, from
  `public/data/savant-percentiles.json` (`gen-savant-percentiles.mjs`, nightly).
  MLB only; completed-game season aggregates, so spoiler-free with no `SealBox`
  (same footing as `war.js`). Savant computes the percentiles AND its own
  qualification floor, and PRE-FLIPS them so a higher percentile is always the
  good direction even where a low raw number is the good one (xERA, BB%, chase).
  Two maps per group: `savantPercentilesFor` (the ranks) and `savantRawFor` (the
  RAW season rates behind them — a SEPARATE Savant leaderboard, because the
  percentile board carries no raw values at all, every column already a rank).
  `BATTER_METRICS`/`PITCHER_METRICS` hold display order, labels, plain-language
  definitions, per-metric raw formatting and the `lowerIsBetter` flag;
  `percentileRows` joins the two maps into the row list. That pre-flip is what
  lets every metric, in its own unit, share ONE 0–100 axis where farther right
  is always better. Surface: the player page's percentile module
  (`screens/player/next/modules/percentile/`) and the similar-hitters module
  (`lib/hitterSimilarity.js`). The old strip (`PercentileStrip.jsx`,
  `StatcastPercentiles.jsx`, `lib/percentileStrip.js`) was deleted as unused (ADR-0040, which records why the five-spoke radar it replaced could show only
  five of the metrics and drew a different shape for the same numbers depending
  on the order the spokes were listed in).
  `similarHittersFor(data, personId)` is the THIRD surface — the hitter page's
  "Hits like" card, the batter counterpart of `pitcher/arsenal.js`'s
  `similarPitchersFor`: it flattens the `bat` percentile map into a pool and
  ranks it with `src/lib/hitterSimilarity.js` (pure, unit-tested, calibration
  constants documented against the real file's measured distance
  distributions). Skill space only (ev/hardHit/brl/chase/sprintSpeed —
  deliberately NOT xwoba, which would double-count contact quality), no
  handedness filter (nothing here inverts with batting side — and since
  August 2026 the pitching side has none either), and the file carries no
  names — `SimilarHitters.jsx` resolves its
  three rows' names/clubs itself with one batched
  `people?personIds=…&hydrate=currentTeam` call.
- `hitterForm.js` — the PLAYER page's batter Form trend: `inOrder` (a game log, oldest
  first) and `rollingSeries(log, w)` (the OPS of every w-game stretch, plus the best and worst).
  Current-day only (the card skips under a spoiler `asOf`), and NOT `src/api/recentForm.js`,
  which is the TEAM page's unrelated Last-10 roster projection.
- `workload.js` — rolling pitcher workload, from `public/data/workload.json`
  (`gen-workload.mjs`). Spoiler-free (completed appearances only). The reader
  owns the math, all relative to a caller-supplied `asOfDate`: `workloadFor`
  (1/3/10-appearance buckets, days spanned, consecutive-day pattern) and
  `availabilityFor` (rule-based fresh/limited/down with human-readable
  reasons — ESPN-published thresholds). `apps` takes every game type (`R,F,D,L,W`), so October relief
  work counts toward rest days and the board; `season`, `role` and the baseline
  floors stay regular-season only, so a postseason cameo cannot re-class a
  pitcher or move a league mean. Surfaces: the lineup page's `BullpenCard` (gated to
  slate-current games — the file describes "now"), the player page's
  `PitcherWorkloadCard`, and the laboring baseline for `pitcher/health.js`.
- `rotation/projectedStarters.js` + `rotation/liveStarters.js` — a LIKELY starter
  when no probable pitcher is announced (ADR-0089). Spoiler-free. The file is
  up to a day old (and was regular-season only before 2026-10-05), so `workload.json` only NAMES the
  candidates (`rotationCandidateIds`); `projectFromLiveLogs` reads each one's game
  log with every game type and `projectStarters` applies the rest rule. A failed
  read drops that pitcher and never falls back to the file's own `apps`. Surface:
  the Starting pitcher card (`ProjectedStarters.jsx`). MLB only.
- `pitcher/health.js` — IN-GAME pitching health, ADR-0009 footing like
  `pitcher/lines.js` (gated by `revealedThrough`, never SealBox-wrapped):
  `laboringFor` (tonight's pitches/inning vs. his own season norm from
  workload.json — deliberately raw volume, not situation-weighted; see
  `.scratch/metric-engines/pitching-health.md` for the research trail) and
  `computeVeloDecay` (fastball-family velo, first-two-innings anchor vs.
  latest revealed inning, within one pitch type; null at untracked MiLB
  parks). Folded into Margin Notes (`pitcher/callouts.js`'s `buildMarginNotes`,
  see below and `docs/callouts.md`), not rendered directly.
- `score/season.js` — the MLB Team Page's Season Surprise Score, from
  `public/data/season-score.json`. The nightly generator stores snapshots by
  season, team, and completed date rather than one mutable current row;
  the reader selects the latest snapshot at or before the Team Page's
  standings cutoff (`latestAtOrBefore`). The static reader degrades to no badge before the first
  generated file exists. See `docs/season-score.md` and ADR-0018.
- `score/team.js` + `score/seasonGrade.js` — dated Quality/Current Form readers
  and the Team Page's headroom-aware Season Grade. Grade combines Quality with
  the same-cutoff Season Surprise snapshot; both drivers remain visible and a
  club enters the league Grade pool only when both exist. See
  `docs/season-grade.md` and ADR-0020.
- `comebackWins.js` — the Team Page's "Comeback wins" card, from
  `public/data/comeback-wins.json` (`gen-comeback-wins.mjs`). Per-team,
  per-season comeback WINS (`sub10/20/30`) over ATTEMPTS (`att10/20/30`, times
  the club fell that low win or lose) after its win prob dropped below 10/20/30%
  (both nested). `comebackRatesFor(data, teamId, season)` is what the card uses:
  per threshold the club's `wins`/`att`/`rate` (`sub/att`) plus the pooled MLB
  baseline `leagueRate` (`Σsub/Σatt`) and a count-based `rank`/`of`/`tied` (raw
  win count, sample-size-proof — a rate rank would let a 1-of-1 club top it).
  The postseason is a
  separate `seasons[y].post.byTeamId`; `comebackPostFor` reads it as raw `wins`/`att`
  counts (no rate, no baseline) and `comebackRatesFor` returns it as `post` (null
  for a club that missed October); the card shows it under the rails. Spoiler-free (a
  Final-games aggregate, same footing as WAR) — no `SealBox`; the card renders
  only when the club has at least one comeback win.
- `attendance.js` — the Ballpark card's attendance stats, from
  `public/data/attendance.json` (`gen-attendance.mjs`). Per-team, per-season
  HOME-game attendance: `games`/`total`/`avg`/`high`/`low`, plus the
  capacity-derived `sellouts`/`capGames`/`seats`/`seated` (an away game folds
  in nothing — attendance is a fact about the HOME club's own park).
  `attendanceRatesFor(data, teamId, season)` is what the card uses: the club's
  own figures plus THREE ranks among every club with a row this season —
  `rank`/`of`/`tied` by average, `totalRank`/`totalOf`/`totalTied` by season
  total, and `fillRank`/`fillOf`/`fillTied` by fill rate (`seated`/`seats`,
  one decimal, never clamped at 100 — capacity is a listed figure, not a
  turnstile cap). Ties share the best rank; the fill pool holds only the clubs
  whose park has a listed capacity, so its `of` can be smaller. The sellout
  count is the one figure the GENERATOR derives (it needs the per-game gates);
  it ships the threshold it counted at, which the reader passes through as
  `selloutPct`. The raw row is `data.seasons[y].byTeamId[teamId]`. MLB only — the generator
  is. Spoiler-free (a Final-games aggregate, same footing as WAR) — no
  `SealBox`; the Facts rows render only when the club has one. A separate
  `seasons[y].postseason.byTeamId` block (gameType F,D,L,W, same row shape) is
  read straight off the file; it never feeds the season row or a rank (#1439).
- `around-the-game/gate.js` — the reader behind BOTH broadcast report boards that
  `gen-gate.mjs` feeds: `/attendance` (The Gate) and `/pace-of-play` (The Clock).
  The file holds each club's own totals and nothing about the other 29;
  everything comparative is derived here. `roadBoard(data, season)` ranks visiting
  clubs by their road crowds against each host's own weekend or weekday average
  (`lift`, a signed percent), so park size and Saturday luck drop out. `gateBoard(data, season, sortBy)`
  ranks the home gate, joining the club's park to
  `lib/ballpark/ballparkData.js`'s capacity table for a **fill rate** — the
  headline column, because a raw average mostly measures how many seats a club
  built. A park not in that table yields a null fill and still ranks on every
  other column. Fill rates over 100% are printed as they are: capacity is a
  listed figure, not a turnstile cap. `postseasonGate(data, season)` returns the
  separate `postseason` block (gate only, home club; never mixed into the
  season figures); pace of play stays regular season on purpose (#1439).
  `postseasonBoard(data, season)` shapes that block for the page: games, through date,
  league line, and one row per October club ranked only against the other October
  clubs. `AttendancePage` draws it as a "Postseason" section and only when it is
  non-null. The Ballpark card (`attendance.js`) stays regular season.
  `paceBoard(data, season, sortBy)` is the
  same shape over game length, plus the three-hour/three-and-a-half-hour
  counts and the delay totals. `asClock` renders minutes the way baseball says
  them. Spoiler-free — a crowd count and a clock reading carry no result.
- `around-the-game/doubleheaders.js` — the reader behind `/doubleheaders`, over
  `gen-doubleheaders.mjs`'s pair rows. The file is one row per
  doubleheader and carries NO per-club totals, because the page's year slider
  changes all of them: `buildBoard(data, { from, to, sortBy })` folds both sides
  of every pair inside the span into per-club rows (games W-L, sweeps, swept-by,
  splits, per-season lines, per-opponent counts) and ranks them, ties sharing the
  best rank. `topOpponents` returns EVERY club tied at the top of the most-met
  count rather than picking one — at a short span a tie is the common case.
  `boardHighlights` reads the slabs off the built board so a slab cannot disagree
  with the row under it. Each season also keeps its DAYS (`days`: opponent, home
  or away, the two results), which is what the year drawer draws its marks and
  its "@ / vs" list from; the season's sweep counts are derived from that list
  rather than tallied beside it, so the marks and the count cannot disagree. Spoiler-free: season aggregates over Final games, and
  the file holds no per-game runs to leak.
- `around-the-game/runDifferential.js` — the reader behind `/run-differential`,
  over `gen-run-differential.mjs`'s club-season rows. The file carries no era
  totals, because the page's threshold control changes all of them:
  `buildReport(data, threshold)` cuts the rows on the raw margin, sorts them
  widest first (the board's own caption claims that order, so the code that
  makes the claim keeps it), classifies each one, and folds the per-era table.
  AN ERA IS A BRACKET DEPTH, not a date range — grouping by decade would file
  1994, which held no postseason, beside 1993, which had two rounds — and
  `seasonSpan` writes each group's years back as the ranges they actually
  occupy, so the Division Series era prints "1981, 1995–2011", gap and all.
  `outcomeOf` keeps apart the three states that look identical in a blank cell:
  a year that held no postseason, the season still being played, and a club a
  postseason actually excluded; the first two are read off the season's `held`
  and `complete` flags, never off the row. A ring is read off the World Series
  row rather than the last round played, and a first-round exit is "one series,
  then home" rather than any round by name, so a 1980 Championship Series exit
  and a 1997 Division Series exit count as the same thing. `rate` returns null
  rather than 0% when there is no settled sample, which is what keeps the season
  being played from printing a 0% championship rate. Spoiler-free by SCOPE: a
  standalone history report outside the scoring flow (ADR-0034), and the file's
  per-series lines only ever come from a bracket that is over.
- `around-the-game/farmSystem.js` — THE FARM INDEX, from `public/data/farm-system.json`
  (`gen-farm-system.mjs`). Three pillars over thirty organisations: an
  exponential value curve on prospect rank (60%), level-weighted affiliate
  winning (25%), and value-weighted youth (15%), each min-max scaled across the
  league before the weights apply. `farmBoard(data, weights)` takes the
  weighting as an ARGUMENT rather than a constant, which is what lets the page
  offer presets and show the order changing; `correlate(board)` measures the
  talent/winning relationship live, next to the published R² ≈ 0.11 that set
  the winning weight. Every constant is argued in `docs/farm-index.md`.
  Spoiler-free (ADR-0034: a stat line is not a score).
- `around-the-game/bullpen.js` — `/bullpen-availability` (The Pen). Adds no data and invents no
  rules: it runs `workload.js`'s own availability thresholds across all thirty
  clubs instead of the two in one game, and ranks on the SHARE of each staff
  that is likely down rather than the count. Starters are excluded outright.
  Inherits `workload.js`'s spoiler class unchanged.
- `around-the-game/runValue.js` — `/run-value`, the season run value board, plus
  the player page's Run value card and the team hub's club card, from
  `public/data/run-value.json` (`gen-run-value.mjs`, nightly). MLB only —
  Baseball Savant runs no minor-league board, so an affiliate's card does not
  render. Season aggregates over completed games, so spoiler-free with no
  `SealBox` (same footing as `war.js` and `savantPercentiles.js`). The FILE
  ships four numbers per player; `total`, `board`, `componentBoard`,
  `playerRunValue`, `clubRunValue` and `clubBoard` are all derived here, the
  same split `gate.js` keeps with its generator. Four things the module knows
  that a reader of the JSON alone would not. **The total is summed from the
  stored tenths and only then rounded**, so it can differ by one from the whole
  runs the same row prints — the published board this reconstructs has the same
  property (its leader's `+36 +24 +5 +0` totals `+66`, not `65`), and
  `test/run-value.test.js` pins it. **The role split is drawn on the numbers,
  not on a position code**: a pitcher is a player whose mound work is the larger
  half of what he did, so a reliever who took an at-bat is still a pitcher, a
  position player who mopped up an inning is not, and a two-way season lands
  wherever its own figures put it. **Ranks read the tenths, not the printed
  runs**, so two rows both showing `+36` are 7th and 8th rather than both 7th.
  And the `MIN_ABS_RUNS` floor applies to the main board only — a bat a run from
  average overall can still lead the league with the glove, which is what the
  four single-skill boards are for.
- `around-the-game/absSeries.js` — the ABS card on a postseason series page (#1769), from
  `public/data/abs/{season}/abs-challenges-post-games.json` (`gen-abs-challenges.mjs`, one entry per
  postseason game, roles added per player). `fetchAbsSeriesGames(seasonYear)` is strict, so an old
  series reads no file. `seriesAbsRows(file, { gamePks, clubIds, cutoff })` cuts it to the series' own
  games, drops a game dated on or after the cutoff, and sorts by win %, then challenges, then name.
  No minimum-sample floor, by design. `fmtWinPct` prints `.750`. Spoiler-free: a ball-strike
  record, counted only for games Final before the cutoff (ADR-0034, ADR-0087).
- `around-the-game/absChallenges.js` — `/abs-challenges`, the season board for
  the ABS Challenge System, from `public/data/abs/{season}/abs-challenges.json`
  (the season `abs/seasons.json` names, ADR-0086)
  (`gen-abs-challenges.mjs`). `fetchAbsChallenges({ seasonYear, scope })` takes
  `scope` 'reg' (the default), 'post' or 'all', one file each
  (`abs-challenges-post.json`, `abs-challenges-all.json`); every file carries
  `postGames` per level, and the page offers Postseason only for a level whose
  count is above 0 (#1514). `fetchRoundShort(gamePk)` (`src/api/game/fetch.js`) reads one schedule row for
  the "ALDS • G1" under the biggest postseason overturn (MLB only).
  MLB and Triple-A are separate levels on the page,
  never blended: two different leagues of hitters, catchers and umpires, and
  Triple-A has years of the rule MLB is in its first season of. The FILE ships
  each club's, umpire's and player's own totals; ranking, and the
  minimum-sample floors (`MIN_PLAYER_CHALLENGES`, `MIN_UMPIRE_GAMES`), are
  derived here — the same split `gate.js` keeps with its generator. Two things
  the module knows that a reader of the JSON alone would not. A club with no
  challenges still holds a board row, because its games denominator comes off
  the swept-games ledger rather than off the challenge rows. And role and call
  type are ONE fact, not two: a batter may only challenge a called strike, a
  catcher or a pitcher only a called ball (`ROLE_CALL`), so the page prints one
  table — `callSplitAnomalies` exists to surface the day that stops holding
  rather than to assert it silently. Spoiler-free: a challenge is a ball-strike
  judgment, not a run.
  THE GENERATOR WRITES A SECOND FILE THIS MODULE DOES NOT READ, and
  `around-the-game/absExposure.js` below is what reads it:
  `public/data/abs/{season}/abs-exposure.json`, one row per player-season per level carrying how
  much baseball he saw (pitches, plate appearances, innings caught, starts
  behind the plate), his challenges split by the job he was doing, and the
  rates those make. It is separate because the report page shows none of it and
  the file is twice the size of the one the page fetches — folded in, every
  visitor downloaded 895 KB instead of 206 KB. A board that comes to need the
  rates adds its own `staticJson` reader here, which is what #1066 did. Two
  things it knows that `byPlayer` cannot:
  it holds the men who NEVER challenged, who leave no challenge row at all and
  are the finding the list exists for, and its two rates are NOT the same kind
  of number — `per1000Pitches` is a real count of pitches a batter stood in
  against, `per9Caught` a stand-in, because nothing in statsapi counts pitches
  RECEIVED. They are named apart so no surface can sort them into one list.
  Why it is a second file rather than a key in the first: ADR-0076.
  ONE ROW PER PLAYER-SEASON, FOLDED ACROSS CLUBS, which is right for a floor —
  a man traded in July clears 200 plate appearances on his season, not on
  either half of it — and is why `team_id`, which the sweep's own rows carry,
  does not survive into the file. The team-hub card needs it back;
  `docs/abs-challenges.md` §6 records what that would cost.
- `around-the-game/absExposure.js` — the DENOMINATOR reader behind
  /abs-challenges's "How often is normal": how often a man is even exposed to a
  call he could argue. It ships the two league baselines (one challenge every
  40 plate appearances, one every 8 innings caught) and — the point of the
  section — the DISTRIBUTION behind them, because the mean describes almost
  nobody: among the MLB hitters clearing 200 plate appearances the rate runs
  2.13 to 12.11 per thousand pitches, six of them never challenged all season,
  and one man called for 32 in 1,085. Three things it knows that a reader of
  the JSON alone would not. The league figure covers EVERY man while the
  histogram's floors cover only the qualifiers — different populations on
  purpose, since a floor applied to the league rate would report the habits of
  regulars as everyone's. A batter has TWO denominators (plate appearances for
  "one every N", pitches seen for the rate) and reading the second off the
  first gives an answer four times too big that still looks like a rate. And
  `binPosition` places a chart's median and mean rules from their VALUES
  through the same bin edges the labels are written from, because a mark placed
  by a counted index drifts from its own label the first time the data moves.
  The written report is `docs/abs-challenges.md`. Spoiler-free: plate
  appearances, pitches seen and innings caught over completed games.
  IT READS A SECOND FILE TOO: `public/data/abs/{season}/abs-exposure-clubs-{level}.json`,
  the same sweep cut by `team_id` instead of folded across clubs, behind the
  team page's challenge card (`challengeCard` in `absClubCard.js`, below). 93 KB for MLB and 128 KB for
  Triple-A against the folded list's 418, fetched by one club's team page and
  by nothing else, because the fold that makes a 200-plate-appearance floor
  correct on a SEASON is the same fold that drops the club a traded man played
  for. It ships counts and denominators and no rates: the card divides with
  its own `JOBS` table in `absClubCard.js`, whose floors are the league board's
  `MIN_PLATE_APPEARANCES` and `MIN_CATCHER_INNINGS`. ONE FILE PER LEVEL, read through `staticJsonBy`
  and memoized per level, so a major-league club's page never carries Triple-A's
  rows; `exposureClubLevelFor` turns the hub's sportId into the level, and null
  below Triple-A means no fetch and no card. Two things it knows that the folded
  file cannot: which club a traded man's pitches belong to, and — by holding
  every club's rows — the league line the card draws its dots against, without
  fetching the 418 KB list to get it.
- `around-the-game/absClubCard.js` — the pure model behind the team page's ABS
  Challenges card, read off that same per-club file (`challengeCard`). Per job
  (hitters, catchers) it returns every roster man with his share of the calls he
  could have challenged, his wins and his review marks, the club's figures and
  rank (rate and success), the league's, and the average qualified player the
  card draws as the MLB logo. The share is over `strikesSeen` for a hitter and
  `ballsReceived` for a catcher, counted by the umpire's original call (an
  overturned strike is still a strike seen); until the generator's
  `--backfill-calls` has run, it falls back to all pitches (hitters) and innings
  caught per nine (catchers). Shares are CUT at their place, never rounded
  (`cutPercent`). A file without `wonBatter` / `wonCatcher` gives no Success
  view. `resultsStrip` shapes the marks the hover card draws. Spoiler-free:
  season totals, no game named.
- `around-the-game/clubs.js` — the one club-identity lookup those boards share,
  off the static `teams.json`. `clubShort` (Padres) is what a board ROW uses
  and `clubName` (San Diego Padres) what prose uses; the full name in a row
  makes the club column wide enough on a phone to push every number off the
  right edge. `loadClubs([1, 11])` reaches past MLB for the one board that
  needs it (ABS Challenges, above); club ids never collide across levels, so
  one Map holds them all.
- `teamRecords.js` — the Numbers tab's situational **Records** card, from
  `public/data/team-records/{season}/{teamId}.json` (`gen-team-records.mjs`),
  MLB and all four full-season MiLB levels. The file is a compact ROW PER GAME,
  not finished records; `teamRecordsFor(data, { cutoff, half, month })` does the
  tallying, and that is the point rather than an implementation detail. Three
  things follow. A dated (`?d=`) page passes the same day-before `cutoff` its
  standings use, so the records cannot look further ahead than the rest of the
  tab — a precomputed season total could not do that without a date-keyed
  snapshot per club per day. `half` (`'all' | 'pre' | 'post'`, `HALVES`)
  answers the pre/post-All-Star lever off the same rows, with no second dataset;
  `data.allStarDate` absent (an early-season file) makes the lever a no-op and
  the card hides it. And `month` (1-12, or null) scopes every row to one
  calendar month by filtering the same `games` array before the fold, so it
  costs no per-row logic at all; `monthsPlayed(data, { cutoff })` is the menu a
  selector offers, so a control can never name a month with no games behind it.
  The three levers compose — August, post-break, before a cutoff, is one filter.
  `ledgerIsComplete(data, schedule, cutoff)` (`src/screens/team/data/shared.js`,
  beside its one caller) gates the card: a ledger more than
  one game in ten short of the club's decided schedule (the Rookie DSL files hold
  about a fifth of a season) is not shown at all (#1363).
  `lastOccurrence(data, predicate, { cutoff })` is the one query here that
  answers a DATE rather than a rate: the newest game matching a row's own
  predicate, as `{ date, opp, result }`. `opp` is a team ID — the shard carries
  league and division names but no club names — so a surface prints the
  opponent only if it already holds a club list (`/situational-records` does;
  the card does not). Rows in the `Scoring by inning` group carry it as `last`,
  computed over the SAME filtered games the row was counted over, so the record
  and the date beside it can never disagree about which games they mean.
  `RECORD_GROUPS` is the declared table — each row a label and a PREDICATE over
  one game. A predicate returning false EXCLUDES that game from the row rather
  than scoring it a loss, so a row nobody has a game for is dropped instead of
  printing `0-0`, and a thin MiLB feed thins a row instead of voiding the table.
  Every shipped row omits its falsy keys, so each predicate coalesces: absent
  `h` is an away game, absent `n` a day game, absent `oh` a starting hand the
  generator could not resolve (counted in neither the RHS nor the LHS row).
  The two starter-out totals are the exception and are written even at zero,
  because a first pitcher who recorded no out is a real answer while an absent
  key has to keep meaning "no pitching line at all".
  The **opener rows do not read a length at all.** `sk` and `ok` carry the
  generator's own verdict on each side's first pitcher — 1 an opener, 2 a
  starter who exited early, absent for an ordinary outing or a role it could
  not resolve — inferred from that pitcher's share of starts in his season at
  that level, because no statsapi field separates a planned opener from a short
  start (`docs/scripts/generators.md` has the measurement). Four rows read
  those two digits, so the club and opponent forms can never disagree about a
  game, and a game with no verdict enters none of them — the general
  `starter-under-6` row still holds it.
  `longestStreaks` / `sweepCounts` / `daysAtPlace` are the season COUNTS, exported
  separately because they are single numbers rather than records; a sweep needs
  every game of its series inside the filter, so a set straddling the break
  belongs to neither half. Spoiler-free (a Final-games ledger, same footing as
  `comebackWins.js` and the team-score aggregates) — no `SealBox`, and the
  nightly cron writes the file before the day's games. Degrades to null with no
  file, and the card hides.
- `schedule/shape.js` — the Numbers tab's **Last Time** card, from
  `public/data/schedule-shape/{teamId}.json` (`gen-schedule-shape.mjs`), MLB
  only. Where `teamRecords.js` above answers a RATE over one season, this
  answers a DROUGHT over twelve: not how often, but how long since, counted in
  CHANCES rather than days — "the last time they won game 1 of a road trip was
  July 3rd". The shipped row is a 4-element ARRAY (`[mmdd, opponentId, site,
  result]`), not an object, because a club's decade is ~1,900 rows and the
  object form spends over half its bytes re-printing four key names; the reader
  carries its own copy of the site/result tables, since a browser module cannot
  import a `scripts/` one, and `test/schedule-shape.test.js` is what keeps the
  two from drifting. `ledgerOf(data, { cutoff })` decodes and tags every row
  with its place in three segments (series, homestand, road trip), cut PER
  SEASON and with the cutoff applied BEFORE segmentation — so a dated page sees
  the trip in progress on its own date, not a finished trip with its tail
  hidden. `SLOTS` is the declared table of recurring positions, each with an
  `every` (how often a full season presents it, measured not guessed);
  `droughtFor(ledger, slot, { opponentId })` returns `{ chances, wins, losses,
  perSeason, lastWin, sinceWin, streakFrom }`, and narrowing by opponent is what
  turns "game 1 of a road series" into "game 1 of a series in Chicago".
  **`isNotable` is the load-bearing part and no caller may skip it**: 45% of
  club-park pairs have fewer than six series openers on record, so an ungated
  "since" prints schedule RARITY — nine chances in eleven years reads as a
  decade of futility — far more often than it prints a drought. It requires four
  chances (scaled by the rate in the drought's OWN scope, which is ~2.7 a season
  for one park versus 26 league-wide) inside three years. `droughtsFor(data,
  { cutoff })` is the whole card in one call, worst first. Cutoff-gated, same
  class and argument as `teamRecords.js`. Degrades to null with no file (every
  MiLB club), and the card hides. Catalog and calibration:
  `docs/schedule-shape.md`.
- `postseason/archive/records.js` — the MLB postseason's ledger
  (`public/data/postseason-records/{season}.json`, `gen-postseason-records.mjs`)
  handed to the same two modules above, for the `/postseason-records` page.
  `fetchPostseasonEntries(season, seasons)` returns the `{ team, data }`
  entries `buildRankingIndex` takes, one season or every season merged per
  club (`ALL_SEASONS`); `resolveSeason` reads the `?season=` param against the
  seasons on file; `teamRankRows(index, teamId)` is the by-team view, one
  club's every split with its rank among the clubs that played it;
  `gameRowsFor(entry, metricId, { cutoff })` is the list of games behind one
  club's figure in one split, newest first, with each box-score address built
  from that season's own abbreviations (the game-lines sheet,
  `components/boxlines/GameLinesDoor.jsx`); `combinedEntry(entries)`,
  `combinedGroups` and `gameRowsForAll` are the same for ALL TEAMS, every
  club's games as one ledger of club-games (the team view with its club filter
  removed); `combinedGroups` drops `SHARED_SPLITS`, the splits both clubs
  always meet together, which would all read .500. Each entry's
  `data.postseason` flag is the switch `teamRecordsFor` and `buildRankingIndex`
  read: no by-month table, no season counts, and a "vs. own league / other
  league" row off each game's `il` flag. Cutoff-gated, same class and argument
  as `teamRecords.js`.
- `situationalRecordRankings.js` — the same ledgers, PIVOTED: one split, every club at
  one level, ranked — the standalone `/situational-records` page
  (`screens/SituationalRecordsPage.jsx`), which every row of the Records card links
  into. `fetchLevelTeamRecords(sportId, season)` pulls that level's thirty
  shards (`teams-static.js` supplies the club list; `staticJsonBy` memoizes each
  one, so paging between splits, halves and levels re-downloads nothing);
  `buildRankingIndex(entries, { cutoff, half, month })` calls `teamRecordsFor` per club
  and inverts the result into a metric-keyed table; `rankMetric` sorts one of
  them. It derives NOTHING new — a changed predicate in `RECORD_GROUPS` changes
  the card and this page together, which is why the row `id`s there are stable
  strings rather than slugs of the labels (a URL names them).
  **Order is not always highest-first.** A W-L split ranks by win percentage,
  best at the top. A season count ranks by whichever end `COUNT_METRICS` calls
  good: `better: 'low'` opens ASCENDING (fewest losses after leading leads that
  column), `'neutral'` (days in 2nd through 4th) is ordered but carries no
  best/worst framing at all. A club that has never been in the split keeps its
  row, unranked, below the ranked ones — and is excluded from the field size, so
  "of 30" never counts clubs that could not be ranked. The cost is stated in the
  module header: ~99 KB over the wire per level, which is why this is a page a
  reader opts into rather than a card. Spoiler-free, same footing as
  `teamRecords.js`.
- `teamrecords/ranks.js` — a club's rank among its level for one situational
  split, from the `ranks` block in the same `team-records` shard (written by
  `gen-team-records.mjs` with `buildRankingIndex`/`rankMetric`, so it matches
  `situationalRecordRankings.js`). `rankOf(data, metricId, { half, month,
  cutoff })` returns `{ rank, of }` (`of` is the level's club count) or null:
  no shard, no ranks, unknown metric or scope, or any `cutoff` (ranks are
  not dated). Never throws. Cutoff-gated; no UI importer yet.
- `postseason/odds.js` — MLB postseason odds (overall / division / bye
  probability + projected wins) from `public/data/postseason-odds.json`, the
  Team hub's odds pill. DATE-KEYED, exactly like `score/season.js` and
  `score/team.js`: `postseasonOddsFor(data, teamId, season, cutoff)` picks the
  latest snapshot at or before the page's as-of cutoff, so a dated Team Page
  never renders odds computed with knowledge of games past that date. That
  select-the-latest-eligible-snapshot shape is also how the file rots INVISIBLY
  when its generator stops running — the reader answers with the newest thing
  on disk and has no way to know it is three weeks old. `gen-postseason-odds.mjs`
  was off the nightly cron until 2026-08-09 for exactly that reason; if this
  card ever looks wrong, check the workflow before the math.
- `leaguePennants.js` — a club's league pennants, from `public/data/league-pennants.json`
  (hand-run `gen-league-pennants.mjs`). `pennantsFor(teamId)` returns the rows newest first,
  each with the club's name, label and abbreviation of that season. It starts in 1903, so
  the early pennants are not in it. The team page's About band draws them (`PennantWall`).
  A club with none, a MiLB id, or a missing file reads `[]`. `pennantFile()` returns the whole file; the player page's Team history matches a player's seasons against it.
- `streaks/clubStretch.js` — a club's best 162 and 154 games in a row by one player, from
  `public/data/club-stretch/{teamId}.json` (hand-run `scripts/franchise/gen-club-stretch.mjs`).
  `clubStretch(teamId)` returns `{ through, firstSeason, boards }`; `boards[162|154][hr|h|rbi|sb|avg|ops]`
  is a top-twenty list of `{ id, name, team, first, last, value }` (`team` is the club's name of the time,
  `value` printed). `clubStretch('mlb')` reads `mlb.json`, the same boards across MLB (issue 3133): a run
  goes on through a trade and `team` lists every club in it. `clubStretch(teamId, 'pitching')` reads `public/data/club-stretch-pitching/{teamId}.json`
  (`--group pitching`): `boards[32|65][era|whip|k|kbb]`, 32 starts or 65 relief outings, no innings floor.
  Read by `/club-stretch` (`screens/stretch/ClubStretchPage.jsx`).
- `history/franchiseLeaders.js` — a club's all-time leaders, from
  `public/data/franchise-leaders/{teamId}.json` (hand-run `scripts/franchise/gen-franchise-leaders.mjs`,
  #2596). `franchiseLeaders(teamId)` returns `{ through, career, season }`: 26 categories (15 hitting,
  11 pitching), each a list of `{ rank, id, name, value }` (single-season rows add `season`), the
  feed's top ten with ties kept. `value` is the feed's own string. Keys are the feed's category
  names, except the pitcher's strikeouts, `pitchingStrikeouts`. Regular season only. Keyed by the
  current team id, so 158 holds the 1969 Pilots. Rate stats are the feed's qualified lists. MLB only;
  a MiLB id reads empty. No screen reads it yet.
- `history/franchiseSeasons.js` — a club's names, leagues and ballparks by season, from
  `public/data/franchise-history/{teamId}.json` (hand-run
  `gen-franchise-history.mjs`). `franchiseFor(teamId)` returns the spans and the park lines (`parkHistory`, grouped by venue id)
  that the Overview's `FranchiseHistory` module draws under the Ballpark card.
  The data starts in 1901, so a park's first season is the first IN THIS DATA,
  never its opening year. A MiLB id has no file and reads empty. Each span's `venueNamesFrom` holds the
  first season of each of `venueNames` (#2959), and `venueNameRuns` holds every run of each name in
  order, `[{ name, from, to }]`, so a name that came back gets a new run (#3089). The Parks card dates
  every former stint from the runs; a file without them falls back to `venueNamesFrom`.
  `temporaryParksFor(teamId)` reads `public/data/temporary-parks.json`, hand-curated (#2959): a club's
  temporary or part-season home parks the season feed misses (the Blue Jays in Buffalo and Dunedin, the
  Expos in San Juan), each `{ venueId, name, seasons, note, source, checked }`. `test/temporary-parks.test.js`
  fails an entry with no https source or checked date. Edit the file by hand; there is no generator. A club
  with none, or a missing file, reads `[]`.
- `history/franchiseLedger.js` — a club's season ledger, from `public/data/franchise-ledger/{teamId}.json`
  (hand-run `gen-franchise-ledger.mjs`, #2595). `franchiseLedger(teamId)` returns `{ through, rows }`,
  oldest first. A row: `season`, `name`, `league` (the franchise-history span's), `w`, `l`, `gb`,
  `divisionRank` (null before 1969), `leagueRank`, `rs`, `ra`, `managers` (`{ id, name, w?, l? }`;
  empty before 1969, and a shared season's carry no w/l), `postseason` (`{ round, won }` or null:
  the highest round the club reached) and `note` ("split season" 1981, "strike" 1994, "60-game
  season" 2020). Keyed by the current team id. MLB only; a MiLB id reads empty. No screen reads it yet.
- `history/franchiseSummary.js` — a club's franchise summary (#2600), no file of its own: derived from
  `franchiseLedger` and `pennantsFor`. `franchiseSummary(teamId)` returns `{ teamId, through, names:
  [{ name, from, to }], seasons: { from, to, count }, record: { w, l }, postseasons: [season], titles:
  [season], pennants, winningestManager: { id, name, w, l, seasons } | null, managersFrom }`. The
  record and counts stop at the ledger's `through`; `pennants` is `pennantsFor` as is, so it can hold
  the current season. Winningest manager: most wins summed over the seasons a manager had alone
  (a shared season counts only once `manager-transitions-seed.json` splits it), ties to fewer
  losses; `managersFrom` is the first season with manager data (1969), so the screen says "since".
  158 reads Craig Counsell 707-625, as B-R does. No screen reads it yet.
- `history/playedForBoth.js` — everyone who appeared in an MLB game for each of two clubs, from
  `public/data/played-for-both/{a}-{b}.json` (hand-run `gen-played-for-both.mjs`, #2579), ids
  ascending like `former-teammates`. `playedForBoth(teamIdA, teamIdB)` returns `{ credit,
  throughSeason, teams, top, rows }`; a row is `{ id, name, seasons: { [teamId]: [season, ...] } }`,
  most recent first, and `top` is up to 12 rows, best first. The same answer for either club order.
  Empty for a MiLB pair or a 404. Runtime-cached in `vite.config.js`, never precached. No screen
  reads it yet (the card is slice 3, which waits for a wireframe).
- `managers.js` — a coach's full career, from the `personId % 100` shards in
  `public/data/manager-history/`, behind `/manager/{id}`. Every job row, not
  just the managerial ones. A club-season shared by two managers carries
  `sharedSeason: true` and NO record rather than a split invented from data
  that can't support one (see the generator). `dedupeStints` runs on every
  read: the coaches endpoint repeats a person once per jersey number, and only
  one twin ever gets the record, so an undeduped shard printed the rest as
  phantom shared seasons AND split continuous tenures in half. Same instinct as
  `aggregateSplits` deduping statsapi's repeated stat rows — the feed repeats
  itself, so the reader dedupes.
  `coachedUnder(managerId)` reads the reverse index in `public/data/manager-staff/{NN}.json`
  (same `shardKey100` bucket, keyed by manager id; each entry is
  `[personId, seasonsTogether, laterManaged 0|1, interimSeasons?]`; a season he managed only as interim counts in the 4th element, left off at 0) and names the staff with one
  batched `people?personIds=` request. It returns `[]` for a manager with no staff
  on file. `ManagerStaff.jsx` (the "His staff" card) draws it on the manager page: open surface, no SealBox.
- `person/contracts.js` — current salary, competitive-balance-tax payroll,
  service time, options and future club-control status from Fever Baseball's
  Cot's-to-MLBAM reconciliation. `scripts/fever/gen-player-contracts.mjs` reduces the nightly
  league feed into `public/data/player-contracts/{00..99}.json`, bucketed by
  `personId % 100`; a profile downloads one small shard and receives null on a
  missing source/player. Each record also carries `payRank` — the player's
  positional pay rank (`{pos, rank, of, tied, onMinimum, fractionBelow}`, plus
  `also` for the two-way player who holds a second one), or null when he cannot
  be placed. It is precomputed nightly, never derived in the app; the pools and
  the calls behind them are `scripts/lib/contract-pay-rank.mjs`. The card
  attributes both Fever and Cot's and is omitted
  from historical `asOf` player pages, where today's contract would be anachronistic.
- `person/contract/view.js` — the pure view model the Contract card draws, one
  record in and one rendering plan out (regime, club-control runway, sentence,
  ticker facts, salary schedule). It exists because the card LEADS with a
  different fact for each kind of player — a runway to free agency for a player
  his club still controls, the dollar figure for a player who signed for one —
  and each of those readings is a CBA claim that has to hold. Four rules live in
  its header and in `test/contract-view.test.js`: a declined option under six
  years of service leads to arbitration and never to the market; the first
  arbitration year and the free-agency year are read off the `A*`/`FA` out-year
  codes and never counted from 3.000/6.000 service (which is what makes Super
  Two correct for free); an `OPT` code alone never says WHO holds the option, so
  only the free text ("cl opt", "pl opt") may label one; and a pre-arbitration
  pay rank is dropped, because a rank inside a pool bunched at the league
  minimum separates nobody. It sits one directory down because `src/api/person/`
  is at its file budget (ADR-0038).
- `salaries.js` — the same contract facts, rolled up two ways: one ledger per
  club in `public/data/team-contracts/{teamId}.json` (the Contracts tab at
  `/team/{id}/contracts`) and one league file in `public/data/salaries.json`
  (`/salaries`). Written by `scripts/fever/gen-salaries.mjs`, which derives both
  from the shards above rather than calling Fever again — a club ledger and a
  player card must never disagree about the same contract — joined to the 40-man
  roster for the one thing the contract feed does not carry, a position (and, off
  the same roster row, an age). A player in the feed with no 40-man place is not
  dropped: he is money the club still owes with nobody to show for it, which is
  what the ledger's "Off roster" band is for. Both readers fail soft to an honest
  "not published yet" card. The money rule both files run on: a dollar is
  committed only when Cot's states a dollar, so an out-year written as a CODE
  (`A1`..`A4`, `OPT`, `FA`) is a status and adds nothing to a total — which is
  what makes a club's later columns fall away.
- `player/prospectRankHistory.js` — a player's prospect ranking history, from
  `public/data/prospect-rank-history.json` (`gen-prospect-rank-history.mjs`, hand-run,
  #1111). The player page's Prospect rankings card reads it through
  `staticJson`, only on the History tab (a debuted player) or the Overview (a
  player who has not debuted), never on the slate. `prospectRankView` is the pure
  part: one row per ranked year in season order, the debut placed where it
  happened, today's rank last (it arrives from `top-prospects.json`, not from
  this file), and the credit lines for the sources on screen. It names no source
  and no year itself, so dropping Baseball America needs no code change. It
  returns null for a player with no row, and says "no data" (not "dropped") for
  a season the history has not reached. See the generator entry for the file
  shape and the licence notes.
- `person/family/family.js` — a player's family links, from
  `public/data/family-ties/{NN}.json` (`gen-family-ties.mjs`, hand-run, ADR-0100),
  sharded on `shardKey100(mlbamId)` and read through `staticJsonBy`. A player's entry in the shard is
  `[{ relation, personId|null, name }]`, or absent. `relation` says what the OTHER
  man is to this player (his Father, his Son). A null `personId` means the relative has
  no MLBAM id: show the name, link nothing. `fetchFamilyShard(key)` returns the whole
  shard, whose `credit` lines (Retrosheet and the Chadwick register) print beside the
  data. `familyBand(personId)` is the player page's read: the entries ordered parents,
  brothers, sons, rest (`orderFamily`), plus the credit lines, or `null` with no relatives.
  `FamilyBand` draws it on the History tab. Spoiler-free: history about people, no game state.
- `history/onThisDay.js` — who was born, and who debuted, on a calendar day in past
  years, from `public/data/on-this-day/{MM-DD}.json` (`gen-bio-history.mjs`, hand-run,
  ADR-0100), one file per day. `onThisDay(month, day)` (1-12, 1-31) returns
  `{ born, debuted }`, each `[{ personId, name, year }]` (birth year, or debut year),
  both `[]` for a day with none. The caller passes the month and day of the PAGE'S own
  date (`src/lib/dates.js`), never a clock of its own. `fetchOnThisDayShard('MM-DD')`
  returns the whole file, whose `credit` lines print beside the data. Spoiler-free.
- `history/birthplaces.js` — players grouped by the map point of their birth city, from
  `public/data/birthplaces/{cell}.json` (`gen-bio-history.mjs`, ADR-0100, ADR-0106). A
  cell is 2 degrees square, named by its south-west corner (`40_-74`).
  `bornNear({ lat, lon }, miles = NEAR_MILES)` returns `{ people: [{ personId, name,
  year|null }], credit }` for every birth within 50 miles (great-circle), reading the one
  to four cells the circle touches (`cellsNear`). No point, or no one near, gives
  `{ people: [], credit: [] }`. The caller passes `parkPoint(venue.location)`
  (`src/lib/history/pick.js`), from the feed's `defaultCoordinates`. `birthplaceCell` is
  the one definition the generator also uses. Spoiler-free.
- `history/umpireHistory.js` — an umpire's seasons before Tally's own umpire files
  (`umpires.js`, from 2023), from `public/data/umpire-history/{NN}.json`
  (`gen-umpire-history.mjs`, hand-run, issue 1565), sharded on `shardKey100(umpireId)`.
  `careerSeasons(umpireId)` returns `[{ season, games, byRole: { HP, 1B, 2B, 3B, LF, RF } }]`,
  oldest first, `[]` when missing. `recordWith(umpireId, teamId)` returns `{ wins, losses,
  throughSeason }` for the club's games with the umpire at home plate, or `null` when it has
  none. The files cover 2000 to the season before `umpires/`'s first, and never a season
  `umpires/` holds. Spoiler-free: closed seasons.
- `public/data/from/` — the files behind "Where they're from" (`gen-where-from.mjs`, nightly, and
  `gen-where-from-map.mjs`, hand-run; #1526). `index.json` is the small file the picker loads at once:
  `{ generatedAt, counts, zoneCounts, countries, unplaced }`. `counts` is the number of places a state
  holds for each list (`college`, `high-school`, `hometown`), and `zoneCounts` the same for each zone.
  `lookup/{college,high-school,hometown}.json` list every place for search: a school row is `[slug, name, state | null, city?]` (the city when known, so a search can tell two schools of one name apart), a hometown row `[state, citySlug, name]`. `lookup/high-school-split.json` lists the school names (as `name-state` slugs) that two cities share, so a player page can name a high school's address (`fetchFromHsSplit`). `college/{ST}.json`,
  `high-school/{ST}.json` and `hometown/{ST}.json` hold a state's places (`college/_unplaced.json` and
  `high-school/_unplaced.json` the ones with no state on the map), each place
  `{ slug, name, city?, state?, zone?, pt?, players }`, a field left out when it is not known, and
  `players` as `[id, name, pos, debutYear]` tuples, oldest debut first. `pt` is `[x, y]` on the
  975 by 610 map. `country/{slug}.json` holds `{ name, places }`. `map/us.json` holds the state outlines
  and `map/{ST}.json` the zones. Spoiler-free: a school or a birthplace says nothing about a game
  (ADR-0034). Reader: `src/api/from/whereFrom.js`: `fetchFromIndex()`, `fetchFromMap()`, `fetchFromStateMap(st)`, `fetchFromLookup(kind)`, `fetchFromPlaces(kind, st)`, `fetchFromCountry(slug)` and `fetchFromPlace(route)` (one place for a place page, from the parsed address), each memoized through `staticJson` / `staticJsonBy`; a missing file answers with `null` (`[]` for a lookup). `fetchFromPlace` and `fetchFromCountry` throw when the device is offline, when a school's shard is missing, or within 30 seconds of a failed load (`staticJson` will not retry an unanswered URL sooner), so a page says it could not load and never says there is no such place. The pure helpers (search, zoom, copy, routes) are in `src/lib/from/`; the picker is `src/screens/from/FromPage.jsx` and a place is `src/screens/from/FromPlacePage.jsx` (`docs/where-theyre-from.md`).
- `team/seasons.js` — who played for each MLB team-season, from
  `public/data/team-seasons.json` (`gen-team-seasons.mjs`, hand-run, ADR-0100).
  `loadTeamSeasons()` returns `{ credit, throughSeason, players, teamSeasons }`:
  `players` lists each MLBAM id once, and each `teamSeasons` entry is
  `[key, label, [index into players]]` (`['CHN-1998', 'Cubs 1998', [...]]`). The
  whole file is one fetch, memoized, and it holds no search logic. The `credit` lines
  print beside any chain built from it. Empty on a missing file. Spoiler-free:
  history about people, no game state.
- `prospects/trend.js` — bbsbh's OWN level-relative OPS/ERA percentile, from
  `public/data/prospect-trend.json` (`gen-prospect-trend.mjs`). Not a third
  party, not attributed, and not an MLE —
  purely "how does his OPS/ERA compare to every other qualified player at his
  level this season," computed straight from the same `fetchLevelSeasonStats`/
  `combineToPool` (`statsLevels.js`) the combined minors leaderboard uses. A
  `qualified: false` row means the prospect hasn't cleared the playing-time
  floor (`MIN_PLATE_APPEARANCES`/`MIN_OUTS`,
  `scripts/lib/prospectPercentile.mjs`) yet this season, not that he's off
  the board. `ProspectTrendPill` presents it on `/prospects`; `ProspectCard`
  uses the same signal on a minor-league player page. `movement` is a
  self-join against bbsbh's own recorded history over a two-week window (stat
  percentiles move slowly); the
  arrow only appears past a 5-point move, since a percentile wobbles a point
  or two on one good night.

  The file is **packed** (#1269) because the phone parses all of it before the
  pill shows: the week dates are stored once in `historyDates`, and a `history`
  row is `[dateIndex, sportId, percentile]`. `packed: 2` is the version marker.
  A fourth `flags` item comes only on a row that is not the usual case. The
  usual case is "`qualified` is percentile is not null" and "`atLevel` is true".
  `flags` is a bit set: `1` = `qualified`, `2` = `atLevel`. Version 1 (before
  #1358) had no `atLevel`, and its fourth item was the `qualified` boolean.
  `fetchProspectTrend()` unpacks once with `unpackProspectTrend`, so every
  caller and selector sees plain `{ date, sportId, percentile, qualified,
  atLevel }` rows. A version 1 row unpacks with `atLevel: false`. `sportId`
  stays per row: a player who moved level carries both. The reader still
  accepts the old plain shape until a nightly run has written the packed one.
  3.3 MB became 0.65 MB on disk.

  `atLevel` is true only on a row read at ONE level (`snapshotRow`). A row
  written before #1279 summed his season over every level. `deriveTrendMarks`
  drops every row without `atLevel: true`, so the trend chart never joins a
  summed point to a one-level point. That join drew a change of method as a
  change in play (Josue Briceño, AAA: 80, 80, then 8 — #1358).

  The board column is **`Standing vs level`** and sits last, after the season
  line. Each row names its metric and exact percentile, then gives the standing
  band, sample confidence, PA/IP, and meaningful movement. The five bands are
  Bottom, Below, Middle, Above, and Top. The filter and Prospect Card use those
  same names. Higher is always better: `percentileRank` inverts ERA before the
  UI receives it. A move under five percentile points reads as `Steady` on both
  surfaces because one game can cause a small percentile wobble.
- `prospects/levelTenure.js` — bbsbh's OWN level-tenure benchmark, from
  `public/data/level-tenure-benchmark.json` (`gen-level-tenure-benchmark.mjs`,
  hand-run — see the generator catalog and `docs/level-tenure-benchmark.md`).
  Answers a different question than `prospects/trend.js`: not how well a
  prospect is hitting/pitching, but how far his current sample sits into a
  TYPICAL STAY at his level — `tenureFact` compares his current PA/outs
  (the same count `prospects/trend.js`'s `sampleSize` already carries, so the
  two never disagree) against the historical cohort's median, expressed as a
  plain percent ("about 62% of a typical AA stay"). That count is his line at
  his primary level alone, not his season summed over every level (#1279).
  `ProspectCard` renders it
  as a "Time at level" fact beside the performance standing, in both the
  qualified and early-sample states — it's most useful in the early state,
  where it explains WHY the sample is still small rather than just saying so.

- `game/photos.js` — the unsealed Game Photos page's (`/photos`) high-res photo
  finder, from the same `/api/v1/game/{gamePk}/content` endpoint `game/highlights.js`
  uses for video. MLB serves every editorial photo through img.mlbstatic.com
  with a Cloudinary resize transform baked into the URL path;
  `fetchGamePhotos` strips each URL's transform segment back to the
  photographer's original upload and dedupes by photo id.
  Deliberately NOT reveal-only or SealBox-wrapped — a recap/celebration photo
  narrates the outcome just by looking at it, same risk as a highlight clip's
  title, but this is a standalone page outside the scoring flow, so it sits
  outside the spoiler rule's scope rather than carving a hole in it (its page
  carries its own disclaimer instead). See the root `CLAUDE.md` for that scope.
  Every image is a video THUMBNAIL (`editorial` has been empty on every game
  checked), so each carries a `kind` — `photographer` (a Getty/AP/MLB
  Photos-Greenfly still), `broadcast` (a frame off the TV feed), `graphic` (a
  Statcast darkroom card or GAME HIGHLIGHTS recap art), or `unknown`. The
  decisive test is the ORIGINAL asset's aspect ratio, which Cloudinary reports
  without serving the file (`fl_getinfo`): cameras shoot 3:2, video is 16:9.
  `image.title` (the asset filename) is checked first as a free shortcut but is
  NOT sufficient alone, and taxonomy keywords describe the VIDEO not the image
  — **read the module header before touching `classifyPhotoAsset`**, it records
  which signals were tried and the specific ways each one fails on its own.
  Each photo also carries `focus` (subject player + team, from the item's own
  `keywordsAll` ids — never name matching), which is what `photosForPlayer`/
  `photosForTeam` query. `withoutGraphics` is the camera-only filter both the
  page and `GamePhotosStrip` apply (keeps `broadcast` + `unknown`, drops
  `graphic`); `onlyPhotographer` is stricter still — `kind === 'photographer'`
  only, dropping broadcast frames too — for a surface that wants camera stills
  alone, e.g. an ABS-challenge result card (`graphic`, from a taxonomy/shape
  match) or a broadcast frame grab slipping in.
  `photosForPlayer` is still unused groundwork; `photosForTeam` now backs the
  Team Page's Photos rail (`TeamPhotosRail`, on the hub's Games tab),
  which walks that team's own `seasonGames` (already `asOf`-cutoff-filtered,
  the same list the tab's `AllGames` grid renders off) backward from the newest game,
  fetching `fetchGamePhotos` per game on demand rather than reading a
  precomputed index — that page already has the one team's full decided-game
  list in memory, so a bounded live walk-back was enough. The cross-game
  "photos by player / by team, from anywhere" index scoped in
  `.scratch/game-photos-by-subject/` (PRD + issue 01) is still open for a
  surface with no such list already loaded (a player page, say) — read that
  doc, including its note on what shipped without it, before building it.

## `transactions/major.js`

Reads `notable-players.json` (`wire/gen-notable-players.mjs`) once per session through
`staticJson`; a missing file is two empty lists, so every move reads as a line and only
the favorite team's moves are cards. `isMajorMove` is the pure rule the offseason
ledger calls per story (`test/transactions-major.test.js`).

## `transactions/espn/deals.js`

Reads `espn-deals.json` (`wire/gen-espn-deals.mjs`) through `staticJson`; a missing or
failed file is `{}`, and the wire is what it was before ESPN. `mergeEspnDeals` runs in
`leagueFeed.js` after grouping, MLB only. MLB wins: an MLB signing story for the same
player and club has the deal written into its sentence right after the player's name, the
way a newspaper's transactions column reads ("Signed free agent RHP Kevin Gausman to a
one-year, $25 million contract with a club option."; `withDeal`, Gary 2026-12-01: no
separate terms line). `story.deal` keeps only `playerIds`, for the note's old-deal rule
(`templates.factLines`' `newDeal`). No ESPN story
is made for a deal the generator saw MLB file (`filed`, so a ledger window paged back
never draws a deal MLB filed later), or one with an `SFA`/`SGN` row in the live fetch
filed up to seven days before ESPN's date (ESPN posts late too). A deal MLB has not filed
is an ordinary signing story on its reported day; readers see no difference (Gary,
2026-12-01). It joins as a finished story, never a fake row, because the grouper orders
and words rows by MLB's ids and descriptions (`test/espn-deals.test.js`).

The club Transactions card runs the same merge (`clubFeed.js`'s `withEspnDeals`) over its
first page, file and live days together, with `ownerId` standing in for the `teamId` a
club file's stories lack. An ESPN story may land anywhere the page already covers (to its
oldest day, or the whole season when no older page follows); "Load more" pages read the
file alone and carry no terms. A dated view (`?d=`) gets none. When signings fold
(`combineMoves.js`), each deal's words make its clause's tail differ, so each player gets his
own clause: "Signed free agent LHP Tim Hill to a one-year, $2.25 million contract; signed
free agent LHP Brent Suter to a one-year, $4 million contract."

## `contractsHistory.js`

`contractsHistory.js` reads sharded `public/data/contracts-history/`
chunks and joins an admin's identity correction live at read time, never on
rebuild — ADR-0067 has the reasoning.

## `worldSeries/history.js`

`loadSeriesHistory()` reads the static `world-series/series.json` (every finished
World Series, one row per game; shape in `.scratch/world-series-callouts/contract.md`
section 3). It is `cutoff-gated`: Gameday's checkpoint reads it through `useWsCalloutInputs`, and only for a
game whose type is `W`. It returns `null` until the generator has written the file.
`lib/worldSeries/odds.js` turns it into the `wsSeriesOdds` numbers, and every lookup goes
through `lib/worldSeries/lastBefore.js`, strictly before the game's own date. The builder
is `callout-notes/worldSeries/odds.js`; it shows on the pre-half strip of the first half only.

`loadEventHistory()` reads `world-series/events.json` (one row per notable event of every
finished Series, contract section 4) on the same footing. Its readers are `useWsEvents.js`
(play card, Final roll-up, pre-half strip), only for a game of type `W`. The builders are in
`callout-notes/worldSeries/events.js` (see `docs/callouts.md`).

The nightly callouts shard of a World Series game also carries a `wsEvents` key:
`{ events, wta }`. `events` are the classified events of the Series' counted games (the
bracket's own, dated before the slate date; one `playByPlay` call per game, then
`classifyGame`), in `events.json`'s row shape, so the live notes see the current Series
without a static file. `wta` says tonight's game is winner-take-all. A game on or after the slate date is never in
it. The builder is `src/lib/postseason/primer/wsEventsBlock.js`; `test/world-series/shard.test.js`
pins the cutoff. A failed read drops the key, and an older shard without it works.

## `postseason/pitcherWorldSeries.js`

`fetchPitcherWorldSeriesCareer(personId, season, thisSeasonWs)` is `fetchPitcherPostseasonCareer`
with `gameType=W`: `yearByYear` for seasons before `season`, plus the caller's World Series
line for this season. It never uses `stats=career` (ADR-0088). `fetchWorldSeriesStartsBefore(id, date)`
returns his starts before `date`. The live series page draws the line as the "All-time World
Series" row (World Series only); Gameday's checkpoint feeds the counts to the `wsStarterStart`
note ("His first World Series start", 5th, 10th). A failed read counts as 0 starts.

## `hotcold/rule.js`

Reads nothing itself: the caller hands it `public/data/season-checkpoints/tails.json`
(`gen-season-checkpoints.mjs`, hand-run once a season) and the player's regular-season
game log. `hotColdFlags` places his line at the checkpoint his sample reached (10, 20, …
games for a hitter, innings for a pitcher) among the league's lines at the same
checkpoint over ten seasons, and answers at most two stats in the 2% tails, most unusual
first, one per group (AVG and OPS; ERA and WHIP). Rows dated on or after the cutoff do
not count, so a game in progress today never does. MLB only. `hotcold/load.js` is the
player page's loader: it reads the file through `staticJson`, fetches one game log per
role, and merges a two-way player's flags into the same two places (`mergeRoles`). For
each flag it then reads one `extremes/{role}-{checkpoint|full}.json` (`staticJsonBy`) and
`seasonsBeyond` lists the past seasons strictly further out, leaving out his own season.
The card says that count ("Only 5 pitchers in the last 10 years had a better ERA over a
full season") and lists those seasons with the club each played for, named as it was that
season (`teams` in the tails file names his own). Mid-season, each row also says where that season ended (`finalValue`), when it went on at least 30 games or innings past the checkpoint (`FINISH_MIN`), and `finishView` sums it up: "20 of 26 bounced back by the end of the season." The card is
`screens/player/next/top/HotCold.jsx`, with the cutoff `?d=` or `slateToday()`.

## `hotcold/outliers.js`

The league-wide "Standing out" report at `/outliers` (#2453). It reads
`public/data/outliers/{season}.json` through `staticJsonBy`, one file per season, and
answers "who is flagged as of a cutoff". A file entry is dated by its game and holds the
callouts after that game. `flagsAsOf(file, cutoff)` takes each player's latest entry dated
**before** the cutoff, the same rule as `rule.js`, so the slider's date is the page's `?d=`.
An entry `[date, 0]` is a closing marker: the first game after a flagged run with no flag.
Without it, a flag would show for ever. `groupFlags` groups by role and callout type.
`cutoffSpan` gives the slider's range: the first game date to the day after the last, never
past today, so a game in progress never counts. A season with no file shows the empty state.
Spoiler-free on an open surface (ADR-0034): no seal and no gate.

The file holds only what a collapsed row prints (key, tone, value, percentile, sample,
weight, player id, name, role). An open row calls `loadHotCold` with the slider's cutoff and
passes the flag to `hotColdView`, so the callout text and the past-seasons line come from the
player page's own code. That costs one game-log call when a row opens.

**The pool includes the season shown.** `tails.json` pools ten seasons, and the season on the
page is one of them, so a player is partly compared with his own season. The page keeps it in:
the player page does the same, so a row and its page always agree. A pool without the season
would flag rows that the page then denies. The page says so in one line.
