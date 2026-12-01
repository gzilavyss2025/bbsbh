# Who's changing? — pre-research for #3221 (2026-12-01)

Issue: recent form (Last 5 / Last 10) vs season; teams by change in league rank, players by
percentile change; Rising and Falling lists. Read: issue body (`gh api .../issues/3221`),
root `CLAUDE.md`, `src/CLAUDE.md`. No product code touched. [INF] = inference, not checked.

## 1. Feasibility in this repo

**What exists (files read):**
- `src/screens/player/next/modules/percentile/index.jsx` + `percentileView.js` — Savant
  Statcast *season* percentiles from the nightly static file `public/data/savant-percentiles.json`
  (`fetchSavantPercentiles` in `src/api/savantPercentiles.js`, a `staticJson` reader). One season
  only, no window. Already open-surface (ADR-0034). Cannot give a Last-N percentile: Savant ranks
  are season-only. [INF] So "percentile change" must be our own rank over a Stats API pool.
- `src/screens/player/next/modules/form/formView.js` (`formView(log, w, asOf)`, `stretchRows`)
  and `pform/pformView.js` (`pformView(log, kind, w, asOf)`, `roleOf`) — per-player rolling
  windows off one game log. Per-player only; good model for window math, not for a league list.
- `src/screens/team/next/top/topData.js` — `formSeries`, `stretches(schedule, w)`, `lastTen`,
  `rankOf(row, team, poolSize)`, `clubLine`. Team Last 10 W-L from the schedule; `rankOf` is a
  reusable rank-in-pool helper. Header notes everything dated after `?d=` is excluded.
- `src/api/around-the-game/` — spoiler-free readers, one per page, each over a static file
  (its `CLAUDE.md`). The natural shape for a "rising/falling" reader.
- `docs/scripts/generators.md` "Nightly-cron generators (`update-nightly-data.yml`)" — the
  pattern for a `public/data/*.json` built nightly (e.g. `wire/gen-notable-players.mjs`).
- Also present: `src/screens/streaks/StreakFinderPage.jsx`, `src/screens/LeadersPage.jsx`,
  `src/screens/MorePage.jsx` (related surfaces, not read in depth).

**Stats API — curled today (offseason; all data is end of 2026 regular season):**
- `GET /api/v1/people/592450/stats?stats=lastXGames&group=hitting&limit=10&season=2026` →
  `stats[0].splits[].stat.{gamesPlayed:10, plateAppearances:38, avg:".171", ops:".494", homeRuns, strikeOuts, baseOnBalls, babip}`,
  plus `splits[].team.id` (147). Note: two splits came back (duplicate rows) — dedupe needed.
- **Bulk, one call:** `GET /api/v1/stats?stats=lastXGames&group=hitting&sportId=1&season=2026&limit=5&playerPool=QUALIFIED`
  → `stats[0].totalSplits = 566`, `splits[].player.{id,fullName}`, `splits[].stat.gamesPlayed = 10`.
  So `limit` here did NOT cap games (gamesPlayed 10, default window?) — must verify how to set
  N=5 on this endpoint (try `lastXGames=5` / `gameLimit`). [INF] 566 > qualified count, so the pool
  param may be loose too; check.
- Team: `GET /api/v1/teams/158/stats?stats=byDateRange&group=hitting&season=2026&startDate=2026-09-18&endDate=2026-09-28`
  → `splits[0].stat.{gamesPlayed:9, runs:40, ops:".682", ...}`, `splits[0].team.id`.
  League-wide: `GET /api/v1/teams/stats?stats=byDateRange&group=hitting&sportIds=1&...` → 30 splits in one call.
  Team "last N games" needs dates from the schedule per team (windows differ by team) [INF].
  Season baseline: the same calls with `stats=season`.

**Cost.** Client-side: teams = 2 bulk calls (season + byDateRange) but a per-team window means
up to 30 calls if done properly; players = 2 bulk calls (season + lastXGames) per group, ×2 for
pitching, so ~4–6 calls if the bulk endpoint behaves, else ~600 per-player calls (not viable).
Payload of a bulk player call is large [INF: ~0.5–1 MB]. Build-time file: one nightly generator
(`scripts/.../gen-form-change.mjs` [name INF]) writes `public/data/form-change.json` (~5 KB:
top 5 up/down × teams/players × stats × windows). Recommend build-time: matches the
savant-percentiles / around-the-game pattern, phone-cheap, and fixes the "as of" moment.

