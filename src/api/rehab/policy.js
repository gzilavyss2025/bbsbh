// The single definition of "is this minor-league stint a rehab cameo or a real
// demotion" — shared by the player page (person.js) and the nightly generators
// that need the same call (gen-former-teammates.mjs, gen-rehab.mjs) so they
// can't drift out of lockstep (see the bug that motivated this file: a
// ~16-appearance / ~59-out reliever stint cleared the app's games-OR-outs cap
// but was silently dropped by a generator copy that only checked outs).
//
// Pure — no fetching, no DOM. Every export here is meant to be imported, not
// re-implemented; if a caller needs its own copy, extend this file instead.

import { ipToOuts } from '../../lib/math/innings.js'
import { num } from '../../lib/math/number.js'

// A minor-league stint clears a workload threshold in whichever unit fits the
// group and role: games played for a hitter, but EITHER innings pitched OR
// games pitched for a pitcher. Innings alone undercounts a RELIEVER, who
// racks up games far faster than innings — a starter's rehab ramps up in
// innings per outing, so an innings floor catches him fine, but a shuttling
// reliever can go 16 appearances / 19.2 IP over nine weeks (Joel Payamps,
// Gwinnett, 2026) without ever threatening an innings-only bar, even though
// nine weeks is well beyond any rehab window. So a pitcher's games count
// (its OWN threshold, not the hitter's daily-appearance number — a reliever
// pitches every 2-4 days, not every day) can also clear the bar on its own.
export function meetsWorkload(games, outs, group, threshold) {
  const t = threshold[group === 'pitching' ? 'pitching' : 'hitting']
  return group === 'pitching' ? outs >= t.outs || games >= t.games : games >= t.games
}

// The floor a MiLB stint must clear to count as real presence at all — below
// this it's a bare cameo. ~10 days for a position player (10 G, one per day);
// for a pitcher, ~20 IP (a starter's few tune-up outings) OR 5 relief outings
// (fewer than that is just a look, not a stretch of work).
export const CUP_OF_COFFEE_FLOOR = { hitting: { games: 10 }, pitching: { games: 5, outs: 60 } }

// The ceiling of a rehab-assignment window. A POST-DEBUT minor-league stint at
// or above this is too big to be rehab — a real option-down or demotion, shown
// as its own row; below it, it's rehab-or-shuttle noise that drops to a
// caption. Deliberately an ABSOLUTE cap, not "was the player MiLB-primary that
// year": an injured pitcher who threw 5 MLB innings and 14 rehab innings has
// MORE minor-league work but was never demoted (verified against Kodai
// Senga's 2024), so a relative test would wrongly promote his rehab to a
// demotion row. ~20 days ≈ 20 G for a position player; for a pitcher, ~30
// days ≈ 30 IP (a starter's several rehab starts) OR 15 relief outings — an
// MLB rehab assignment is capped at 30 days by rule, so even a reliever
// pitching every other day tops out around 15 outings before it must convert
// to a real assignment or he's recalled.
export const REHAB_CAP = { hitting: { games: 20 }, pitching: { games: 15, outs: 90 } }

export function meetsStintCap(stat, group) {
  const games = num(stat?.gamesPitched ?? stat?.gamesPlayed)
  const outs = ipToOuts(stat?.inningsPitched)
  return meetsWorkload(games, outs, group, REHAB_CAP)
}

// --- rehab transaction-scan helpers -------------------------------------------
// When a rehab stint STARTS (an "Assigned" row whose description says "rehab")
// and the move types that CLOSE ONE OUT — a return to the majors (recall,
// contract selection), a real option down, a release/retirement, a TRADE (the
// assigning org no longer controls him, so a stint tagged to the pre-trade org
// is stale even if his new club later sends him back out — that shows up as a
// fresh rehab-start row, not a continuation), any non-rehab reassignment, or
// any injured-list move (placed, transferred between ILs, or activated off
// one) — not just an activation. A setback (Rob Zastryzny, Brewers, moved
// straight from an active Nashville rehab assignment to the 60-day IL on
// 2026-07-15 with no return-to-action in between) closes the rehab the same
// way an activation does: the club has made a new roster decision, so if
// he's still — or later — rehabbing, that shows up as a fresh rehab-start
// row, not a continuation of the one already being tracked.
//
// A move that takes him off the 40-man roster ends it too: designated for
// assignment (DES, DFA), sent outright (OUT), claimed off waivers (CLW), or a
// free agent (SFA). Zastryzny again, 2026: rehab 09-09, DES 09-17, OUT 09-19 —
// without these codes the list kept him to the 30-day cap (#1361).
const REHAB_END_CODES = new Set(['CU', 'OPT', 'SE', 'REL', 'RET', 'TR', 'DES', 'DFA', 'OUT', 'CLW', 'SFA'])

