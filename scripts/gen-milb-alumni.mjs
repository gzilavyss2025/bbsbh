// Regenerates public/data/milb-alumni/{teamId}.json — for every current farm
// club, the big-league players who once played THERE, ranked by career WAR.
// This is the Overview tab's bottom card on a MiLB team page ("Made The Show").
//
// WHY CAREER WAR, AND WHERE IT COMES FROM. There is no "notability" field on a
// player, so the ranking needs a number that means "this one mattered". Career
// WAR is that number, and this repo already has it on disk: gen-war.mjs writes
// the live season (war.json) and gen-war-history.mjs writes every completed one
// (war-history/{00..99}.json, 2010→last year). Summing the two per player is the
// whole ranking input — this generator makes NO WAR request of its own, so a
// FanGraphs outage can't break it. Two consequences worth knowing: the history
// file starts at 2010, so a player who debuted before then carries only his
// 2010-on WAR (understates Verlander and Kershaw, who still rank near the top
// anyway); and FanGraphs publishes MLB WAR only, which is exactly right here —
// the card ranks players by what they did AFTER the bus leagues, not in them.
//
// WHO COUNTS AS AN ALUMNUS — the twenty-game floor. The obvious rule ("he
// appeared for this club") is wrong in a way that ruins the card. A rehab
// assignment is a MiLB stint: Christian Yelich played three games for Nashville
// in 2021, Sonny Gray one in 2017, Marcus Semien three. Rank by career WAR with
// no floor and those three cameos are the top three names on the Sounds' card,
// above Matt Chapman (67 G) and Matt Olson (210 G), who actually played there.
// In a 120-player probe, 220 of 583 stints were ten games or fewer. So a stint
// counts only at MIN_GAMES or more, summed across every season the player spent
// with that club. This deliberately keeps post-debut option stints (a real part
// of the club's story) while dropping the one-week visits.
//
// WHY THE STINTS COME FROM THE PLAYER SIDE. statsapi has a team-side
// /teams/{id}/alumni endpoint, but it demands one call per team PER SEASON
// (season= is required; comma lists, ranges and omitting it all 400), which is
// ~2,600 calls to cover the farm system back to 2005, and it returns everyone
// who suited up rather than the few who matter. Walking the pool instead —
// /people/{id}/stats?stats=yearByYear&sportId={11..16} — is bounded by
// POOL_SIZE, hands back exact team ids, and needs no name matching. Note the
// sportId param takes ONE sport: a comma list returns zero stat groups rather
// than erroring, so the fan-out below is per sport on purpose.
//
// Run by hand: node scripts/gen-milb-alumni.mjs
// Nightly: .github/workflows/update-nightly-data.yml
import { join } from 'node:path'
import { readdir, rm } from 'node:fs/promises'
import { readJsonOr, readScan, writeJsonAtomic } from './lib/io.js'
import { alumniByTeam, careerWarRanking, isRecent, needsScan } from './lib/milb-alumni.mjs'
import { getJson, getPeople } from './lib/statsapi.mjs'
import { mapConcurrent } from './lib/concurrency.mjs'

const here = import.meta.dirname
const dataDir = join(here, '..', 'public', 'data')
const outDir = join(dataDir, 'milb-alumni')
// The scan cache is NOT in public/ — it is this generator's working state, not
// something a browser ever reads. scripts/data/ already holds that kind of file.
const cachePath = join(here, 'data', 'milb-alumni-scan.json')
const season = new Date().getFullYear()

// How deep into the WAR ranking to look for alumni. At 1500 the floor is around
// 2 career WAR — roughly every established big leaguer — and in the probe 115 of
// 120 farm clubs filled their card from just the top 120 players, so this is
// comfortable headroom rather than a tight fit.
const POOL_SIZE = 1500
// Games with one club, summed over every season, before he is an alumnus. See
// the rehab-cameo note above.
const MIN_GAMES = 20
// Names per club's card.
const CARD_SIZE = 6
// The full-season farm levels plus the complex leagues (16), where the youngest
// signees actually start. NOT 17 — that is winter ball (the Arizona Fall
// League's Phoenix Desert Dogs), which is nobody's affiliate.
const SPORT_IDS = [11, 12, 13, 14, 16]
const STAT_GROUPS = ['hitting', 'pitching']
const CONCURRENCY = 8

// ---- career WAR, off the two files already on disk -------------------------

async function careerWar() {
  const live = await readJsonOr(join(dataDir, 'war.json'), null)
  if (!live) throw new Error('public/data/war.json missing — run gen-war.mjs first')
  const shards = []
  for (let i = 0; i < 100; i++) {
    const shard = await readJsonOr(join(dataDir, 'war-history', `${String(i).padStart(2, '0')}.json`), null)
    if (shard) shards.push(shard)
  }
  return careerWarRanking(live, shards, { poolSize: POOL_SIZE })
}

// ---- one player's minor-league stints ---------------------------------------

// Every club this player appeared for below the majors, as
// { [teamId]: { g, first, last } }, games summed across seasons and across the
// hitting/pitching split (a pitcher's yearByYear carries both when he has hit).
async function scanPlayer(personId) {
  const stints = {}
  for (const sportId of SPORT_IDS) {
    for (const group of STAT_GROUPS) {
      const url =
        `/api/v1/people/${personId}/stats` +
        `?stats=yearByYear&group=${group}&sportId=${sportId}`
      let json
      try {
        json = await getJson(url)
      } catch {
        continue // a level he never played is a 200 with no splits; this is a real failure, skipped
      }
      for (const block of json.stats ?? []) {
        for (const split of block.splits ?? []) {
          const teamId = split.team?.id
          if (!teamId) continue
          const year = Number(split.season)
          const games = split.stat?.gamesPlayed ?? split.stat?.games ?? 0
          const cur = (stints[teamId] ??= { g: 0, first: year, last: year })
          cur.g += games
          if (year < cur.first) cur.first = year
          if (year > cur.last) cur.last = year
        }
      }
    }
  }
  return stints
}

