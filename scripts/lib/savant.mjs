// Shared Baseball Savant helpers for the nightly generators.
//
// Savant is CORS-open and undocumented (docs/data-enrichment.md §3). Two
// generators now read its CSV leaderboards — gen-savant-percentiles.mjs (season
// percentile ranks, for the player page's percentile strip) and
// gen-savant-matchup.mjs (the raw rates behind the matchup callouts) — so the
// CSV parser and the one leaderboard both of them hit live here instead of
// being copied into each.
//
// EVERY CALLER MUST FAIL SOFT. These endpoints rename columns without notice,
// and a rename does not error: the column simply comes back empty (see
// gen-savant-percentiles.mjs's RAW_METRICS note). Check coverage, warn loudly
// in the job log, and let the previous night's committed file stand.

import { withRetry } from './net/retry.mjs'
import { median as plainMedian, round1 } from '../../src/lib/math/number.js'
import { csvObjects, parseCsv } from '../../src/lib/csv/parse.js'

// The CSV reader lives in src/lib/csv/ so the app can import it too (the Matchup
// Scout head-to-head). Re-exported here so every generator's import stays as is.
export { parseCsv, csvObjects }

// '' / null / non-numeric -> null, so a blanked column reads as absent rather
// than as 0. Every rate in this app degrades to "no note" on null.
export function num(v) {
  if (v === '' || v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Savant's `custom` leaderboard, which takes an arbitrary column selection and
// serves BOTH roles off one URL shape. `type` is 'batter' | 'pitcher'.
//
// THE TRAP: the selection ids are not the percentile board's column names, and
// an id Savant has renamed does not error — it returns a column of blanks.
// `oz_swing_percent` is the chase rate here; `iz_swing_percent` and `obp` are
// both accepted and both come back EMPTY (verified 2026-08-20). Verify any new
// id against a live response before adding it.
//
// `allowEmpty` (here and in fetchArsenalBoard) takes a board with a header and no rows as no
// rows. It then requires the player_id column, so an error page is not read as an empty board.
export async function fetchCustomBoard(type, { season, selections, min = 25, attempts = 4, allowEmpty = false }) {
  const url =
    `https://baseballsavant.mlb.com/leaderboard/custom` +
    `?year=${season}&type=${type}&filter=&min=${min}` +
    `&selections=${selections.join(',')}` +
    `&chart=false&x=k_percent&y=k_percent&r=no&chartType=beeswarm` +
    `&sort=k_percent&sortDir=desc&csv=true`
  return fetchSavantCsv(`Savant custom ${type}`, url, { attempts, allowEmpty, columns: allowEmpty ? ['player_id'] : [] })
}

// Any Savant CSV leaderboard by full URL; the boards above and below are calls to it. The caller owns the URL, so it owns the trap
// that comes with it: check the columns it reads against a live response.
// `columns` are header names the caller reads: a header that lost one throws,
// even on a body with no rows. `allowEmpty` makes a header-only body no rows
// instead of an error (a per-club board where one club may have none).
//
// Savant refuses a cold connection often enough that a single-shot nightly job fails on it —
// observed repeatedly on 2026-08-20 as a 10s connect timeout that succeeded on the immediate
// retry. Linear backoff (net/retry.mjs), and the LAST failure is rethrown so the job still dies
// loudly rather than committing a thin file.
export async function fetchSavantCsv(label, url, { attempts = 4, columns = [], allowEmpty = false } = {}) {
  const read = async () => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    const header = (parseCsv(text.replace(/^\uFEFF/, ''))[0] ?? []).map((n) => n.trim())
    const lost = columns.filter((c) => !header.includes(c))
    if (lost.length) throw new Error(`expected column ${lost.join(', ')} not found`)
    const rows = csvObjects(text)
    if (!rows.length && !allowEmpty) throw new Error('empty response')
    return rows
  }
  return withRetry(read, { tries: attempts, delayMs: 2500, label })
}

// How many days into a season gen-savant-matchup.mjs's floors may still be out of reach. The last
// one met is BATTER_PA_MIN below, 40 plate appearances against one pitch type. Against four-seamers
// the first batter got there on day 18 in 2023, 21 in 2026, 30 in 2024 and 34 in 2025 at the latest
// (read off Savant every 3-4 days). The last two seasons opened overseas, a week before the rest.
export const MATCHUP_FLOOR_DAYS = 35

// Savant's `pitch-arsenal-stats` leaderboard — a direct per-pitch-type join,
// one row per (player_id, pitch_type), identical columns for both roles. Feeds
// gen-savant-matchup.mjs's Family C (a hitter against one specific pitch).
// `min` is Savant's own PA/pitches floor on the response; the generator
// re-applies its own, stricter, per-role floors on top of what comes back.
export async function fetchArsenalBoard(type, { season, min = 10, attempts = 4, allowEmpty = false }) {
  const url =
    `https://baseballsavant.mlb.com/leaderboard/pitch-arsenal-stats` +
    `?type=${type}&pitchType=&year=${season}&team=&min=${min}&csv=true`
  return fetchSavantCsv(`Savant arsenal ${type}`, url, { attempts, allowEmpty, columns: allowEmpty ? ['player_id'] : [] })
}

// Mean and population SD of one numeric column, over the rows that have it.
// Returns null when the column is too thin to z-score against — the caller
// then simply builds no note on that axis, rather than dividing by a
// meaningless spread.
export function meanSd(rows, key, minRows = 50) {
  const v = rows.map((r) => num(r[key])).filter((x) => x != null)
  if (v.length < minRows) return null
  const m = v.reduce((a, b) => a + b, 0) / v.length
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length)
  return sd > 0 ? { m: round1(m), sd: round1(sd), n: v.length } : null
}

