// The two league files of a foul season, cut from gen-fouls.mjs's one export. Each holds
// what its own surface reads: the whole export was 344 KB gzipped, and a player card
// downloaded all of it for the league's cells. Pure; neither changes `data`.
import { MIN_PITCHER_PITCHES, TOP_FOUL_GAMES } from '../../../src/api/fouls.js'

// Applies `cut` to the regular season and to the postseason beside it (ADR-0102).
const bothParts = (data, cut) => ({ ...cut(data), ...(data.post && { post: cut(data.post) }) })

const withoutCells = (rows) => Object.fromEntries(Object.entries(rows).map(([id, { byCount: _byCount, ...row }]) => [id, row]))

// A game stays when it is in either club's top TOP_FOUL_GAMES, which covers the league's
// own top too. `games` comes sorted, most fouls first.
function shownGames(games) {
  const seen = new Map()
  return games.filter((g) => {
    const ranks = [g.homeTeamId, g.awayTeamId].map((id) => {
      seen.set(id, (seen.get(id) ?? 0) + 1)
      return seen.get(id)
    })
    return Math.min(...ranks) <= TOP_FOUL_GAMES
  })
}

// fouls.json, for /fouls. A player's `byCount` is in his bucket, and only his card reads it.
export const pageFile = (data) =>
  bothParts(data, (part) => ({
    ...part,
    batters: withoutCells(part.batters),
    pitchers: withoutCells(part.pitchers),
    topFoulGames: shownGames(part.topFoulGames),
  }))

// league.json, for the two player cards: the league's rates and cells, and the pitchers his
// rank is counted among. The postseason ranks nobody, so it carries no pitchers.
export function cardLeague({ season, seasons, gamesIngested, league, pitchers, post }) {
  const pool = Object.entries(pitchers).filter(([, p]) => p.pitches >= MIN_PITCHER_PITCHES)
  return {
    ...(season != null ? { season } : { seasons }),
    gamesIngested,
    league,
    pitchers: Object.fromEntries(pool.map(([id, p]) => [id, { pitches: p.pitches, fouls: p.fouls, whiffs: p.whiffs }])),
    ...(post && { post: { gamesIngested: post.gamesIngested, league: post.league } }),
  }
}
