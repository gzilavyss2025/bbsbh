import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTracker, termsOf, extrasOf, headingDate, nameKey } from '../scripts/lib/espn/deals-parse.mjs'
import { mergeEspnDeals, dealClause } from '../src/api/transactions/espn/deals.js'

const player = (id, name) => `<a data-player-guid="x" href="https://www.espn.com/mlb/player/_/id/${id}/slug">${name}</a>`
const team = (abbr, name) => `<a data-clubhouse-guid="y" href="https://www.espn.com/mlb/team/_/name/${abbr}/slug">${name}</a>`

const STORY = `
<p>Intro with ${team('mil', 'Milwaukee Brewers')} before the list.</p>
<h2>Notable offseason transactions</h2>
<h2>Nov. 30</h2>
<p><img src="logo.png"></p>
<p>Right-hander ${player(1, 'Clay Holmes')} and the ${team('lad', 'Los Angeles Dodgers')} are in agreement on a two-year, $34 million contract, sources tell ESPN.</p>
<p>Right-hander ${player(2, 'Drew Rasmussen')} and the ${team('tb', 'Tampa Bay Rays')} are in agreement on a three-year, $60 million contract extension, sources tell ESPN. Rasmussen, 31, is the ace of the rotation.</p>
<h2>Nov. 25</h2>
<p>Left-handed reliever ${player(3, 'A.J. Puk')} and the ${team('wsh', 'Washington Nationals')} are in agreement on a one-year, $5 million contract, sources tell ESPN. Puk can earn $2.5 million in incentives and has a trade kicker as well.</p>
<p>The ${team('col', 'Colorado Rockies')} are acquiring right-handers ${player(4, 'Davis Martin')} and Luis Castillo in a trade with the ${team('chw', 'Chicago White Sox')}.</p>
<p>The ${team('sd', 'San Diego Padres')} agreed to contracts with ${player(5, 'Seiya Suzuki')} (five years, $110 million) and ${player(6, 'Michael King')} (four years, $108 million).</p>
<p>The ${team('chc', 'Chicago Cubs')} are in agreement with Japanese right-hander Hiromi Itoh.</p>
<p>${player(7, 'Paul Goldschmidt')} and the ${team('nym', 'New York Mets')} agreed to a one-year contract.</p>
`

test('parseTracker keeps single-player signings and extensions, dated by their heading', () => {
  const { deals, skipped } = parseTracker(STORY, '2026-11-30')
  assert.deepEqual(deals.map((d) => [d.name, d.team, d.date, d.years, d.dollarsM, d.extension]), [
    ['Clay Holmes', 'Los Angeles Dodgers', '2026-11-30', 2, 34, false],
    ['Drew Rasmussen', 'Tampa Bay Rays', '2026-11-30', 3, 60, true],
    ['A.J. Puk', 'Washington Nationals', '2026-11-25', 1, 5, false],
    ['Paul Goldschmidt', 'New York Mets', '2026-11-25', 1, null, false],
  ])
  assert.deepEqual(skipped, { trade: 1, minor: 0, multi: 1, unlinked: 1 })
})

test('no ESPN sentence survives the parse: only facts and our own mechanics', () => {
  const { deals } = parseTracker(STORY, '2026-11-30')
  const puk = deals.find((d) => d.name === 'A.J. Puk')
  assert.deepEqual(puk.extras, ['+$2.5M incentives', 'Trade kicker'])
  assert.ok(!JSON.stringify(deals).includes('ace of the rotation'))
  assert.ok(!JSON.stringify(deals).includes('sources tell'))
})

test('termsOf reads words, decimals and billions; the guarantee wins over incentives', () => {
  assert.deepEqual(termsOf('a one-year, $1.75 million contract'), { years: 1, dollarsM: 1.75 })
  assert.deepEqual(termsOf('a 12-year, $1.1 billion deal'), { years: 12, dollarsM: 1100 })
  assert.deepEqual(termsOf('a two-year deal'), { years: 2, dollarsM: null })
  assert.deepEqual(termsOf('a free agent contract'), { years: null, dollarsM: null })
})