// ---- the current farm system --------------------------------------------------

async function currentAffiliates() {
  const aff = await readJsonOr(join(dataDir, 'affiliates.json'), null)
  if (!aff) throw new Error('public/data/affiliates.json missing — run gen-affiliates.mjs first')
  const byTeamId = new Map()
  for (const list of Object.values(aff.byOrgId ?? {})) {
    for (const t of list) byTeamId.set(String(t.id), t)
  }
  return byTeamId
}

// ---- who a name belongs to ----------------------------------------------------

// One batched /people call per 100 ids, for the four things the card shows
// beside the portrait: name, number, position, current club. A player between
// clubs has no currentTeam — the card drops that line rather than inventing one.
//
// `hydrate=currentTeam` is NOT optional and its absence is silent: /people
// answers 200 with name, number and position filled in and currentTeam simply
// missing, so the first run of this generator wrote 118 correct-looking files
// in which every player's club was ''.
async function fetchPeople(ids) {
  const out = new Map()
  for (const p of await getPeople(ids, { hydrate: 'currentTeam' })) {
    out.set(String(p.id), {
      name: p.fullName ?? '',
      num: p.primaryNumber ?? '',
      pos: p.primaryPosition?.abbreviation ?? '',
      teamId: p.currentTeam?.id ?? null,
      teamName: p.currentTeam?.name ?? '',
    })
  }
  return out
}

// ---- the latest minor-league game gone Final ---------------------------------
// needsScan skips a recent player scanned after this date. One schedule call,
// from the oldest scan date in the cache (so no Final between a scan and today
// is missed) to today. No Final in that window: every scan is current, and the
// window's start stands in. A failed read returns undefined, and needsScan then
// re-walks every recent player, as before.
async function latestMinorLeagueFinal(cache, today) {
  // Only players whose stints can still grow: a settled career's old scan date
  // would stretch the window back months and make this one call huge in season.
  const recent = Object.values(cache).filter((e) => isRecent(e, season))
  const dates = recent.map((e) => e.scannedOn).filter(Boolean).sort()
  const start = dates[0] ?? today
  try {
    const sched = await getJson(`/api/v1/schedule?sportId=${SPORT_IDS.join(',')}&startDate=${start}&endDate=${today}`)
    const finals = (sched.dates ?? []).filter((d) => (d.games ?? []).some((g) => g.status?.abstractGameCode === 'F' && !['C', 'D'].includes(g.status?.codedGameState)))
    return finals.at(-1)?.date ?? (dates.length ? '0000-00-00' : undefined)
  } catch {
    return undefined
  }
}

// ---- run ------------------------------------------------------------------------

const affiliates = await currentAffiliates()
const ranked = await careerWar()
console.log(`pool: ${ranked.length} active players, WAR ${ranked[0].war} → ${ranked[ranked.length - 1].war}`)

// --rescan: start a new store when scripts/data/milb-alumni-scan.json is missing.
const cache = await readScan(cachePath, process.argv.includes('--rescan'))
const today = new Date().toISOString().slice(0, 10)
const latestFinal = await latestMinorLeagueFinal(cache, today)
console.log(`latest minor-league Final: ${latestFinal ?? 'unknown (re-walking every recent player)'}`)
const stale = ranked.filter((p) => needsScan(cache[p.id], season, latestFinal))
console.log(`scanning ${stale.length} of ${ranked.length} players (${ranked.length - stale.length} cached)`)
let scanned = 0
await mapConcurrent(
  stale,
  CONCURRENCY,
  async (p) => {
    cache[p.id] = { stints: await scanPlayer(p.id), scanned: season, scannedOn: today }
    if (++scanned % 100 === 0) console.log(`  scanned ${scanned}/${stale.length}`)
  },
  { strict: true },
)
// Drop cache rows for players who have fallen out of the pool, so the file
// tracks the pool rather than growing forever.
const inPool = new Set(ranked.map((p) => p.id))
for (const id of Object.keys(cache)) if (!inPool.has(id)) delete cache[id]
await writeJsonAtomic(cachePath, cache)

// Invert player → clubs into club → players. The games floor and the card cap
// both live in scripts/lib/milb-alumni.mjs, with the rehab-cameo reasoning.
const byTeamId = alumniByTeam(ranked, cache, new Set(affiliates.keys()), {
  minGames: MIN_GAMES,
  cardSize: CARD_SIZE,
})

const people = await fetchPeople([...new Set(Object.values(byTeamId).flat().map((p) => p.id))])

// No generatedAt in a shard, deliberately. These are 120 committed files on a
// nightly cron; a timestamp inside each one would rewrite all 120 every night
// whether or not a single name changed, and bury the real diffs. A shard changes
// when its club's alumni change, and never otherwise.
for (const [teamId, list] of Object.entries(byTeamId)) {
  const players = list.map((p) => ({ ...p, ...(people.get(p.id) ?? { name: '', num: '', pos: '' }) }))
  await writeJsonAtomic(join(outDir, `${teamId}.json`), { minGames: MIN_GAMES, players })
}
// A club that leaves the farm system (the offseason PDC shuffle) leaves a shard
// behind that nothing routes to; drop it rather than serving a stale card.
for (const file of await readdir(outDir).catch(() => [])) {
  const teamId = file.replace(/\.json$/, '')
  if (!byTeamId[teamId]) await rm(join(outDir, file), { force: true })
}
console.log(`wrote ${Object.keys(byTeamId).length} of ${affiliates.size} affiliate files to ${outDir}`)
