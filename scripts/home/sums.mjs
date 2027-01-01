// The offseason home page's sums, pure: each takes a report's file and returns what the home page
// shows. gen-home-findings.mjs writes them; test/home-landing.test.js holds the page's words
// to the written file.
import { decodeShape } from '../../src/lib/wildrides/shape.js'

// Games each club played after it was out, every season on file: { first, clubs: { teamId: games } }.
export function elimination({ first, seasons }) {
  const clubs = {}
  for (const season of Object.values(seasons))
    for (const [id, club] of Object.entries(season)) clubs[id] = (clubs[id] ?? 0) + club.rows.length
  return { first, clubs }
}

// One town against every US state: how many big leaguers were born there, and the states with
// fewer, most first. `states`: { RI: places }, each place with its `players`.
export function outdoneStates(places, slug, states) {
  const count = (ps) => ps.reduce((n, p) => n + p.players.length, 0)
  const town = places.find((p) => p.slug === slug)
  return {
    name: town.name,
    players: town.players.length,
    states: Object.entries(states)
      .map(([st, ps]) => [st, count(ps)])
      .filter(([, n]) => n < town.players.length)
      .sort((a, b) => b[1] - a[1]),
  }
}

// Each champion's rank in home run rate, oldest first: [year, teamId, rank].
export const power = ({ champions }) =>
  champions.map((c) => [c.year, c.teamId, c.ranks.power]).sort((a, b) => a[0] - b[0])

// The top of the leverage scale (9.99) in the bottom of the 9th or later IS one situation: bases
// loaded, two outs, home club down one.
const HIT = /^(singled|doubled|tripled|homered)/
export function longShots({ plays }) {
  const all = plays.filter((p) => p.li >= 9.99 && !p.top && p.inn >= 9)
  const turns = all
    .sort((a, b) => a.d.localeCompare(b.d))
    .map((p) => ({
      id: p.bid, name: p.bn, pitcher: p.pn, hit: HIT.test(p.what), what: p.what,
      date: p.d, inning: p.inn, away: p.aw, home: p.hm, runs: [p.as, p.hs],
    }))
  return { hits: turns.filter((t) => t.hit).length, of: turns.length, turns }
}

// How many of the ten best run differentials since `since` won the World Series.
export function runDiffRings({ rows }, since, size = 10) {
  const best = rows.filter((r) => r.season >= since).sort((a, b) => b.diff - a.diff).slice(0, size)
  return { since, rings: best.filter((r) => r.postseason?.ring).length, of: size }
}

// For each club, the win it came closest to losing: { teamId: [date, away, home] }. A day the two
// clubs met twice is left out, because its address would name the wrong game.
export function clubGames(rows) {
  const met = new Map()
  for (const [, date, away, home] of rows) {
    const k = `${date}|${away}|${home}`
    met.set(k, (met.get(k) ?? 0) + 1)
  }
  const low = {}
  const out = {}
  for (const [, date, away, home, a, h, , shape] of rows) {
    if (met.get(`${date}|${away}|${home}`) > 1) continue
    const line = decodeShape(shape)
    const winner = h > a ? home : away
    const worst = h > a ? Math.min(...line) : 100 - Math.max(...line)
    if (winner in low && low[winner] <= worst) continue
    low[winner] = worst
    out[winner] = [date, away, home]
  }
  return out
}
