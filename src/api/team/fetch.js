// Team pages — identity, roster, standings, ranked team stats.

import { getJson } from '../statsapi.js'
import { staticJsonBy } from '../staticJson.js'
import { fetchStaticTeams } from '../teams-static.js'
import { SPORT_IDS } from '../../lib/teams.js'

// Basic team identity, incl. league + division ids (needed to pull the right
// standings). Team identity barely ever changes mid-season, so this looks the
// id up across every level in the static weekly snapshot (see
// teams-static.js) first — synthesizing the same shape the team hub's loaders
// read (name, sport.id, league.id/name, division.id/name, parentOrgId/Name)
// — and only falls back to the live endpoint if the id isn't found there
// (e.g. a team too new for a stale static file). Degrades to null.
export async function fetchTeam(teamId) {
  if (!teamId) return null
  const staticTeams = await fetchStaticTeams()
  for (const [sportId, bucket] of Object.entries(staticTeams?.bySportId ?? {})) {
    const t = bucket.find((x) => x.id === teamId)
    if (t) {
      return {
        id: t.id,
        name: t.name,
        teamName: t.teamName,
        abbreviation: t.abbreviation,
        sport: { id: Number(sportId) },
        league: { id: t.leagueId, name: t.leagueName },
        division: { id: t.divisionId, name: t.divisionName },
        parentOrgId: t.parentOrgId,
        parentOrgName: t.parentOrgName,
        venue: t.venueName ? { id: t.venueId, name: t.venueName } : null,
      }
    }
  }
  try {
    const data = await getJson(`/api/v1/teams/${teamId}`)
    return data.teams?.[0] ?? null
  } catch {
    return null
  }
}

// The level (sportId) each club played at in one season, as [teamId, sportId] pairs. The static
// snapshot knows only today's levels. Degrades to [], and the caller falls back to the snapshot.
export async function fetchTeamLevels(teamIds, season) {
  if (!teamIds?.length) return []
  try {
    const data = await getJson(`/api/v1/teams?teamId=${teamIds.join(',')}&season=${season}&fields=teams,id,sport`)
    return (data.teams ?? []).map((t) => [t.id, t.sport?.id ?? null])
  } catch {
    return []
  }
}

// The park a club used in one season, as the API names it for that year (`teams/{id}?season=`:
// 158 is "Miller Park" in 2018, "Sick's Stadium" in 1969). Any level. Null with no id or season, no
// park on the team, or a failed read: the caller then never falls back to today's park.
export async function fetchSeasonVenue(teamId, season) {
  if (!teamId || !season) return null
  try {
    const venue = (await getJson(`/api/v1/teams/${teamId}?season=${season}`)).teams?.[0]?.venue
    return venue?.id ? { id: venue.id, name: venue.name } : null
  } catch {
    return null
  }
}

// Session cache for fetchTeamRoster, keyed by `${teamId}:${season}`. Heavier
// (full roster + hydrated season pitching stats) and fresher-sensitive than
// the bare fetchTeamRosterIds call below — pitching lines drift daily — so
// this gets a shorter TTL: long enough that a same-session TeamPage visit
// followed shortly by that team's GameView load (or vice versa) reuses the
// fetch, short enough that stats don't go stale for long within a single
// evening of scoring. A failed fetch is never cached.
const TEAM_ROSTER_CACHE_TTL_MS = 15 * 60 * 1000
const teamRosterCache = new Map()

