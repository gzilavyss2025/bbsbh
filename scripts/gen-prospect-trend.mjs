// Regenerates public/data/prospect-trend.json, and prospect-trend-now.json (the same rows
// without `history`, for the surfaces that draw no chart) — a stats-based, level-relative
// percentile signal for prospects in public/data/top-prospects.json, meant to
// complement (not replace) the weekly-refreshed Pipeline rank: a prospect's
// underlying performance can drift between re-ranks, and this reflects that
// drift straight from statsapi's own season splits.
//
// Deliberately NOT a Major League Equivalency — no external level-translation
// coefficients are hardcoded anywhere in this file or scripts/lib/
// prospectPercentile.mjs. A hitter's percentile is purely "how does his OPS
// compare to every other qualified hitter who logged time at his level this
// season" — see that module's header for the full reasoning.
//
// Nightly SQLite snapshot + self-join pattern:
// today's percentile is upserted into the shared player_snapshots table
// (scripts/lib/db.js, ADR-0021) under source 'prospect-trend' (board is the
// player's group, 'hitting' or 'pitching' — a player only ever carries one),
// and each exported row's `movement` compares against the nearest prior
// snapshot at least MOVEMENT_WINDOW_DAYS back — bbsbh's own recorded
// history, nothing an external source provides. The window is two weeks: a
// stat percentile moves slowly.
//
// Every number on a row is read at his PRIMARY level alone (snapshotRow,
// scripts/lib/prospectPercentile.mjs), never his season summed over every
// level: the population and the level-tenure median each cover one level.
// Each row also carries `sampleSize` (PA or IP-outs at that level — the same
// count the qualification gate already computed) and `populationSize` (how
// many players cleared the floor at his level), so a reader can weigh a 93rd
// percentile on 41 PA differently from one on 400; `history` is every
// snapshot this generator or scripts/gen-prospect-trend-backfill.mjs has ever
// recorded for him, oldest first — the full season's-worth once the one-time
// backfill has run — so a trend chart needs no separate fetch. `movement`
// itself is just `history`'s own two endpoints restated as a delta; once the
// backfill seeds real history, `movement` stops needing two live weeks to
// populate, because a snapshot 14+ days back already exists.
//
// Depends on public/data/top-prospects.json already existing
// (fetch-top-prospects.mjs) for the playerId list; skips gracefully — not a
// failure — if that snapshot is missing or empty. The two ran on independent
// schedules until 2026-08-28; they are now the same nightly job, and this step
// is gated on that one having succeeded, so a stale snapshot can no longer
// reach this file at all.
//
// This runs on a cron via .github/workflows/update-nightly-data.yml, NOT at
// request time. Run by hand: node scripts/gen-prospect-trend.mjs
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fetchLevelSeasonStats, combineToPool } from '../src/api/statsLevels.js'
import { packProspectTrend, trendNow } from '../src/api/prospects/trend.js'
import { buildPopulations, snapshotRow, movementSince, historyRow, lastChangeDate } from './lib/prospectPercentile.mjs'
import { fetchLevelAverageAges } from './lib/prospectAgeBenchmark.mjs'
import { openDb, dumpGroup, repeatsPrevious } from './lib/db.js'
import { writeJsonAtomic } from './lib/io.js'
import { fetchSeasonInPlay, fileIsNewer } from './lib/time/season-in-play.mjs'

const here = import.meta.dirname
const topProspectsFile = join(here, '..', 'public', 'data', 'top-prospects.json')
const out = join(here, '..', 'public', 'data', 'prospect-trend.json')
const outNow = join(here, '..', 'public', 'data', 'prospect-trend-now.json')
const SOURCE = 'prospect-trend'
const MOVEMENT_WINDOW_DAYS = 14

// AAA/AA/A+/A — Rookie (16) excluded, same as gen-minors-leaders.mjs: no
// reliable stats there.
const LEVEL_SPORT_IDS = [11, 12, 13, 14]
// Not the calendar year (#1465), and Triple-A's Opening Day, not MLB's: it is the first level to play.
const season = await fetchSeasonInPlay(new Date(), { sportId: 11 })

async function loadProspectIds() {
  let snapshot
  try {
    snapshot = JSON.parse(await readFile(topProspectsFile, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return new Set()
    throw err
  }
  const ids = [...(snapshot.players ?? []), ...(snapshot.orgProspects ?? [])].map((p) => p.playerId)
  return new Set(ids.filter(Boolean))
}

const settled = (results) => results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))

const upsertSnapshot = (db) =>
  db.prepare(
    `INSERT INTO player_snapshots (date, player_id, board, source, payload_json)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date, player_id, board, source) DO UPDATE SET payload_json = excluded.payload_json`,
  )