test('extrasOf names opt-outs and options in our words', () => {
  assert.deepEqual(extrasOf('with an opt-out after the third season'), ['Opt-out after year 3'])
  assert.deepEqual(extrasOf('a one-year contract with a second-year club option'), ['Club option'])
  assert.deepEqual(extrasOf('includes a full no-trade clause and deferred money'), ['No-trade clause', 'Deferred money'])
  assert.deepEqual(extrasOf('the biggest guarantee ever for a relief pitcher'), [])
})

test('headingDate puts a later month in the previous year', () => {
  assert.equal(headingDate('Nov. 30', '2026-11-30'), '2026-11-30')
  assert.equal(headingDate('Dec. 3', '2027-01-10'), '2026-12-03')
  assert.equal(headingDate('Sept. 9', '2026-11-30'), '2026-09-09')
  assert.equal(headingDate('Notable offseason transactions', '2026-11-30'), null)
})

test('nameKey matches ESPN spellings to MLB ones', () => {
  assert.equal(nameKey('Mauricio Dubón'), nameKey('Mauricio Dubon'))
  assert.equal(nameKey('Luis Robert Jr.'), nameKey('Luis Robert'))
  assert.equal(nameKey('A.J. Puk'), nameKey('AJ Puk'))
})

test('dealClause writes the deal the way a newspaper transactions column does', () => {
  assert.equal(dealClause({ years: 5, dollarsM: 115 }), ' to a five-year, $115 million contract')
  assert.equal(dealClause({ years: 1, dollarsM: 1.75 }), ' to a one-year, $1.75 million contract')
  assert.equal(dealClause({ years: 1, dollarsM: 0.75 }), ' to a one-year, $750,000 contract')
  assert.equal(dealClause({ years: 8, dollarsM: 180 }), ' to an eight-year, $180 million contract')
  assert.equal(dealClause({ years: 12, dollarsM: 1100 }), ' to a 12-year, $1.1 billion contract')
  assert.equal(dealClause({ years: 6, dollarsM: 83, extension: true }), ' to a six-year, $83 million extension')
  assert.equal(dealClause({ years: 2, dollarsM: null }), ' to a two-year contract')
  assert.equal(dealClause({ years: null, dollarsM: null }), null)
  assert.equal(
    dealClause({ years: 1, dollarsM: 5, extras: ['+$2.5M incentives', 'Trade kicker'] }),
    ' to a one-year, $5 million contract with up to $2.5 million in incentives and a trade kicker',
  )
  assert.equal(
    dealClause({ years: 9, dollarsM: 450, extras: ['Opt-out after 2029', 'No-trade clause', 'Club option'] }),
    ' to a nine-year, $450 million contract with an opt-out after the 2029 season, a no-trade clause and a club option',
  )
})

// --- the merge ---------------------------------------------------------------

const WINDOW = { windowStart: '2026-11-28', endDate: '2026-11-30' }
const DODGERS = 119
const deal = (over = {}) => ({ name: 'Clay Holmes', pos: 'RHP', teamId: DODGERS, date: '2026-11-30', years: 2, dollarsM: 34, extension: false, extras: [], ...over })
const mlbSigning = (personId, teamId, date) => ({
  id: `${teamId}-${date}-signing-1`, type: 'signing', typeLabel: 'Signing', codes: ['SFA'],
  rail: [{ role: 'in', banner: 'In', playerId: personId, name: 'X', surname: 'X', pos: 'RHP', tintTeamId: teamId, isMlb: true }],
  cutline: [{ text: 'Signed free agent RHP ' }, { text: 'X', emphasis: 'primary', playerId: personId }, { text: '.' }],
  moves: [[personId, 'none']], teamId,
})
const sfaRow = (personId, date) => ({ id: 1, typeCode: 'SFA', date, person: { id: personId } })