// A team's roster, with each player's season hitting, pitching, AND fielding
// lines hydrated: pitching so the team page can infer starter/reliever/closer
// (there is no role field in the API), hitting+pitching so the Team Leaders
// section can rank individual players by any season stat (see
// api/team/leaders.js), fielding so the Preferred Lineup diamond can find each
// position's #1 starter by games started there. All three arrive in one request; the API
// returns only the split(s) a given player has, so a position player carries a hitting split
// (plus one fielding split per position he's played), a pitcher a pitching
// one, and a two-way player all three. Degrades to [].
//
// NOTE: the fielding group's shape through THIS roster hydrate hasn't been
// verified live (unlike the dedicated per-player endpoint — see
// fetchFielding, api/person-fetch.js, which this mirrors); if it doesn't come
// back the way fetchFielding's does, the diamond just shows every spot
// unresolved rather than breaking (same graceful-degrade convention as thin
// MiLB data) — confirm against a live response before trusting it further.
//
// Two options steer WHO and WHICH stats come back:
//   - `sportId`: the club's LEVEL — WITHOUT it the season-stats hydrate defaults
//     to MLB (sportId 1), so a AAA/AA/A+/A club's players get their (usually
//     empty) MLB line and a MiLB-only player drops out of every leaderboard. Pass
//     the club's own sportId so minor leaguers are ranked on their level's stats.
//   - `rosterType`: 'active' (the default — who's on the field now, for the roster
//     staging pages) or '40Man' to also fold in the Injured List. Leaders pools
//     use '40Man' so an injured player still counts (e.g. a team's SB leader who's
//     on the IL); '40Man' is a superset of the active roster at every level.
export async function fetchTeamRoster(
  teamId,
  season,
  { sportId = SPORT_IDS.MLB, rosterType = 'active' } = {},
) {
  if (!teamId || !season) return []
  const key = `${teamId}:${season}:${sportId}:${rosterType}`
  const cached = teamRosterCache.get(key)
  if (cached && Date.now() - cached.ts < TEAM_ROSTER_CACHE_TTL_MS) return cached.data
  try {
    const data = await getJson(
      `/api/v1/teams/${teamId}/roster?rosterType=${rosterType}&season=${season}&hydrate=person(stats(type=season,group=[hitting,pitching,fielding],sportId=${sportId},season=${season}))`,
    )
    const roster = data.roster ?? []
    teamRosterCache.set(key, { ts: Date.now(), data: roster })
    return roster
  } catch {
    return []
  }
}

// The club's Injured List, drawn from the 40-man roster view. rosterType=40Man is
// the right scope: for an MLB club it returns exactly that club's 10/15/60-day IL
// (status codes D10/D15/D60) WITHOUT the whole farm system's injuries that
// `fullRoster` drags in (org-wide D7/D60/ILF); for a MiLB affiliate it resolves to
// the affiliate's own roster (7-/60-day, full-season). No stat hydrate — the IL
// section shows only name + position + which IL. Each entry carries a
// status:{ code, description }; the caller filters to the IL codes and derives the
// badge from `code`. Degrades to [] (a club with no posted IL just hides the section).
const teamIlCache = new Map()
export async function fetchTeamIL(teamId, season) {
  if (!teamId || !season) return []
  const key = `${teamId}:${season}`
  const cached = teamIlCache.get(key)
  if (cached && Date.now() - cached.ts < TEAM_ROSTER_CACHE_TTL_MS) return cached.data
  try {
    const data = await getJson(`/api/v1/teams/${teamId}/roster?rosterType=40Man&season=${season}`)
    const roster = data.roster ?? []
    teamIlCache.set(key, { ts: Date.now(), data: roster })
    return roster
  } catch {
    return []
  }
}

// Session cache for fetchTeamRosterEntries, keyed by `${teamId}:${rosterType}`.
// Active rosters only churn on transactions (call-ups/trades/IL moves) — a few
// times a week per team, not intraday — so a 30-minute TTL is long enough to
// spare a refetch on every slate re-render within a session, while staying
// short enough that a "roughly how many prospects" badge never goes stale for
// long. A failed fetch is never cached, so a transient network blip doesn't
// stick around for the full TTL. Shared by fetchTeamRosterIds below — both
// need the same roster payload, just shaped differently, so there's one fetch
// and one cache per (teamId, rosterType), not two.
const ROSTER_CACHE_TTL_MS = 30 * 60 * 1000
const rosterEntriesCache = new Map()

// A roster's person ids + each one's primary position (the payload already
// carries it, no extra hydrate needed) — for callers that LABEL a roster (a
// position pill next to a name), not just check membership. Degrades to [].
export async function fetchTeamRosterEntries(teamId, rosterType = 'active') {
  if (!teamId) return []
  const key = `${teamId}:${rosterType}`
  const cached = rosterEntriesCache.get(key)
  if (cached && Date.now() - cached.ts < ROSTER_CACHE_TTL_MS) return cached.data
  const data = await getJson(`/api/v1/teams/${teamId}/roster?rosterType=${rosterType}`)
  const entries = (data.roster ?? [])
    .filter((r) => r.person?.id)
    .map((r) => ({ id: r.person.id, position: r.position?.abbreviation || '' }))
  rosterEntriesCache.set(key, { ts: Date.now(), data: entries })
  return entries
}

