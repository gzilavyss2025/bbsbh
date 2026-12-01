# #3220 — record vs good / average / poor opponents: pre-research

2026-12-01. Research only; no product code touched. "Read" = I opened the file or response; "Inference" = my reading, not checked.

## 1. Feasibility in this repo

**The per-game ledger already has what's needed.** `public/data/team-records/{season}/{teamId}.json`
(written by `scripts/gen-team-records.mjs`, read by `fetchTeamRecords(teamId, season)` in
`src/api/teamRecords.js`; the Records card already loads it). Read 158.json (40 KB): `games[]` rows
carry `d` (date), `o` (opponent teamId), `r` (`'W'`/`'L'`), `rs`, `ra`, plus ~20 other facts.
`teamRecordsFor(data, { cutoff, half, month })` already filters rows by date, so `?d=` works the
same way it does for every other Records group.

**Opponent ranks, current-rank version, by category:**

| Category | Source | New request? |
|---|---|---|
| Win % | `fetchStandings(leagueId, season, date)` (`src/api/team/fetch.js:345`); the page buys it once via `SHARED` (`src/screens/team/data/sources.js`, `DIRECT`). Response: `records[].teamRecords[].winningPercentage`, `runsScored`, `runsAllowed`, `leagueRank`, `sportRank` (curled `/api/v1/standings?leagueId=103,104&season=2026`). | **Partly.** The page reads the club's own league; ranking 1–30 needs both. The Score card already pulls the other league (`scoreCard(standings, other, team)`, `standings/standingsData.js:33`, `OTHER_LEAGUE`). Inference: reusing that read costs zero new requests, but check whether `other` is loaded eagerly or only on a tap (CLAUDE.md says the top grid's other-league read is "the page's one request on a tap"). |
| Runs scored / allowed | Same standings rows (`runsScored`, `runsAllowed`). | Same as above. |
| OPS / ERA | `fetchLeagueTeamStats(season)` (`src/api/team/fetch.js:414`), called by `src/screens/team/data/loadNumbers.js:199` for sportId 1 only; 1-hour in-memory cache. Curled `/api/v1/teams/stats?season=2026&group=hitting&stats=season&sportIds=1`: 30 splits, `stats[0].splits[].team.id`, `.stat.ops` (".744" for 158), `.stat.runs`, `.stat.gamesPlayed`, and a `rank` field on the split. Pitching group gives `.stat.era`. | **Zero** if the card sits where `loadRanks`/`loadNumbers` data is already in hand (Ranks band); otherwise one cached read. |

**Cutoff caveat.** Season-to-date ranks are "now". On a `?d=` page, standings take `date` (fine),
but `fetchLeagueTeamStats` has no date. `/teams/stats?stats=byDateRange&startDate=…&endDate=…&sportIds=1`
works (curled pitching, 2026-03-01..05-01: 30 splits, `stat.era`), so a dated page could rank OPS/ERA
as of the cutoff with one request per group. The existing `rankOf` (`src/api/teamrecords/ranks.js`)
returns null for ANY cutoff for exactly this reason; follow the same rule or use byDateRange.

**On-the-day rank (historical).** No store holds every club's category rank per date.
- `dailyRank` in each shard is the club's *own division place* by date (used by `daysAtPlace`,
  `teamRecords.js:394`), not a league rank in a category.
- `ranks` in each shard (`scripts/lib/records/ranks.mjs`) ranks *situational records*, season-scoped.
- `scripts/` has no nightly team-stat-rank history (only `gen-prospect-rank-history.mjs`).
- Inference: win%, RS, RA on the day are derivable from the 30 MLB shards (cumulative `r`/`rs`/`ra`
  by date), but the client would need 29 more shard fetches (~40 KB each). The right shape is a
  generator step: `gen-team-records.mjs` already holds every club's rows, so it could write each
  game's opponent tier (`ot: { w, rs, ra }`) into the row. OPS/ERA on the day would need box-score
  aggregates the ledger does not store (it has `hi`/`ha` hits, not PA/OBP/SLG or ER/IP) — new ingest.

**Free oracle.** Standings `records.splitRecords[]` has `type: 'winners'` (curled: Rays 40–28) —
MLB's own "vs. winning teams" record, already labelled in `src/api/standings.js:172`. Useful as a
test check for the win% tier and as a fallback headline.

**MiLB.** Shards exist for 231 clubs in 2026 (MLB + MiLB + Rookie). Standings rows give win%/RS/RA at
every level, so those three categories work in MiLB; `fetchLeagueTeamStats` is MLB-only
(`sportIds=1`), so OPS/ERA drop. A level with ≠30 clubs needs tiers by thirds, not 1–10/11–20/21–30.

## 2. Where it fits

