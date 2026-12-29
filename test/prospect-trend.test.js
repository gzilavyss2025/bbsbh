import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  prospectTrendById,
  standingLabel,
  levelTier,
  tierLabel,
  confidenceState,
  confidenceLabel,
  movementState,
  LEVEL_STANDING_BANDS,
  deriveTrendMarks,
  ageEdgeFact,
  decimalAge,
  prospectCardView,
  prospectCardFor,
  packProspectTrend,
  trendNow,
  fetchProspectTrendNow,
  unpackProspectTrend,
} from '../src/api/prospects/trend.js'

const SNAPSHOT = {
  generatedAt: '2026-08-10',
  dataThrough: '2026-08-10',
  players: [
    { playerId: 111, group: 'hitting', sportId: 12, percentile: 72, qualified: true, movement: null },
    { playerId: 222, group: 'pitching', sportId: 11, percentile: null, qualified: false, movement: null },
  ],
}

test('prospectTrendById returns the row for a known playerId', () => {
  assert.deepEqual(prospectTrendById(SNAPSHOT, 111), SNAPSHOT.players[0])
})

test('prospectTrendById returns the unqualified row as-is, not null', () => {
  assert.deepEqual(prospectTrendById(SNAPSHOT, 222), SNAPSHOT.players[1])
})

test('prospectTrendById returns null for a player with no current-level line', () => {
  assert.equal(prospectTrendById(SNAPSHOT, 999), null)
})

test('prospectTrendById degrades to null on a missing/empty snapshot', () => {
  assert.equal(prospectTrendById(null, 111), null)
  assert.equal(prospectTrendById({}, 111), null)
})

// ---------------------------------------------------------------------------
// standingLabel — the /prospects cell says the percentile the way a broadcast
// says it, because "93rd" in a column two cells from an actual RANK column asks
// a reader to know it means a percentile, and then which end of it is good.
// ---------------------------------------------------------------------------

test('a high percentile is stated as the share of the level he is ahead of', () => {
  assert.equal(standingLabel(93, 'hitting'), 'Top 7% OPS')
  assert.equal(standingLabel(100, 'hitting'), 'Top 0% OPS')
  // The boundary belongs to the band it names.
  assert.equal(standingLabel(60, 'hitting'), 'Top 40% OPS')
})

test('a low percentile keeps its own number — "Bottom 12%", not "Top 88%"', () => {
  assert.equal(standingLabel(12, 'hitting'), 'Bottom 12% OPS')
  assert.equal(standingLabel(40, 'hitting'), 'Bottom 40% OPS')
})

test('the middle band is named, not printed as false precision', () => {
  // 41 through 59. A player one point either side of the median is not doing
  // two different things, and the sample cannot support the distinction.
  assert.equal(standingLabel(41, 'hitting'), 'Middle OPS')
  assert.equal(standingLabel(50, 'hitting'), 'Middle OPS')
  assert.equal(standingLabel(59, 'hitting'), 'Middle OPS')
})

test('every cell names the stat it ranks, because the column ranks two of them', () => {
  // No caption under the table defines this — the cell has to stand alone, and
  // a bat and an arm in the same column are not ranked on the same thing.
  assert.equal(standingLabel(98, 'pitching'), 'Top 2% ERA')
  assert.equal(standingLabel(12, 'pitching'), 'Bottom 12% ERA')
  // Higher is always better: percentileRank already inverts ERA, so a top
  // percentile means a LOW earned run average.
  assert.equal(standingLabel(98, 'hitting'), 'Top 2% OPS')
})

test('an unrecognised group still yields a readable band rather than nothing', () => {
  assert.equal(standingLabel(93, undefined), 'Top 7%')
})

test('a non-numeric percentile has no label — the caller renders "Too early"', () => {
  assert.equal(standingLabel(null, 'hitting'), null)
  assert.equal(standingLabel(undefined, 'hitting'), null)
  assert.equal(standingLabel(NaN, 'hitting'), null)
})

