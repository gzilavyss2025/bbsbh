// The pure half of wire/gen-espn-deals.mjs: ESPN's free-agency tracker story (HTML)
// to deal rows. No network, so test/espn-deals-parse.test.js runs it on a
// fixture.
//
// The story is `<h2>Nov. 30</h2>` date headings, then one `<p>` per entry:
//   Right-hander <a href=".../mlb/player/_/id/…">Clay Holmes</a> and the
//   <a href=".../mlb/team/_/name/lad/…">Los Angeles Dodgers</a> are in agreement
//   on a two-year, $34 million contract, sources tell ESPN.
//
// What is kept, and why (Gary, 2026-12-01):
//   - one player link and one club link per entry. Several players in one
//     sentence ("agreed to contracts with Suzuki (…), King (…)") can't be paired
//     with their terms reliably, and the MLB wire files each of them anyway.
//   - signings, re-signings and extensions. Trades are skipped: the MLB wire
//     already tells them well, and ESPN's trade prose doesn't parse.
//   - FACTS only. ESPN's sentences are its own reporting; none of the text is
//     stored. Terms are numbers, and the extras are contract mechanics written
//     in our words ("+$2.5M incentives", "Opt-out after year 3"). Judgements
//     ("the ace of the rotation", "biggest ever") are dropped.

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
}
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }

const ENTITIES = { amp: '&', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-' }
export function plainText(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ')
    .trim()
}

const wordNumber = (w) => NUMBER_WORDS[w.toLowerCase()] ?? (/^\d+$/.test(w) ? Number(w) : null)

// "Nov. 30" -> "2026-11-30". The story has no years in its headings: a month
// after the story's own last update belongs to the year before (a December
// heading read in January).
export function headingDate(heading, asOf) {
  const m = /^([A-Za-z]+)\.?\s+(\d{1,2})$/.exec(heading.trim())
  if (!m) return null
  const month = MONTHS[m[1].slice(0, 4).toLowerCase()] ?? MONTHS[m[1].slice(0, 3).toLowerCase()]
  if (!month) return null
  const [asOfYear, asOfMonth] = asOf.split('-').map(Number)
  const year = month > asOfMonth ? asOfYear - 1 : asOfYear
  return `${year}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`
}

// "a two-year, $34 million contract" -> { years: 2, dollarsM: 34 }. A deal with
// a length but no money ("a one-year contract") keeps its years; one with
// neither is { years: null, dollarsM: null }. Two money figures in one entry
// (the deal and its incentives) take the first, which is the guarantee.
export function termsOf(text) {
  const dollars = (n, unit) => Number(n) * (unit.toLowerCase() === 'billion' ? 1000 : 1)
  // "a two-year, $34 million", "five years, $110 million", "a three-year deal worth $42 million"
  const money = /\b([a-z]+|\d+)[- ]years?,?(?: [a-z]+ worth)? \$([\d.]+) (million|billion)/i.exec(text)
  if (money) return { years: wordNumber(money[1]), dollarsM: dollars(money[2], money[3]) }
  // "a $25 million, one-year deal"
  const first = /\$([\d.]+) (million|billion),? ([a-z]+|\d+)-year\b/i.exec(text)
  if (first) return { years: wordNumber(first[3]), dollarsM: dollars(first[1], first[2]) }
  const length = /\b([a-z]+|\d+)-year\b/i.exec(text)
  return { years: length ? wordNumber(length[1]) : null, dollarsM: null }
}

// Contract mechanics in our own words, in a fixed order. Nothing else.
export function extrasOf(text) {
  const out = []
  const incentives = /\$([\d.]+) million in (?:incentives|bonuses)/i.exec(text)
  if (incentives) out.push(`+$${incentives[1]}M incentives`)
  const optOut = /opt[- ]outs? after (?:the )?(\w+) (?:season|year)/i.exec(text)
  if (optOut) {
    const n = ORDINALS[optOut[1].toLowerCase()] ?? wordNumber(optOut[1])
    // "after the third season" counts years of the deal; "after the 2028 season" names one.
    out.push(!n ? 'Opt-out' : n >= 1900 ? `Opt-out after ${n}` : `Opt-out after year ${n}`)
  } else if (/opt[- ]out/i.test(text)) out.push('Opt-out')
  const option = /\b(club|team|mutual|player|vesting) option\b/i.exec(text)
  if (option) {
    const kind = option[1].toLowerCase() === 'team' ? 'club' : option[1].toLowerCase()
    out.push(`${kind[0].toUpperCase()}${kind.slice(1)} option`)
  }
  if (/no-trade/i.test(text)) out.push('No-trade clause')
  else if (/trade kicker/i.test(text)) out.push('Trade kicker')
  if (/deferr/i.test(text)) out.push('Deferred money')
  return out
}

const PLAYER_LINK = /href="https?:\/\/www\.espn\.com\/mlb\/player\/_\/id\/(\d+)\/[^"]*"[^>]*>([^<]+)<\/a>/g
const TEAM_LINK = /href="https?:\/\/www\.espn\.com\/mlb\/team\/_\/name\/(\w+)\/[^"]*"[^>]*>([^<]+)<\/a>/g
const TRADE = /\btrade[sd]?\b|\bacquir/i
// Contract clauses that say "trade" without being one (a signing with a trade kicker).
const TRADE_CLAUSE = /trade kicker|no-trade|trade protection/gi
const MINOR = /minor[- ]league/i

// The whole story -> { deals, skipped }. `asOf` is the story's lastModified
// (YYYY-MM-DD...), which dates the headings. `skipped` counts what was left out
// and why, for the generator's log.
export function parseTracker(storyHtml, asOf) {
  const start = storyHtml.search(/Notable offseason transactions/i)
  const body = start >= 0 ? storyHtml.slice(start) : storyHtml
  const deals = []
  const skipped = { trade: 0, minor: 0, multi: 0, unlinked: 0 }
  let date = null
  for (const m of body.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>|<p[^>]*>([\s\S]*?)<\/p>/g)) {
    if (m[1] != null) {
      date = headingDate(plainText(m[1]), asOf) ?? date
      continue
    }
    if (!date) continue
    const html = m[2]
    const players = [...html.matchAll(PLAYER_LINK)].map((x) => ({ espnId: Number(x[1]), name: plainText(x[2]) }))
    const teams = [...html.matchAll(TEAM_LINK)].map((x) => ({ espnAbbr: x[1].toLowerCase(), name: plainText(x[2]) }))
    const text = plainText(html)
    if (!text || (!players.length && !teams.length)) continue
    if (TRADE.test(text.replace(TRADE_CLAUSE, ''))) { skipped.trade += 1; continue }
    if (MINOR.test(text)) { skipped.minor += 1; continue }
    if (players.length === 0 || teams.length === 0) { skipped.unlinked += 1; continue }
    if (players.length > 1 || teams.length > 1) { skipped.multi += 1; continue }
    deals.push({
      date,
      espnId: players[0].espnId,
      name: players[0].name,
      team: teams[0].name,
      ...termsOf(text),
      extension: /\bextension\b/i.test(text),
      extras: extrasOf(text),
    })
  }
  return { deals, skipped }
}

// Accents, punctuation and generational suffixes off, for matching ESPN's
// spelling to MLB's: "Mauricio Dubón" / "Mauricio Dubon", "Luis Robert Jr." /
// "Luis Robert Jr", "A.J. Puk" / "AJ Puk".
export function nameKey(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '')
    .replace(/[^a-z]/g, '')
}