// meanSd, GROUPED by another column — the arsenal board's per-pitch-type
// league baseline, one meanSd() per group. A lower default minRows than
// meanSd's own 50: split-finger has only ~79 qualified pitchers leaguewide, and
// a per-type baseline has to exist for the thin pitch types or their notes can
// never build — the exact "all fastball" trap gen-savant-matchup.mjs's own
// tuning constants exist to avoid.
export function meanSdGrouped(rows, groupKey, valueKey, minRows = 15) {
  const byGroup = new Map()
  for (const r of rows) {
    const g = r[groupKey]
    if (!g) continue
    if (!byGroup.has(g)) byGroup.set(g, [])
    byGroup.get(g).push(r)
  }
  const out = {}
  for (const [g, groupRows] of byGroup) {
    const stat = meanSd(groupRows, valueKey, minRows)
    if (stat) out[g] = stat
  }
  return out
}

// One decimal is the storage precision. DISPLAY rounds to whole percentages
// (src/api/matchup/notes.js) — a tenth of a point on a chase rate is a
// database talking, not a game note — but the z-score wants the tenth.
// Re-exported: callers import round1 from here (same one-decimal rounding).
export { round1 }

// Median of an array of numbers — the value at the middle of the sorted list,
// averaging the two middle values when the count is even. Used instead of a
// mean for the pctstrip's league-baseline figure (gen-savant-percentiles.mjs):
// a percentile rank puts the median observation at 50 BY CONSTRUCTION, so the
// median is the one summary that agrees with the strip's already-drawn
// 50th-percentile reference line. A mean over a bulk leaderboard would not —
// and getting a mean right per metric would need reinventing a different
// weighting denominator for each one (PA for xwOBA, batted-ball events for
// EV, swings for bat speed, ...), which the median sidesteps entirely.
export function median(values) {
  const m = plainMedian(values)
  if (m == null) return null
  // round1 on BOTH branches — an odd-length list's middle value comes straight
  // off a raw Savant column (e.g. 72.13707063) and needs the same one-decimal
  // storage precision the even-length average already gets, or the file would
  // carry two different precisions depending on a population's parity alone.
  return round1(m)
}

// The per-metric median of `rawMap`'s values, over the INTERSECTION of
// `pctMap` and `rawMap` — only ids that have a non-null value in BOTH maps
// for that key. That intersection is, by definition, the population whose
// 50th percentile the strip's reference line already draws: computing the
// median over a wider or narrower population would draw a line and print a
// number that disagree. A metric whose intersection is thinner than `floor`
// is left out of the result entirely rather than printing a baseline off a
// handful of players.
export function medianRates(pctMap, rawMap, keys, floor) {
  const out = {}
  for (const key of keys) {
    const values = Object.keys(pctMap)
      .filter((id) => pctMap[id][key] != null && rawMap[id]?.[key] != null)
      .map((id) => rawMap[id][key])
    if (values.length >= floor) out[key] = median(values)
  }
  return out
}

