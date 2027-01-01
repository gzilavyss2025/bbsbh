#!/usr/bin/env node
// Writes src/lib/data/home-findings.json, the findings on the offseason home page
// (src/components/home/, ADR-0135). Every number is worked out here from a report's own
// committed file, so the home page and the report it opens cannot disagree. The words are
// in src/components/home/copy.js, written by hand, one season at a time.
//
// Run by hand once the season's reports are final (November), then set HOME_SEASON and HOME_UNTIL in
// src/lib/home.js. Until both are done the next winter shows the plain offseason page:
//   node scripts/home/gen-home-findings.mjs --season=2026
import { join } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { writeJsonAtomic } from '../lib/io.js'
import { RETROSHEET_CREDIT } from '../lib/open-data/credits.mjs'
import { getJson } from '../lib/statsapi.mjs'
import { parseArgs, strOpt } from '../lib/args.mjs'
import { buildRide, RIDE_FIELDS } from '../../src/lib/wildrides/ride.js'
import { clubGames, elimination, longShots, outdoneStates, power, runDiffRings } from './sums.mjs'

const root = join(import.meta.dirname, '..', '..')
const data = (p) => JSON.parse(readFileSync(join(root, 'public', 'data', p), 'utf8'))
const season = Number(strOpt(parseArgs(process.argv.slice(2)), 'season')) || 2026

// What no file says, per season. Judge's rank: Best Stretch searches one live career log at a time,
// so a ranking across players was counted by hand from MLB game logs, AL and NL, 1901 to 2026.
const BY_HAND = {
  2026: {
    gamePk: 823215,
    stretch: { figure: '5th', path: '/best-stretch?group=hitting&by=ops&n=162&player=592450&name=Aaron+Judge' },
    scout: { pitcher: { id: 543037, name: 'Gerrit Cole' }, hitter: { id: 621566, name: 'Matt Olson' } },
  },
}
const byHand = BY_HAND[season]
if (!byHand) throw new Error(`Add ${season} to BY_HAND first`)

const lists = data(`wild-rides/${season}.json`).lists
const game = lists.comeback[0]
if (game.gamePk !== byHand.gamePk) throw new Error(`The top comeback is now ${game.gamePk}: rewrite the words in components/home/copy.js, then BY_HAND`)
const feed = await getJson(`/api/v1/game/${game.gamePk}/winProbability?fields=${RIDE_FIELDS.join(',')}`)
buildRide(feed, game) // throws on a feed it cannot read
const plays = feed.filter((e) => typeof e.homeTeamWinProbability === 'number')
// The winner's chance after each play, and how many plays each inning took.
const chance = plays.map((e) => (game.homeWon ? e.homeTeamWinProbability : 100 - e.homeTeamWinProbability))
const innings = []
for (const e of plays) innings[e.about.inning - 1] = (innings[e.about.inning - 1] ?? 0) + 1
const line = [50, ...chance.slice(0, -1).map((v) => Math.round(v * 10) / 10), 100]

const states = {}
const hometowns = join(root, 'public', 'data', 'from', 'hometown')
for (const f of readdirSync(hometowns)) {
  if (!/^[A-Z]{2}\.json$/.test(f) || f === 'DC.json') continue
  states[f.slice(0, 2)] = data(`from/hometown/${f}`).places
}

const out = {
  season,
  elimination: elimination(data('eliminated.json')),
  ride: { teamId: game.homeWon ? game.home : game.away, low: Math.min(...line), line, innings },
  birthplace: outdoneStates(data('from/country/dominican-republic.json').places, 'san-pedro-de-macoris', states),
  power: power(data('nine-keys.json')),
  longShots: longShots(data('tensest.json')),
  stretch: byHand.stretch,
  rings: runDiffRings(data('run-differential.json'), 1995),
  scout: byHand.scout,
  credit: RETROSHEET_CREDIT, // the teammate data's, word for word
  clubGames: clubGames(data(`wild-rides/${season}-shapes.json`).games),
}
await writeJsonAtomic(join(root, 'src', 'lib', 'data', 'home-findings.json'), out)
console.log(`home-findings: ${JSON.stringify({ ...out, ride: { ...out.ride, line: line.length }, clubGames: Object.keys(out.clubGames).length })}`)
