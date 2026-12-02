import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamLogoTileColor, teamTintColor } from '../src/lib/teams/clubColors.js'

// The lockout logo tile (ADR-0126): the Pirates' wash is their white accent, so
// their gold P vanished. Their tile is their own black instead.
test('Pirates logo tile is their black, not the white wash', () => {
  assert.equal(teamLogoTileColor(134), '#27251F')
})

test('other clubs keep the brand wash', () => {
  assert.equal(teamLogoTileColor(135), teamTintColor(135))
  assert.equal(teamLogoTileColor(158), teamTintColor(158))
})

// On a dark card the wash goes navy on navy (the Tigers on the free-agent cards):
// no wash there, but the Pirates keep their own ground.
test('a dark card takes no brand wash', () => {
  assert.equal(teamLogoTileColor(116, { wash: false }), null)
  assert.equal(teamLogoTileColor(134, { wash: false }), '#27251F')
})