test('an unfiled ESPN deal becomes an ordinary signing story on its reported day', () => {
  const days = mergeEspnDeals([], [], { 605280: deal() }, WINDOW)
  assert.equal(days.length, 1)
  assert.equal(days[0].date, '2026-11-30')
  const [story] = days[0].stories
  assert.equal(story.type, 'signing')
  assert.deepEqual(story.codes, ['SFA'])
  assert.equal(story.teamId, DODGERS)
  assert.equal(story.rail[0].playerId, 605280)
  assert.equal(story.cutline.map((s) => s.text).join(''), 'Signed free agent RHP Clay Holmes to a two-year, $34 million contract.')
  assert.deepEqual(story.deal, { playerIds: [605280] })
  assert.ok(!('reported' in story), 'no reported/official distinction')
})

test('MLB wins: once MLB files the signing, its story carries the terms and no ESPN story is made', () => {
  const days = [{ date: '2026-12-03', stories: [mlbSigning(605280, DODGERS, '2026-12-03')] }]
  const window = { windowStart: '2026-11-30', endDate: '2026-12-03' }
  const out = mergeEspnDeals(days, [sfaRow(605280, '2026-12-03')], { 605280: deal() }, window)
  assert.equal(out.length, 1, 'no second row on the ESPN date')
  assert.equal(out[0].date, '2026-12-03', "MLB's filing date")
  assert.equal(out[0].stories.length, 1)
  assert.equal(out[0].stories[0].cutline.map((s) => s.text).join(''), 'Signed free agent RHP X to a two-year, $34 million contract.')
  assert.equal(out[0].stories[0].id, '119-2026-12-03-signing-1')
})

test("a signing with another club's player id gets no terms", () => {
  const days = [{ date: '2026-11-30', stories: [mlbSigning(605280, 147, '2026-11-30')] }]
  const out = mergeEspnDeals(days, [sfaRow(605280, '2026-11-30')], { 605280: deal() }, WINDOW)
  assert.equal(out[0].stories[0].deal, undefined)
})

test('deals outside the window, or for clubs outside the feed, add nothing', () => {
  assert.deepEqual(mergeEspnDeals([], [], { 1: deal({ date: '2026-11-20' }) }, WINDOW), [])
  assert.deepEqual(mergeEspnDeals([], [], { 1: deal() }, WINDOW, [158]), [])
})

test('an older MLB signing row (before the ESPN date) does not count as filed', () => {
  const out = mergeEspnDeals([], [sfaRow(605280, '2026-08-01')], { 605280: deal() }, WINDOW)
  assert.equal(out[0].stories.length, 1)
})

test('an ESPN story sorts among a day by the wire rank: after a trade', () => {
  const trade = { ...mlbSigning(9, 108, '2026-11-30'), id: 't', type: 'trade', codes: ['TR'] }
  const out = mergeEspnDeals([{ date: '2026-11-30', stories: [trade] }], [], { 605280: deal() }, WINDOW)
  assert.deepEqual(out[0].stories.map((s) => s.type), ['trade', 'signing'])
})

test('a story naming several players prefixes the surname; extras join with a middle dot', () => {
  const story = { ...mlbSigning(669373, 121, '2026-11-25') }
  story.rail = [story.rail[0], { ...story.rail[0], playerId: 2 }]
  story.rail[0] = { ...story.rail[0], surname: 'Skubal' }
  const out = mergeEspnDeals(
    [{ date: '2026-11-25', stories: [story] }],
    [sfaRow(669373, '2026-11-25')],
    { 669373: deal({ name: 'Tarik Skubal', teamId: 121, date: '2026-11-22', years: 9, dollarsM: 450, extras: ['Opt-out after year 4', 'No-trade clause'] }) },
    { windowStart: '2026-11-23', endDate: '2026-11-25' },
  )
  assert.equal(
    out[0].stories[0].cutline.map((s) => s.text).join(''),
    'Signed free agent RHP X to a nine-year, $450 million contract with an opt-out after year 4 and a no-trade clause.',
  )
  assert.deepEqual(out[0].stories[0].deal, { playerIds: [669373] })
})

