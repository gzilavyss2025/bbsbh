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
import { shiftDays } from '../../../lib/time/standingsDates.js'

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

// The line a story carries: `{ playerIds, terms, extras }`, with the player's
// surname on a story that names several players ("Skubal: 9 yr / $450M").
// "extension" is left off an ESPN-made story, whose sentence already says it
// (storyFor); MLB's own sentence never does, so its terms keep the word.
function dealLine(deal, slot, several, { espnMade = false } = {}) {
  const terms = dealTerms(espnMade ? { ...deal, extension: false } : deal)
  if (!terms) return null
  return {
    playerIds: [slot.playerId],
    terms: several ? `${slot.surname}: ${terms}` : terms,
    extras: deal.extras?.length ? deal.extras.join(' · ') : null,
  }
}

// MLB often files a day or two after ESPN reports, but ESPN also posts late: an
// MLB signing filed up to this many days BEFORE ESPN's date is the same deal.
// The generator's `filed` uses the same window (wire/gen-espn-deals.mjs).
export const FILED_SLACK_DAYS = 7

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
// A deal is MLB's, so no ESPN story is made, when the generator saw MLB file it
// (`deal.filed`, any date: a window paged back must not draw a deal MLB filed
// days later), or when `rows` (the raw MLB rows this feed was built from, for a
// filing since the nightly build) hold his signing near or after the ESPN date.
// `window` is leagueFeed's `{ windowStart, endDate }`; `teamIds` the clubs the
// feed covers (an ESPN story is only ever an MLB club's).
// `ownerId` is the club a club page's stories belong to: they carry no `teamId`
// of their own (clubFeed.js; the row fills it in at render).
export function mergeEspnDeals(days, rows, deals, window, teamIds = null, { ownerId = null } = {}) {
  const entries = Object.entries(deals ?? {}).map(([id, deal]) => [Number(id), deal])
  if (!entries.length) return days
  const byId = new Map(entries)

  const filed = new Set()
  for (const row of rows ?? []) {
    const id = row.person?.id
    const deal = byId.get(id)
    if (deal && SIGNING_CODES.has(row.typeCode) && (row.date ?? '').slice(0, 10) >= shiftDays(deal.date, -FILED_SLACK_DAYS)) filed.add(id)
  }
  for (const [id, deal] of entries) if (deal.filed) filed.add(id)

  const out = days.map((day) => ({
    ...day,
    stories: day.stories.map((story) => {
      if (!story.codes?.some((c) => SIGNING_CODES.has(c))) return story
      const several = (story.rail?.length ?? 0) > 1
      for (const slot of story.rail ?? []) {
        const deal = byId.get(slot.playerId)
        if (deal && deal.teamId === (story.teamId ?? ownerId)) {
          const line = dealLine(deal, slot, several)
          if (line) return { ...story, deal: line }
        }
      }
      return story
    }),
  }))

  const clubs = teamIds ? new Set(teamIds) : null
  for (const [id, deal] of entries) {
    if (filed.has(id) || deal.date < window.windowStart || deal.date > window.endDate) continue
    if (clubs && !clubs.has(deal.teamId)) continue
    let day = out.find((d) => d.date === deal.date)
    if (!day) {
      day = { date: deal.date, stories: [] }
      out.push(day)
    }
    const story = storyFor(id, deal)
    const line = dealLine(deal, story.rail[0], false, { espnMade: true })
    day.stories.push(line ? { ...story, deal: line } : story)
  }
  return out
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((day) => ({ ...day, stories: [...day.stories].sort((a, b) => rankOf(a) - rankOf(b) || a.teamId - b.teamId) }))
}
