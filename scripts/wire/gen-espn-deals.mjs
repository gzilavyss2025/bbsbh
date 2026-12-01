#!/usr/bin/env node
// gen-espn-deals: this winter's reported contract terms, from ESPN's free-agency
// tracker, keyed by MLB player id, for the transaction wire.
//
// Why ESPN: the MLB wire files a signing days after it is reported and never says
// what it is worth, and the contract files (scripts/fever/) lag a whole
// offseason (Cot's `cotsAsOf` was late August on 2026-12-01). The tracker has
// years, dollars and the contract mechanics within hours.
//
// How the wire uses it (Gary, 2026-12-01; src/api/transactions/espn/deals.js):
//   - MLB wins. An MLB signing row for the same player and club keeps its own
//     date and wording, and gains the terms line.
//   - A deal MLB has not filed yet is drawn as an ordinary signing row on the
//     day ESPN reported it, until MLB's row arrives and replaces it.
//
// The source is an undocumented endpoint (content.core.api.espn.com): the
// browser page refuses automated reads, the JSON behind it does not. It can
// change without notice, so every failure keeps the last good file and exits 0;
// the wire then shows what it showed before this existed. Only facts are kept
// (years, dollars, date, mechanics in our words), never ESPN's sentences
// (lib/espn/deals-parse.mjs). The story is rebuilt whole each night, never
// appended to, so a deal ESPN takes down (it fell through) leaves the file too.
//
// The tracker is a new story each winter: update STORY_ID when ESPN publishes
// it. A story untouched for STALE_DAYS (the winter is over) writes nothing.
//
// Usage: node scripts/wire/gen-espn-deals.mjs
import { writeFile, rename } from 'node:fs/promises'
import { getJson, getPeople } from '../lib/statsapi.mjs'
import { fetchSeasonInPlay } from '../lib/time/season-in-play.mjs'
import { parseTracker, nameKey } from '../lib/espn/deals-parse.mjs'

const STORY_ID = 50328768 // "MLB free agency tracker: 2026-27 offseason trades, moves"
const STORY_API = `https://content.core.api.espn.com/v1/sports/news/${STORY_ID}`
const STORY_URL = `https://www.espn.com/mlb/story/_/id/${STORY_ID}`
const STALE_DAYS = 120
// Fewer matched deals than this means the parse broke, not that the winter is quiet.
const MIN_DEALS = 5

const OUT = new URL('../../public/data/espn-deals.json', import.meta.url)
const keep = (why) => {
  console.warn(`gen-espn-deals: ${why}; keeping the last file`)
  process.exit(0)
}

