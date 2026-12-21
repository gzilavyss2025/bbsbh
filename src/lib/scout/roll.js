// THE MATCHUP ROLLER's math (the Scout's Roll section). Pure: no fetch, no
// React. One plate appearance between a hitter and a pitcher, drawn from both
// season lines against the league's, the way a tabletop dice game does it with
// cards, but with one random number instead of dice and a table.
//
// THE MODEL. Each line becomes per-PA rates for nine outcomes (EVENTS). Each
// rate is regressed toward the league by PRIOR league PAs, so a 20-PA reliever
// plays close to average. Hitter and pitcher combine by the odds-ratio rule
// (log5 for many outcomes): weight_i = hitter_i * pitcher_i / league_i, then
// normalise. The app keeps no game state: the paper scorebook holds the bases,
// the outs and the inning.

export const EVENTS = ['K', 'BB', 'HBP', '1B', '2B', '3B', 'HR', 'GO', 'FO']
const PRIOR = 150

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// Counts for the nine outcomes from a Stats API hitting or pitching stat
// object (plateAppearances or battersFaced). Outs in play are what is left
// after K, BB, HBP and hits; they split by the line's ground-out share.
// Null when the line has no PA.
export function countsOf(stat) {
  if (!stat) return null
  const pa = num(stat.plateAppearances) || num(stat.battersFaced)
  if (pa <= 0) return null
  const k = num(stat.strikeOuts)
  const bb = num(stat.baseOnBalls)
  const hbp = num(stat.hitByPitch)
  const h = num(stat.hits)
  const d = num(stat.doubles)
  const t = num(stat.triples)
  const hr = num(stat.homeRuns)
  const go = num(stat.groundOuts)
  const ao = num(stat.airOuts)
  const outs = Math.max(0, pa - k - bb - hbp - h)
  const goShare = go + ao > 0 ? go / (go + ao) : 0.5
  return {
    pa,
    K: k,
    BB: bb,
    HBP: hbp,
    '1B': Math.max(0, h - d - t - hr),
    '2B': d,
    '3B': t,
    HR: hr,
    GO: outs * goShare,
    FO: outs * (1 - goShare),
  }
}

const ratesOf = (c) => Object.fromEntries(EVENTS.map((e) => [e, c[e] / c.pa]))

// Per-PA rates, regressed toward the league by PRIOR PAs.
function regressed(c, league) {
  if (!c) return league
  return Object.fromEntries(EVENTS.map((e) => [e, (c[e] + PRIOR * league[e]) / (c.pa + PRIOR)]))
}

// The matchup's probability for each event, summing to 1. Takes counts from
// countsOf; a missing hitter or pitcher line plays as league average.
export function matchupRates(hitter, pitcher, leagueCounts) {
  const league = ratesOf(leagueCounts)
  const b = regressed(hitter, league)
  const p = regressed(pitcher, league)
  const w = EVENTS.map((e) => (league[e] > 0 ? (b[e] * p[e]) / league[e] : 0))
  const total = w.reduce((s, x) => s + x, 0)
  return Object.fromEntries(EVENTS.map((e, i) => [e, w[i] / total]))
}

// Where an out in play goes, in scorebook notation. Rough shares, for the page
// to read like a scorebook; they do not come from either player's line.
const GROUND = [['6-3', 0.3], ['4-3', 0.25], ['5-3', 0.2], ['3U', 0.15], ['1-3', 0.1]]
const AIR = [['F8', 0.28], ['F7', 0.22], ['F9', 0.22], ['P6', 0.1], ['P4', 0.1], ['P5', 0.08]]

const LABEL = {
  K: 'Strikeout',
  BB: 'Walk',
  HBP: 'Hit by pitch',
  '1B': 'Single',
  '2B': 'Double',
  '3B': 'Triple',
  HR: 'Home run',
  GO: 'Ground out',
  FO: 'Fly out',
}

function pick(table, r) {
  let acc = 0
  for (const [k, w] of table) {
    acc += w
    if (r < acc) return k
  }
  return table[table.length - 1][0]
}

// One plate appearance. `rand` is () => [0, 1), injectable for tests.
// Returns { event, label, mark }: mark is what goes in the scorebook box.
export function rollPA(rates, rand = Math.random) {
  const r = rand()
  let acc = 0
  let event = EVENTS[EVENTS.length - 1]
  for (const e of EVENTS) {
    acc += rates[e]
    if (r < acc) {
      event = e
      break
    }
  }
  const mark = event === 'GO' ? pick(GROUND, rand()) : event === 'FO' ? pick(AIR, rand()) : event
  return { event, label: LABEL[event], mark }
}