test('no deals file leaves the feed untouched', () => {
  const days = [{ date: '2026-11-30', stories: [mlbSigning(1, DODGERS, '2026-11-30')] }]
  assert.equal(mergeEspnDeals(days, [], {}, WINDOW), days)
  assert.equal(mergeEspnDeals(days, [], null, WINDOW), days)
})

// --- review fixes (2026-12-01) ------------------------------------------------

test('a deal MLB filed after the window (generator `filed`) makes no ESPN story when paging back', () => {
  const out = mergeEspnDeals([], [], { 605280: deal({ filed: '2026-12-03' }) }, WINDOW)
  assert.deepEqual(out, [])
})

test('an MLB signing filed a day before ESPN dated the deal still counts as filed', () => {
  const days = [{ date: '2026-11-29', stories: [mlbSigning(605280, DODGERS, '2026-11-29')] }]
  const out = mergeEspnDeals(days, [sfaRow(605280, '2026-11-29')], { 605280: deal({ date: '2026-11-30' }) }, WINDOW)
  assert.equal(out.flatMap((d) => d.stories).length, 1)
  assert.equal(out[0].stories[0].cutline.map((s) => s.text).join(''), 'Signed free agent RHP X to a two-year, $34 million contract.')
})

test('an opt-out written with a year names the year', () => {
  assert.deepEqual(extrasOf('with an opt-out after the 2028 season'), ['Opt-out after 2028'])
})

test('termsOf reads money-first phrasing', () => {
  assert.deepEqual(termsOf('a $25 million, one-year deal'), { years: 1, dollarsM: 25 })
  assert.deepEqual(termsOf('a three-year deal worth $42 million'), { years: 3, dollarsM: 42 })
})

test('an extension is written into its sentence once, never as "to a contract extension to a ..."', () => {
  const out = mergeEspnDeals([], [], { 656876: deal({ name: 'Drew Rasmussen', teamId: 139, years: 3, dollarsM: 60, extension: true }) }, WINDOW)
  assert.equal(out[0].stories[0].cutline.map((s) => s.text).join(''), 'Signed RHP Drew Rasmussen to a three-year, $60 million extension.')
})

test('a deal with no length or money leaves the sentence as it was', () => {
  const out = mergeEspnDeals([], [], { 605280: deal({ years: null, dollarsM: null }) }, WINDOW)
  assert.equal(out[0].stories[0].cutline.map((s) => s.text).join(''), 'Signed free agent RHP Clay Holmes.')
})

test('a signing note leaves out the old deal when the row shows the new one', async () => {
  const { factLines } = await import('../src/api/transactions/templates.js')
  const facts = { id: 1, age: 28, season: 2026, seasonLine: null, seasonClubs: [], clubs: [{ teamId: 135, from: 2026, to: 2026 }], years: [], seasons: 0, contract: { terms: '1 y/$4M (26)' } }
  assert.match(factLines('signing', facts, {}).join(' '), /\$4 million/)
  assert.doesNotMatch(factLines('signing', facts, { newDeal: true }).join(' '), /\$4 million/)
})

// --- the club page (clubFeed.js) ----------------------------------------------

test('club page: a file signing story with no teamId of its own gains its terms', async () => {
  const { withEspnDeals } = await import('../src/api/transactions/clubFeed.js')
  const story = { ...mlbSigning(605280, DODGERS, '2026-11-30') }
  delete story.teamId
  const page = { days: [{ date: '2026-11-30', stories: [story] }], cursor: { season: 2026, index: 1 }, hasMore: true }
  const out = withEspnDeals(page, [], { 605280: deal({ filed: '2026-11-30' }) }, DODGERS, '2026-12-01')
  assert.equal(out.days[0].stories[0].cutline.map((s) => s.text).join(''), 'Signed free agent RHP X to a two-year, $34 million contract.')
  assert.equal(out.days[0].stories[0].teamId, undefined, 'the row still fills in the club itself')
  assert.equal(out.cursor, page.cursor, 'the file cursor is untouched')
})

