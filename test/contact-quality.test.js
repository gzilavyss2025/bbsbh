// The at-bat scene's swing-duration clamp (docs/contact-replay.md §6.2), squared-up (§3.4)
// and the MLB-only fetch (§2 decision 4).
import assert from 'node:assert/strict'
import test from 'node:test'
import { ringStrength, squaredUp, swingSeconds } from '../src/lib/pitcherCard/quality.js'
import { fetchAtBatTracking } from '../src/api/savant/gameFeed.js'

test('squared up can pass 1; the ring caps at 1', () => {
  assert.ok(squaredUp(120, 60, 80) > 1)
  assert.equal(ringStrength(1.4), 1)
  assert.equal(ringStrength(null), 0.8)
})

test('swing duration: 0.16 s x 72 / bat speed, clamped to 0.14-0.18 s', () => {
  assert.equal(swingSeconds(72), 0.16)
  assert.equal(swingSeconds(40), 0.18)
  assert.equal(swingSeconds(100), 0.14)
  assert.equal(swingSeconds(null), 0.16)
})

test('a MiLB game makes no /gf call', async () => {
  const real = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls++; throw new Error('no fetch') }
  try {
    assert.equal((await fetchAtBatTracking(1, 11, ['a'])).size, 0)
    assert.equal(calls, 0)
  } finally { globalThis.fetch = real }
})

// Savant's parse (gameFeed.js `num`) gives batSpeed: null for a swing whose bat speed has not arrived. `1.23 * null`
// is 0, so squaredUp read it as a measured zero and showed "100%" and a full ring instead of waiting.
test('squaredUp: a null bat speed or a null exit speed is unknown, not zero', () => {
  assert.equal(squaredUp(100, null, 90), null)
  assert.equal(squaredUp(100, 0, 90), null)
  assert.equal(squaredUp(null, 72, 90), null)
  assert.equal(squaredUp(100, undefined, 90), null)
})

test('a null bat speed gives the default ring', () => {
  assert.equal(ringStrength(squaredUp(100, null, 90)), 0.8)
})

import { savantRawFor } from '../src/api/savantPercentiles.js'

test('season bat speed: per batter, null before the file loads and for a batter not in it', () => {
  const file = { rawBat: { 1: { batSpeed: 72 }, 2: { batSpeed: 69.5 } } }
  assert.equal(savantRawFor(file, 1, 'batting')?.batSpeed, 72)
  assert.equal(savantRawFor(file, 2, 'batting')?.batSpeed, 69.5)
  assert.equal(savantRawFor(file, 3, 'batting')?.batSpeed ?? null, null)
  assert.equal(savantRawFor(null, 1, 'batting')?.batSpeed ?? null, null)
})