## 2. Where it fits (spoiler implications)

| Place | Fit | Spoiler |
|---|---|---|
| Home slate (`GameSelect`) | High visibility | Riskiest. Slate score cells are sealed. A list that moves after last night's games tells you who hit/won ("Yelich +40") for a game the user may not have opened. Must sit outside score cells and use data through *the day before yesterday*, or only show when no game of that team is unrevealed [INF]. Avoid for v1. |
| Leaders (`LeadersPage.jsx`) | Good: it is already a ranked list of season stats | None. Open surface (ADR-0034/0052). |
| Around the Game (`src/screens/around-the-game/`) | Best: daily league-wide report, static-file readers | None; spoiler-free by its CLAUDE.md. |
| More (`MorePage.jsx`) | Fine as a link to an Around the Game page | None. |
| Team / player page | Per-entity "form vs season" already lives there (form, pform, topData) | None. |

## 3. Design research

- **82games** — https://www.82games.com/ rendered in Chromium (Playwright 1243, `networkidle`),
  innerText read 2026-12-01. Section "FORM VERSUS SEASON / Who's changing?" with two toggles:
  Window (Last 5 / Last 10) and Category (4 chips). Caption line: "LAST 5 VS SEASON · Teams:
  change in league rank (positive = climbed); players: change in league percentile points.
  Minimum rated-game/playing-time requirements. Descriptive, not predictive." Then two blocks:
  "TEAMS · NET RHP RANK CHANGE" (Rising 3 / Falling 3, e.g. "Charlotte Hornets +17") and
  "PLAYERS · RHP PERCENTILE CHANGE" ("Carter Bryant +68 pts"). Name + signed number only; no
  baseline values, no sparkline. Minimums stated but not quantified.
- The following are **from prior knowledge, not checked today** (no fetch made):
  Baseball Savant — percentile slider bars (season), and rolling-window line charts on player
  pages (xwOBA rolling 50/100 PA) with a league-average line. FanGraphs — Splits/game-log tools,
  rolling graphs; no rising/falling home list [INF]. MLB.com — "hot/cold" zone grids (by pitch
  location, not form). ESPN — "Last 7 / 15 / 30 days" split tables on player pages. Fantasy
  sites (Yahoo, ESPN fantasy, RotoWire) — "Trending/Hot & Cold" lists with up/down arrows,
  % change or rank change, often "last 7/14/30 days". Verify before quoting in a wireframe.

**Layout options at 390 px:**
- **A. 82games clone** — segmented Last 5 | Last 10, a stat chip row, then Teams (Rising /
  Falling side by side, 3 rows each) and Players (same). Compact, one screen. Con: a signed number
  with no baseline is opaque ("+17 places in what?").
- **B. Ledger rows** — one stacked list per side: `▲ Name  .912 L10 vs .701 season  +62 pts`.
  Mint ▲ / clay ▼ as the percentile card already does. Shows the actual values; fits the paper
  scorebook. Con: taller; 2 columns won't fit at 390 px, so Rising above Falling.
- **C. Slope pairs** — each row a tiny two-point slope (season dot → window dot on a 0–100
  percentile rail), like percentileView's rank strip. Most visual, reuses existing strip.
  Con: needs care for contrast/AA and is the most new code.
- Minimums + caveat: one caption line under the toggles, quantified, e.g. "Last 10 games, 30+
  PA (hitters) / 10+ IP (pitchers); qualified-season pool. Describes recent games; does not
  predict." Plus "As of {date}" from the file. Offseason: show final-week vs season with an
  "End of 2026 season" stamp, or hide.

## 4. Open questions for Gary

1. Which stats? (OPS / wOBA-ish / K% / BB% for hitters; ERA vs FIP / K-BB% for pitchers; team runs
   scored/allowed, run differential?) One picker or fixed set?
2. Windows: games (Last 5/10) for both, or PA/IP for players (issue allows either)?
3. Minimums: window PA/IP and season pool (qualified, or e.g. 100 PA)?
4. Placement: Around the Game page (recommended), Leaders tab, or the slate (spoiler cost above)?
5. Build-time nightly file vs live client calls? (Recommend nightly file.)
6. Offseason: hide, or show end-of-season final stretch with a date stamp?
7. Pitchers in v1, or hitters + teams only?
8. Layout A, B, or C for the 390 px / desktop wireframe?