const PITCH_USAGE_MIN = 15 // percent of a pitcher's OWN pitches — "a pitch he throws 4% of the time isn't what this at-bat is about"
const PITCH_THROWN_MIN = 150 // pitches thrown, gates a pitcher's own pitch rows
const BATTER_PA_MIN = 40 // plate appearances vs one pitch type, gates a hitter's rows (the payload-size floor, docs/scratch spec)
// Regression weight, in PITCHES SEEN — whiff is already ~94% stable, so it
// barely needs regressing toward the pitch type's own league mean. K=200
// collapsed the prototype to 3 notes across 6 games and lost every good one;
// K=50 gave 9, about 1.5 a game — the right volume for a 2-5 slot surface.
const WHIFF_REGRESS_K = 50

export const regress = (raw, n, leagueMean) =>
  leagueMean == null ? raw : (raw * n + leagueMean * WHIFF_REGRESS_K) / (n + WHIFF_REGRESS_K)

// A single global "pitches seen" floor makes this ALL FASTBALL — a splitter
// specialist's batters never clear a floor tuned for four-seamers. The
// regression above (toward the TYPE's own mean, weighted by pitches seen)
// is what keeps a thin-sample curveball or sweeper row honest instead of
// excluding it outright; the flat PA_MIN here is the payload-size floor only.
export function batterArsenalMap(rows, leagueBat) {
  const map = {}
  for (const r of rows) {
    const id = r.player_id
    const type = r.pitch_type
    if (!id || !type) continue
    const pa = num(r.pa)
    const pitches = num(r.pitches)
    const whiff = num(r.whiff_percent)
    const ba = num(r.ba)
    const estWoba = num(r.est_woba)
    if (pa == null || pitches == null || whiff == null || pa < BATTER_PA_MIN) continue
    const lg = leagueBat[type]?.m
    if (!map[id]) map[id] = {}
    map[id][type] = {
      whiff: round1(regress(whiff, pitches, lg)),
      ba: ba == null ? null : Math.round(ba * 1000) / 1000,
      estWoba: estWoba == null ? null : Math.round(estWoba * 1000) / 1000,
      pa,
    }
  }
  return map
}

// Gate the PITCH, not just the players: a pitcher's own row for a pitch type
// only counts once it's a real part of his repertoire. `xwoba` is Savant's
// est_woba against that pitch, null when blank (the row still ships).
export function pitcherArsenalMap(rows, leaguePit) {
  const map = {}
  for (const r of rows) {
    const id = r.player_id
    const type = r.pitch_type
    if (!id || !type) continue
    const usage = num(r.pitch_usage)
    const pitches = num(r.pitches)
    const whiff = num(r.whiff_percent)
    if (usage == null || pitches == null || whiff == null) continue
    if (usage < PITCH_USAGE_MIN || pitches < PITCH_THROWN_MIN) continue
    const lg = leaguePit[type]?.m
    const xwoba = num(r.est_woba)
    if (!map[id]) map[id] = {}
    map[id][type] = {
      usage: round1(usage),
      whiff: round1(regress(whiff, pitches, lg)),
      xwoba: xwoba == null ? null : Math.round(xwoba * 1000) / 1000,
    }
  }
  return map
}

// --- the percentile-rankings board (shared by the nightly and the hand-run history) ---

