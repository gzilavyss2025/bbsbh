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
import { word } from '../voice.js'
import { shiftDays } from '../../../lib/time/standingsDates.js'

const fetchFile = staticJson('/data/espn-deals.json', { fallback: null })

// The deals map, or {} when the file is missing or failed: the wire is then
// what it was before ESPN.
export async function fetchEspnDeals() {
  const data = await fetchFile().catch(() => null)
  return data?.deals ?? {}
}

const SIGNING_CODES = new Set(['SFA', 'SGN'])

// "$25 million", "$2.25 million", "$1.1 billion", "$750,000": the way a
// newspaper's transactions column writes money.
function money(dollarsM) {
  if (dollarsM >= 1000) return `$${+(dollarsM / 1000).toFixed(3)} billion`
  if (dollarsM < 1) return `$${Math.round(dollarsM * 1e6).toLocaleString('en-US')}`
  return `$${+dollarsM.toFixed(3)} million`
}

// ESPN's mechanics (wire/gen-espn-deals.mjs writes them as short notes) as the
// end of a sentence: "with a club option and up to $2.5 million in incentives".
const MECHANICS = [
  [/^\+\$([\d.]+)M incentives$/, (m) => `up to $${m[1]} million in incentives`],
  [/^Opt-out after year (\d+)$/, (m) => `an opt-out after year ${m[1]}`],
  [/^Opt-out after (\d{4})$/, (m) => `an opt-out after the ${m[1]} season`],
  [/^Opt-out$/, () => 'an opt-out'],
  [/^(Club|Player|Mutual|Vesting) option$/, (m) => `a ${m[1].toLowerCase()} option`],
  [/^No-trade clause$/, () => 'a no-trade clause'],
  [/^Trade kicker$/, () => 'a trade kicker'],
  [/^Deferred money$/, () => 'deferred money'],
]
function mechanicsOf(extras) {
  const said = (extras ?? [])
    .map((x) => {
      for (const [re, say] of MECHANICS) {
        const m = re.exec(x)
        if (m) return say(m)
      }
      return null
    })
    .filter(Boolean)
  if (!said.length) return ''
  const list = said.length < 3 ? said.join(' and ') : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`
  return ` with ${list}`
}

// The deal as the rest of a transactions-column sentence, after the player's
// name: " to a one-year, $25 million contract with a club option". Null for a
// deal with neither a length nor money (the sentence already says "signed").
export function dealClause(deal) {
  if (!deal || (!deal.years && deal.dollarsM == null)) return null
  const terms = [deal.years && `${word(deal.years)}-year`, deal.dollarsM != null && money(deal.dollarsM)].filter(Boolean).join(', ')
  return ` to ${articleFor(terms)} ${terms} ${deal.extension ? 'extension' : 'contract'}${mechanicsOf(deal.extras)}`
}

// "an" before a number said with a vowel: eight, eleven, eighteen, eighty,
// eight hundred ("an 11-year", "an $8 million"); "a" otherwise ("a 12-year").
function articleFor(terms) {
  if (/^eight/i.test(terms)) return 'an'
  const lead = /^\$?(\d+)/.exec(terms)?.[1]
  if (!lead) return 'a'
  return lead.startsWith('8') || ((lead.length - 2) % 3 === 0 && /^1[18]/.test(lead)) ? 'an' : 'a'
}

// The story with the deal written into its sentence right after the player's
// name, where a newspaper puts it: "Signed free agent RHP Kevin Gausman to a
// one-year, $25 million contract." An MLB sentence that already says "to a
// contract extension" has that phrase replaced, never doubled. `deal` keeps the
// player ids, for the note's old-deal rule (templates.factLines, WireFacts).
export function withDeal(story, personId, deal) {
  const clause = dealClause(deal)
  const mentions = (story.cutline ?? []).flatMap((seg, i) => (seg.playerId === personId ? [i] : []))
  // His signing clause, when the story names him more than once.
  const at = mentions.find((i) => /\bsigned\b/i.test(story.cutline[i - 1]?.text ?? '')) ?? mentions[0]
  if (!clause || at == null) return story
  const cutline = [...story.cutline]
  const next = cutline[at + 1]
  // MLB's bare "to a contract extension" gives way to the terms; a sentence that
  // states MLB's own deal ("to a minor league contract") is left as MLB wrote it.
  const bare = next && /^ to a contract extension/.exec(next.text)
  if (!bare && next && /^ to an? /.test(next.text)) return story
  if (bare) cutline[at + 1] = { ...next, text: next.text.slice(bare[0].length) }
  cutline.splice(at + 1, 0, { text: clause })
  return { ...story, cutline, deal: { playerIds: [...(story.deal?.playerIds ?? []), personId] } }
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
      let told = story
      for (const slot of story.rail ?? []) {
        const deal = byId.get(slot.playerId)
        if (deal && deal.teamId === (story.teamId ?? ownerId)) told = withDeal(told, slot.playerId, deal)
      }
      return told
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
    day.stories.push(withDeal(storyFor(id, deal), id, deal))
  }
  return out
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((day) => ({ ...day, stories: [...day.stories].sort((a, b) => rankOf(a) - rankOf(b) || a.teamId - b.teamId) }))
}