// MLB hard-caps a rehab assignment at 30 days. A stint with no closing row (a
// missed transaction, or a schedule lookup that came back empty) would otherwise
// stay open for months, so a stint older than this is over whatever the feed
// says. Day 30 is still open, day 31 is closed. The player page and gen-rehab.mjs
// both apply it (#1280); the 7-club-games stale rule stays in gen-rehab.mjs
// because it needs game logs.
const REHAB_MAX_DAYS = 30

// Whole days from one ISO date (YYYY-MM-DD) to another.
function isoDaysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000)
}

export function txnDate(t) {
  return t.effectiveDate || t.date || ''
}

// The day a move happened, for a CAREER ledger. `effectiveDate` cannot be trusted there:
// on a recall or selection before 2021 it is often the day of the player's NEXT move (Taylor
// Ward, recalled 2019-09-01, "effective" 2020-08-18). Game logs show him playing from the filed
// day, and MLB.com and Savant print the filed day. So a later effective date is used only for a
// move onto the injured list, where the game logs show him playing up to it (Kenley Jansen, filed
// 2017-01-10, effective 2018-08-10). An earlier one is a real backdate (a retroactive IL
// placement, a late filing), except that one more than 30 days back is a typo in the year
// (Springer, 2022, "retroactive to 2020") unless it is an activation. txnDate stays the rule for the league and club windows (ADR-0058).
const MAX_BACKDATE_DAYS = 30
export function moveDate(t) {
  const { date, effectiveDate: effective } = t
  if (!date || !effective) return date || effective || ''
  if (effective >= date) return isIlPlacementOrTransferTxn(t) ? effective : date
  const activation = t.typeCode === 'SC' && /activated/i.test(t.description || '')
  return activation || isoDaysBetween(effective, date) <= MAX_BACKDATE_DAYS ? effective : date
}

// Arrival/move rows are the one cross-level clock available to the player
// career register: Stats API returns MLB and each MiLB level separately, and
// the stat splits carry no stint date. A signing explicitly identified as a
// minor-league contract belongs to the parent organization, not to an MLB stat
// stint; the later affiliate assignment or contract selection is the playing
// stop. Exported here beside txnDate so that transaction semantics stay in one
// pure module rather than being reimplemented in a view shaper.
const ARRIVAL_TRANSACTION_TYPES = new Set([
  'ASG', 'SE', 'OUT', 'TR', 'SFA', 'SGN', 'CLW', 'ACQ', 'RTN', 'OBT',
  'LON', 'CP', 'PUR', 'CU', 'OPT', 'SC',
])

export function transactionTeamRanks(transactions, year, teamIds) {
  const wanted = new Set(teamIds)
  const ranks = new Map()
  const ordered = (transactions ?? [])
    .map((txn, index) => ({ txn, index, date: txnDate(txn) }))
    .filter(({ date }) => date?.slice(0, 4) === String(year))
    .sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)

  for (const { txn } of ordered) {
    if (!ARRIVAL_TRANSACTION_TYPES.has(txn.typeCode)) continue
    if (
      (txn.typeCode === 'SFA' || txn.typeCode === 'SGN') &&
      /minor league contract/i.test(txn.description ?? '')
    ) continue
    const teamId = txn.toTeam?.id
    if (!wanted.has(teamId) || ranks.has(teamId)) continue
    ranks.set(teamId, ranks.size)
  }
  return ranks
}

export function isRehabTxn(t) {
  return t.typeCode === 'ASG' && /rehab/i.test(t.description || '')
}

export function isRehabEndingTxn(t) {
  const c = t.typeCode
  if (REHAB_END_CODES.has(c)) return true
  if (c === 'ASG' && !isRehabTxn(t)) return true
  return c === 'SC' && mentionsInjuredList(t)
}

// --- THE OPEN STINT: one rule for the banner and the list (#1362) -------------
// The player page's banner (detectRehabAssignment, person/activity.js) and the
// Rehab Assignments list (gen-rehab.mjs, through rehabListRow) both call this,
// so they agree on every day. Before, each found the stint its own way and
// they disagreed for days (Beck Way, Gavin Stone, Blake Treinen, 2026).
//
// - THE END. The latest row that ends a stint (isRehabEndingTxn), with one
//   exception: MLB often files a plain "assigned to X" ASG row on the SAME day
//   as a rehab move (Treinen, 2026-08-18). That row is the bookkeeping of the
//   rehab move, not a new assignment, so it does not end anything. Any other
//   end on the same day as a rehab leg goes before the leg: the leg is open.
// - THE START. The FIRST rehab leg after that end, so a move from one rehab
//   club to the next (Way: NW Arkansas 08-18, Omaha 08-21) does not restart
//   the 30 days. A leg more than REHAB_MAX_DAYS after the start cannot be the
//   same assignment, so it starts a new one (Stone: 08-06, then 09-09).
// - THE CAP. Open through day REHAB_MAX_DAYS after the start, closed after.
// - NO WINDOW. The caller passes the player's whole feed (capped at `asOf`),
//   never a cut window that can drop the leg that started the stint.
//
// `asOf` (YYYY-MM-DD) is the day to answer for; a stint never carries across a
// season boundary. Returns { since, club, legs } — `legs` in date order, `club`
// the latest leg's club — or null.
const txnDay = (t) => txnDate(t).slice(0, 10)

