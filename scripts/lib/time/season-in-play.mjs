// WHICH SEASON A NIGHTLY GENERATOR IS ABOUT — issue #1465.
//
// Not the calendar year. On January 1 `new Date().getFullYear()` says 2027, but
// no 2027 game exists until Opening Day at the end of March. A generator that
// asks statsapi or Savant for "2027" in that span gets an empty board and, if
// it has no guard, writes it over the finished 2026 file
// (docs/duplicate-derivations.md, row U12).
//
// The rule: the season in play is this year from its regular-season start
// date on, and last year before it. So it is 2026 from Opening Day 2026, all
// through October and the winter, and it turns to 2027 on Opening Day 2027.
// Spring training stays on the old season too: the boards these generators
// build are regular-season boards, and a spring week has none.
//
// The start date comes off statsapi's own season row for the date's calendar
// year (the same row src/lib/time/seasonPhase.js reads), so the turn lands on
// the real Opening Day, not a guess. The row is optional: with no row, or a row
// for some other year, the answer falls back to the calendar — the old season
// before April 1, this year from then on. Opening Day has fallen in late March
// for years, so the fallback can be a few days late at worst, and late is the
// safe side: a generator that rebuilds last season once more writes the same
// data, one that opens the new season early writes an empty one.
//
// The pure half is seasonInPlay(); fetchSeasonInPlay() adds the one statsapi
// read. A generator that takes --season keeps it: the helper is only its
// default.
import { readJsonOr } from '../io.js'
import { getJson } from '../statsapi.mjs'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// The calendar fallback's turn, as MM-DD. Used only when no season row is on
// hand. See the header for why April 1.
const FALLBACK_TURN = '04-01'

// `todayIso` is a YYYY-MM-DD day (UTC: the nightly job runs in UTC). `row` is
// statsapi's season row for that day's calendar year, or null.
export function seasonInPlay(todayIso, row) {
  if (typeof todayIso !== 'string' || !ISO.test(todayIso)) {
    throw new TypeError(`seasonInPlay: expected YYYY-MM-DD, got ${todayIso}`)
  }
  const year = Number(todayIso.slice(0, 4))
  const start = Number(row?.seasonId) === year ? row?.regularSeasonStartDate : null
  if (typeof start === 'string' && ISO.test(start)) return todayIso < start ? year - 1 : year
  return todayIso.slice(5) < FALLBACK_TURN ? year - 1 : year
}

// Whether `todayIso` is one of the first `days` days of a season, Opening Day included. False
// without a usable row, so a caller that excuses an early miss never excuses one by accident.
export function inFirstDays(todayIso, row, days) {
  const start = Number(row?.seasonId) === Number(todayIso.slice(0, 4)) ? row?.regularSeasonStartDate : null
  if (typeof start !== 'string' || !ISO.test(start) || todayIso < start) return false
  return (Date.parse(todayIso) - Date.parse(start)) / 864e5 < days
}

// inFirstDays for the MLB season of `today` (a Date; now by default).
export async function fetchInFirstDays(days, today = new Date()) {
  const todayIso = today.toISOString().slice(0, 10)
  return inFirstDays(todayIso, await fetchSeasonRow(todayIso.slice(0, 4)), days)
}

// What a season file's step does with what it fetched: null to write it, or the exit code for
// keeping the file on disk because the season has no batters or no pitchers. On Opening Day
// morning that is expected (0). On any other day the source is broken (1).
export function emptySeasonExit({ bat, pit, openingDay }) {
  if (Object.keys(bat).length && Object.keys(pit).length) return null
  return openingDay ? 0 : 1
}

// Ends the run, without a write, when emptySeasonExit says to keep the file at `path`.
export async function keepFileIfEmpty(path, season, bat, pit) {
  if (emptySeasonExit({ bat, pit, openingDay: false }) == null) return
  const code = emptySeasonExit({ bat, pit, openingDay: await fetchInFirstDays(1) })
  console[code ? 'error' : 'log'](`skipped ${path} — ${season} has no batters or no pitchers, keeping the file already on disk`)
  process.exit(code)
}

