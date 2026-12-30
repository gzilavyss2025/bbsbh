import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { broadcastLogoFor } from '../src/lib/broadcastLogos.js'

const NETWORKS = ['FOX', 'Peacock', 'TBS', 'NBC', 'Apple TV', 'MLB Net', 'ABC', 'FS1', 'Prime Video', 'ESPN', 'Netflix']

test('a wordmark with black lettering or a black plate has a night version; the others do not change', () => {
  const swapped = NETWORKS.filter((n) => broadcastLogoFor(n, { dark: true }) !== broadcastLogoFor(n))
  assert.deepEqual(swapped, ['FOX', 'Peacock', 'TBS', 'NBC', 'Apple TV', 'ABC'])
  assert.equal(broadcastLogoFor('Peacock', { dark: true }), '/broadcast-logos/peacock-night.png')
})

test('every wordmark, day and night, is a file that ships', () => {
  for (const network of NETWORKS) {
    for (const dark of [false, true]) {
      const path = broadcastLogoFor(network, { dark })
      assert.ok(existsSync(new URL(`../public${path}`, import.meta.url)), path)
    }
  }
})

test('an unknown network still has no wordmark at night', () => {
  assert.equal(broadcastLogoFor('Rangers Sports Network', { dark: true }), null)
  assert.equal(broadcastLogoFor(null, { dark: true }), null)
})