// ---------------------------------------------------------------------------
// levelTier — ProspectTrendPill's 5-dot rating, built by splitting
// standingLabel's own Bottom/Middle/Top bands in half rather than a fresh set
// of edges, so the dots and the spoken label never disagree about a boundary.
// ---------------------------------------------------------------------------

test('the Bottom band (<=40) splits into tiers 1 and 2 at its own midpoint', () => {
  assert.equal(levelTier(0), 1)
  assert.equal(levelTier(20), 1)
  assert.equal(levelTier(21), 2)
  assert.equal(levelTier(40), 2)
})

test('the Middle band (41-59) is entirely tier 3', () => {
  assert.equal(levelTier(41), 3)
  assert.equal(levelTier(50), 3)
  assert.equal(levelTier(59), 3)
})

test('the Top band (>=60) splits into tiers 4 and 5 at its own midpoint', () => {
  assert.equal(levelTier(60), 4)
  assert.equal(levelTier(79), 4)
  assert.equal(levelTier(80), 5)
  assert.equal(levelTier(100), 5)
})

test('a non-numeric percentile has no tier, same empty state as standingLabel', () => {
  assert.equal(levelTier(null), null)
  assert.equal(levelTier(undefined), null)
  assert.equal(levelTier(NaN), null)
})

// ---------------------------------------------------------------------------
// tierLabel — the non-color cue beside the dots.
// ---------------------------------------------------------------------------

test('tierLabel names all five standing bands', () => {
  assert.equal(tierLabel(1), 'Bottom')
  assert.equal(tierLabel(2), 'Below')
  assert.equal(tierLabel(3), 'Middle')
  assert.equal(tierLabel(4), 'Above')
  assert.equal(tierLabel(5), 'Top')
})

test('tierLabel has no label for an out-of-range or missing tier', () => {
  assert.equal(tierLabel(0), null)
  assert.equal(tierLabel(6), null)
  assert.equal(tierLabel(null), null)
})

test('the filter and both display surfaces share one standing-band vocabulary', () => {
  assert.deepEqual(LEVEL_STANDING_BANDS, ['All', 'Bottom', 'Below', 'Middle', 'Above', 'Top'])
  assert.deepEqual([1, 2, 3, 4, 5].map(tierLabel), LEVEL_STANDING_BANDS.slice(1))
})

// ---------------------------------------------------------------------------
// confidenceState — how much to trust the dot, keyed on the same PA/outs
// floor the percentile's own qualification gate uses.
// ---------------------------------------------------------------------------

test('confidenceState is null below the qualification floor', () => {
  assert.equal(confidenceState(39, 'hitting'), null)
  assert.equal(confidenceState(29, 'pitching'), null)
})

test('confidenceState is early from the floor up to 1.5x', () => {
  assert.equal(confidenceState(40, 'hitting'), 'early')
  assert.equal(confidenceState(59, 'hitting'), 'early')
  assert.equal(confidenceState(30, 'pitching'), 'early')
  assert.equal(confidenceState(44, 'pitching'), 'early')
})

test('confidenceState is building from 1.5x up to 3x', () => {
  assert.equal(confidenceState(60, 'hitting'), 'building')
  assert.equal(confidenceState(119, 'hitting'), 'building')
  assert.equal(confidenceState(45, 'pitching'), 'building')
  assert.equal(confidenceState(89, 'pitching'), 'building')
})

test('confidenceState is established at 3x and above', () => {
  assert.equal(confidenceState(120, 'hitting'), 'established')
  assert.equal(confidenceState(400, 'hitting'), 'established')
  assert.equal(confidenceState(90, 'pitching'), 'established')
})

test('confidenceState is null for an unrecognised group or non-finite sample size', () => {
  assert.equal(confidenceState(100, 'fielding'), null)
  assert.equal(confidenceState(NaN, 'hitting'), null)
  assert.equal(confidenceState(undefined, 'hitting'), null)
})

test('confidenceLabel names the three sample-confidence states consistently', () => {
  assert.equal(confidenceLabel('early'), 'Early sample')
  assert.equal(confidenceLabel('building'), 'Building sample')
  assert.equal(confidenceLabel('established'), 'Established sample')
  assert.equal(confidenceLabel(null), null)
})