// Just a roster's person ids — no stat hydration — for the slate's "N
// prospects on this roster" badge (rosterType='active', the default: who's on
// the field now), which only needs to know who's on the roster, not their
// stats. Lighter than fetchTeamRoster. TeamPage's prospect-affiliate
// resolution (see the Minors tab's loadMinors) passes '40Man' instead, so an injured prospect
// still resolves to his real affiliate — 'active' alone was dropping any
// prospect on a 7-/60-day IL to the scraped level text with no logo (see
// prospects/top100.js). Derives from fetchTeamRosterEntries' shared cache rather
// than fetching/caching its own copy of the same roster. Degrades to [].
export async function fetchTeamRosterIds(teamId, rosterType = 'active') {
  try {
    const entries = await fetchTeamRosterEntries(teamId, rosterType)
    return entries.map((e) => e.id)
  } catch {
    return []
  }
}

// Fan out fetchTeamRosterIds across every team on the current slate — same
// Promise.allSettled "degrade per item" idiom as fetchTeamDirectory /
// fetchMilbYearByYear, since there's no batched multi-team roster endpoint.
export async function fetchRosterIdsForTeams(teamIds, rosterType = 'active') {
  const results = await Promise.allSettled(teamIds.map((id) => fetchTeamRosterIds(id, rosterType)))
  const out = {}
  teamIds.forEach((id, i) => {
    out[id] = results[i].status === 'fulfilled' ? results[i].value : []
  })
  return out
}

// The fetchRosterIdsForTeams fan-out, entries version. Degrades per-team on a
// partial failure (same idiom as fetchRosterIdsForTeams), but rethrows when
// EVERY team failed — that's a total outage, not "no active All-Stars," and
// its one caller (AllStarLegacyPage) needs to tell those two apart rather
// than silently rendering an empty roster as settled fact.
export async function fetchRosterEntriesForTeams(teamIds, rosterType = 'active') {
  const results = await Promise.allSettled(teamIds.map((id) => fetchTeamRosterEntries(id, rosterType)))
  if (results.every((r) => r.status === 'rejected')) throw results[0].reason
  const out = {}
  teamIds.forEach((id, i) => {
    out[id] = results[i].status === 'fulfilled' ? results[i].value : []
  })
  return out
}

// A club's full affiliate tree, read first from a static same-origin file
// (public/data/affiliates.json), falling back to the live dedicated
// /teams/affiliates endpoint (a plain team hydrate doesn't carry this) when
// the static file is missing, stale for the requested season, or doesn't
// cover the org. That file is regenerated weekly by scripts/gen-affiliates.mjs
// (see the structural data block of .github/workflows/update-nightly-data.yml)
// from the SAME endpoint this
// fallback calls, shaped identically — an org's farm system changes at most
// once a year (the offseason PDC realignment), so it's safe to read the
// season snapshot rather than fetching live on every team-page visit AND
// every org fanned out across the Prospects page. The season check guards the
// one time this actually matters: a stale file spanning an offseason
// realignment boundary must not silently serve last year's tree.
// `hydrate=venue(location)` folds in each affiliate's ballpark city/state
// alongside its own team id (which already drives the logo CDN), so the team
// page's affiliates section needs no per-team follow-up fetch. Filtered to
// the four full-season farm levels (AAA/AA/A+/A, sportIds 11/12/13/14) — the
// endpoint also returns complex-league/DSL/alternate-site/"Prospects" entries
// (sportId 16, see fetchComplexAffiliates below) that don't fit this
// function's one-club-per-level shape, since an org can field more than one
// at once (ACL + DSL). They aren't dropped from the app: loadMinors.js merges
// fetchComplexAffiliates's own result in after this one, so the Minors tab's
// card list still shows every current affiliate. Sorted highest level first.
// Degrades to [].
const AFFILIATE_SPORT_IDS = [11, 12, 13, 14]
let affiliatesLoad = null
export function fetchStaticAffiliates() {
  affiliatesLoad ??= fetch('/data/affiliates.json')
    .then((res) => {
      if (!res.ok) throw new Error(`affiliates.json ${res.status}`)
      return res.json()
    })
    .catch(() => {
      affiliatesLoad = null // a failure is not kept: the next call tries again
      return { season: null, byOrgId: {} }
    })
  return affiliatesLoad
}
export async function fetchAffiliates(teamId, season) {
  if (!teamId || !season) return []
  const staticData = await fetchStaticAffiliates()
  if (staticData.season === season && staticData.byOrgId?.[teamId]) {
    return staticData.byOrgId[teamId]
  }
  try {
    const data = await getJson(
      `/api/v1/teams/affiliates?teamIds=${teamId}&season=${season}&hydrate=venue(location)`,
    )
    const teams = data.teams ?? []
    return teams
      .filter((t) => t.id !== teamId && AFFILIATE_SPORT_IDS.includes(t.sport?.id))
      .map((t) => ({
        id: t.id,
        name: t.name,
        sportId: t.sport?.id,
        city: t.venue?.location?.city || t.locationName || '',
        state: t.venue?.location?.stateAbbrev || t.venue?.location?.state || '',
      }))
      .sort((a, b) => AFFILIATE_SPORT_IDS.indexOf(a.sportId) - AFFILIATE_SPORT_IDS.indexOf(b.sportId))
  } catch {
    return []
  }
}

