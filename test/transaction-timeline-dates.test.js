import assert from 'node:assert/strict'
import test from 'node:test'
import { injuredListStints, signedFallback, transactionTimelineView } from '../src/api/person.js'
import { moveDate } from '../src/api/rehab/policy.js'

// The wrong rows an audit of 482 live player feeds found (2026-12-30). Fixture rows are
// copied from https://statsapi.mlb.com/api/v1/transactions?playerId=…

const ANGELS = { id: 108, name: 'Los Angeles Angels' }
const BEES = { id: 561, name: 'Salt Lake Bees' }
const GIANTS = { id: 137, name: 'San Francisco Giants' }
const row = (typeCode, date, effectiveDate, description, toTeam, fromTeam) =>
  ({ typeCode, date, effectiveDate, description, toTeam, ...(fromTeam && { fromTeam }) })
const view = (txns, opts) => transactionTimelineView(txns, { selfId: 1, endDate: '2026-12-30', ...opts })?.rows ?? []

test('a pre-2021 recall shows the day it was filed, not the day he was sent back down (Ward, 2019)', () => {
  const rows = view([
    row('CU', '2019-05-04', '2019-05-06', 'Los Angeles Angels recalled Taylor Ward from Salt Lake Bees.', ANGELS, BEES),
    row('OPT', '2019-05-06', '2019-05-06', 'Los Angeles Angels optioned 3B Taylor Ward to Salt Lake Bees.', BEES, ANGELS),
    row('CU', '2019-09-01', '2020-08-18', 'Los Angeles Angels recalled Taylor Ward from Salt Lake Bees.', ANGELS, BEES),
  ])
  assert.deepEqual(rows.map((r) => [r.code, r.date]), [['CU', '2019-09-01'], ['OPT', '2019-05-06'], ['CU', '2019-05-04']])
})

test('moveDate keeps a real backdate and rejects a year typo', () => {
  const sc = (date, eff, description) => moveDate(row('SC', date, eff, description, GIANTS))
  assert.equal(sc('2022-05-13', '2022-05-09', 'placed LHP Clayton Kershaw on the 15-day injured list retroactive to May 9, 2022.'), '2022-05-09')
  // Springer, placed August 2022, filed as retroactive to 2020.
  assert.equal(sc('2022-08-06', '2020-08-05', 'placed RF George Springer on the 10-day injured list retroactive to August 5, 2020.'), '2022-08-06')
  // Meyers played from June 24; the activation was filed two months late.
  assert.equal(sc('2022-08-29', '2022-06-24', 'Houston Astros activated CF Jake Meyers from the 60-day injured list.'), '2022-06-24')
})

test('the signing year reads the filed date (Quintana signed in 2011, effective 2012)', () => {
  assert.equal(signedFallback([row('SFA', '2011-11-10', '2012-03-19', 'Chicago White Sox signed free agent Jose Quintana.', { id: 145 })]), 2011)
})

test('one recall filed with and without its origin club is one row (Ward, 2021-05-05)', () => {
  const rows = view([
    row('CU', '2021-05-05', '2021-05-05', 'Los Angeles Angels recalled 3B Taylor Ward.', ANGELS),
    row('CU', '2021-05-05', '2021-05-05', 'Los Angeles Angels recalled 3B Taylor Ward from Salt Lake Bees.', ANGELS, BEES),
  ])
  assert.equal(rows.length, 1)
  assert.match(rows[0].description, /from Salt Lake Bees/)
})

test('the blank names the feed leaves in a group move are dropped', () => {
  const text = (d) => view([row('CU', '2023-04-14', '2023-04-14', d, ANGELS, BEES)])[0].description
  assert.equal(text('New York Yankees recalled RHP Greg Weissert,  and  from Scranton/Wilkes-Barre RailRiders.'), 'New York Yankees recalled RHP Greg Weissert from Scranton/Wilkes-Barre RailRiders.')
  assert.equal(text('New York Yankees recalled SS Oswaldo Cabrera and  from Scranton/Wilkes-Barre RailRiders.'), 'New York Yankees recalled SS Oswaldo Cabrera from Scranton/Wilkes-Barre RailRiders.')
})