// Exports this run's rows (`rows`: { player_id, board, payload_json }, computed
// now, whether or not they were stored), each with a `movement` computed against
// the nearest EARLIER snapshot at least MOVEMENT_WINDOW_DAYS back — a plain
// self-join over the table this generator itself has been filling in — plus the
// player's FULL recorded history, oldest first, for the trend chart. A row equal
// to the player's previous one is not stored (repeatsPrevious), so in the
// offseason the history ends at the last real change instead of gaining a copy
// of it every night.
function exportJson(db, rows, levelAverageAge, asOf, today) {
  const historyStmt = db.prepare(
    `SELECT date, payload_json FROM player_snapshots
     WHERE player_id = ? AND board = ? AND source = ?
     ORDER BY date ASC`,
  )
  const players = rows.map((row) => {
    const { atLevel, ...payload } = JSON.parse(row.payload_json)
    const prior = db
      .prepare(
        `SELECT date, payload_json FROM player_snapshots
         WHERE player_id = ? AND board = ? AND source = ? AND date <= date(?, '-${MOVEMENT_WINDOW_DAYS} days')
         ORDER BY date DESC LIMIT 1`,
      )
      .get(row.player_id, row.board, SOURCE, today)
    const movement = movementSince(
      { ...payload, atLevel },
      prior && { date: prior.date, payload: JSON.parse(prior.payload_json) },
    )
    const history = historyStmt
      .all(row.player_id, row.board, SOURCE)
      .map((h) => historyRow(h.date, JSON.parse(h.payload_json)))
    return { playerId: row.player_id, group: row.board, ...payload, movement, history }
  })
  // `season`, not dataThrough's year, says which season this is: a row stored in January is dated the next year.
  return { generatedAt: asOf.toISOString(), season, dataThrough: lastChangeDate(players), levelAverageAge, players }
}

async function main() {
  if (await fileIsNewer(out, season)) {
    console.log(`skipped ${out} — it holds a later season than ${season}`)
    return
  }
  const prospectIds = await loadProspectIds()
  if (!prospectIds.size) {
    console.log('gen-prospect-trend: no prospects in top-prospects.json yet, skipping')
    return
  }

  const [hit, pit] = await Promise.all([
    Promise.allSettled(LEVEL_SPORT_IDS.map((sid) => fetchLevelSeasonStats(sid, 'hitting', season))),
    Promise.allSettled(LEVEL_SPORT_IDS.map((sid) => fetchLevelSeasonStats(sid, 'pitching', season))),
  ])
  const hitSplits = settled(hit)
  const pitSplits = settled(pit)
  const populations = buildPopulations(hitSplits, pitSplits)

  // Every qualified player's age, averaged per level — the Prospect Card's
  // age-benchmark fact. A separate bulk call (birthDate isn't on a season
  // split), so it runs once here rather than per prospect.
  const asOf = new Date() // also the file's generatedAt: the page ages each player to this same instant
  const levelAverageAge = await fetchLevelAverageAges(hitSplits, pitSplits, LEVEL_SPORT_IDS, asOf)

  // Each prospect is filed at his PRIMARY level (highest reached) and read at
  // his line there alone — snapshotRow, because the percentile population and
  // the tenure benchmark both cover one level. combineToPool still finds him
  // without a separate roster/affiliate lookup, as the app's minors boards do.
  const pool = combineToPool(hitSplits, pitSplits).filter((p) => prospectIds.has(p.id))

  // DO NOT REPLACE A SEASON WITH AN EMPTY ONE (#1465), the gen-minors-leaders.mjs
  // rule. On Triple-A's Opening Day morning, or on a bad night upstream, every
  // level returns no line, and the file would be written with `players: []`.
  // An empty pool is "nothing new", not an answer: keep the board on
  // disk, and record no snapshot. The new season takes over with its first line.
  if (pool.length === 0) {
    console.log(`skipped ${out} — ${season} returned no prospect lines, keeping the board already on disk`)
    return
  }

  const db = await openDb()
  const insert = upsertSnapshot(db)
  const previous = db.prepare(
    `SELECT payload_json FROM player_snapshots
     WHERE player_id = ? AND board = ? AND source = ? AND date < ?
     ORDER BY date DESC LIMIT 1`,
  )
  const dropToday = db.prepare(`DELETE FROM player_snapshots WHERE date = ? AND player_id = ? AND board = ? AND source = ?`)
  const today = new Date().toISOString().slice(0, 10)
  let qualifiedCount = 0
  let repeats = 0
  const rows = []
  for (const p of pool) {
    const row = snapshotRow(p, populations)
    if (!row) continue
    if (row.payload.percentile != null) qualifiedCount++
    const payloadJson = JSON.stringify(row.payload)
    rows.push({ player_id: p.id, board: row.group, payload_json: payloadJson })
    // A repeat also drops a row an earlier run stored TODAY, or a same-day rerun
    // whose payload went back to yesterday's would leave that stale row behind.
    if (repeatsPrevious(previous.get(p.id, row.group, SOURCE, today)?.payload_json, row.payload)) {
      dropToday.run(today, p.id, row.group, SOURCE)
      repeats++
    } else insert.run(today, p.id, row.group, SOURCE, payloadJson)
  }
  rows.sort((a, b) => a.player_id - b.player_id)
  await dumpGroup(db, 'player-snapshots')

  const snapshot = exportJson(db, rows, levelAverageAge, asOf, today)
  await writeJsonAtomic(out, packProspectTrend(snapshot))
  await writeJsonAtomic(outNow, trendNow(snapshot))
  console.log(`${repeats} of ${rows.length} rows unchanged since the last snapshot, not stored`)
  db.close()
  console.log(`wrote ${out} (${pool.length} prospects with a current-level line, ${qualifiedCount} qualified)`)
}

main().catch((err) => {
  console.error('gen-prospect-trend failed:', err.message)
  process.exit(1)
})