// An org's complex/rookie-level clubs (ACL/FCL/DSL/VSL — sportId 16, see
// SPORT_IDS.ROK), fetched separately from fetchAffiliates above because an
// org can field several at once (ACL + DSL, sometimes two DSL clubs), unlike
// the one-club-per-level shape everywhere else — and because
// gen-affiliates.mjs's weekly static snapshot doesn't carry them, so this is
// always a live call. Two callers: TeamPage's Top Prospects table joins this
// in (alongside fetchAffiliates) to resolve a ROK-level prospect's real
// affiliate for the table's logo, and loadMinors.js appends this result onto
// fetchAffiliates' own for the Minors tab's Affiliates section, so a club's
// current Rookie-level clubs render as real affiliate cards too — no code
// difference between the two uses, just where the caller puts the result.
// Deliberately NOT hydrated with venue(location) the way fetchAffiliates is:
// that would make this call's URL byte-for-byte identical to fetchAffiliates'
// own for the same org (both callers above fire them together), doubling a
// live request that already can't use the static-file fast path. A Rookie
// card's location line degrades to absent instead — the same
// MiLB-degrades-gracefully fallback AffiliatesCard already uses for a city it
// never got. Degrades to [].
export async function fetchComplexAffiliates(teamId, season) {
  if (!teamId || !season) return []
  try {
    const data = await getJson(`/api/v1/teams/affiliates?teamIds=${teamId}&season=${season}`)
    const teams = data.teams ?? []
    return teams
      .filter((t) => t.id !== teamId && t.sport?.id === SPORT_IDS.ROK)
      .map((t) => ({ id: t.id, name: t.name, sportId: t.sport?.id }))
  } catch {
    return []
  }
}

// One farm club's big-league alumni — the players who spent real time HERE and
// went on to the majors, ranked by career WAR, for the "Made The Show" card at
// the foot of a MiLB team's Overview. Written nightly by
// scripts/gen-milb-alumni.mjs, whose header carries the whole method: where the
// WAR comes from (files already on disk), and why a stint under twenty games
// doesn't count (a rehab assignment is a minor-league stint, and unfiltered it
// puts three-game cameos above the players who actually came up there).
//
// Sharded one file per club, keyed by the club's OWN team id rather than its
// parent org's, because the page that opens it always knows its own id and
// never needs a sibling's list — so a farm-team page pulls its ~700 bytes
// instead of the whole system's. Degrades to an empty list: no card, not a
// broken page.
const EMPTY_ALUMNI = { minGames: null, players: [] }
const loadMilbAlumni = staticJsonBy((teamId) => `/data/milb-alumni/${teamId}.json`, {
  fallback: EMPTY_ALUMNI,
})
export async function fetchMilbAlumni(teamId) {
  if (!teamId) return EMPTY_ALUMNI
  return (await loadMilbAlumni(teamId)) ?? EMPTY_ALUMNI
}

