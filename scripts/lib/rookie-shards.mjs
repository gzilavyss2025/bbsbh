// Writes the READ-SIDE view of the rookie dataset: public/data/rookies/.
//
// scripts/data/build-only/rookies.json stays the master record — one append-only
// {debutDate, rookieUntil} row per player who has ever debuted, owned by
// gen-rookies-backfill.mjs (the one-time historical sweep) and gen-rookies.mjs
// (the nightly append/close job). The app never fetches it: at 21,000+ rows it
// is 1.2 MB, and every game page was downloading and parsing all of it to draw
// a pill. This module derives two much cheaper views from it, and BOTH
// generators call it after they write the master, so the two can never drift.
//
//   rookies/status.json        { generatedAt, season, players: { id: 1 | 0 } }
//   rookies/records/{NN}.json  { players: { id: {debutDate, rookieUntil} } }
//
// status.json is the whole-league answer the ROOKIE and DEBUT pills need and
// nothing else: 1 = rookie window still open, 0 = closed, for players who debuted
// in STATUS_SINCE or later. It cannot be id-sharded: a game asks about ~80 scattered
// personIds at once, which would touch nearly every shard. The DATES are only
// ever wanted one player at a time (the player page's timeline), so those keep
// the full record and ARE id-sharded, on the same personId % 100 buckets the
// reader computes (rookieShardKey, src/api/prospects/rookies.js — imported, never
// re-implemented here, since the two must agree exactly).
import { join } from 'node:path'
import { writeJsonAtomic } from './io.js'
import { rookieShardKey } from '../../src/api/prospects/rookies.js'

// A MiLB game of any season reads this file, and the Stats API has MiLB games from 2004. The
// earliest debut of anyone listed at a minor or winter level from 2004 to 2026 is 1980-09-15
// (Fernando Valenzuela, 2006 winter ball; every season checked 2026-12-29).
const STATUS_SINCE = '1975'
export const rookieStatusOf = (players) =>
  Object.fromEntries(
    Object.entries(players)
      .filter(([, rec]) => !(rec?.debutDate < STATUS_SINCE))
      .map(([id, rec]) => [id, rec?.rookieUntil == null ? 1 : 0]),
  )

export async function writeRookieShards(dataDir, master) {
  const outDir = join(dataDir, 'rookies')
  const status = rookieStatusOf(master.players ?? {})
  const buckets = new Map() // shard key -> { [id]: record }

  for (const [id, rec] of Object.entries(master.players ?? {})) {
    const key = rookieShardKey(id)
    if (!buckets.has(key)) buckets.set(key, {})
    buckets.get(key)[id] = rec
  }

  for (const [key, players] of buckets) {
    await writeJsonAtomic(join(outDir, 'records', `${key}.json`), { players })
  }
  // Season the file describes: Jan-Feb still belong to the season that just ended.
  const at = new Date(master.generatedAt ?? Date.now())
  const season = at.getUTCFullYear() - (at.getUTCMonth() < 2 ? 1 : 0)
  await writeJsonAtomic(join(outDir, 'status.json'), {
    generatedAt: master.generatedAt ?? null,
    season,
    players: status,
  })
  return { players: Object.keys(master.players ?? {}).length, shards: buckets.size }
}