- **Records card** (`src/screens/team/next/standings/records/`, `RecordsCard.jsx`, `recordsModel.js`,
  `Splits.jsx`, `InningGrid.jsx`; drawn at the head of Ranks via `StandingsRankCards.jsx`). Each group is
  a 44px `GroupLine`: chevron, title, a `RankStrip` (`components/ui/frame/RankBar.jsx`) of the group's
  row ranks "of N", row count; it folds open in place to a `SplitList` (or the special `InningGrid`).
  Scope levers: half (`HALVES`) and month, via `Segmented`; options with no games are disabled.
  Groups come from `RECORD_GROUPS` (`src/api/teamRecords.js`, mirrored in `situationalRecordRankings.js`)
  plus `COUNTS_GROUP`. **Best fit** (inference): one more group, "Vs. opponent tiers", whose open body
  is a custom grid like `InningGrid`. Half/month levers come free since it filters the same rows.
  Snag: the strip needs a rank per row from the nightly `ranks` block — a new group without ranks
  draws no strip (the line already handles `ticks.length === 0`), unless the generator ranks it too.
- **Ranks band** (`next/ranks/`): it owns the OPS/ERA ranks. A separate card there would sit beside its
  inputs but duplicate the Records card's fold/lever pattern.
- **New card**: only if the grid needs more than one fold's width. Not needed.

## 3. Design research

| Site | URL | How checked | Layout |
|---|---|---|---|
| 82games live app | https://www.82games.com/#team/ATL | Rendered in Playwright Chromium at 390px, clicked "W–L battles" | **Not tiered opponents.** "Category battle records": table `CATEGORY · W · L · T · WIN % · MISSING`, one row per category (e.g. "Playing Hard 13 6 0 68%"), grouped under sub-heads, with a one-paragraph rule above ("Positive net score = category win…"). It is the club's per-game category wins, not its record vs graded opponents. |
| 82games old "Won-Lost Profiles" | `2324ATL4.HTM` (per `docs/peer-sites.md` row and the issue) | Not re-fetched; quoted from the issue | Per category: record vs Good (1–10) / Average (11–20) / Poor (21+) opponents, legend line under the table. This is the true precedent. |
| Baseball-Reference expanded standings | https://www.baseball-reference.com/leagues/majors/2025-standings.shtml | curl, read column `aria-label`s | One W-L cell per split in a wide standings row: `≥.500` (`record_vs_over_500`), `<.500`, plus vEast/vCent/vWest, vRHP/vLHP, 1Run, ExInn, SOS, SRS. Binary split, current (end-state) opponent record. |
| Baseball-Reference team splits | https://www.baseball-reference.com/teams/split.cgi?t=b&team=MIL&year=2025 | curl, grepped headers | Batting splits "vs. Power/Finesse Pitchers", "vs. Ground Ball/Fly Ball Pitchers" — tiers by opponent *type*, one table row per tier with full slash line. No team W-L by opponent quality here. |
| MLB Stats API / MLB.com | standings `splitRecords` `winners` | curl | Single "vs. winning teams" W-L. |
| Basketball-Reference team splits | https://www.basketball-reference.com/teams/ATL/2026/splits/ | curl (200), grepped for ".500" | Inference from memory, not confirmed in the HTML I grepped: its splits page has "vs. .500 or better / below .500" rows. My grep found only fg% values of .500, so treat as unverified. |
| FanGraphs, ESPN | — | Not checked | — |

Takeaways: every site uses W-L text cells, never a chart; BBRef reduces to two buckets; 82games
states the tier rule in one legend line. None shows sample size beyond the W+L itself.

### Options for Tally at 390px

**A. Tier grid (rows = category, cols = Good / Avg / Poor).** 5 rows × 3 cells of "8–14" in
tabular figures, each cell with a small games count under it or a fill bar by win%; one legend line
("Opponents ranked by current 2026 runs scored: good 1–10…"). + Scans like BBRef/82games, fits
390px (~100px per cell). − Dense; the n is easy to miss.

**B. Dot strip per category.** One row per category; three dots on a shared .000–1.000 win% axis
(G/A/P), dot area = games. + Shows the slope (better vs poor than vs good) and size at a glance; fits
the RankStrip look. − Needs a W-L readout on tap; harder for screen readers (needs a table fallback).

**C. Sentence summary + fold.** Closed line: "Best vs poor offences 19–9; worst vs top-10 ERA
4–11." Open: grid A. + Readable, the line gives the story. − Picking "the" interesting sentence is
editorial logic to test.

**Sample size** (all options): print the games count in every cell; mute (lower contrast token) any
cell under ~5 games instead of hiding it; never colour a cell good/bad below that floor. Inference:
`MIN_RANKED` in `recordsModel.js` is the card's existing small-sample threshold; reuse it.

## 4. Open questions for Gary

1. Current rank or on-the-day rank? Current = zero generator work for win%/RS/RA, standings-cached;
   on-the-day = a generator field per game (and no OPS/ERA without new ingest). Label it either way.
2. Categories: all five, or start with win%/RS/RA (work at every level) and add OPS/ERA for MLB?
3. RS/RA: raw totals or per game? (Totals skew with games played early in the season.)
4. MiLB: tiers by thirds of the level's club count, or hide for levels with fewer than N clubs?
5. A dated page (`?d=`): rank opponents as of the cutoff (byDateRange for OPS/ERA, dated standings),
   or show a dash like `rankOf` does?
6. Records-card group (inherits levers, no rank strip) or its own card in Ranks?
7. Layout A, B or C (wireframe at 390 / desktop before build, per CLAUDE.md).
