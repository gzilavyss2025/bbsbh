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
