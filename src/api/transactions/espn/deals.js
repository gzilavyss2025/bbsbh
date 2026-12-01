// ESPN-reported contract terms on the transaction wire. The file is
// public/data/espn-deals.json (scripts/wire/gen-espn-deals.mjs), keyed by MLB
// player id. Spoiler-free: a contract is not a score.
//
// The rule (Gary, 2026-12-01), and why it is a merge of STORIES, not rows:
//   - MLB wins. A signing story MLB filed for a player and club with a deal here
//     keeps its own date and words, and gains `story.deal` (the terms line).
//   - A deal MLB has not filed draws as an ordinary signing story on the day
//     ESPN reported it. When MLB's row arrives it is MLB's story, dated by MLB,
//     and this one is no longer made.
//   - Readers see no difference between the two (no "reported" badge).
// The wire's grouper orders, dedupes and words rows by MLB's own row ids, type
// codes and descriptions (team.js, cutline.js), so an ESPN deal never goes in
// as a fake row: it joins after grouping, as a finished story.
import { staticJson } from '../../staticJson.js'
import { STORY_TYPE_RANK } from '../team.js'
import { surnameOf } from '../cutline.js'

const fetchFile = staticJson('/data/espn-deals.json', { fallback: null })

// The deals map, or {} when the file is missing or failed: the wire is then
// what it was before ESPN.
export async function fetchEspnDeals() {
  const data = await fetchFile().catch(() => null)
  return data?.deals ?? {}
}

const SIGNING_CODES = new Set(['SFA', 'SGN'])

function money(dollarsM) {
  if (dollarsM >= 1000) return `$${+(dollarsM / 1000).toFixed(2)}B`
  return dollarsM < 1 ? `$${Math.round(dollarsM * 1000)}K` : `$${dollarsM}M`
}

// "5 yr / $115M", "1 yr", "3 yr / $60M extension", or null for a deal with no
// stated length or money.
export function dealTerms(deal) {
  if (!deal) return null
  const parts = []
  if (deal.years) parts.push(`${deal.years} yr`)
  if (deal.dollarsM != null) parts.push(money(deal.dollarsM))
  if (!parts.length) return deal.extension ? 'Extension' : null
  return `${parts.join(' / ')}${deal.extension ? ' extension' : ''}`
}

// The line a story carries: `{ terms, extras }`, with the player's surname on
// a story that names several players ("Skubal: 9 yr / $450M").
function dealLine(deal, slot, several) {
  const terms = dealTerms(deal)
  if (!terms) return null
  return {
    terms: several ? `${slot.surname}: ${terms}` : terms,
    extras: deal.extras?.length ? deal.extras.join(' · ') : null,
  }
}

const dayOf = (row) => (row.effectiveDate || row.date || '').slice(0, 10)

// ESPN deal -> the story the wire's grouper would have made from MLB's row.
function storyFor(personId, deal) {
  const name = deal.name
  const pos = deal.pos ? `${deal.pos} ` : ''
  return {
    id: `${deal.teamId}-${deal.date}-signing-espn-${personId}`,
    type: 'signing',
    typeLabel: 'Signing',
    codes: ['SFA'],
    rail: [{
      role: 'in', banner: 'In', playerId: personId, name, surname: surnameOf(name), pos: deal.pos ?? '', tintTeamId: deal.teamId, isMlb: true,
    }],
    cutline: deal.extension
      ? [{ text: `Signed ${pos}` }, { text: name, emphasis: 'primary', playerId: personId }, { text: ' to a contract extension.' }]
      : [{ text: `Signed free agent ${pos}` }, { text: name, emphasis: 'primary', playerId: personId }, { text: '.' }],
    moves: [[personId, 'none']],
    teamId: deal.teamId,
  }
}

const rankOf = (story) => STORY_TYPE_RANK[story.type] ?? 9

// The league feed's days (newest first) with ESPN's deals folded in. Pure.
// `rows` are the raw MLB rows the feed was built from: a player with an MLB
// signing row on or after his ESPN date is MLB's, so no ESPN story is made.
// `window` is leagueFeed's `{ windowStart, endDate }`; `teamIds` the clubs the
// feed covers (an ESPN story is only ever an MLB club's).
export function mergeEspnDeals(days, rows, deals, window, teamIds = null) {
  const entries = Object.entries(deals ?? {}).map(([id, deal]) => [Number(id), deal])
  if (!entries.length) return days
  const byId = new Map(entries)

  const filed = new Set()
  for (const row of rows ?? []) {
    const id = row.person?.id
    const deal = byId.get(id)
    if (deal && SIGNING_CODES.has(row.typeCode) && dayOf(row) >= deal.date) filed.add(id)
  }

  const out = days.map((day) => ({
    date: day.date,
    stories: day.stories.map((story) => {
      if (!story.codes?.some((c) => SIGNING_CODES.has(c))) return story
      const several = (story.rail?.length ?? 0) > 1
      for (const slot of story.rail ?? []) {
        const deal = byId.get(slot.playerId)
        if (deal && deal.teamId === story.teamId) {
          const line = dealLine(deal, slot, several)
          if (line) return { ...story, deal: line }
        }
      }
      return story
    }),
  }))

  const clubs = teamIds ? new Set(teamIds) : null
  let added = false
  for (const [id, deal] of entries) {
    if (filed.has(id) || deal.date < window.windowStart || deal.date > window.endDate) continue
    if (clubs && !clubs.has(deal.teamId)) continue
    let day = out.find((d) => d.date === deal.date)
    if (!day) {
      day = { date: deal.date, stories: [] }
      out.push(day)
    }
    const story = storyFor(id, deal)
    const line = dealLine(deal, story.rail[0], false)
    day.stories.push(line ? { ...story, deal: line } : story)
    added = true
  }
  if (!added) return out
  return out
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((day) => ({ ...day, stories: [...day.stories].sort((a, b) => rankOf(a) - rankOf(b) || a.teamId - b.teamId) }))
}
