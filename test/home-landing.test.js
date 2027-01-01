// The offseason home page (ADR-0135): its words and its numbers must agree, its featured chains
// must be real, and the sums behind its findings must be right.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { COPY } from '../src/components/home/copy.js'
import { turnStory } from '../src/components/home/turnStory.js'
import { HOME_SEASON, HOME_UNTIL, inHomeWinter } from '../src/lib/home.js'
import { findChain } from '../src/lib/teammates/chain.js'
import { FEATURED_CHAIN, FEATURED_PAIR, featuredChain, pairFromQuery, teammatesPath } from '../src/lib/teammates/featured.js'
import { clubGames, elimination, longShots, outdoneStates, runDiffRings } from '../scripts/home/sums.mjs'
import { encodeShape } from '../src/lib/wildrides/shape.js'

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'))
const findings = json('src/lib/data/home-findings.json')
const teams = json('public/data/team-seasons.json')

test('the findings are about the season the home page shows in', () => {
  assert.equal(findings.season, HOME_SEASON)
})

test('every number written into the copy is the number in the findings', () => {
  const { elimination: out, ride, birthplace, power, longShots: shots, rings } = findings
  const ranked = Object.entries(out.clubs).sort((a, b) => b[1] - a[1])
  assert.equal(ranked[0][0], '118') // Royals
  assert.equal(ranked.at(-1)[0], '147') // Yankees
  assert.match(COPY.lost.body, new RegExp(`Since ${out.first} .*${ranked[0][1]} games.* ${ranked.at(-1)[1]},`))
  assert.equal(ride.teamId, 137)
  assert.match(COPY.ride.body, new RegExp(`${ride.low}%`))
  assert.match(COPY.town.title, new RegExp(`${birthplace.states.length} states`))
  const st = Object.fromEntries(birthplace.states)
  assert.match(COPY.town.body, new RegExp(`${birthplace.players} .*Rhode Island .*${st.RI}.*Wyoming.*${st.WY}.*Alaska.*${st.AK}`))
  assert.deepEqual(power.filter(([, , rank]) => rank === 30).map(([y, id]) => [y, id]), [[2012, 137], [2026, 158]])
  assert.match(COPY.hero.title, new RegExp(`${shots.hits} for ${shots.of}$`))
  assert.deepEqual([shots.of, shots.hits, shots.turns.length], [14, 3, 14]) // spelled out in the body
  assert.deepEqual(shots.turns.filter((t) => t.result === 'hit').map((t) => t.name), ['Brandon Lowe', 'Kyle Tucker', 'Jackson Chourio'])
  assert.ok(shots.turns.filter((t) => t.result === 'hit').every((t) => t.what.startsWith('singled'))) // the card says Single
  assert.equal((FEATURED_CHAIN.length - 1) / 2, 8) // Young to Skenes, in COPY.ask.mates
  assert.deepEqual([rings.rings, rings.of, rings.since], [2, 10, 1995])
})

test('the house style: no em dashes, no exclamation points', () => {
  const words = JSON.stringify(COPY)
  assert.doesNotMatch(words, /[—!]/)
})

test('the featured chain is real, and as short as the shortest', () => {
  const index = new Map(teams.players.map((id, i) => [id, i]))
  const chain = FEATURED_CHAIN
  for (let i = 0; i + 2 < chain.length; i += 2) {
    const [a, label, b] = chain.slice(i, i + 3)
    assert.ok(teams.teamSeasons.some((r) => r[1] === label && r[2].includes(index.get(a)) && r[2].includes(index.get(b))), `${a} and ${b}, ${label}`)
  }
  assert.deepEqual([chain[0], chain.at(-1)], FEATURED_PAIR.map((p) => p.id))
  const found = findChain(teams, chain[0], chain.at(-1))
  assert.equal(featuredChain(chain[0], chain.at(-1), found), chain)
  assert.equal(featuredChain(chain[0], chain.at(-1), found.slice(2)), null)
  assert.equal(featuredChain(1, chain.at(-1), found), null)
})