test("club page: an unfiled deal lands on its day, only on its own club's page", async () => {
  const { withEspnDeals } = await import('../src/api/transactions/clubFeed.js')
  const page = { days: [{ date: '2026-11-20', stories: [] }], cursor: null, hasMore: false }
  const own = withEspnDeals(page, [], { 605280: deal({ date: '2026-11-25' }) }, DODGERS, '2026-12-01')
  assert.deepEqual(own.days.map((d) => [d.date, d.stories.length]), [['2026-11-25', 1], ['2026-11-20', 0]])
  const other = withEspnDeals(page, [], { 605280: deal({ date: '2026-11-25' }) }, 147, '2026-12-01')
  assert.deepEqual(other.days, page.days)
})

test('club page: a deal older than a paged first page waits for the page that holds its day', async () => {
  const { withEspnDeals } = await import('../src/api/transactions/clubFeed.js')
  const page = { days: [{ date: '2026-11-28', stories: [] }], cursor: { season: 2026, index: 45 }, hasMore: true }
  const out = withEspnDeals(page, [], { 605280: deal({ date: '2026-11-01' }) }, DODGERS, '2026-12-01')
  assert.equal(out.days.length, 1)
})

// --- review fixes, round 3 ------------------------------------------------------

test("long deals take 'an' where the number is said with a vowel", () => {
  assert.equal(dealClause({ years: 11, dollarsM: 250 }), ' to an 11-year, $250 million contract')
  assert.equal(dealClause({ years: 18, dollarsM: 400 }), ' to an 18-year, $400 million contract')
  assert.equal(dealClause({ years: 12, dollarsM: 300 }), ' to a 12-year, $300 million contract')
  assert.equal(dealClause({ years: null, dollarsM: 8 }), ' to an $8 million contract')
  assert.equal(dealClause({ years: null, dollarsM: 11 }), ' to an $11 million contract')
  assert.equal(dealClause({ years: null, dollarsM: 1.8 }), ' to a $1.8 million contract')
})

test("MLB wins: a sentence that states MLB's own deal is left as MLB wrote it", async () => {
  const { withDeal } = await import('../src/api/transactions/espn/deals.js')
  const minor = { ...mlbSigning(605280, DODGERS, '2026-11-30') }
  minor.cutline = [{ text: 'Signed free agent RHP ' }, { text: 'X', emphasis: 'primary', playerId: 605280 }, { text: ' to a minor league contract.' }]
  assert.equal(withDeal(minor, 605280, deal()).cutline.map((s) => s.text).join(''), 'Signed free agent RHP X to a minor league contract.')
  const ext = { ...minor, cutline: [minor.cutline[0], minor.cutline[1], { text: ' to a contract extension.' }] }
  assert.equal(withDeal(ext, 605280, deal({ extension: true })).cutline.map((s) => s.text).join(''), 'Signed free agent RHP X to a two-year, $34 million extension.')
})

test("the terms go in the player's signing clause, not his first mention", async () => {
  const { withDeal } = await import('../src/api/transactions/espn/deals.js')
  const story = {
    ...mlbSigning(605280, DODGERS, '2026-11-30'),
    cutline: [
      { text: 'Designated RHP ' }, { text: 'X', emphasis: 'primary', playerId: 605280 }, { text: ' for assignment; ' },
      { text: 'signed RHP ' }, { text: 'X', emphasis: 'primary', playerId: 605280 }, { text: '.' },
    ],
  }
  assert.equal(
    withDeal(story, 605280, deal()).cutline.map((s) => s.text).join(''),
    'Designated RHP X for assignment; signed RHP X to a two-year, $34 million contract.',
  )
})