// Division standings AS OF a date. The `date` param is honored by the API
// (verified: a June-1 query returns the June-1 record, not today's, and it
// folds in games THROUGH the end of that day), which is what makes this
// spoiler-safe — pass the day BEFORE the game being scored so a team you
// haven't revealed never shows a record that folds tonight's result. Optional
// `hydrate` ('division' fills in the division name/abbrev the per-team records
// omit — the standings page needs it; TeamPage doesn't and passes none).
// Returns the raw division records array; person.js/TeamPage pick the team's
// own division. Degrades to [].
//
// A dated response never changes once fetched (it's a fact about a day that's
// already over), so it's cached in-memory for the session, keyed on the full
// query tuple — same session-cache idiom as war.js/fetchTeamDirectory. Only a
// falsy `date` (StandingsPage's opt-in "Live" view, today's still-moving
// standings) skips the cache: that response can change all evening, so it's
// always fetched fresh. Failures aren't cached, so a flaky request gets
// retried on the next call instead of sticking as [].
const standingsCache = new Map()
export async function fetchStandings(leagueId, season, date, hydrate) {
  if (!leagueId || !season) return []
  const cacheKey = date ? `${leagueId}:${season}:${date}:${hydrate ?? ''}` : null
  if (cacheKey && standingsCache.has(cacheKey)) return standingsCache.get(cacheKey)
  try {
    const hydrateParam = hydrate ? `&hydrate=${hydrate}` : ''
    const ask = async (dateParam) =>
      (await getJson(
        `/api/v1/standings?leagueId=${leagueId}&season=${season}&standingsTypes=regularSeason${dateParam}${hydrateParam}`,
      )).records ?? []
    let records = await ask(date ? `&date=${date}` : '')
    // A `date` after a finished season's last day returns nothing (2018-12-30 does), so a past
    // season asks again with no date and gets its final table. A date before opening day returns
    // nothing too, and there the empty answer is the true one: only July on counts as after the
    // end. A current season that returns nothing really has none: no retry.
    const late = Number(date?.slice(5, 7)) >= 7
    if (date && late && !records.length && season < new Date().getFullYear()) records = await ask('')
    if (cacheKey) standingsCache.set(cacheKey, records)
    return records
  } catch {
    return []
  }
}

// Both leagues' division standings AS OF a date, in one flat records array for
// the standings page. The /standings endpoint takes exactly one leagueId, so
// this fans out over the AL (103) and NL (104) in parallel — the same
// degrade-per-item idiom as resolveGame. `hydrate=division` carries the
// division name each record is grouped under (see api/standings.js for the
// shaping). Same `date` semantics + spoiler stance as fetchStandings: the
// standings page defaults `date` to yesterday ("entering today") so a slate the
// user is mid-scoring never leaks. Degrades per league (a failed league just
// contributes no records).
const STANDINGS_LEAGUE_IDS = [103, 104]
export async function fetchLeagueStandings(season, date) {
  if (!season) return []
  const results = await Promise.allSettled(
    STANDINGS_LEAGUE_IDS.map((leagueId) =>
      fetchStandings(leagueId, season, date, 'division'),
    ),
  )
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

// Every MLB club's season hitting+pitching totals, so the team page can rank
// one team league-wide (there's no per-team "rank" field). Ranking is computed
// in person.js. Only meaningful at MLB (sportId 1); MiLB team-stat coverage is
// thin, so callers gate on level and this degrades to []. Returns
// { hitting: [{teamId, stat}], pitching: [...] }.
//
// The payload doesn't depend on which team you're viewing, so it's cached
// in-memory per season for the session (standings-style data — updates
// roughly daily as games complete, not worth refetching on every team-page
// visit). A failed group isn't cached, so the next call retries it instead of
// pinning the degraded [] for the rest of the session.
const LEAGUE_TEAM_STATS_TTL_MS = 60 * 60 * 1000
let leagueTeamStatsCache = null // { season, ts, data }

// The club's games played this season — the base of MLB's qualified bar on the
// team page's leaders. Null when the feed has no row (a season not started).
export async function fetchTeamGamesPlayed(teamId, season) {
  try {
    const data = await getJson(`/api/v1/teams/${teamId}/stats?season=${season}&group=hitting&stats=season`)
    return data.stats?.[0]?.splits?.[0]?.stat?.gamesPlayed ?? null
  } catch {
    return null
  }
}

export async function fetchLeagueTeamStats(season) {
  if (!season) return { hitting: [], pitching: [] }
  if (
    leagueTeamStatsCache?.season === season &&
    Date.now() - leagueTeamStatsCache.ts < LEAGUE_TEAM_STATS_TTL_MS
  ) {
    return leagueTeamStatsCache.data
  }
  let ok = true
  const one = async (group) => {
    try {
      const data = await getJson(
        `/api/v1/teams/stats?season=${season}&sportIds=1&group=${group}&stats=season`,
      )
      return (data.stats?.[0]?.splits ?? []).map((s) => ({
        teamId: s.team?.id,
        stat: s.stat,
      }))
    } catch {
      ok = false
      return []
    }
  }
  const [hitting, pitching] = await Promise.all([one('hitting'), one('pitching')])
  const result = { hitting, pitching }
  if (ok) leagueTeamStatsCache = { season, ts: Date.now(), data: result }
  return result
}