test('a Rule 5 return shows', () => {
  const rows = view([row('RTN', '2010-03-15', '2010-03-15', 'Bobby Cassevah returned to Salt Lake Bees from Oakland Athletics.', BEES, { id: 133, name: 'Athletics' })])
  assert.equal(rows[0]?.label, 'Returned')
})

test('an affiliate move is judged by the levels of its own season (Jacksonville was AA in 2015)', () => {
  const zephyrs = { id: 588, name: 'New Orleans Baby Cakes' }
  const suns = { id: 564, name: 'Jacksonville Jumbo Shrimp' }
  const rows = view(
    [row('ASG', '2015-08-04', '2015-08-04', '3B J.T. Riddle assigned to New Orleans Zephyrs from Jacksonville Suns.', zephyrs, suns)],
    { levelByTeamId: new Map([[588, 11], [564, 11], ['2015:588', 11], ['2015:564', 12]]) },
  )
  assert.equal(rows[0].label, 'Called Up')
  assert.match(rows[0].description, /Jumbo Shrimp \(AA\)/)
})

const placed = (date, what = '15-day injured list. Lower back tightness.') =>
  row('SC', date, date, `San Francisco Giants placed LHP Jake McGee on the ${what}`, GIANTS)

test('his own club activating him ends the stint, with no list named (McGee, 2022)', () => {
  const [s] = injuredListStints([
    placed('2022-05-11'),
    row('SC', '2022-05-27', '2022-05-27', 'San Francisco Giants activated LHP Jake McGee.', GIANTS),
    row('DES', '2022-07-09', '2022-07-09', 'San Francisco Giants designated LHP Jake McGee for assignment.', GIANTS),
  ])
  assert.equal(s.end, '2022-05-27')
})

test('a move in a later season never ends a stint', () => {
  const [s] = injuredListStints([
    placed('2014-06-09', '7-day disabled list.'),
    row('SC', '2015-09-28', '2015-09-28', 'San Francisco Giants activated LHP Jake McGee from the 60-day disabled list.', GIANTS),
  ])
  assert.equal(s.end, null)
  assert.equal(s.days, null)
})

test('a stint that ends in a departure does not say "Activated"', () => {
  const text = (code, d) => view([placed('2022-05-07'), row(code, '2022-08-16', '2022-08-16', d, GIANTS)]).find((r) => r.code === 'IL').description
  assert.match(text('REL', 'San Francisco Giants released LHP Jake McGee.'), /\)\. Released Aug 16\.$/)
  assert.match(text('DFA', 'LHP Jake McGee elected free agency.'), /\)\. Elected free agency Aug 16\.$/)
  assert.match(text('DES', 'San Francisco Giants designated LHP Jake McGee for assignment.'), /\)\. Designated for assignment Aug 16\.$/)
})

test('a rehab in a past season with no recorded end is in the past tense', () => {
  const txns = [placed('2022-05-07'), row('ASG', '2022-05-20', '2022-05-20', 'San Francisco Giants sent LHP Jake McGee on a rehab assignment to Sacramento River Cats.', { id: 105, name: 'Sacramento River Cats' }, GIANTS)]
  const levelByTeamId = new Map([[105, 11]])
  assert.match(view(txns, { levelByTeamId })[0].description, /Rehabbed with AAA team\.$/)
  assert.match(view(txns, { levelByTeamId, endDate: '2022-06-01' })[0].description, /Rehabbing with AAA team\.$/)
})

test('same-day moves read newest first, whatever order the feed has them in (Riddle, 2019-12-02)', () => {
  const MARLINS = { id: 146, name: 'Miami Marlins' }
  const codes = (...rows) => view(rows).map((r) => r.code)
  const des = row('DES', '2019-12-02', '2019-12-02', 'Miami Marlins designated SS JT Riddle for assignment.', MARLINS)
  const fa = row('DFA', '2019-12-02', '2019-12-02', 'SS JT Riddle elected free agency.', MARLINS)
  assert.deepEqual(codes(des, fa), ['DFA', 'DES'])
  assert.deepEqual(codes(fa, des), ['DFA', 'DES'])
})
