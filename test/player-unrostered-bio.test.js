import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rosteredBio } from '../src/screens/player/next/heroData.js'

// MLB's currentTeam never empties: an unsigned free agent still points at his old
// club (Arozarena -> Mariners, 2026-12-02), so History said "Here now" on it.
const bio = { id: 668227, number: '56', team: { id: 136, name: 'Seattle Mariners' } }

test('a free agent or retired player hands the page no club and no number', () => {
  const b = rosteredBio(bio, { state: 'free-agent', label: 'Free Agent' })
  assert.equal(b.team, null)
  assert.equal(b.number, '')
  assert.equal(b.id, 668227)
})

test('a rostered player keeps his club', () => {
  assert.equal(rosteredBio(bio, null), bio)
})
