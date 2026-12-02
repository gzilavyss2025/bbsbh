# src/components — buckets, and why SealBox sits alone

This directory reached **126 files** before anyone noticed, against a root
`CLAUDE.md` rule that says to subdivide at roughly ten. It is now fully bucketed
by feature/domain (not by UI type); `check-dir-size.mjs` (ADR-0038) enforces that
no bucket grows past 12 files.

## `SealBox.jsx` stays at the top level, on purpose

It is the sealing contract for the scoring surfaces (ADR-0002), cited by literal path from the root
`CLAUDE.md`, `src/CLAUDE.md`, and the ADR itself. Leaving it where it is costs no
edit to the line-capped root file, and being **the one unbucketed file**
marks what it is. Do not tidy it into a folder.

## The buckets

"Holds" names a few anchors, not every file: `ls src/components/<bucket>/` is the list.
A bucket with a `CLAUDE.md` of its own has rules there. Per-bucket detail: `docs/components.md`.

| Bucket | Holds | The test for "does it belong here?" |
| --- | --- | --- |
| `ui/` | `Loader`, `SectionMasthead`, `ModalPortal`, and the `control/`, `frame/`, `table/`, `state/`, `layout/`, `dock/` primitives (`ui/CLAUDE.md`) | **No baseball knowledge.** No `api/` import, no feed access, no team or game concept. Safe to reach for from anywhere |
| `account/` | `AccountButton`, `LogbookAccountGate`, `SyncCard`, `ClubPicker` | Clerk sign-in/account-menu surfaces and the signed-out Game Log pitch. **`SyncCard.jsx` is the one sign-in door**: Clerk's `<SignIn/>` inline in a Tally card, opened by `useSyncCard`; no `<SignInButton mode="modal">` outside My Tally's panel (its restyle is pending). **`ClubPicker.jsx` is the one club strip.** It takes `teams` as a prop and fetches nothing; `/profile` renders it (the first-visit intro that also did was removed 2026-10-30). Do not grow a second one |
| `admin/` | `AwardOrderEditor`, `contracts/` | Editors only an admin sees |
| `allstar/` | `AllStarGameResult`, `DerbyCard` | All-Star Game / Derby result cards (ADR-0019's plain-score exception) |
| `around-the-game/` | `BroadcastBar`, `BroadcastMasthead`, `StatSlab`, `RunValueParts` | The parts the Around the game report pages share. Draw-only; the data is spoiler-free (`src/api/around-the-game/CLAUDE.md`) |
| `badges/` | `ProspectPill`, `RookiePill`, `InjuredMark`, `TierPill`, `UmpireTierGlyph` | An inline mark that adorns a name in a dense row, and **renders nothing when inactive** — so a caller can splice it in unconditionally |
| `ballpark/` | `BallparkDiagram`, `BallparkModal` | Park diagram + its modal |
| `boxlines/` | `BoxLinesDoor`, `BoxLinesSheet`, `BoxLineRow`, `BoxLinesList` | The reusable drilldown behind a summary stat line (ADR-0069). **"Box Lines" is internal and never renders.** Rules: `boxlines/CLAUDE.md` |
| `bracket/` | `PostseasonBracket`, `FullBracket`, `BracketRail`, `BracketDock`, `BracketNow`, `SurvivorsBoard` | October's bracket on the home slate. `SeriesPrimer` (in `postseason/`) draws `SurvivorsBoard` and `BracketRail` when there is no primer. `BracketNow` is the primer's small bracket. Nothing here fetches a score outside `src/api/postseason/bracket.js`'s cutoff-gated reads (ADR-0087) |
| `charts/` | `WinProbChart`, `HitChart`, `BallFlight` | Draws a quantity. Every value arrives **already reveal-gated by its caller** — nothing here decides what may be shown |
| `chrome/` | `SiteHeader`, `SiteFooter`, `SiteMenu`, `SiteSearch`, `BackBtn` | Global site frame — header/footer/menu/search, not any one screen. Rules: `chrome/CLAUDE.md` |
| `explorers/` | `ExplorerTabs`, `wildrides/` (`WildRidesCard`, `Ride`, `Field`) | The home-page explorer cards' shared parts and Wild Rides. Open season pages that show results (ADR-0134). Recipe: `docs/explorers.md` |
| `game/` | `GameCard`, `GameFinder`, `GameResultFace`, `ContinueScoring`, `BoxScoreSkeleton` | The slate/game-selection layer — a game before you're inside its innings |
| `gamehud/` | `HeaderBug`, `ScorebugMount`, `StatBox` (`CountBlink`, `Stat`) | Live-game heads-up widgets. Gameday's band draws through `ScorebugMount` |
| `history/` | `BornNearPark`, `PeopleList` | History about people (ADR-0100): the preview's "Born near the park" line. Open surface, no SealBox |
| `honors/` | `LeaguePennant`, `PennantRow` | Flat league-champion artwork for team and player pages. Draw-only; callers supply verified season honors. Rules: `honors/CLAUDE.md` |
| `highlights/` | `HighlightClipCard` | Purely presentational video-clip cards — no fetching, no game-shape knowledge; the caller precomputes the caption and owns the `HighlightSheet` it opens |
| `inning/` | `PregameScoreboard`, and `focus/` (`useFocusMode`, `focusView.js`, `beats.js`) | The pregame scoreboard and the focus cursor Gameday steps with. The hidden half page (`HalfInning`, `DelayCard`) went in #2747 and the old console's screen parts with the Gameday swap (#2566); the engine is `src/screens/gameday/next/engine/` |
| `logbook/` | `GameStamp`, `StampGameButton`, `StampInButton`, `StampSheet` | The Logbook stamp (ADR-0035) and its shelves. `check-stamp-surfaces.mjs` names these by path. Rules: `logbook/CLAUDE.md` |
| `logo/` | `TeamLogo`, `LogoModal`, `TeamTreatmentMark`, `JerseyCombos`, `UniformFigure` | Club-mark rendering and its sketch/print modal. `UniformFigure` is Gameday's batter figure for tonight's uniform (#1852): the bare pants-and-jersey image, which the lineup page's crest sheet draws. `uniformContexts.js` hands the posted assets down (`GameUniformsContext` from `GameView`, `BattingUniformContext` per half) so `StrikeZone` can dress its batter without prop drilling |
| `offseason/` | `LevelOffseason`, `SeasonRecord`, `MovedUp`, `WinterCalendar` | The empty-slate page state (ADR-0074, ADR-0079, ADR-0080, ADR-0081). Rules: `offseason/CLAUDE.md` |
| `ovr/` | `OvrBars`, `useOvr` | The player page's OVR bars (#1703), drawn by the header extras card. Open surface, no SealBox (ADR-0034). Logic is pure, in `lib/ovr/`; the bars are draw-only and read the ratings through `api/ovr/` |
| `player/` | `Headshot`, `PlayerLink`, `LazyPlayerHoverCard`, `PlayerHoverCard`, `Ledger`, `CareerTimeline` | Player-identity primitives and career-level cards. `PlayerHoverCard` is its own chunk: only `LazyPlayerHoverCard` (always mounted in `App.jsx`) may import it, and only lazily |
| `playerstats/` | `CommandReceivedCard` | Player statistical cards (as distinct from `charts/`'s plotted quantities), drawn by the player page's Command received slot |
| `playbyplay/` | `PitcherNotice`, `cardCopy.js`, `pitcherCard/` | The notification-card family's surviving parts (ADR-0017); the feed that drew the rest (`PlayByPlay`) was deleted in #2747. `PitchScene` never uses React state per frame. Rules: `playbyplay/CLAUDE.md` |
| `postseason/` | `SeriesParts`, `SeriesMark`, `SeriesFlow`, `SeriesTotals`, `SeriesRibbon`, `SeriesLeadersLedger`, `SeriesPrimer`, `edges/` | The parts both series pages draw the same way: the finished page and the live page. Draw-only; each page keeps its own spoiler footing (ADR-0087's 2026-10-01 addendum). `SeriesPrimer` is the home page series primer's two slots, fed by `usePrimer`: `SeriesRibbon` and `edges/` (Today's edges) are its main column, `BracketNow`, `SeriesTotals` and `SeriesLeadersLedger` its right column (2026-10-08 addendum) |
| `preview/` | `SavePosterButton` | Saves the finished poster out of the canvas (`docs/preview-poster.md`) |
| `profile/` | `ClubSeal`, `ProfileAccount`, `SyncReceipt`, `MergeReceipt`, `EraseDataDialog` | My Tally's parts. They render no game data (`src/screens/profile/CLAUDE.md`) |
| `salaries/` | `SalaryBoard`, `ClubPayrolls`, `ContractGrid`, `Money` | The money pages (ADR-0052): open surfaces, no seal |
| `scoring/` | `AtBatBox`, `ScorecardSheet`, `PlayDiamond`, `DefenseDiamond`, `StrikeZone`, `StruckLine`, `lens/` | The scorebook-diamond drawing family. `StruckLine` is the one strike wrapper. `StrikeZone` is drawn from the catcher's side, like every zone chart (ADR-0124) |
| `scout/` | `Matchup`, `ScoutMap`, `Choice` | The Matchup Scout's parts (`docs/scout-design.md`) |
| `season/` | `SeasonPicker`, `PartOfSeason` | The season views' shared parts (ADR-0086, #1202). **`SeasonPicker` is the one season picker**; a page that takes a season renders it, never a second one |
| `seal/` | `AsOfBanner` | The as-of date picker for open pages (not a seal) |
| `slatehead/` | `SlateMasthead`, `LevelLadder`, `DateStepper`, `CompactControls` | The top of the home slate (the D1 masthead): which level and which day. Draw-only; every move navigates (ADR-0056). The counts come from `api/slate/levelCounts.js`, score-free by its field list |
| `situational/` | `SituationalBoard`, `SituationalIndex`, `TeamRecordsList` | The situational team-record boards: every club ranked on one split |
| `sync/` | `RevealCloudSync`, `StampsCloudSync`, `SyncStatusProvider`, `OwnerGuards` | Headless multi-device cloud-sync components (ADR-0022/0035/0036/0041/0049). `OwnerGuards` is app-wide on purpose |
| `team/` | `TeamLink`, `TeamSearchBox`, `TeamFilterStrip`, `LevelNav`, `OffDaySection` | Team-identity/navigation primitives |
| `teamstats/` | `TeamLeaders`, `SeasonSeriesStrip` | Team-level statistical cards |
| `transactions/` | `MoveRow`, `WireRail`, `WireDock` | Roster-move surfaces. Rules: `transactions/CLAUDE.md` |
| `umpire/` | `UmpireAccuracyModal`, `UmpireLink`, `UmpireTendencies`, `UmpiresCard` | Umpire-specific surfaces |
| `winter/` | `LeaguePicker` | The WINTER tab's league picker: four leagues share one rail tab (ADR-0078) |
| `workload/` | `DayStrip`, `ThresholdBullets`, `PenDots`, `StaffGrid`, `ProjectedStarters` | The four marks that draw `api/workload.js` without a sentence. Their ink is global (`styles/76-workload-marks.css`), not component-imported |

One untouched subdirectory predates this bucketing and follows its own
internal convention rather than the domain-bucket one above: `passport/` (the Logbook's passport-book
UI, ADR-0036/0041).

## Two constraints that outrank tidiness

**The Clerk-gated components must stay dynamically imported.** `AccountButton`,
`LogbookAccountGate`, `ContinueScoring`, and every `*CloudSync` component are
reached through `import()` so `@clerk/clerk-react` (~110 KB raw, about 31 KB gz) stays out of the
entry chunk. Moving them is fine; converting one of those specifiers to a static
import is not, and it would still build cleanly. CI checks the built output:
`npm run build && npm run check:bundle` fails when Clerk text reaches the first load.

**Some components are named by literal path in a guard.** `check-stamp-surfaces.mjs`
holds an allowlist keyed on `components/logbook/GameStamp.jsx` /
`components/logbook/StampGameButton.jsx`, plus five `FORBIDDEN_SURFACES` by
full path and `FORBIDDEN_ART_DIRS` (`screens/profile`, `components/profile`,
`components/account`), and `check-report-pages.mjs` names `components/chrome/SiteMenu.jsx`,
`SiteFooter.jsx`, `ReportFooter.jsx`. Moving any of those means editing the guard
**in the same commit**. They fail loudly rather than silently if you forget,
which is the point — read ADR-0035 before touching the stamp list.

## No barrel files

No `index.js` re-exporting a bucket. A barrel makes every consumer import the
whole bucket's module graph, which is how a lazily-loaded chunk quietly becomes
an eager one. Import the component's own path.
