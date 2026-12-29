// The nightly job's input gates: a game-prep step runs only when an MLB game
// (spring training included) is scheduled soon, a game-result step only when a
// game went Final since the last run. Driven by the schedule, never the
// calendar, so both switch back on by themselves the day games appear.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GATES, decideGates, freshnessExempt, skippedDatasets } from '../scripts/nightly/inputs.mjs'
import { existsSync } from 'node:fs'
import { evaluate } from '../scripts/check-data-freshness.mjs'

const game = (codedGameState, abstractGameCode = 'F') => ({ status: { codedGameState, abstractGameCode } })
const sched = (...games) => ({ dates: [{ games }] })

test('no games in either window closes both gates', () => {
  assert.deepEqual(decideGates({ upcoming: sched(), recent: sched(), recentAaa: sched() }), { upcoming: false, finals: false, finalsAaa: false })
})

test('a scheduled spring game opens upcoming; a played Final opens finals', () => {
  assert.deepEqual(decideGates({ upcoming: sched(game('S', 'P')), recent: sched(game('F')), recentAaa: sched() }), { upcoming: true, finals: true, finalsAaa: true })
})

test('a cancelled or postponed game opens neither gate', () => {
  assert.deepEqual(decideGates({ upcoming: sched(game('C'), game('D')), recent: sched(game('C'), game('D')), recentAaa: sched(game('C')) }), { upcoming: false, finals: false, finalsAaa: false })
})

test('a schedule that could not be read opens its gate: a wasted run beats a dark step', () => {
  assert.deepEqual(decideGates({ upcoming: null, recent: null, recentAaa: null }), { upcoming: true, finals: true, finalsAaa: true })
})

test('every gated step names the datasets it writes, and those exist as freshness names', () => {
  for (const [step, g] of Object.entries(GATES)) {
    assert.ok(['upcoming', 'finals', 'finalsAaa'].includes(g.when), step)
    assert.ok(g.datasets.length > 0, step)
    for (const d of g.datasets) {
      assert.match(d, /\.json$|\/$/, `${step}: ${d}`)
      assert.ok(existsSync(`public/data/${d}`) || existsSync(`scripts/data/build-only/${d}`), `${step}: ${d} exists in neither data folder, so freshness would never exempt it`)
    }
  }
})

test('a closed gate lists its steps datasets as skipped, and freshness exempts them', () => {
  const skipped = skippedDatasets({ upcoming: false, finals: true })
  assert.ok(skipped.includes('vs-team-splits/'))
  assert.ok(!skipped.includes('spray/'))
  const now = Date.parse('2026-11-05T08:30:00Z')
  const old = { key: 'generatedAt', value: '2026-11-01T08:00:00Z' }
  const r = evaluate([{ name: 'vs-team-splits/', stamp: old }, { name: 'war.json', stamp: old }], { now, skipped })
  assert.deepEqual(r.stale.map((s) => s.name), ['war.json'])
  assert.deepEqual(r.skipped, ['vs-team-splits/'])
})

test('run_all opens both gates whatever the schedule says (a hand run that must run everything)', () => {
  assert.deepEqual(decideGates({ upcoming: sched(), recent: sched(), recentAaa: sched(), runAll: true }), { upcoming: true, finals: true, finalsAaa: true })
})

test('an AAA-only Final opens only the AAA gate: MLB-only steps stay skipped', () => {
  const open = decideGates({ upcoming: sched(), recent: sched(), recentAaa: sched(game('F')) })
  assert.equal(open.finals, false)
  assert.equal(open.finalsAaa, true)
  // umpires, umpire accuracy and ABS read AAA; spray does not.
  for (const id of ['umpires', 'umpire-accuracy', 'abs-challenges']) assert.equal(GATES[id].when, 'finalsAaa', id)
  assert.equal(GATES.spray.when, 'finals')
  // An MLB Final opens both: an AAA step reads MLB games too.
  assert.equal(decideGates({ upcoming: sched(), recent: sched(game('F')), recentAaa: sched() }).finalsAaa, true)
})

test('a no-finals night skips both files the tensest step writes (#3001)', () => {
  const skipped = skippedDatasets({ upcoming: true, finals: false, finalsAaa: true })
  for (const d of ['tensest.json', 'tensest-cutoffs.json']) assert.ok(skipped.includes(d), d)
})

// The matchup step runs in the first weeks of a season but keeps last season's file until its
// floors can be met, so its stamp stands still. Only that file, and only in that window.
test('freshness exempts savant-matchup.json in the early window, and nothing else new', () => {
  const open = { upcoming: true, finals: true, finalsAaa: true }
  assert.deepEqual(freshnessExempt(open, { earlySeason: true }), ['savant-matchup.json'])
  assert.deepEqual(freshnessExempt(open, { earlySeason: false }), [])
  const winter = { upcoming: false, finals: false, finalsAaa: false }
  assert.deepEqual(freshnessExempt(winter, { earlySeason: false }), skippedDatasets(winter))
})

test('freshness exempts the WAR and percentile files on Opening Day only', () => {
  const open = { upcoming: true, finals: true, finalsAaa: true }
  assert.deepEqual(freshnessExempt(open, { earlySeason: false, openingDay: true }), ['war.json', 'savant-percentiles.json'])
  assert.deepEqual(freshnessExempt(open, { earlySeason: true, openingDay: false }), ['savant-matchup.json'])
})