test('movementState uses the same five-point claim floor on every surface', () => {
  assert.equal(movementState(null), null)
  assert.deepEqual(movementState({ delta: 4, sinceDate: '2026-07-20' }), {
    direction: 'steady', amount: 4, sinceDate: '2026-07-20',
  })
  assert.deepEqual(movementState({ delta: 5, sinceDate: '2026-07-20' }), {
    direction: 'up', amount: 5, sinceDate: '2026-07-20',
  })
  assert.deepEqual(movementState({ delta: -7, sinceDate: '2026-07-20' }), {
    direction: 'down', amount: 7, sinceDate: '2026-07-20',
  })
})

// ---------------------------------------------------------------------------
// deriveTrendMarks — chart points (with gaps for unqualified weeks) and
// promotion/demotion markers from a player's raw history series.
// ---------------------------------------------------------------------------

const h = (date, sportId, percentile, qualified = true) => ({ date, sportId, percentile, qualified, atLevel: true })

test('deriveTrendMarks plots a point per week, using null for an unqualified week', () => {
  const history = [h('2026-04-06', 12, 55), h('2026-04-13', 12, null, false), h('2026-04-20', 12, 62)]
  const { points } = deriveTrendMarks(history)
  assert.deepEqual(points, [
    { date: '2026-04-06', percentile: 55 },
    { date: '2026-04-13', percentile: null },
    { date: '2026-04-20', percentile: 62 },
  ])
})

test('deriveTrendMarks marks a promotion (sportId decreases) as "up"', () => {
  const history = [h('2026-04-06', 13, 70), h('2026-04-13', 13, 75), h('2026-04-20', 12, 60)]
  const { promotions } = deriveTrendMarks(history)
  assert.deepEqual(promotions, [{ date: '2026-04-20', fromSportId: 13, toSportId: 12, direction: 'up' }])
})

test('deriveTrendMarks marks a demotion (sportId increases) as "down"', () => {
  const history = [h('2026-04-06', 11, 40), h('2026-04-13', 12, 45)]
  const { promotions } = deriveTrendMarks(history)
  assert.deepEqual(promotions, [{ date: '2026-04-13', fromSportId: 11, toSportId: 12, direction: 'down' }])
})

test('deriveTrendMarks reports no promotions for a player who never changed levels', () => {
  const history = [h('2026-04-06', 12, 40), h('2026-04-13', 12, 45)]
  assert.deepEqual(deriveTrendMarks(history).promotions, [])
})

// #1358. Every row before 2026-10-01 summed the season over every level; the
// 10-01 row was the first one-level row. Drawn as one line, the change of
// method read as a change in play. Josue Briceño (800522), AAA: 80, 80, then 8.
test('deriveTrendMarks drops summed-season rows, so they do not join the one-level point (#1358)', () => {
  const summed = (date, sportId, percentile) => ({ date, sportId, percentile, qualified: true, atLevel: false })
  const history = [summed('2026-09-29', 11, 80), summed('2026-09-30', 11, 80), h('2026-10-01', 11, 8)]
  assert.deepEqual(deriveTrendMarks(history).points, [{ date: '2026-10-01', percentile: 8 }])
})

test('deriveTrendMarks drops a row with no atLevel field at all, the shape every row had before #1358', () => {
  const old = (date, sportId, percentile) => ({ date, sportId, percentile, qualified: true })
  const history = [old('2026-09-29', 13, 82), old('2026-09-30', 12, 82), h('2026-10-01', 12, 70)]
  const { points, promotions } = deriveTrendMarks(history)
  assert.deepEqual(points, [{ date: '2026-10-01', percentile: 70 }])
  // A level change across the dropped rows has no point to stand on.
  assert.deepEqual(promotions, [])
})

test('deriveTrendMarks degrades to empty arrays for a missing/empty history', () => {
  assert.deepEqual(deriveTrendMarks(null), { points: [], promotions: [] })
  assert.deepEqual(deriveTrendMarks([]), { points: [], promotions: [] })
})

