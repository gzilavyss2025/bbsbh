import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rosteredBio } from '../src/lib/person/rosterStatus.js'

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

// A released minor leaguer has no club now; he must not read as a big leaguer.
test('with no club, only a player who debuted counts as in the majors', async () => {
  const { inMajors } = await import('../src/screens/player/next/parts/inMajors.js')
  assert.equal(inMajors({ team: null, debut: '' }), false)
  assert.equal(inMajors({ team: null, debut: '2019-08-14' }), true)
  assert.equal(inMajors({ team: { id: 136, parentOrgId: null } }), true)
  assert.equal(inMajors({ team: { id: 249, parentOrgId: 136 } }), false)
})