async function fetchStory() {
  const res = await fetch(STORY_API, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const story = (await res.json()).headlines?.[0]
  if (!story?.story) throw new Error('no story body')
  return story
}

// name key -> [person ids], from every list a deal's player could be on: the
// free-agent class (signings), and the signing club's 40-man (extensions and
// re-signings). A key with two ids is ambiguous and matches nothing.
function addName(index, name, id) {
  const key = nameKey(name)
  const ids = index.get(key) ?? new Set()
  ids.add(id)
  index.set(key, ids)
}

async function main() {
  const story = await fetchStory().catch((e) => keep(`tracker unreadable (${e.message})`))
  const updated = story.lastModified ?? story.published
  if (!updated || Date.now() - Date.parse(updated) > STALE_DAYS * 86400000) {
    keep(`tracker last updated ${updated}; set STORY_ID to this winter's story`)
  }
  const { deals, skipped } = parseTracker(story.story, updated.slice(0, 10))

  const teams = (await getJson('/api/v1/teams?sportId=1')).teams ?? []
  const teamByName = new Map(teams.flatMap((t) => [[t.name, t.id], [t.teamName, t.id], [t.clubName, t.id]]))

  const season = await fetchSeasonInPlay()
  const faIndex = new Map()
  for (const fa of (await getJson(`/api/v1/people/freeAgents?season=${season}`)).freeAgents ?? []) {
    if (fa.player?.id) addName(faIndex, fa.player.fullName, fa.player.id)
  }
  const rosterIndex = new Map() // teamId -> name index, read only for clubs that need it
  async function rosterOf(teamId) {
    if (!rosterIndex.has(teamId)) {
      const index = new Map()
      const data = await getJson(`/api/v1/teams/${teamId}/roster?rosterType=40Man`).catch(() => ({}))
      for (const r of data.roster ?? []) addName(index, r.person.fullName, r.person.id)
      rosterIndex.set(teamId, index)
    }
    return rosterIndex.get(teamId)
  }

  async function searchName(name) {
    const data = await getJson(`/api/v1/people/search?names=${encodeURIComponent(name)}&sportIds=1&active=true`).catch(() => ({}))
    const hits = (data.people ?? []).filter((p) => nameKey(p.fullName) === nameKey(name))
    return hits.length ? new Set(hits.map((p) => p.id)) : undefined
  }

  const matched = []
  const unmatched = []
  for (const deal of deals) {
    const teamId = teamByName.get(deal.team)
    const key = nameKey(deal.name)
    // Each source in turn until one names exactly one player: the free-agent
    // class, the signing club's 40-man (extensions, re-signings, and the one
    // of two same-named free agents the club actually has), then statsapi's own
    // name search over active players. Still two ids is a name to leave alone.
    const unique = (s) => s?.size === 1
    let ids = faIndex.get(key)
    if (!unique(ids) && teamId) ids = (await rosterOf(teamId)).get(key) ?? ids
    if (!unique(ids)) ids = (await searchName(deal.name)) ?? ids
    if (!teamId || !ids || ids.size !== 1) {
      unmatched.push(`${deal.name} (${deal.team})${ids?.size > 1 ? ' ambiguous' : ''}`)
      continue
    }
    matched.push({ ...deal, personId: [...ids][0], teamId })
  }
  if (matched.length < MIN_DEALS) keep(`only ${matched.length} deals matched`)

  // Position the way the wire writes it: LHP/RHP for a pitcher.
  const people = new Map(
    (await getPeople(matched.map((d) => d.personId), { fields: 'people,id,primaryPosition,abbreviation,pitchHand,code' })).map((p) => [p.id, p]),
  )
  const posOf = (p) => {
    const abbr = p?.primaryPosition?.abbreviation ?? ''
    return abbr === 'P' ? `${p.pitchHand?.code ?? 'R'}HP` : abbr
  }

  // When MLB filed each deal: the first SFA/SGN row for the player on or after a
  // week before his ESPN date. The wire then never draws an ESPN row for it, even
  // in a window paged back to before the filing (src/api/transactions/espn/deals.js).
  const earliest = matched.reduce((min, d) => (d.date < min ? d.date : min), matched[0].date)
  const back = new Date(Date.parse(earliest) - 7 * 86400000).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  const signings = ((await getJson(`/api/v1/transactions?sportId=1&startDate=${back}&endDate=${today}&fields=transactions,date,typeCode,person,id`)).transactions ?? [])
    .filter((r) => r.typeCode === 'SFA' || r.typeCode === 'SGN')
  const filedOn = (d) => {
    const from = new Date(Date.parse(d.date) - 7 * 86400000).toISOString().slice(0, 10)
    const dates = signings.filter((r) => r.person?.id === d.personId && r.date >= from).map((r) => r.date.slice(0, 10))
    return dates.sort()[0] ?? null
  }

  // One deal per player: the newest entry wins (a re-report or a correction).
  // The tracker lists newest first, so a newest-first stable sort keeps the
  // first entry of a day, and the first entry per player is kept.
  const byPerson = {}
  for (const d of matched.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))) {
    if (byPerson[d.personId]) continue
    byPerson[d.personId] = {
      name: d.name,
      pos: posOf(people.get(d.personId)),
      teamId: d.teamId,
      date: d.date,
      years: d.years,
      dollarsM: d.dollarsM,
      extension: d.extension,
      extras: d.extras,
      filed: filedOn(d),
    }
  }

  const out = {
    generatedAt: new Date().toISOString(),
    meta: { storyUrl: STORY_URL, storyUpdated: updated },
    deals: byPerson,
  }
  const tmp = new URL('espn-deals.json.tmp', OUT)
  await writeFile(tmp, `${JSON.stringify(out, null, 1)}\n`)
  await rename(tmp, OUT)
  console.log(
    `gen-espn-deals: ${Object.keys(byPerson).length} deals; skipped ${JSON.stringify(skipped)}; unmatched ${unmatched.length}: ${unmatched.join(', ')}`,
  )
}

await main().catch((e) => keep(`failed (${e.message})`))
