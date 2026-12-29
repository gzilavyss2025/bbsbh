// The league side of the foul store is two files: fouls.json for /fouls, and league.json
// for the player cards. Each must answer its own surface exactly as the whole export does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardLeague, pageFile } from '../scripts/lib/fouls/leagueFiles.mjs'
import { compareFoulsInScope, fetchFoulLeague, foulLeaders, leagueFoulRates, topFoulGames } from '../src/api/fouls.js'

const cells = (n) => Object.fromEntries(['reach', 'fouls', 'swings', 'hit', 'walk', 'so', 'out'].map((k) => [k, new Array(12).fill(n)]))
const pitcher = (pitches, fouls, whiffs) => ({ name: 'P', teamId: 1, g: 9, pitches, fouls, whiffs, gs: 0, isStarter: false, byCount: cells(1) })
const league = (n) => ({ totals: { pitches: 1000 * n, fouls: 180, twoStrikeFouls: 60 }, byInning: [], byPitchType: [], byCount: cells(n), medianBestPaFouls: 4 })
// Clubs 1 and 2 meet 15 times, then 3 and 4 play once, with the fewest fouls of all.
const games = [
  ...Array.from({ length: 15 }, (_, i) => ({ gamePk: i + 1, homeTeamId: 1, awayTeamId: 2, totalFouls: 90 - i })),
  { gamePk: 99, homeTeamId: 3, awayTeamId: 4, totalFouls: 20 },
]
const scope = (n) => ({
  gamesIngested: 16,
  batters: { 5: { name: 'B', teamId: 1, g: 3, fouls: 7, byCount: cells(1), bestPa: { fouls: 5 } } },
  pitchers: { 7: pitcher(900, 200, 80), 8: pitcher(400, 60, 0), 9: pitcher(199, 50, 10) },
  teams: { 1: { g: 16, fouls: 300 } },
  league: league(n),
  topFoulGames: games,
})
const whole = () => ({ season: 2026, asOf: '2026-10-01T00:00:00Z', ...scope(2), post: scope(3) })

test('fouls.json drops the per-player cells in both parts and keeps the rest', () => {
  const page = pageFile(whole())
  for (const part of [page, page.post]) {
    for (const row of [...Object.values(part.batters), ...Object.values(part.pitchers)]) assert.equal('byCount' in row, false)
    assert.deepEqual(part.batters[5].bestPa, { fouls: 5 })
    assert.ok(part.league.byCount, 'the league keeps its cells')
  }
})

test('fouls.json keeps every game the page can show, for the league and for each club', () => {
  const page = pageFile(whole())
  assert.equal(page.topFoulGames.length, 11)
  for (const s of ['league', 1, 2, 3, 4]) assert.deepEqual(topFoulGames(page, { scope: s }), topFoulGames(whole(), { scope: s }))
})

test('the split leaves the export it was cut from alone: the player buckets are cut from it too', () => {
  const data = whole()
  pageFile(data)
  cardLeague(data)
  assert.deepEqual(data, whole())
})

test('league.json gives a player card the same league rates and the same ranking pool', () => {
  const card = cardLeague(whole())
  for (const s of ['R', 'P']) {
    assert.deepEqual(leagueFoulRates(compareFoulsInScope(card, s)), leagueFoulRates(compareFoulsInScope(whole(), s)))
  }
  const pool = (d) => foulLeaders(d).pitchers.byFoulPct.map((r) => [r.personId, r.foulPct, r.foulsToWhiffs, r.fouls])
  assert.deepEqual(pool(card), pool(whole()))
  assert.deepEqual(Object.keys(card.pitchers), ['7', '8'], 'an arm under the pitch floor is in no pool')
})

test('a store with no postseason has none in either file', () => {
  const { post: _post, ...regular } = whole()
  assert.equal('post' in pageFile(regular), false)
  assert.equal('post' in cardLeague(regular), false)
})

test('fetchFoulLeague reads league.json, never the page file', async () => {
  const real = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return { ok: true, json: async () => (String(url).endsWith('seasons.json') ? { seasons: [2026], current: 2026 } : { season: 2026 }) }
  }
  try {
    assert.equal((await fetchFoulLeague({ seasonYear: 2026 })).season, 2026)
    assert.deepEqual(urls.filter((u) => !u.endsWith('seasons.json')), ['/data/fouls/2026/league.json'])
  } finally {
    globalThis.fetch = real
  }
})
