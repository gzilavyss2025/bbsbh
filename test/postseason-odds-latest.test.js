// The team page reads one small file of the newest odds, and the whole season's dated
// snapshots only when its cutoff falls before that file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { latestOdds } from '../scripts/gen-postseason-odds.mjs'
import { postseasonOddsFor } from '../src/api/postseason/odds.js'

const snap = (asOf, postseasonPct) => ({ postseasonPct, asOf })
const FULL = {
  version: 1,
  generatedAt: '2026-09-28T08:00:00Z',
  seasons: {
    2025: { byTeamId: { 158: { '2025-09-28': snap('2025-09-28', 90) } } },
    2026: {
      byTeamId: {
        158: { '2026-09-26': snap('2026-09-26', 99), '2026-09-27': snap('2026-09-27', 100) },
        112: { '2026-09-26': snap('2026-09-26', 40), '2026-09-27': snap('2026-09-27', 0) },
      },
    },
  },
}

test('latestOdds keeps the newest date of the newest season, in the full file’s shape', () => {
  const latest = latestOdds(FULL)
  assert.equal(latest.generatedAt, FULL.generatedAt)
  assert.deepEqual(latest.seasons, {
    2026: { byTeamId: { 158: { '2026-09-27': snap('2026-09-27', 100) }, 112: { '2026-09-27': snap('2026-09-27', 0) } } },
  })
  // From January the run asks for a season with no standings, and files it empty.
  const january = { ...FULL, seasons: { ...FULL.seasons, 2027: { byTeamId: {} } } }
  assert.deepEqual(latestOdds(january).seasons, latest.seasons)
  assert.deepEqual(latestOdds({ version: 1, generatedAt: null, seasons: {} }).seasons, {})
})

// A fresh copy of the reader each time: staticJson keeps a file for the session.
let n = 0
async function read(season, cutoff, { latest = latestOdds(FULL) } = {}) {
  const real = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    const body = String(url).includes('latest') ? latest : FULL
    return { ok: body != null, status: body ? 200 : 404, json: async () => body }
  }
  try {
    const { fetchPostseasonOdds } = await import(`../src/api/postseason/odds.js?${n++}`)
    const data = await fetchPostseasonOdds(season, cutoff)
    return { urls, pct: postseasonOddsFor(data, 158, season, cutoff)?.postseasonPct ?? null }
  } finally {
    globalThis.fetch = real
  }
}
const LATEST = '/data/postseason-odds-latest.json'
const WHOLE = '/data/postseason-odds.json'

test('a page at or past the newest date reads only the small file', async () => {
  assert.deepEqual(await read(2026, '2026-12-28'), { urls: [LATEST], pct: 100 })
  assert.deepEqual(await read(2026, '2026-09-27'), { urls: [LATEST], pct: 100 })
})

test('a page before the newest date, or in an older season, reads the whole file and its own date', async () => {
  assert.deepEqual(await read(2026, '2026-09-26'), { urls: [LATEST, WHOLE], pct: 99 })
  assert.deepEqual(await read(2025, '2025-10-30'), { urls: [LATEST, WHOLE], pct: 90 })
})

test('a season newer than any on file has no odds, and does not fetch the whole file to learn it', async () => {
  assert.deepEqual(await read(2027, '2027-03-25'), { urls: [LATEST], pct: null })
})

test('no small file: the whole file answers', async () => {
  assert.deepEqual(await read(2026, '2026-12-28', { latest: null }), { urls: [LATEST, WHOLE], pct: 100 })
})
