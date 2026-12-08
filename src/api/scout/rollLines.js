// The Matchup Scout's Roll section reads (lib/scout/roll.js does the math):
// the hitter's season hitting line, the pitcher's season pitching line, and
// the league's, summed from the 30 MLB clubs' season pitching lines. Regular
// season only. Season aggregates on an open surface (ADR-0034): a stat line,
// not a score, so no seal and no cutoff.
//
// Field paths checked live on 2026-12-07 (people/592450 hitting, teams/stats
// pitching sportIds=1): plateAppearances / battersFaced, strikeOuts,
// baseOnBalls, hitByPitch, hits, doubles, triples, homeRuns, groundOuts, airOuts.
//
// Resolves to { hitter, pitcher, league } as countsOf objects; hitter or
// pitcher is null when he has no line that season (he then plays as league
// average). Throws when the league read fails: the section says so.
import { getJson } from '../statsapi.js'
import { withoutMultiTeamAggregate } from '../person/stats.js'
import { countsOf } from '../../lib/scout/roll.js'

const FIELDS = ['plateAppearances', 'battersFaced', 'strikeOuts', 'baseOnBalls', 'hitByPitch', 'hits', 'doubles', 'triples', 'homeRuns', 'groundOuts', 'airOuts']

// A traded season answers its club rows and a team-less roll-up: sum the club rows.
function sumStats(splits) {
  const rows = withoutMultiTeamAggregate(splits ?? []).map((s) => s.stat).filter(Boolean)
  if (rows.length === 0) return null
  return Object.fromEntries(FIELDS.map((k) => [k, rows.reduce((t, s) => t + (Number(s[k]) || 0), 0)]))
}

const splitsOf = (json) => json?.stats?.[0]?.splits ?? []

async function personLine(id, group, season) {
  try {
    return countsOf(sumStats(splitsOf(await getJson(`/api/v1/people/${id}/stats?stats=season&group=${group}&gameType=R&season=${season}`))))
  } catch {
    return null
  }
}

export async function fetchRollLines(hitterId, pitcherId, season) {
  const [hitter, pitcher, leagueJson] = await Promise.all([
    personLine(hitterId, 'hitting', season),
    personLine(pitcherId, 'pitching', season),
    getJson(`/api/v1/teams/stats?stats=season&group=pitching&gameType=R&sportIds=1&season=${season}`),
  ])
  const all = splitsOf(leagueJson).map((s) => ({ stat: s.stat }))
  const league = countsOf(sumStats(all))
  if (!league) throw new Error('no league line')
  return { hitter, pitcher, league }
}