// ---------------------------------------------------------------------------
// ageEdgeFact — only renders past a real 1-year edge, in either direction.
// ---------------------------------------------------------------------------

test('ageEdgeFact reports "younger" when the player is below the level average', () => {
  assert.deepEqual(ageEdgeFact(19, 21.1), { years: 2.1, direction: 'younger' })
})

test('ageEdgeFact reports "older" when the player is above the level average', () => {
  assert.deepEqual(ageEdgeFact(27, 24), { years: 3, direction: 'older' })
})

test('ageEdgeFact is null under the 1-year floor', () => {
  assert.equal(ageEdgeFact(21, 21.9), null)
  assert.equal(ageEdgeFact(21, 20.1), null)
})

test('ageEdgeFact is null without both a real age and a real level average', () => {
  assert.equal(ageEdgeFact(null, 21), null)
  assert.equal(ageEdgeFact(19, null), null)
  assert.equal(ageEdgeFact(NaN, 21), null)
})

// #1278: the level average is a decimal (scripts/lib/prospectAgeBenchmark.mjs),
// so the player's age must be one too. The file's own generatedAt is the clock.
const GENERATED_AT = '2026-09-30T14:58:54.796Z'

test('decimalAge uses the benchmark divisor and clock, and is null without a real birth date or clock', () => {
  assert.equal(decimalAge('2000-02-10', GENERATED_AT).toFixed(2), '26.64')
  assert.equal(decimalAge(null, GENERATED_AT), null)
  assert.equal(decimalAge('not-a-date', GENERATED_AT), null)
  assert.equal(decimalAge('2000-02-10', undefined), null)
})

test('a whole-year age turned a 0.6-year gap into "1.5 yrs younger"; the decimal age shows no fact', () => {
  // Born 1999-11-01: 26.92 years old, statsapi currentAge 26. Level average 27.5.
  assert.deepEqual(ageEdgeFact(26, 27.5), { years: 1.5, direction: 'younger' }) // the old feed
  assert.equal(ageEdgeFact(decimalAge('1999-11-01', GENERATED_AT), 27.5), null)
})

test('Garrett Hawkins (AAA, level average 27.7): 1.1 yrs younger, not 1.7', () => {
  const hawkins = decimalAge('2000-02-10', GENERATED_AT) // currentAge 26
  assert.deepEqual(ageEdgeFact(hawkins, 27.7), { years: 1.1, direction: 'younger' })
})

// ---------------------------------------------------------------------------
// prospectCardView — the Prospect Card's whole view model, one entry point.
// ---------------------------------------------------------------------------

test('prospectCardView is state "none" for a player with no trend row, but keeps a real age edge', () => {
  assert.deepEqual(prospectCardView(null, 19, 21.1), { state: 'none', ageEdge: { years: 2.1, direction: 'younger' } })
})

test('prospectCardView is state "unqualified" with the real count and floor', () => {
  const entry = { group: 'hitting', qualified: false, sampleSize: 22, populationSize: 84 }
  assert.deepEqual(prospectCardView(entry, 19, 21.1), {
    state: 'unqualified',
    metric: 'OPS',
    sampleSize: 22,
    floor: 40,
    ageEdge: { years: 2.1, direction: 'younger' },
    tenure: null,
  })
})

test('prospectCardView threads a caller-supplied tenure fact through untouched, in both unqualified and qualified states', () => {
  const tenure = { sampleSize: 22, median: 332, pct: 7, unit: 'pa', n: 318 }
  const unqualified = { group: 'hitting', qualified: false, sampleSize: 22, populationSize: 84 }
  assert.deepEqual(prospectCardView(unqualified, 19, 21.1, tenure).tenure, tenure)

  const qualified = { group: 'hitting', sportId: 12, percentile: 93, qualified: true, sampleSize: 150, populationSize: 84 }
  assert.deepEqual(prospectCardView(qualified, 19, 21.1, tenure).tenure, tenure)
})