export function openRehabStint(transactions, asOf) {
  const ts = (transactions ?? []).filter((t) => txnDate(t))
  const legs = ts.filter(isRehabTxn).sort((a, b) => txnDay(a).localeCompare(txnDay(b)))
  if (!legs.length) return null
  const legDays = new Set(legs.map(txnDay))
  const lastEnd = ts
    .filter((t) => isRehabEndingTxn(t) && !(t.typeCode === 'ASG' && legDays.has(txnDay(t))))
    .reduce((m, t) => (txnDay(t) > m ? txnDay(t) : m), '')
  let run = []
  for (const leg of legs) {
    if (txnDay(leg) < lastEnd) continue
    if (run.length && isoDaysBetween(txnDay(run[0]), txnDay(leg)) > REHAB_MAX_DAYS) run = []
    run.push(leg)
  }
  if (!run.length) return null
  const since = txnDay(run[0])
  if (asOf && since.slice(0, 4) < asOf.slice(0, 4)) return null
  if (asOf && isoDaysBetween(since, asOf) > REHAB_MAX_DAYS) return null
  return { since, club: run[run.length - 1].toTeam ?? null, legs: run }
}

// The Rehab Assignments list's row for one player, from his whole transaction
// feed, or null: a big leaguer (one leg came from an MLB club in `mlbIds`) on
// an open stint. gen-rehab.mjs adds position and level, and drops a stint whose
// club has played on without him (the 7-club-games rule needs game logs).
export function rehabListRow(transactions, mlbIds, asOf) {
  const stint = openRehabStint(transactions, asOf)
  if (!stint?.club?.id) return null
  const mlbLeg = stint.legs.find((t) => mlbIds.has(t.fromTeam?.id))
  if (!mlbLeg) return null
  const latest = stint.legs[stint.legs.length - 1]
  return {
    playerId: latest.person?.id ?? null,
    playerName: latest.person?.fullName || '',
    orgId: mlbLeg.fromTeam?.id ?? null,
    orgName: mlbLeg.fromTeam?.name || '',
    clubId: stint.club.id,
    clubName: stint.club.name || '',
    since: stint.since,
  }
}

// --- injured-list WORDING -----------------------------------------------------
// The injured list was called the DISABLED list until 2019, and statsapi never
// rewrote its history — a pre-2019 row still reads "…on the 10-day disabled
// list". The feed is not even self-consistent within one stint: Mookie Betts is
// PLACED on a 2018 "disabled list" and ACTIVATED from an "injured list" thirteen
// days later. A 2021 Framber Valdez row drops the hyphen entirely ("the 10 day
// disabled list").
//
// Testing only /injured list/ therefore made every consumer blind to the whole
// pre-2019 era: a player genuinely on the DL read as healthy, and a season lost
// to injury could not earn the career register's "Injured — missed season" note.
// The name test lives here ONCE rather than as a literal at each call site —
// person.js's IL detector and gap note, transactions/team.js's story filter, and
// isRehabEndingTxn above all key on it, and that is exactly the drift this
// module exists to prevent (see the header). Extend here, never re-inline.
export function mentionsInjuredList(t) {
  return /(injured|disabled) list/i.test(t.description || '')
}

// A placement on, or a transfer within, the injured list. The player page's
// activity timeline and career register both read it; it lives here so neither
// imports the other. Not transactions/vocabulary.js's isIlPlacementTxn, which
// leaves a transfer out; the two names keep the two meanings apart.
export function isIlPlacementOrTransferTxn(t) {
  return (
    t.typeCode === 'SC' &&
    mentionsInjuredList(t) &&
    /(placed|transferred)/i.test(t.description || '')
  )
}

// The "N-day" qualifier off a placement, hyphenated or not — '7' | '10' | '15' |
// '60', or null for a plain / full-season list with no day count at all.
export function injuredListDays(t) {
  return (t.description || '').match(/(\d+)[- ]day (?:injured|disabled) list/i)?.[1] ?? null
}