test('the home page shows in one winter only', () => {
  assert.deepEqual(['2026-10-31', '2026-11-01', '2027-01-01', '2027-02-18', HOME_UNTIL, '2027-11-15'].map(inHomeWinter), [false, true, true, true, false, false])
})

test('a pair round-trips through the teammates address', () => {
  const pair = [{ id: 121578, name: 'Babe Ruth' }, { id: 660271, name: 'Shohei Ohtani' }]
  assert.deepEqual(pairFromQuery(teammatesPath(...pair).split('?')[1]), pair)
  assert.deepEqual(pairFromQuery(''), [null, null])
  assert.deepEqual(pairFromQuery('a=x&b=7'), [null, { id: 7, name: 'Player 7' }])
})

test('the sums behind the findings', () => {
  assert.deepEqual(
    elimination({ first: 1995, seasons: { 1995: { 1: { rows: [0, 0] } }, 1996: { 1: { rows: [0] }, 2: { rows: [] } } } }),
    { first: 1995, clubs: { 1: 3, 2: 0 } },
  )
  const place = (slug, n) => ({ slug, name: slug, players: Array(n).fill([1]) })
  assert.deepEqual(outdoneStates([place('x', 5)], 'x', { AA: [place('p', 2), place('q', 2)], BB: [place('r', 5)], CC: [] }).states, [['AA', 4], ['CC', 0]])
  const play = { li: 9.99, top: false, inn: 9, what: 'singled to left', d: 'd2' }
  const shots = longShots({ plays: [play, { ...play, what: 'struck out', d: 'd1' }, { ...play, top: true }, { ...play, li: 5 }] })
  assert.deepEqual([shots.hits, shots.of, shots.turns.map((t) => t.date)], [1, 2, ['d1', 'd2']])
  // The report's own wording: a homer is a hit, a walk is neither a hit nor an out.
  const result = (what, more) => longShots({ plays: [{ ...play, what, ...more }] }).turns[0]
  assert.equal(result('hit a grand slam to left').result, 'hit')
  assert.equal(result('walked in a run').result, 'safe')
  assert.equal(result('struck out looking').result, 'out')
  assert.equal(result('singled', { gn: 2 }).game, 2)
  const row = (season, diff, ring) => ({ season, diff, postseason: { ring } })
  assert.deepEqual(runDiffRings({ rows: [row(1990, 999, true), row(2000, 9, true), row(2001, 8, false), row(2002, 1, true)] }, 1995, 2), { since: 1995, rings: 1, of: 2 })
})

test('a club’s game is the win it came closest to losing, never half of a doubleheader', () => {
  const flat = (v) => encodeShape(Array(24).fill(v))
  const game = (pk, date, a, h, line) => [pk, date, 1, 2, a, h, 9, flat(line)]
  assert.deepEqual(
    clubGames([game(1, 'd1', 0, 1, 40), game(2, 'd2', 0, 1, 10), game(3, 'd3', 0, 1, 1), game(4, 'd3', 0, 1, 1), game(5, 'd4', 3, 1, 90)]),
    { 2: ['d2', 1, 2], 1: ['d4', 1, 2] },
  )
})

test('a hitter’s story reads as a sentence, the winner’s runs first', () => {
  const club = (id) => ({ 1: 'Padres', 2: 'Brewers' })[id]
  const turn = { name: 'A B', pitcher: 'C D', inning: 9, away: 1, home: 2 }
  assert.equal(
    turnStory({ ...turn, what: 'singled to center, scoring X and Y', runs: [3, 4] }, club),
    'A B singled to center off C D in the 9th, scoring X and Y. Final: Brewers 4, Padres 3.',
  )
  assert.equal(turnStory({ ...turn, what: 'popped out to first', runs: [4, 3] }, club), 'A B popped out to first against C D in the 9th. Final: Padres 4, Brewers 3.')
})