test('prospectCardView is state "qualified" with tier, confidence, and trend all derived', () => {
  const entry = {
    group: 'hitting',
    sportId: 12,
    percentile: 93,
    qualified: true,
    sampleSize: 150,
    populationSize: 84,
    movement: { delta: 9, sinceDate: '2026-07-27' },
    history: [
      { date: '2026-08-03', sportId: 12, percentile: 84, qualified: true, atLevel: true },
      { date: '2026-08-10', sportId: 12, percentile: 93, qualified: true, atLevel: true },
    ],
  }
  const view = prospectCardView(entry, 19, 21.1)
  assert.equal(view.state, 'qualified')
  assert.equal(view.percentile, 93)
  assert.equal(view.standing, 'Top 7% OPS')
  assert.equal(view.tier, 5)
  assert.equal(view.tierLabel, 'Top')
  assert.equal(view.confidence, 'established')
  assert.equal(view.floor, 40)
  assert.equal(view.populationSize, 84)
  assert.deepEqual(view.movement, { delta: 9, sinceDate: '2026-07-27' })
  assert.deepEqual(view.ageEdge, { years: 2.1, direction: 'younger' })
  assert.equal(view.trend.points.length, 2)
  assert.deepEqual(view.trend.promotions, [])
})

// ---------------------------------------------------------------------------
// prospectCardFor — #1359. The percentile and population come from the trend
// row's level, so the level the card names and the level-average age must
// come from that row too, not from his live team.
// ---------------------------------------------------------------------------

const CARD_SNAPSHOT = { generatedAt: '2026-10-01T05:00:00.000Z', levelAverageAge: { 12: 24.6, 13: 23.5 } }

test('prospectCardFor names the trend row\'s level, not a fall-league live team (Core Jackson, #1359)', () => {
  // Live team: Salt River Rafters (fall league, 17). Trend row: AA, 49th of 640.
  const entry = { group: 'hitting', sportId: 12, percentile: 49, qualified: true, sampleSize: 103, populationSize: 640, history: [] }
  const card = prospectCardFor(CARD_SNAPSHOT, entry, '2003-10-01', 17)
  assert.equal(card.sportId, 12)
  // levelAverageAge[17] does not exist; the AA average does: 24.6 - 23.0.
  assert.deepEqual(card.view.ageEdge, { years: 1.6, direction: 'younger' })
})

test('prospectCardFor compares his age with the trend row\'s level average (Henry Lalane, #1359)', () => {
  // Live team: Richmond (AA, 12). Trend row: A+, 70th of 793.
  const entry = { group: 'pitching', sportId: 13, percentile: 70, qualified: true, sampleSize: 112, populationSize: 793, history: [] }
  const card = prospectCardFor(CARD_SNAPSHOT, entry, '2004-01-01', 12)
  assert.equal(card.sportId, 13)
  // 22.75 against the A+ 23.5 is under the 1-year floor: no fact. Against the
  // AA 24.6 it printed a false "1.9 yrs younger".
  assert.equal(card.view.ageEdge, null)
})

test('prospectCardFor falls back to the live level with no trend row, and to null with neither', () => {
  const card = prospectCardFor(CARD_SNAPSHOT, null, '2003-10-01', 12)
  assert.equal(card.sportId, 12)
  assert.equal(card.view.state, 'none')
  assert.deepEqual(card.view.ageEdge, { years: 1.6, direction: 'younger' })
  const bare = prospectCardFor(null, null, null, undefined)
  assert.equal(bare.sportId, null)
  assert.deepEqual(bare.view, { state: 'none', ageEdge: null })
})

// ---------------------------------------------------------------------------
// pack / unpack (#1269) — the file ships with the week dates stored once and
// each history row as an array, because the phone parses the whole file.
// ---------------------------------------------------------------------------

