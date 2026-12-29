import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptySeasonExit, fetchSeasonInPlay, fileIsNewer, inFirstDays, seasonInPlay } from '../scripts/lib/time/season-in-play.mjs'

// statsapi's 2027 row has regularSeasonStartDate in late March; this is the
// shape the helper reads (fields=seasons,seasonId,regularSeasonStartDate).
const row2027 = { seasonId: '2027', regularSeasonStartDate: '2027-03-25' }
const row2026 = { seasonId: '2026', regularSeasonStartDate: '2026-03-25' }

test('January 1 with only 2026 played: the season is still 2026 (#1465)', () => {
  assert.equal(seasonInPlay('2027-01-01', row2027), 2026)
  assert.equal(seasonInPlay('2027-01-05', row2027), 2026)
})

test('spring training stays on the old season', () => {
  assert.equal(seasonInPlay('2027-03-01', row2027), 2026)
  assert.equal(seasonInPlay('2027-03-24', row2027), 2026)
})

test('Opening Day turns the season', () => {
  assert.equal(seasonInPlay('2027-03-25', row2027), 2027)
  assert.equal(seasonInPlay('2027-07-04', row2027), 2027)
})

test('October and the late-year winter belong to the season just played', () => {
  assert.equal(seasonInPlay('2026-10-05', row2026), 2026)
  assert.equal(seasonInPlay('2026-12-31', row2026), 2026)
})

test('no row: the calendar fallback turns on April 1', () => {
  assert.equal(seasonInPlay('2027-01-05', null), 2026)
  assert.equal(seasonInPlay('2027-03-31', null), 2026)
  assert.equal(seasonInPlay('2027-04-01', null), 2027)
  assert.equal(seasonInPlay('2026-11-15', null), 2026)
})

test('a row for another year, or with no start date, is not read', () => {
  assert.equal(seasonInPlay('2027-01-05', row2026), 2026)
  assert.equal(seasonInPlay('2027-03-26', row2026), 2026)
  assert.equal(seasonInPlay('2027-01-05', { seasonId: '2027' }), 2026)
  assert.equal(seasonInPlay('2027-05-01', { seasonId: 2027, regularSeasonStartDate: 'soon' }), 2027)
})

test('a bad day is an error, not a guess', () => {
  assert.throws(() => seasonInPlay('2027-1-5', row2027), TypeError)
  assert.throws(() => seasonInPlay(undefined, row2027), TypeError)
})

// January 1, 2027: Savant and the minors answer a 2027 request with nothing. A generator that
// asks for the calendar year then fails, or keeps a file whose stamp ages past the freshness check.
test('fetchSeasonInPlay reads the season row of the sport it is given', async () => {
  const real = globalThis.fetch
  const urls = []
  const starts = { 1: '2027-03-24', 11: '2027-03-26' }
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    const sportId = new URL(url).searchParams.get('sportId')
    const body = { seasons: [{ seasonId: '2027', regularSeasonStartDate: starts[sportId] }] }
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
  }
  try {
    const day = (d) => new Date(`${d}T08:17:00Z`)
    assert.equal(await fetchSeasonInPlay(day('2027-01-01')), 2026)
    assert.equal(await fetchSeasonInPlay(day('2027-01-01'), { sportId: 11 }), 2026)
    assert.equal(await fetchSeasonInPlay(day('2027-03-25')), 2027)
    assert.equal(await fetchSeasonInPlay(day('2027-03-25'), { sportId: 11 }), 2026, 'Triple-A opens on the 26th')
    assert.equal(await fetchSeasonInPlay(day('2027-03-26'), { sportId: 11 }), 2027)
    assert.ok(urls.some((u) => u.includes('sportId=11')))
  } finally {
    globalThis.fetch = real
  }
})

test('the ungated nightly season boards never default to the calendar year', () => {
  for (const f of ['gen-savant-matchup', 'gen-prospect-trend', 'gen-minors-leaders']) {
    const src = readFileSync(new URL(`../scripts/${f}.mjs`, import.meta.url), 'utf8')
    assert.match(src, /const season = await fetchSeasonInPlay\(/, f)
  }
})

// Triple-A opens before April 1. A failed season-row read in between answers last season, and
// the minors boards are complete for it, so they would overwrite the new season's live files.
test('fileIsNewer is true only when the file on disk names a later season', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'season-')), 'board.json')
  assert.equal(await fileIsNewer(file, 2026), false, 'no file yet')
  writeFileSync(file, JSON.stringify({ season: 2027 }))
  assert.equal(await fileIsNewer(file, 2026), true)
  assert.equal(await fileIsNewer(file, 2027), false)
  assert.equal(await fileIsNewer(file, 2028), false)
  writeFileSync(file, JSON.stringify({ dataThrough: '2027-03-27' }))
  assert.equal(await fileIsNewer(file, 2026), false, 'a file from before the field')
})

test('both minors boards check the file on disk before they write', () => {
  for (const f of ['gen-prospect-trend', 'gen-minors-leaders']) {
    const src = readFileSync(new URL(`../scripts/${f}.mjs`, import.meta.url), 'utf8')
    assert.match(src, /if \(await fileIsNewer\(out, season\)\)/, f)
  }
})

// The first weeks of a season, when a board with a playing-time floor can be empty or thin.
test('inFirstDays runs from Opening Day for the days it is given, and is false without a row', () => {
  assert.equal(inFirstDays('2027-03-24', row2027, 35), false, 'the day before')
  assert.equal(inFirstDays('2027-03-25', row2027, 35), true, 'Opening Day')
  assert.equal(inFirstDays('2027-04-28', row2027, 35), true, 'day 34')
  assert.equal(inFirstDays('2027-04-29', row2027, 35), false, 'day 35')
  assert.equal(inFirstDays('2027-01-02', row2027, 35), false)
  assert.equal(inFirstDays('2027-04-01', null, 35), false, 'no row: a failure stays a failure')
  assert.equal(inFirstDays('2027-04-01', row2026, 35), false, 'a row for another year')
})

// Opening Day morning, 2027-03-24: the season in play has turned and nobody has played. Both
// steps wrote 0 batters and 0 pitchers over the finished season's file, and exited clean.
test('emptySeasonExit: write with players, keep the file without, and only Opening Day is no failure', () => {
  const some = { 1: 0.4 }
  assert.equal(emptySeasonExit({ bat: some, pit: some, openingDay: false }), null)
  assert.equal(emptySeasonExit({ bat: some, pit: some, openingDay: true }), null)
  assert.equal(emptySeasonExit({ bat: {}, pit: {}, openingDay: true }), 0)
  assert.equal(emptySeasonExit({ bat: {}, pit: {}, openingDay: false }), 1)
  assert.equal(emptySeasonExit({ bat: some, pit: {}, openingDay: false }), 1, 'one side blank is no season either')
})

test('the WAR and percentile steps check for an empty season before they write', () => {
  for (const f of ['gen-war', 'gen-savant-percentiles']) {
    const src = readFileSync(new URL(`../scripts/${f}.mjs`, import.meta.url), 'utf8')
    const check = src.indexOf('await keepFileIfEmpty(out, season, bat, pit)')
    assert.ok(check > 0 && check < src.indexOf('await writeJsonAtomic(out'), f)
  }
})
