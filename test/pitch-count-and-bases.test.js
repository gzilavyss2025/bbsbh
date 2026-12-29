// Each pitch's own count (pitchInfo.js) and the bases before and after each
// plate appearance (halfInningFeed.js's basesBefore/basesAfter).
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { pitchCardInfo } from '../src/api/playbyplay/pitchInfo.js'
import { computeHalfInningFeed } from '../src/api/playbyplay.js'
import { runnersOnBase } from '../src/api/expresslane/runners.js'
import { battingSideOf } from '../src/api/gameday/stepCut.js'

const FEED = JSON.parse(readFileSync(new URL('./fixtures/game-823035.trimmed.json', import.meta.url), 'utf8'))

// A plate appearance shaped like gamePk 823430, top 7 (Brady House): an
// automatic strike (a pitch-timer violation) moves the count with no pitch.
const ev = (over) => ({ isPitch: true, details: { call: { code: 'B', description: 'Ball' } }, ...over })
const AUTO = {
  isPitch: false,
  details: { call: { code: 'AC', description: 'Automatic Strike' } },
  count: { balls: 1, strikes: 1 },
}
const pa = [
  ev({ pitchNumber: 1, count: { balls: 1, strikes: 0 } }),
  ev({ pitchNumber: 2, count: { balls: 1, strikes: 1 } }),
  AUTO,
  ev({ pitchNumber: 3, count: { balls: 1, strikes: 2 }, details: { call: { code: 'S', description: 'Swinging Strike' } } }),
]

test('each pitch carries the count from its own event, not from its index', () => {
  const { pitchDetails } = pitchCardInfo({}, { playEvents: pa })
  assert.deepEqual(pitchDetails.map((p) => [p.no, p.balls, p.strikes]), [[1, 1, 0], [2, 1, 1], [3, 1, 2]])
})

test('a pitch the feed gave no count keeps null', () => {
  const { pitchDetails } = pitchCardInfo({}, { playEvents: [ev({ pitchNumber: 1 })] })
  assert.equal(pitchDetails[0].balls, null)
})

test('basesBefore/basesAfter match runnersOnBase over a feed capped at the card', () => {
  let checked = 0
  for (let inning = 1; inning <= 12; inning += 1) {
    for (const half of ['top', 'bottom']) {
      const side = battingSideOf(half)
      const cards = computeHalfInningFeed(FEED, inning, half, side)
      cards.forEach((card, i) => {
        if (card.kind !== 'atbat' || !card.basesAfter) return
        const held = (entries) => [...new Set(runnersOnBase(entries).map((r) => r.base))].sort()
        assert.deepEqual(card.basesAfter, held(computeHalfInningFeed(FEED, inning, half, side, i + 1)), `after ${inning} ${half} #${i}`)
        assert.deepEqual(card.basesBefore, held(computeHalfInningFeed(FEED, inning, half, side, i)), `before ${inning} ${half} #${i}`)
        checked += 1
      })
    }
  }
  assert.ok(checked > 40, `checked ${checked} cards`)
})