// Savant's own player-page percentile widget columns, trimmed to the 5–7
// most scorebook-relevant per role. Mapped to short output keys (war.json's
// convention) to keep the committed file small across ~1,100 rows.
export const METRICS = {
  bat: {
    xwoba: 'xwoba',
    exit_velocity: 'ev',
    hard_hit_percent: 'hardHit',
    brl_percent: 'brl',
    chase_percent: 'chase',
    sprint_speed: 'sprintSpeed',
    // Bat-tracking percentiles the percentile-rankings board already reports
    // — free, since fetchPercentiles('batter') is fetched nightly regardless
    // (issue #937). No pitcher analog, so METRICS.pit stays untouched.
    bat_speed: 'batSpeed',
    squared_up_rate: 'squaredUp',
    swing_length: 'swingLength',
    // Glove rows (#2972): Savant's own percentiles, on the same board.
    arm_strength: 'arm',
    oaa: 'oaa',
  },
  pit: {
    xera: 'xera',
    k_percent: 'k',
    bb_percent: 'bb',
    whiff_percent: 'whiff',
    chase_percent: 'chase',
    fb_velocity: 'fbVelo',
    hard_hit_percent: 'hardHit',
  },
}

const OPTIONAL_COLUMNS = new Set(['arm_strength', 'oaa'])

export async function fetchPercentiles(type, season) {
  const url =
    `https://baseballsavant.mlb.com/leaderboard/percentile-rankings` +
    `?type=${type}&year=${season}&csv=true`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Savant percentile-rankings ${type}: HTTP ${res.status}`)
  const text = await res.text()
  const rows = parseCsv(text.replace(/^﻿/, ''))
  if (!rows.length) throw new Error(`Savant percentile-rankings ${type}: empty response`)

  const [header, ...data] = rows
  const colIndex = {}
  header.forEach((name, i) => { colIndex[name] = i })

  const wanted = METRICS[type === 'batter' ? 'bat' : 'pit']
  for (const col of ['player_id', ...Object.keys(wanted)]) {
    // The Glove columns (#2972) are extras: a missing one drops that row, not the run.
    if (!(col in colIndex) && OPTIONAL_COLUMNS.has(col)) {
      console.warn(`Savant percentile-rankings CSV: no '${col}' column — that row drops for every player`)
      continue
    }
    if (!(col in colIndex)) {
      throw new Error(
        `Savant percentile-rankings CSV: expected column '${col}' not found — layout may have changed`,
      )
    }
  }

  const map = {}
  for (const r of data) {
    const id = r[colIndex.player_id]
    if (!id) continue
    const entry = {}
    let hasAny = false
    for (const [srcCol, outKey] of Object.entries(wanted)) {
      const raw = r[colIndex[srcCol]]
      const n = raw === '' || raw == null ? null : Number(raw)
      entry[outKey] = Number.isFinite(n) ? n : null
      if (entry[outKey] != null) hasAny = true
    }
    if (hasAny) map[id] = entry
  }
  return map
}

// Savant's raw-value boards (baserunning run value, pop time, framing) carry no
// percentile, so the generator ranks each player within the board's own
// qualified rows (#2972). `values` is { id: number }; returns { id: 0-100 }.
// Percentile = share of OTHER players he beats (ties count half), rounded.
// `lowerIsBetter` flips it (pop time), so a high percentile is always good.
// Why not percentileAmong (lib/ovr/build.mjs) or percentileRank (lib/prospectPercentile.mjs)
// (#3023): these ranks sit in rows beside Savant's own, which run 0 to 100 with the best at
// 100. Both divide by the whole pool, so neither reaches both ends (percentileAmong gives
// the best of 94 catchers 99.5, percentileRank gives him 99), and a framing leader would
// read 99th beside Savant's 100th.
export function rankPercentiles(values, { lowerIsBetter = false } = {}) {
  const ids = Object.keys(values).filter((id) => Number.isFinite(values[id]))
  const out = {}
  if (ids.length < 2) return out
  for (const id of ids) {
    const v = values[id]
    let beats = 0
    for (const other of ids) {
      if (other === id) continue
      const w = values[other]
      if (lowerIsBetter ? v < w : v > w) beats += 1
      else if (v === w) beats += 0.5
    }
    out[id] = Math.round((beats / (ids.length - 1)) * 100)
  }
  return out
}

// The pool one ranked board ranked its metric in: every id it gave a percentile, counted off the
// board itself, so a `fillOnly` merge that skips a player Savant already ranked still counts him
// (#3064). null when the board is missing or came back empty, so the card falls back rather than
// printing "of 0".
export function rankedPool(ranked, key) {
  const n = Object.keys(ranked.find((b) => b.key === key)?.pct ?? {}).length
  return n > 0 ? n : null
}