const PLAIN = {
  generatedAt: '2026-09-30T05:00:00.000Z',
  dataThrough: '2026-09-30',
  levelAverageAge: { 11: 26.1, 12: 24.2 },
  players: [
    {
      playerId: 111,
      group: 'hitting',
      sportId: 11,
      percentile: 72,
      qualified: true,
      sampleSize: 210,
      populationSize: 84,
      movement: { delta: 9, sinceDate: '2026-09-09' },
      history: [
        { date: '2026-09-02', sportId: 12, percentile: 50, qualified: true, atLevel: false },
        { date: '2026-09-09', sportId: 12, percentile: 63, qualified: true, atLevel: true },
        { date: '2026-09-30', sportId: 11, percentile: 72, qualified: true, atLevel: true },
      ],
    },
    {
      playerId: 222,
      group: 'pitching',
      sportId: 12,
      percentile: null,
      qualified: false,
      sampleSize: 9,
      populationSize: 60,
      movement: null,
      history: [
        { date: '2026-09-09', sportId: 12, percentile: null, qualified: false, atLevel: false },
        { date: '2026-09-30', sportId: 12, percentile: null, qualified: false, atLevel: true },
      ],
    },
  ],
}

test('pack then unpack gives back the same snapshot, row for row', () => {
  assert.deepEqual(unpackProspectTrend(packProspectTrend(PLAIN)), PLAIN)
})

test('a qualified row with no percentile survives the round trip', () => {
  const odd = structuredClone(PLAIN)
  odd.players[0].history[1] = { date: '2026-09-09', sportId: 12, percentile: null, qualified: true, atLevel: true }
  assert.deepEqual(unpackProspectTrend(packProspectTrend(odd)), odd)
})

test('a one-level row and a summed-season row keep their atLevel through the round trip (#1358)', () => {
  const back = unpackProspectTrend(packProspectTrend(PLAIN))
  assert.deepEqual(back.players[0].history.map((r) => r.atLevel), [false, true, true])
  assert.deepEqual(back.players[1].history.map((r) => r.atLevel), [false, true])
})

test('a file packed before #1358 has no atLevel, so unpack marks every row as not one-level', () => {
  const v1 = {
    generatedAt: '2026-10-01T05:00:00.000Z',
    packed: 1,
    historyDates: ['2026-09-30', '2026-10-01'],
    players: [{ playerId: 800522, group: 'hitting', history: [[0, 11, 80], [1, 11, 8]] }],
  }
  const rows = unpackProspectTrend(v1).players[0].history
  assert.deepEqual(rows.map((r) => r.atLevel), [false, false])
  assert.deepEqual(deriveTrendMarks(rows).points, [])
})

test('the packed shape is marked and does not repeat a date per row', () => {
  const packed = packProspectTrend(PLAIN)
  assert.ok(packed.packed)
  assert.equal(JSON.stringify(packed).split('2026-09-02').length - 1, 1)
})

test('unpack returns an old-shape snapshot unchanged', () => {
  assert.equal(unpackProspectTrend(PLAIN), PLAIN)
})

test('unpack tolerates null, {} and a packed snapshot with no players', () => {
  assert.equal(unpackProspectTrend(null), null)
  assert.deepEqual(unpackProspectTrend({}), {})
  const empty = { ...PLAIN, players: [] }
  assert.deepEqual(unpackProspectTrend(packProspectTrend(empty)), empty)
})

// ---------------------------------------------------------------------------
// prospect-trend-now.json — the same rows without `history`, for the surfaces that show
// today's standing. The history is 95% of the full file, and only the trend chart draws it.
// ---------------------------------------------------------------------------
test('trendNow is every row and field of the full file but history, and leaves its input alone', () => {
  const full = structuredClone(PLAIN)
  const now = trendNow(full)
  assert.deepEqual(full, PLAIN)
  assert.equal(now.generatedAt, PLAIN.generatedAt)
  for (const p of PLAIN.players) {
    const { history: _history, ...rest } = p
    assert.deepEqual(prospectTrendById(now, p.playerId), rest)
  }
  assert.equal(now.players.length, PLAIN.players.length)
})

test('fetchProspectTrendNow reads the small file, and a failure is an empty board', async () => {
  const real = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return { ok: false, status: 404 }
  }
  try {
    assert.deepEqual((await fetchProspectTrendNow()).players, [])
    assert.deepEqual(urls, ['/data/prospect-trend-now.json'])
  } finally {
    globalThis.fetch = real
  }
})
