import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVENTS, countsOf, matchupRates, rollPA } from '../src/lib/scout/roll.js'

const league = countsOf({ battersFaced: 1000, strikeOuts: 220, baseOnBalls: 80, hitByPitch: 10, hits: 230, doubles: 45, triples: 4, homeRuns: 30, groundOuts: 200, airOuts: 200 })

test('countsOf splits outs in play by the ground-out share', () => {
  assert.equal(league['1B'], 151)
  assert.equal(league.GO + league.FO, 1000 - 220 - 80 - 10 - 230)
  assert.equal(league.GO, league.FO)
  assert.equal(countsOf({ plateAppearances: 0 }), null)
})

test('league vs league plays at league rates and sums to 1', () => {
  const r = matchupRates(league, league, league)
  const total = EVENTS.reduce((s, e) => s + r[e], 0)
  assert.ok(Math.abs(total - 1) < 1e-9)
  assert.ok(Math.abs(r.K - 0.22) < 1e-9)
})

test('a strikeout pitcher raises the matchup K rate; a missing line plays as average', () => {
  const ace = countsOf({ battersFaced: 800, strikeOuts: 280, baseOnBalls: 50, hitByPitch: 5, hits: 150, doubles: 30, triples: 2, homeRuns: 18, groundOuts: 160, airOuts: 155 })
  assert.ok(matchupRates(league, ace, league).K > 0.3)
  assert.ok(Math.abs(matchupRates(null, null, league).K - 0.22) < 1e-9)
})

test('rollPA walks the cumulative rates and marks outs in scorebook notation', () => {
  const r = matchupRates(league, league, league)
  assert.equal(rollPA(r, () => 0).event, 'K')
  const seq = [0.9999, 0]
  const out = rollPA(r, () => seq.shift())
  assert.equal(out.event, 'FO')
  assert.equal(out.mark, 'F8')
})

test('a summed pitching line with plateAppearances 0 reads battersFaced', () => {
  assert.equal(countsOf({ plateAppearances: 0, battersFaced: 10, strikeOuts: 3, hits: 2, groundOuts: 2, airOuts: 3 }).pa, 10)
})