// Whether the file at `path` already holds a later season than `season`. A failed row read
// between Opening Day and April 1 answers last season, whose board is complete, so an empty
// check does not stop it: a generator on that answer must keep the newer file. It leaves the
// stamp alone, so the data-freshness check reports the night.
export async function fileIsNewer(path, season) {
  return (await readJsonOr(path, {})).season > season
}

// THE SEASON THAT IS OVER — issue #2778, ADR-0074's rule for scripts.
//
// A season is over once statsapi's offseason for it has opened: on or after its
// row's `offseasonStartDate` (Nov 1 in 2026; the postseason runs to Oct 31 and
// is still the season). From Jan 1 to the next Opening Day the season in play is
// last year's (seasonInPlay above), and that season is over by definition. The
// answer is the season that just ended, or null for "not over".
//
// Without a usable row (missing, wrong year, no valid offseasonStartDate) it
// never guesses. Before November the season is still on (the postseason runs to
// Oct 31), so that is null. In November and December the answer turns on the row,
// so it THROWS, naming the season it cannot decide on: the freeze step then fails
// that night instead of waiting in silence (Gary, #2887).
export function seasonOver(todayIso, row) {
  const season = seasonInPlay(todayIso, row)
  const year = Number(todayIso.slice(0, 4))
  if (season < year) return season
  const opens = Number(row?.seasonId) === year ? row?.offseasonStartDate : null
  if (typeof opens === 'string' && ISO.test(opens)) return todayIso >= opens ? season : null
  if (todayIso.slice(5) < '11-01') return null
  throw new Error(`cannot tell whether ${year} is over: statsapi's ${year} season row has no usable offseasonStartDate`)
}

// statsapi's season row for `year`, or null on a failed read. Never throws.
async function fetchSeasonRow(year, sportId = 1) {
  try {
    const data = await getJson(
      `/api/v1/seasons?sportId=${sportId}&season=${year}&fields=seasons,seasonId,regularSeasonStartDate,offseasonStartDate`,
    )
    return data?.seasons?.[0] ?? null
  } catch {
    return null
  }
}

// The season in play for `today` (a Date; now by default). One statsapi read;
// a failed read falls back to the calendar rule above and never throws.
// `sportId` picks whose Opening Day turns it: a minors board passes 11, because
// Triple-A opens a few days after MLB.
export async function fetchSeasonInPlay(today = new Date(), { sportId = 1 } = {}) {
  const todayIso = today.toISOString().slice(0, 10)
  return seasonInPlay(todayIso, await fetchSeasonRow(todayIso.slice(0, 4), sportId))
}

// Today's date in the US, YYYY-MM-DD. The offseason turns on a US calendar
// day: a late World Series game on Oct 31 Pacific is already Nov 1 in UTC, and
// the season is not over until Nov 1 arrives in Los Angeles.
export function pacificIso(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now)
}

// seasonOver for a moment rather than a day: the Pacific date of `now`.
export function seasonOverAt(now, row) {
  return seasonOver(pacificIso(now), row)
}

// Whether seasonOver's answer on `todayIso` can depend on the season row.
// November and December turn on offseasonStartDate; March on Opening Day
// (regularSeasonStartDate). January and February are always last season (no
// Opening Day falls that early), and April to October is always "not over"
// (the postseason runs to Oct 31), so those months skip the read.
export function needsSeasonRow(todayIso) {
  return ['03', '11', '12'].includes(todayIso.slice(5, 7))
}

// The season that is over at `now` (a Date; now by default), or null. Reads
// statsapi's row only when the answer can depend on it (needsSeasonRow); a
// failed read in November or December throws (seasonOver above).
export async function fetchSeasonOver(now = new Date()) {
  const todayIso = pacificIso(now)
  const row = needsSeasonRow(todayIso) ? await fetchSeasonRow(todayIso.slice(0, 4)) : null
  return seasonOver(todayIso, row)
}
